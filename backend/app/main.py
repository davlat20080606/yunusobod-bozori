import os
import json
import logging
import asyncio
from pathlib import Path
from typing import List
from contextlib import asynccontextmanager
import hashlib
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Request, Response, HTTPException, Depends, Header
from aiogram import types as tg_types
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, RedirectResponse, JSONResponse
from urllib.parse import urlencode
from aiogram.types import MenuButtonWebApp, WebAppInfo, BotCommand
from app.config import settings, USE_WEBHOOK, API_URL
from app.database import get_db
from app.models.schemas import MediaModel
from app.services.seed_data import init_db_and_seed
from app.services.migrate import migrate
from app.services import maintenance
from app.api import stores, products, seller, orders, stats, porter, reviews, staff, taxi, patta, admin, terms, debts, kits, clients
from app.bot.bot import setup_dispatcher, get_bot

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("yunusobod_app")

# WebSocket Connection Manager for Real-Time Price & Order updates
class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def broadcast(self, message: dict):
        for connection in self.active_connections:
            try:
                await connection.send_text(json.dumps(message))
            except Exception:
                pass

ws_manager = ConnectionManager()
bot_task: asyncio.Task = None
bot_dp = None

WEBHOOK_PATH = "/api/telegram/webhook"
# Telegram sends this secret back with every update, so strangers cannot post fake updates
WEBHOOK_SECRET = hashlib.sha256(f"webhook:{settings.TELEGRAM_BOT_TOKEN}".encode()).hexdigest()[:48]

@asynccontextmanager
async def lifespan(app: FastAPI):
    global bot_task, bot_dp
    # Server errors go to the Bozorkom's Telegram
    from app.services import alerts
    alerts.install()

    # 1. Schema migrations. A failure stops the start, so the old version keeps serving instead
    await migrate()
    # 2. A brand-new database (moved to another host) is filled from the newest nightly copy, before the demo seed
    from app.services.backup import restore_into_empty
    from app.database import engine as db_engine
    restored = await restore_into_empty(db_engine)
    if restored:
        logger.info(f"✅ Restored from backup {restored}")
    try:
        await init_db_and_seed()
        logger.info("✅ Database seeded with authentic Yunusobod stores & fresh products.")
    except Exception as e:
        logger.error(f"Seeding notice: {e}")

    # Old uploads leave the database for R2 once R2 is set up
    from app.services.storage import move_db_media_to_r2
    from app.database import async_session_factory
    asyncio.create_task(move_db_media_to_r2(async_session_factory))

    async def check_r2():
        from app.services.storage import r2_self_check
        bot_status["r2"] = await r2_self_check()
    asyncio.create_task(check_r2())

    # A standby copy (STANDBY=1: the new server while Render still serves the bot) shows the site and the API on the same
    # database, but runs no background jobs and leaves Telegram alone: no morning messages twice, no webhook taken over
    standby = os.getenv("STANDBY", "").strip() == "1"
    if standby:
        logger.warning("⏸ STANDBY=1: no background jobs, no Telegram bot in this copy")

    # Close orders nobody took in time, so customers are not stuck with a "live" order
    maintenance_task = None if standby else asyncio.create_task(maintenance.run_forever())

    # 2. Start Telegram Bot polling in background
    bot = None if standby else get_bot()
    bot_status["bot"] = "standby" if standby else ("ok" if bot else ("no token" if not settings.TELEGRAM_BOT_TOKEN else "invalid token"))
    bot_status["mode"] = "webhook" if USE_WEBHOOK else "polling"
    if bot:
        dp = setup_dispatcher()
        bot_dp = dp

        # If the bot already runs in the cloud, a local copy must not take it over
        cloud_url = ""
        if not USE_WEBHOOK:
            try:
                cloud_url = (await bot.get_webhook_info()).url or ""
            except Exception as e:
                logger.warning(f"Webhook check note: {e}")
            if cloud_url:
                logger.warning(f"⚠️ Bot is running in the cloud ({cloud_url}); local copy will not answer Telegram.")

        if not cloud_url:
            try:
                await bot.set_my_commands([
                    BotCommand(command="start", description="Bozorni ochish / Открыть базар"),
                    BotCommand(command="help", description="Yordam / Помощь"),
                    BotCommand(command="profile", description="Profil / Профиль"),
                ] + ([BotCommand(command="qoidalar", description="Qoidalar / Правила")] if settings.TERMS_ENABLED else []))
            except Exception as e:
                logger.warning(f"Bot commands note: {e}")

        # Keep the Telegram menu button pointing at the current site address
        if settings.WEBAPP_URL.startswith("https://") and not cloud_url:
            try:
                await bot.set_chat_menu_button(menu_button=MenuButtonWebApp(text="🛒 Bozor", web_app=WebAppInfo(url=settings.WEBAPP_URL)))
            except Exception as e:
                logger.warning(f"Menu button note: {e}")

        async def run_bot_polling():
            try:
                await bot.delete_webhook(drop_pending_updates=True)
                logger.info(f"🤖 Telegram Bot 24/7 started polling!")
                await dp.start_polling(bot)
            except Exception as e:
                logger.warning(f"Bot polling note: {e}")

        if USE_WEBHOOK:
            # Cloud mode: Telegram calls us, which also wakes a sleeping free server
            try:
                await bot.set_webhook(
                    url=f"{API_URL}{WEBHOOK_PATH}",
                    secret_token=WEBHOOK_SECRET,
                    allowed_updates=["message", "edited_message", "callback_query"]  # edits carry live location
                )
                logger.info(f"🤖 Telegram Bot webhook set: {API_URL}{WEBHOOK_PATH}")
                bot_status["webhook"] = "ok"
            except Exception as e:
                logger.error(f"Webhook setup failed: {e}")
                bot_status["webhook"] = f"failed: {e}"
        elif not cloud_url:
            bot_task = asyncio.create_task(run_bot_polling())

    yield

    # Teardown
    if maintenance_task:
        maintenance_task.cancel()
    if bot_task:
        bot_task.cancel()
    bot = get_bot()
    if bot:
        await bot.session.close()

from fastapi.middleware.gzip import GZipMiddleware

app = FastAPI(
    title=settings.APP_NAME,
    lifespan=lifespan,
    docs_url="/api/docs",
    redoc_url="/api/redoc"
)

# Enable ultra-fast GZip compression for mobile networks (3G/4G/5G)
app.add_middleware(GZipMiddleware, minimum_size=500)

# Google found the site at its Render address too and shows that one: pages opened there move to bozorbot.uz
# for good (301), so search results switch to the real address. API calls and the bot webhook are not moved
@app.middleware("http")
async def to_main_address(request: Request, call_next):
    host = (request.headers.get("host") or "").split(":")[0].lower()
    if (settings.SITE_HOST and host.endswith(".onrender.com") and request.method in ("GET", "HEAD")
            and not request.url.path.startswith(("/api/", "/ws/"))):
        target = f"https://{settings.SITE_HOST}{request.url.path}"
        if request.url.query:
            target += f"?{request.url.query}"
        return RedirectResponse(target, status_code=301)
    # The bozorkom panel lives only at its own address (Shuhrat, 2026-11-26): old links on the market's address
    # (/bozorkom, ?tab=admin) move there, and the market's address does not answer the panel's API at all
    bozorkom = settings.BOZORKOM_HOST.strip().lower()
    # (the server's own checks come over loopback; nginx never passes those names from outside)
    if bozorkom and host != bozorkom and host not in ("127.0.0.1", "localhost"):
        path = request.url.path
        if path.startswith("/api/admin"):
            return JSONResponse({"detail": "Not Found"}, status_code=404)
        if request.method in ("GET", "HEAD") and (
                path.rstrip("/").lower() == "/bozorkom" or request.query_params.get("tab") == "admin"):
            query = urlencode([(k, v) for k, v in request.query_params.multi_items() if k != "tab"])
            return RedirectResponse(f"https://{bozorkom}/" + (f"?{query}" if query else ""), status_code=302)
    response = await call_next(request)
    if bozorkom and host == bozorkom:
        response.headers["X-Robots-Tag"] = "noindex, nofollow"
    return response

# CORS configuration (auth uses explicit headers, not cookies)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_cache_headers(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path
    if response.status_code == 200 and "cache-control" not in response.headers:
        if path.startswith("/assets/") or path.startswith("/img/p/"):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        elif path == "/" or path.endswith(".html"):
            response.headers["Cache-Control"] = "no-cache"
    return response

# Mount API routers
app.include_router(stores.router)
app.include_router(products.router)
app.include_router(seller.router)
app.include_router(orders.router)
app.include_router(stats.router)
app.include_router(porter.router)
app.include_router(reviews.router)
app.include_router(staff.router)
app.include_router(taxi.router)
app.include_router(patta.router)
app.include_router(kits.router)
app.include_router(admin.router)
app.include_router(terms.router)
app.include_router(debts.router)
app.include_router(clients.router)


@app.get("/api/me")
async def my_profile(x_telegram_init_data: str = Header(None), db: AsyncSession = Depends(get_db)):
    """The buyer's bot registration (phone, name), so checkout does not ask again."""
    from app.api.tg_auth import telegram_user
    from app.models.schemas import CustomerModel
    tg_user = telegram_user(x_telegram_init_data)
    if not tg_user:
        return {"in_telegram": False, "registered": False}
    customer = (await db.execute(select(CustomerModel).where(CustomerModel.tg_id == str(tg_user["id"])))).scalars().first()
    if customer and customer.phone and not customer.name and tg_user.get("first_name"):
        # Phone was shared from the app: use the Telegram name until the person sets one
        customer.name = tg_user["first_name"][:100]
        await db.commit()
    return {
        "in_telegram": True,
        "registered": bool(customer and customer.phone),
        "name": customer.name if customer else None,
        "phone": customer.phone if customer else None,
    }


@app.get("/api/config")
async def public_config(db: AsyncSession = Depends(get_db)):
    """What the app needs to draw the delivery zone and show the help phone."""
    from app.services.config_store import get_settings, BAZAAR_LAT, BAZAAR_LNG, HANDOFF_POINTS
    vals = await get_settings(db, [
        "delivery_radius_km", "support_phone", "porter_fee",
        "taxi_fee", "self_pickup_only", "patta_enabled",
    ])
    return {
        "bazaar": {"lat": BAZAAR_LAT, "lng": BAZAAR_LNG},
        "delivery_radius_km": float(vals["delivery_radius_km"]),
        "support_phone": vals["support_phone"],
        "porter_fee": float(vals["porter_fee"]),
        "taxi_fee": float(vals["taxi_fee"]),
        "handoff_points": HANDOFF_POINTS,
        "self_pickup_only": vals["self_pickup_only"] == "1",
        "patta_enabled": vals["patta_enabled"] == "1",
    }

bot_status = {"bot": "not started"}


@app.get("/api/events")
async def events(ch: str = ""):
    """Server-Sent Events: "refresh" the moment an order on these channels changes."""
    from fastapi.responses import StreamingResponse
    from app.services.events import subscribe, unsubscribe
    allowed = ("order:", "store:", "porter", "taxi", "admin")
    channels = [c for c in ch.split(",")[:20] if c and c.startswith(allowed) and len(c) <= 40]

    async def stream():
        queue = subscribe(channels)
        try:
            yield "retry: 3000\n\n"
            while True:
                try:
                    channel = await asyncio.wait_for(queue.get(), timeout=20)
                    yield f"data: {channel}\n\n"
                except asyncio.TimeoutError:
                    # Keeps proxies from closing a quiet connection
                    yield ": ping\n\n"
        finally:
            unsubscribe(channels, queue)

    return StreamingResponse(stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

@app.get("/api/health")
async def health_check():
    from app.services import backup
    from app.database import async_session_factory
    from app.services.config_store import get_setting
    state = backup.status()
    if state == "on":
        async with async_session_factory() as db:
            state = await get_setting(db, "backup_last") or "on (no copy yet)"
    return {"status": "ok", "app": settings.APP_NAME, "env": settings.APP_ENV, **bot_status, "backup": state}

@app.post(WEBHOOK_PATH)
async def telegram_webhook(request: Request):
    if request.headers.get("X-Telegram-Bot-Api-Secret-Token") != WEBHOOK_SECRET:
        raise HTTPException(status_code=403)
    bot = get_bot()
    if not bot or not bot_dp:
        raise HTTPException(status_code=503)
    update = tg_types.Update.model_validate(await request.json(), context={"bot": bot})
    try:
        await bot_dp.feed_update(bot, update)
    except Exception as e:
        # Answer 200 anyway, otherwise Telegram keeps re-sending the same update
        logger.error(f"Bot update error: {e}")
    return {"ok": True}

@app.websocket("/ws/updates")
async def websocket_endpoint(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        while True:
            data = await websocket.receive_text()
            await websocket.send_text(json.dumps({"type": "ack", "received": data}))
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
    except Exception:
        ws_manager.disconnect(websocket)

# Serve Uploaded Media (Photos & Videos) from the database; older files may still be on disk
UPLOAD_DIR = Path(__file__).parent.parent / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

@app.get("/uploads/{filename}")
async def serve_upload(filename: str, request: Request, db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(MediaModel).where(MediaModel.filename == filename))
    media = res.scalars().first()
    if not media:
        disk_path = (UPLOAD_DIR / filename).resolve()
        if disk_path.parent == UPLOAD_DIR.resolve() and disk_path.is_file():
            return FileResponse(str(disk_path))
        raise HTTPException(status_code=404)

    data = media.data
    headers = {"Accept-Ranges": "bytes", "Cache-Control": "public, max-age=31536000, immutable"}
    # iPhone video playback needs byte-range support
    range_header = request.headers.get("range", "")
    if range_header.startswith("bytes="):
        start_s, _, end_s = range_header[6:].split(",")[0].partition("-")
        try:
            start = int(start_s) if start_s else max(0, len(data) - int(end_s))
            end = min(int(end_s), len(data) - 1) if start_s and end_s else len(data) - 1
        except ValueError:
            start, end = 0, len(data) - 1
        if start >= len(data) or start > end:
            return Response(status_code=416, headers={"Content-Range": f"bytes */{len(data)}"})
        headers["Content-Range"] = f"bytes {start}-{end}/{len(data)}"
        return Response(content=data[start:end + 1], status_code=206, media_type=media.content_type, headers=headers)
    return Response(content=data, media_type=media.content_type, headers=headers)

# Serve React Frontend Static Files (Production Build)
FRONTEND_DIST = Path(__file__).parent.parent.parent / "frontend" / "dist"
if FRONTEND_DIST.exists():
    if (FRONTEND_DIST / "assets").exists():
        app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST / "assets")), name="assets")

    # Catch-all SPA route for any page refresh or deep link
    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith("api/") or full_path.startswith("ws/") or full_path.startswith("uploads/"):
            return {"error": "Not Found"}
        file_path = (FRONTEND_DIST / full_path).resolve()
        if file_path.is_relative_to(FRONTEND_DIST.resolve()) and file_path.is_file():
            cache = {"Cache-Control": "public, max-age=604800"} if full_path.startswith("img/") else None
            return FileResponse(str(file_path), headers=cache)
        return FileResponse(str(FRONTEND_DIST / "index.html"))
