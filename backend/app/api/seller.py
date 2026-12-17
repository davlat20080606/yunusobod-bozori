import re
import uuid
import mimetypes
from pathlib import Path
from typing import Optional, List
from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile, File, Header, Body
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from app.database import get_db
from app.api.tg_auth import telegram_user
from app.api.auth import (
    current_store, current_owner_store, make_seller_token, make_member_token, seller_identity, normalize_phone,
    check_not_locked, record_failure
)
from app.bot.notify import notify_admin_application, notify_status
from app.services.storage import save_media
from app.services.local_images import default_store_images
from app.services.adjust import set_weight, set_missing
from app.services.order_log import log_event
from app.services.cards import clean_card
from app.services import stock, no_show
from app.bot.notify import notify_adjustment
from app.models.schemas import (
    StoreModel, ProductModel, OrderModel, OrderItemModel, CategoryModel,
    ProductSchema, StoreSchema, UpdatePriceSchema, ToggleAvailabilitySchema,
    SellerLoginSchema, StoreRegisterSchema, StoreUpdateSchema, ProductCreateSchema, ProductUpdateSchema, OrderSchema,
    MEDIA_URL, MEDIA_URL_ERROR,
    MediaModel, PromoModel, PromoCreateSchema, OrderItemSchema, OrderBonusSchema,
    StoreMemberModel, StoreInviteModel
)

router = APIRouter(prefix="/api/seller", tags=["seller"])

# nginx takes at most 15 MB per request; the app stops a little earlier with a clear message
MAX_MEDIA_BYTES = 14 * 1024 * 1024
MEDIA_TOO_BIG = "Fayl juda katta (14 MB gacha). Videoni qisqaroq oling / Файл слишком большой (до 14 МБ). Снимите видео короче"


async def own_product(product_id: int, store: StoreModel, db: AsyncSession) -> ProductModel:
    prod = await db.get(ProductModel, product_id)
    if not prod or prod.store_id != store.id or prod.is_archived:
        raise HTTPException(status_code=404, detail="Mahsulot topilmadi / Товар не найден")
    return prod


def media_url(value: Optional[str]) -> Optional[str]:
    """A photo/video address from our own upload (or a preset), never a picture pasted in as text: a failed upload
    used to put the whole photo into image_url, which the database refuses (4 sellers met a 422, 2026-12)."""
    value = (value or "").strip()
    if not value:
        return None
    if not re.match(MEDIA_URL, value):
        raise HTTPException(status_code=400, detail=MEDIA_URL_ERROR)
    return value


async def phone_taken(db: AsyncSession, phone: str, except_store_id: int = None) -> bool:
    wanted = normalize_phone(phone)
    # A stall removed from the list (archived) does not hold its phone: that person may register again
    res = await db.execute(select(StoreModel.id, StoreModel.owner_phone).where(StoreModel.status != "archived"))
    return any(normalize_phone(p) == wanted and sid != except_store_id for sid, p in res.all())


@router.post("/login")
async def seller_login(
    data: SellerLoginSchema,
    request: Request,
    x_telegram_init_data: Optional[str] = Header(None),
    db: AsyncSession = Depends(get_db)
):
    phone = normalize_phone(data.phone_or_slug)
    check_not_locked(request, f"seller:{phone}")
    if len(phone) < 9:
        raise HTTPException(status_code=400, detail="Telefon raqamini to'liq kiriting / Введите номер телефона полностью")

    # A stall removed from the list never signs in, and does not hide a newer stall with the same phone
    res = await db.execute(select(StoreModel).where(StoreModel.status != "archived"))
    store = next((s for s in res.scalars().all() if normalize_phone(s.owner_phone) == phone), None)

    if not store or store.seller_pin != data.pin.strip():
        record_failure(request, f"seller:{phone}")
        raise HTTPException(status_code=401, detail="Telefon yoki PIN-kod noto'g'ri / Неверный телефон или PIN-код")
    if store.status == "pending":
        raise HTTPException(status_code=403, detail="Arizangiz bozorkomda ko'rib chiqilmoqda / Ваша заявка на рассмотрении у администрации")
    if store.status != "approved":
        raise HTTPException(status_code=403, detail="Rastangiz faol emas. Bozorkomga murojaat qiling / Раста не активна, обратитесь в администрацию")

    # Signing in inside Telegram turns on new-order messages for this stall
    tg_user = telegram_user(x_telegram_init_data)
    if tg_user:
        store.telegram_chat_id = str(tg_user["id"])
        # The one who knows the PIN is the owner; next time Telegram alone opens the cabinet
        await add_member(db, store.id, tg_user, "owner")
        await db.commit()
        await db.refresh(store)

    return {
        "success": True,
        "token": make_seller_token(store),
        "store": StoreSchema.from_orm(store),
        "role": "owner",
    }


async def add_member(db: AsyncSession, store_id: int, tg_user: dict, role: str) -> StoreMemberModel:
    tg_id = str(tg_user["id"])
    name = " ".join(x for x in (tg_user.get("first_name"), tg_user.get("last_name")) if x) or tg_user.get("username") or "—"
    member = (await db.execute(
        select(StoreMemberModel).where(StoreMemberModel.store_id == store_id, StoreMemberModel.tg_id == tg_id)
    )).scalars().first()
    if member:
        member.name = name[:100]
        if role == "owner":
            member.role = "owner"
    else:
        member = StoreMemberModel(store_id=store_id, tg_id=tg_id, name=name[:100], role=role)
        db.add(member)
    await db.flush()
    return member


@router.post("/register-store")
async def register_store(
    data: StoreRegisterSchema,
    x_telegram_init_data: Optional[str] = Header(None),
    db: AsyncSession = Depends(get_db)
):
    """Self-registration for magazinchi, mevachi, polizchi, go'shtchi; the bozorkom approves it."""
    if len(normalize_phone(data.owner_phone)) < 9:
        raise HTTPException(status_code=400, detail="Telefon raqamini to'liq kiriting / Введите номер телефона полностью")
    if await phone_taken(db, data.owner_phone):
        raise HTTPException(status_code=409, detail="Bu telefon raqami bilan rasta allaqachon bor / Раста с этим телефоном уже есть")
    if not (await db.execute(select(CategoryModel).where(CategoryModel.slug == data.category_slug))).scalars().first():
        raise HTTPException(status_code=400, detail="Bo'lim topilmadi / Раздел не найден")

    base_slug = re.sub(r'[^a-zA-Z0-9]+', '-', data.name_uz.lower()).strip('-') or "store"
    slug = f"{base_slug}-{uuid.uuid4().hex[:6]}"

    default_avatar, default_banner = default_store_images(data.category_slug)
    new_store = StoreModel(
        slug=slug,
        name_uz=data.name_uz.strip(),
        name_ru=(data.name_ru or data.name_uz).strip(),
        name_en=data.name_uz.strip(),
        stall_number=data.stall_number.strip(),
        owner_name=data.owner_name.strip(),
        owner_phone=data.owner_phone.strip(),
        seller_pin=data.pin,
        category_slug=data.category_slug,
        avatar_url=default_avatar,
        banner_url=default_banner,
        description_uz=data.description_uz or "Yangi saralangan mahsulotlar.",
        description_ru=data.description_ru or "Свежие отборные продукты напрямую с прилавка.",
        description_en="Fresh market produce directly from the stall.",
        is_open=True,
        status="pending",
        rating=5.0,
        total_orders=0
    )
    tg_user = telegram_user(x_telegram_init_data)
    if tg_user:
        new_store.telegram_chat_id = str(tg_user["id"])
    db.add(new_store)
    await db.commit()
    await db.refresh(new_store)
    notify_admin_application(f"🏪 {new_store.name_uz} · {new_store.stall_number} · {new_store.owner_name} ({new_store.owner_phone})")

    return {
        "success": True,
        "message": "Arizangiz bozorkomga yuborildi / Заявка отправлена в администрацию базара",
        "store": StoreSchema.from_orm(new_store)
    }


@router.patch("/stores/me")
async def update_store_profile(data: StoreUpdateSchema, store: StoreModel = Depends(current_owner_store), db: AsyncSession = Depends(get_db)):
    if data.owner_phone is not None:
        if len(normalize_phone(data.owner_phone)) < 9:
            raise HTTPException(status_code=400, detail="Telefon raqamini to'liq kiriting / Введите номер телефона полностью")
        if await phone_taken(db, data.owner_phone, except_store_id=store.id):
            raise HTTPException(status_code=409, detail="Bu telefon raqami band / Этот телефон уже занят")
    if data.category_slug is not None:
        if not (await db.execute(select(CategoryModel).where(CategoryModel.slug == data.category_slug))).scalars().first():
            raise HTTPException(status_code=400, detail="Bo'lim topilmadi / Раздел не найден")
        store.category_slug = data.category_slug

    for field in ["name_uz", "name_ru", "owner_name", "owner_phone", "stall_number", "description_uz", "description_ru"]:
        value = getattr(data, field)
        if value is not None:
            setattr(store, field, value.strip())
    if data.payment_card is not None:
        store.payment_card = clean_card(data.payment_card)
    # The stall's photos: only our own uploads or presets; empty text puts the section's default back (Shuhrat's PR)
    default_avatar, default_banner = default_store_images(store.category_slug)
    if data.avatar_url is not None:
        store.avatar_url = media_url(data.avatar_url) or default_avatar
    if data.banner_url is not None:
        store.banner_url = media_url(data.banner_url) or default_banner
    if data.video_url is not None:
        store.video_url = media_url(data.video_url)
    pin_changed = data.pin is not None and data.pin != store.seller_pin
    if data.pin is not None:
        store.seller_pin = data.pin

    await db.commit()
    await db.refresh(store)

    return {
        "success": True,
        "message": "Ma'lumotlar muvaffaqiyatli saqlandi! / Данные успешно обновлены!",
        "store": StoreSchema.from_orm(store),
        "payment_card": store.payment_card,
        # A new PIN signs out old sessions, so hand the seller a fresh one
        "token": make_seller_token(store) if pin_changed else None
    }


@router.post("/stores/me/products")
async def create_store_product(data: ProductCreateSchema, store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    if not (await db.execute(select(CategoryModel).where(CategoryModel.slug == data.category_slug))).scalars().first():
        raise HTTPException(status_code=400, detail="Bo'lim topilmadi / Раздел не найден")

    default_image = "/img/p/b2fb288e8c9b.jpg"

    new_product = ProductModel(
        store_id=store.id,
        category_slug=data.category_slug,
        name_uz=data.name_uz.strip(),
        name_ru=(data.name_ru or data.name_uz).strip(),
        name_en=data.name_uz.strip(),
        description_uz=data.description_uz or "Yangi saralangan mahsulot.",
        description_ru=data.description_ru or "Свежий отборный продукт напрямую с прилавка.",
        description_en="Fresh market produce directly from the stall.",
        price=data.price,
        unit=data.unit,
        min_weight=data.min_weight,
        step_weight=data.step_weight,
        image_url=media_url(data.image_url) or default_image,
        video_url=media_url(data.video_url),
        is_available=True,
        is_featured=True,
        badge=data.badge or "fresh",
        stock_quantity=data.stock_count if data.stock_count is not None else data.stock_quantity,
        track_stock=data.stock_count is not None,
    )
    db.add(new_product)
    await db.commit()
    await db.refresh(new_product)

    return {
        "success": True,
        "message": "Mahsulot muvaffaqiyatli qo'shildi! / Товар успешно добавлен!",
        "product": ProductSchema.from_orm(new_product)
    }


# What phones send. HEIC (iPhone) cannot be shown by most browsers: the cabinet turns photos into JPEG before upload,
# and a HEIC that still arrives gets a clear message instead of a broken picture on the card.
IMAGE_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}
VIDEO_TYPES = {"video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm", "video/3gpp": ".3gp"}


@router.post("/upload-media")
async def upload_seller_media(file: UploadFile = File(...), store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Fayl bo'sh, qaytadan tanlang / Файл пустой, выберите ещё раз")
    if len(data) > MAX_MEDIA_BYTES:
        raise HTTPException(status_code=413, detail=MEDIA_TOO_BIG)

    content_type = (file.content_type or mimetypes.guess_type(file.filename or "")[0] or "").lower()
    name = (file.filename or "").lower()
    if content_type in ("image/heic", "image/heif") or name.endswith((".heic", ".heif")):
        raise HTTPException(status_code=415, detail="iPhone HEIC formatini brauzer ko'rsatmaydi: rasmni JPG qilib yuboring "
                                                    "(yoki skrinshot oling) / Формат HEIC браузер не показывает: пришлите фото в JPG")
    ext = IMAGE_TYPES.get(content_type) or VIDEO_TYPES.get(content_type)
    if not ext:
        raise HTTPException(status_code=415, detail="Faqat rasm (JPG, PNG, WEBP) yoki video (MP4, MOV) / "
                                                    "Только фото (JPG, PNG, WEBP) или видео (MP4, MOV)")

    unique_name = f"{uuid.uuid4().hex}{ext}"
    url = await save_media(db, unique_name, content_type, data)
    return {"success": True, "url": url, "filename": unique_name}


@router.get("/my-store")
async def get_my_store_dashboard(store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    prod_res = await db.execute(select(ProductModel).where(ProductModel.store_id == store.id, ProductModel.is_archived.is_(False))
                                .order_by(ProductModel.id))
    products = prod_res.scalars().all()

    items_res = await db.execute(
        select(OrderItemModel).where(OrderItemModel.store_id == store.id).order_by(OrderItemModel.id.desc()).limit(30)
    )
    recent_items = items_res.scalars().all()

    return {
        "store": StoreSchema.from_orm(store),
        "products": [ProductSchema.from_orm(p) for p in products],
        "recent_items_count": len(recent_items),
        # Not in the public store data: only this stall's own customers see it, in their order
        "payment_card": store.payment_card,
    }


@router.patch("/products/{product_id}")
async def edit_product(product_id: int, data: ProductUpdateSchema, store: StoreModel = Depends(current_store),
                       db: AsyncSession = Depends(get_db)):
    """The seller changes a product: name, section, unit, price, photo or video (Shuhrat, 2026-12-04)."""
    prod = await own_product(product_id, store, db)
    if data.category_slug is not None and not (await db.execute(
            select(CategoryModel).where(CategoryModel.slug == data.category_slug))).scalars().first():
        raise HTTPException(status_code=400, detail="Bo'lim topilmadi / Раздел не найден")
    if data.name_uz is not None:
        prod.name_uz = prod.name_ru = prod.name_en = data.name_uz.strip()
    if data.name_ru is not None and data.name_ru.strip():
        prod.name_ru = data.name_ru.strip()
    if data.category_slug is not None:
        prod.category_slug = data.category_slug
    if data.price is not None and data.price != prod.price:
        prod.old_price = None  # a hand-typed new price is not a discount (a raise would show as one)
        prod.price = data.price
    if data.old_price is not None:  # a discount only when the seller sets one, and only above the price
        prod.old_price = data.old_price if data.old_price > prod.price else None
    if data.unit is not None:
        prod.unit = data.unit.strip()
    if data.min_weight is not None:
        prod.min_weight = data.min_weight
    if data.step_weight is not None:
        prod.step_weight = data.step_weight
    if data.image_url is not None:
        prod.image_url = media_url(data.image_url) or "/img/p/b2fb288e8c9b.jpg"
    if data.video_url is not None:
        prod.video_url = media_url(data.video_url)  # empty text removes the video
    if data.description_uz is not None:
        prod.description_uz = data.description_uz.strip() or None
    if data.description_ru is not None:
        prod.description_ru = data.description_ru.strip() or None
    if data.badge is not None:
        prod.badge = data.badge.strip() or None
    if data.stock_count is not None:
        prod.stock_quantity = data.stock_count
        prod.track_stock = True
    await db.commit()
    await db.refresh(prod)
    return {"success": True, "product": ProductSchema.from_orm(prod)}


@router.delete("/products/{product_id}")
async def remove_product(product_id: int, store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    """Off the shop and the cabinet. Kept in the database: past orders, nasiya and stock history point at it."""
    prod = await own_product(product_id, store, db)
    prod.is_archived = True
    prod.is_available = False
    prod.is_featured = False
    await db.commit()
    return {"success": True}


@router.patch("/products/{product_id}/price")
async def update_product_price(
    product_id: int,
    data: UpdatePriceSchema,
    store: StoreModel = Depends(current_store),
    db: AsyncSession = Depends(get_db)
):
    prod = await own_product(product_id, store, db)

    if data.old_price is not None:
        prod.old_price = data.old_price
    elif data.price != prod.price:
        prod.old_price = prod.price

    prod.price = data.price
    await db.commit()
    await db.refresh(prod)

    return {
        "success": True,
        "message": f"Narx o'zgartirildi: {prod.price:,.0f} UZS",
        "product": ProductSchema.from_orm(prod)
    }


class StockLine(BaseModel):
    product_id: int
    is_available: bool
    quantity: Optional[float] = Field(None, ge=0, le=100000)  # None: this product is not counted
    low_stock_alert: Optional[float] = Field(None, ge=0, le=100000)


@router.post("/stock")
async def update_stock(lines: List[StockLine] = Body(..., embed=True), store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    """The morning list (or any time): what is at the stall today and roughly how much."""
    own = {p.id: p for p in (await db.execute(select(ProductModel).where(
        ProductModel.store_id == store.id, ProductModel.is_archived.is_(False)))).scalars().all()}
    for line in lines:
        prod = own.get(line.product_id)
        if not prod:
            raise HTTPException(status_code=404, detail="Mahsulot topilmadi / Товар не найден")
        stock.set_stock(db, prod, line.is_available, line.quantity)
        prod.low_stock_alert = line.low_stock_alert
    await db.commit()
    return [ProductSchema.from_orm(p) for p in own.values()]


@router.patch("/products/{product_id}/availability")
async def toggle_product_availability(
    product_id: int,
    data: ToggleAvailabilitySchema,
    store: StoreModel = Depends(current_store),
    db: AsyncSession = Depends(get_db)
):
    prod = await own_product(product_id, store, db)
    prod.is_available = data.is_available
    await db.commit()
    await db.refresh(prod)

    return {
        "success": True,
        "is_available": prod.is_available,
        "message": "Holat yangilandi / Статус обновлен"
    }


@router.patch("/stores/me/toggle-status")
async def toggle_store_open_status(store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    store.is_open = not store.is_open
    await db.commit()
    await db.refresh(store)

    return {
        "success": True,
        "is_open": store.is_open,
        "message": "Do'kon holati yangilandi"
    }


@router.get("/orders")
async def get_store_orders(store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    items_res = await db.execute(
        select(OrderItemModel.order_id).where(OrderItemModel.store_id == store.id)
    )
    order_ids = list({row[0] for row in items_res.all()})
    if not order_ids:
        return []

    orders_res = await db.execute(
        select(OrderModel).where(OrderModel.id.in_(order_ids)).order_by(OrderModel.id.desc()).limit(100)
        .options(selectinload(OrderModel.items).selectinload(OrderItemModel.product), selectinload(OrderModel.bonuses))
    )

    response = []
    for o in orders_res.scalars().all():
        o_dict = OrderSchema.from_orm(o)
        # A seller sees only their own part of a multi-stall order
        o_dict.items = [OrderItemSchema.from_orm(item) for item in o.items if item.store_id == store.id]
        o_dict.bonuses = [OrderBonusSchema.from_orm(b) for b in o.bonuses if b.store_id == store.id]
        o_dict.taxi_lat = o_dict.taxi_lng = o_dict.taxi_loc_at = None  # where the taxi is: the customer's business
        response.append(o_dict)
    return response


async def own_order_items(order_id: int, store: StoreModel, db: AsyncSession):
    order = (await db.execute(
        select(OrderModel).where(OrderModel.id == order_id).options(selectinload(OrderModel.items))
    )).scalars().first()
    mine = [i for i in order.items if i.store_id == store.id] if order else []
    if not mine:
        raise HTTPException(status_code=404, detail="Buyurtma topilmadi / Заказ не найден")
    if order.status in ("cancelled", "delivered", "returned"):
        raise HTTPException(status_code=409, detail="Buyurtma yopilgan / Заказ закрыт")
    return order, mine


def not_after_no_show(order: OrderModel):
    if order.status == "no_show":
        raise HTTPException(status_code=409, detail="Xaridor kelmagan, mahsulot qaytariladi / Покупатель не пришёл, товар возвращается")


@router.post("/orders/{order_id}/ready")
async def mark_ready(order_id: int, store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    """Seller packed their part of the order."""
    order, mine = await own_order_items(order_id, store, db)
    not_after_no_show(order)
    for item in mine:
        item.seller_ready = True
    log_event(order, "seller_ready", store_id=store.id)
    # Self pickup: once every stall is packed the customer can come
    if order.fulfillment == "self" and all(i.seller_ready for i in order.items) and order.status in ("pending", "accepted"):
        order.status = "ready"
        no_show.start_waiting(order)
    await db.commit()
    notify_status(order.id)
    return {"success": True, "status": order.status}


@router.post("/orders/{order_id}/handed")
async def mark_handed(order_id: int, store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    """Seller gave their part to the aravachi (or to the customer for self pickup)."""
    order, mine = await own_order_items(order_id, store, db)
    not_after_no_show(order)
    if order.fulfillment != "self" and not order.porter_phone:
        raise HTTPException(status_code=409, detail="Hali aravachi olmagan / Аравачи ещё не взял заказ")
    for item in mine:
        item.seller_ready = True
        item.seller_handed = True
    log_event(order, "seller_handed", store_id=store.id)
    if order.fulfillment == "self" and all(i.seller_handed for i in order.items):
        order.status = "delivered"
    await db.flush()
    await stock.settle(db, order.id)
    await db.commit()
    notify_status(order.id)
    return {"success": True, "status": order.status}


@router.post("/orders/{order_id}/returned")
async def mark_returned(order_id: int, store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    """«Qaytib oldim»: after a no-show the stall has its goods back, and they are on sale again."""
    order, mine = await own_order_items(order_id, store, db)
    await no_show.mark_returned(db, order, store.id)
    await db.commit()
    notify_status(order.id)
    return {"success": True, "status": order.status}


@router.get("/promos")
async def list_promos(store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(PromoModel).where(PromoModel.store_id == store.id).order_by(PromoModel.min_amount))
    return [promo_dict(p) for p in res.scalars().all()]


def promo_dict(p: PromoModel) -> dict:
    return {"id": p.id, "kind": p.kind, "min_amount": p.min_amount, "percent": p.percent, "amount": p.amount,
            "gift_text": p.gift_text, "gift_product_id": p.gift_product_id, "gift_qty": p.gift_qty, "is_active": p.is_active}


@router.post("/promos")
async def create_promo(data: PromoCreateSchema, store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    if data.kind == "discount" and not data.percent:
        raise HTTPException(status_code=400, detail="Chegirma foizini kiriting / Укажите процент скидки")
    if data.kind == "delivery" and not data.amount:
        raise HTTPException(status_code=400, detail="Bonus summasini kiriting / Укажите сумму бонуса")
    gift_text = (data.gift_text or "").strip()
    if data.kind == "gift":
        if data.gift_product_id:
            gift_prod = await db.get(ProductModel, data.gift_product_id)
            if not gift_prod or gift_prod.store_id != store.id:
                raise HTTPException(status_code=404, detail="Mahsulot topilmadi / Товар не найден")
            gift_text = gift_prod.name_uz
        elif len(gift_text) < 2:
            raise HTTPException(status_code=400, detail="Sovg'a mahsulotini tanlang / Выберите товар-подарок")
    count = len((await db.execute(select(PromoModel.id).where(PromoModel.store_id == store.id))).all())
    if count >= 10:
        raise HTTPException(status_code=409, detail="Ko'pi bilan 10 ta aksiya / Не больше 10 акций")
    promo = PromoModel(
        store_id=store.id, kind=data.kind, min_amount=data.min_amount,
        percent=data.percent if data.kind == "discount" else None,
        amount=data.amount if data.kind == "delivery" else None,
        gift_text=gift_text if data.kind == "gift" else None,
        gift_product_id=data.gift_product_id if data.kind == "gift" else None,
        gift_qty=(data.gift_qty or 1) if data.kind == "gift" and data.gift_product_id else None,
    )
    db.add(promo)
    await db.commit()
    return promo_dict(promo)


@router.delete("/promos/{promo_id}")
async def delete_promo(promo_id: int, store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    promo = await db.get(PromoModel, promo_id)
    if not promo or promo.store_id != store.id:
        raise HTTPException(status_code=404, detail="Aksiya topilmadi / Акция не найдена")
    await db.delete(promo)
    await db.commit()
    return {"success": True}


async def seller_item(item_id: int, store: StoreModel, db: AsyncSession):
    item = await db.get(OrderItemModel, item_id)
    if not item or item.store_id != store.id:
        raise HTTPException(status_code=404, detail="Mahsulot topilmadi / Товар не найден")
    order = (await db.execute(
        select(OrderModel).where(OrderModel.id == item.order_id).options(selectinload(OrderModel.items))
    )).scalars().first()
    return order, next(i for i in order.items if i.id == item_id)


@router.patch("/items/{item_id}/weight")
async def seller_weight(item_id: int, actual_quantity: float = Body(..., embed=True), store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    """The seller weighed it: the price follows the scale."""
    order, item = await seller_item(item_id, store, db)
    set_weight(order, item, actual_quantity)
    await db.commit()
    notify_adjustment(order.id, item.id, "weight")
    return {"success": True, "total_price": item.total_price, "weight_status": item.weight_status}


@router.post("/items/{item_id}/missing")
async def seller_missing(item_id: int, missing: bool = Body(True, embed=True), store: StoreModel = Depends(current_store), db: AsyncSession = Depends(get_db)):
    """"Mahsulot tugadi": drop this line only, and hide the product until the seller has it again."""
    order, item = await seller_item(item_id, store, db)
    set_missing(order, item, missing)
    if missing:
        prod = await db.get(ProductModel, item.product_id)
        if prod:
            await stock.sold_out(db, prod)
    await db.flush()
    await stock.settle(db, order.id)
    await db.commit()
    notify_adjustment(order.id, item.id, "missing" if missing else "back")
    if order.status == "cancelled":
        notify_status(order.id)
    return {"success": True, "order_status": order.status}



@router.post("/tg-login")
async def seller_tg_login(x_telegram_init_data: Optional[str] = Header(None), db: AsyncSession = Depends(get_db)):
    """Inside Telegram a stall's owner or helper opens the cabinet without a PIN."""
    tg_user = telegram_user(x_telegram_init_data)
    if not tg_user:
        raise HTTPException(status_code=401, detail="Telegram orqali oching / Откройте через Telegram")
    members = (await db.execute(
        select(StoreMemberModel).where(StoreMemberModel.tg_id == str(tg_user["id"])).order_by(StoreMemberModel.id.desc())
    )).scalars().all()
    for member in members:
        store = await db.get(StoreModel, member.store_id)
        if store and store.status == "approved":
            return {"success": True, "token": make_member_token(member, store), "store": StoreSchema.from_orm(store), "role": member.role}
    raise HTTPException(status_code=404, detail="Siz hech qaysi rastaga ulanmagansiz / Вы не привязаны к расте")


@router.get("/stall-qr")
async def stall_qr_link(store: StoreModel = Depends(current_owner_store)):
    """The stall's permanent QR: printed once and stuck on the stall. Customers get the stall's shop, its people the cabinet."""
    from app.bot.bot import get_bot_username
    username = await get_bot_username()
    if not username:
        raise HTTPException(status_code=503, detail="Bot hozir ishlamayapti / Бот сейчас недоступен")
    return {"link": f"https://t.me/{username}?start=stall_{store.id}"}


@router.post("/stall-qr/send")
async def send_stall_qr(image: str = Body(..., embed=True, max_length=2_000_000), store: StoreModel = Depends(current_owner_store),
                        db: AsyncSession = Depends(get_db)):
    """The printable QR poster goes to the owner's Telegram chat: easy to print or forward to a print shop."""
    import base64
    from aiogram.types import BufferedInputFile
    from app.bot.bot import get_bot, _stall_owners
    data = base64.b64decode(image.split(",", 1)[-1] or "", validate=False)
    if not data.startswith(b"\x89PNG") or len(data) > 1_500_000:
        raise HTTPException(status_code=400, detail="Rasm noto'g'ri / Неверная картинка")
    bot = get_bot()
    owners = await _stall_owners(db, store)
    if not bot or not owners:
        raise HTTPException(status_code=503, detail="Kabinetni Telegram ichida oching / Откройте кабинет в Telegram")
    for chat in owners:
        try:
            await bot.send_document(int(chat), BufferedInputFile(data, filename=f"QR-{store.stall_number}.png"),
                                    caption="📌 Rasta QR kodi — chop etib rastaga yopishtiring · QR расты — распечатайте и наклейте")
        except Exception:
            pass
    return {"success": True}


@router.post("/invite")
async def create_invite(store: StoreModel = Depends(current_owner_store), db: AsyncSession = Depends(get_db)):
    """QR code for a helper: a one-time t.me link that lives 15 minutes."""
    import secrets
    from datetime import datetime, timedelta
    from app.bot.bot import get_bot_username
    username = await get_bot_username()
    if not username:
        raise HTTPException(status_code=503, detail="Bot hozir ishlamayapti / Бот сейчас недоступен")
    invite = StoreInviteModel(token=secrets.token_urlsafe(12), store_id=store.id, expires_at=datetime.utcnow() + timedelta(minutes=15))
    db.add(invite)
    await db.commit()
    return {"link": f"https://t.me/{username}?start=join_{invite.token}", "expires_at": invite.expires_at.isoformat()}


@router.get("/members")
async def list_members(x_seller_token: Optional[str] = Header(None), db: AsyncSession = Depends(get_db)):
    store, me = await seller_identity(x_seller_token, db)
    members = (await db.execute(
        select(StoreMemberModel).where(StoreMemberModel.store_id == store.id).order_by(StoreMemberModel.id)
    )).scalars().all()
    return {
        "my_role": me.role if me else "owner",
        "members": [{"id": m.id, "name": m.name, "role": m.role, "is_me": bool(me and me.id == m.id)} for m in members],
    }


@router.delete("/members/{member_id}")
async def remove_member(member_id: int, store: StoreModel = Depends(current_owner_store), db: AsyncSession = Depends(get_db)):
    """The helper is signed out at once: their session is tied to this record."""
    member = await db.get(StoreMemberModel, member_id)
    if not member or member.store_id != store.id:
        raise HTTPException(status_code=404, detail="Topilmadi / Не найдено")
    if member.role == "owner":
        raise HTTPException(status_code=409, detail="Egani o'chirib bo'lmaydi / Владельца удалить нельзя")
    await forget_helper_phone(db, store.id, member.tg_id)
    await db.delete(member)
    await db.commit()
    return {"success": True}



# 📱 Helpers added by phone in the cabinet (Shuhrat, 2026-11-28): the owner writes a helper's name and Telegram
# number, no QR needed; the helper scans the stall's sheet (or the stall QR) once, shares the number and is in.
class HelperPhoneSchema(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    phone: str = Field(..., max_length=50)


async def _customer_phones(db: AsyncSession, tg_ids) -> dict:
    from app.models.schemas import CustomerModel
    if not tg_ids:
        return {}
    rows = (await db.execute(select(CustomerModel.tg_id, CustomerModel.phone).where(CustomerModel.tg_id.in_(list(tg_ids))))).all()
    return {tg: normalize_phone(ph or "") for tg, ph in rows}


@router.get("/helper-phones")
async def list_helper_phones(store: StoreModel = Depends(current_owner_store), db: AsyncSession = Depends(get_db)):
    from app.models.schemas import StoreHelperPhoneModel
    rows = (await db.execute(select(StoreHelperPhoneModel).where(StoreHelperPhoneModel.store_id == store.id)
                             .order_by(StoreHelperPhoneModel.id))).scalars().all()
    members = (await db.execute(select(StoreMemberModel.tg_id).where(StoreMemberModel.store_id == store.id))).scalars().all()
    joined = set((await _customer_phones(db, members)).values())
    return {"phones": [{"id": r.id, "name": r.name or "", "phone": f"+998 {r.phone[:2]} {r.phone[2:5]}-{r.phone[5:7]}-{r.phone[7:]}",
                        "joined": r.phone in joined} for r in rows]}


@router.post("/helper-phones")
async def add_helper_phone(data: HelperPhoneSchema, store: StoreModel = Depends(current_owner_store), db: AsyncSession = Depends(get_db)):
    from datetime import datetime
    from app.models.schemas import StoreHelperPhoneModel
    phone = normalize_phone(data.phone)
    if len(phone) < 9:
        raise HTTPException(status_code=400, detail="Telefon raqamini to'liq kiriting / Введите номер телефона полностью")
    if phone == normalize_phone(store.owner_phone):
        raise HTTPException(status_code=400, detail="Bu sizning raqamingiz / Это ваш собственный номер")
    rows = (await db.execute(select(StoreHelperPhoneModel).where(StoreHelperPhoneModel.store_id == store.id))).scalars().all()
    if any(r.phone == phone for r in rows):
        raise HTTPException(status_code=409, detail="Bu raqam allaqachon ro'yxatda / Этот номер уже в списке")
    if len(rows) >= 10:
        raise HTTPException(status_code=409, detail="Ko'pi bilan 10 ta yordamchi / Не больше 10 помощников")
    db.add(StoreHelperPhoneModel(store_id=store.id, phone=phone, name=data.name.strip(), created_at=datetime.utcnow()))
    await db.commit()
    return {"success": True}


@router.delete("/helper-phones/{phone_id}")
async def delete_helper_phone(phone_id: int, store: StoreModel = Depends(current_owner_store), db: AsyncSession = Depends(get_db)):
    from app.models.schemas import StoreHelperPhoneModel
    row = await db.get(StoreHelperPhoneModel, phone_id)
    if not row or row.store_id != store.id:
        raise HTTPException(status_code=404, detail="Topilmadi / Не найдено")
    await db.delete(row)
    await db.commit()
    return {"success": True}


async def forget_helper_phone(db: AsyncSession, store_id: int, tg_id: str):
    """A helper who was removed must not walk back in by the phone the owner once wrote."""
    from sqlalchemy import delete
    from app.models.schemas import StoreHelperPhoneModel
    phone = (await _customer_phones(db, [str(tg_id)])).get(str(tg_id))
    if phone:
        await db.execute(delete(StoreHelperPhoneModel).where(StoreHelperPhoneModel.store_id == store_id,
                                                             StoreHelperPhoneModel.phone == phone))
