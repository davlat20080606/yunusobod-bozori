"""Bazaar settings that the administration can change: delivery radius, patta amount, help phone."""
import math
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.schemas import SettingModel

# Yunusobod Dehqon Bozori, Tashkent
BAZAAR_LAT = 41.36467
BAZAAR_LNG = 69.29089

DEFAULTS = {
    "delivery_radius_km": "3",
    "patta_amount": "20000",
    # The bozorkom: the bazaar's income (patta) is not kept in the bot. "1" brings the patta section back
    "patta_enabled": "0",
    "admin_tg_id": "",
    "support_phone": "",
    # Customer pays the aravachi for carrying, and the taxi for the ride home
    "porter_fee": "5000",
    "taxi_fee": "10000",
    # Fake-order protection: a customer who has not received an order yet gets one open order and a cap
    "max_open_orders": "3",
    "new_customer_max_open": "1",
    "new_customer_max_total": "500000",
    "orders_per_10_min": "10",
    # Hour (Tashkent) when stalls are asked "what do you have today?"; the day it was last sent
    "morning_stock_hour": "7",
    # Seller control (Express): remind the stall, then tell the bozorkom and the customer, minutes after the order
    "seller_remind_min": "15",
    "seller_alert_min": "25",
    "morning_stock_sent": "",
    # «Xaridor kelmadi», minutes from when the customer is being waited for:
    # a reminder to the customer, then the worker may mark a no-show; self pickup waits longer
    "no_show_remind_min": "10",
    "no_show_after_min": "15",
    "self_no_show_min": "120",
    # Goods not back at the stalls this long after a no-show: tell the Bozorkom (meat in the heat)
    "return_alert_min": "60",
    # This many no-shows in 90 days and the customer can no longer order (until online prepayment exists)
    "no_show_strikes": "2",
    # Taxi control: minutes past the promised time at the gate before the order goes to another taxi;
    # how long a trip may take before the Bozorkom and the customer are warned;
    # after this many reassignments of one order the Bozorkom is told
    "taxi_gate_grace_min": "5",
    "taxi_trip_max_min": "60",
    "taxi_reassign_alert": "2",
    # Pilot: only «O'zim olaman» (cash goes to each seller; delivery waits for online payment and workers)
    "self_pickup_only": "1",
    # Evening summary for the Bozorkom (hour, Tashkent) and the day it was last sent
    "daily_report_hour": "21",
    "daily_report_sent": "",
    # Nightly encrypted database copy to R2 (hour, Tashkent), the day of the last one and how it went
    "backup_hour": "3",
    "backup_sent": "",
    "backup_last": "",
    # 📒 Nasiya daftari: hour (Tashkent) of the stalls' morning list and the buyers' reminders; the day it was last sent
    "debt_morning_hour": "9",
    "debt_morning_sent": "",
}

# Where an aravachi hands the order to the customer or the taxi
HANDOFF_POINTS = [
    {"id": "main_gate", "name_uz": "Asosiy darvoza", "name_ru": "Главные ворота", "name_en": "Main gate"},
    {"id": "parking", "name_uz": "Avtoturargoh", "name_ru": "Парковка", "name_en": "Parking"},
    {"id": "back_gate", "name_uz": "Orqa darvoza", "name_ru": "Задние ворота", "name_en": "Back gate"},
]
HANDOFF_POINT_IDS = {p["id"] for p in HANDOFF_POINTS}


# In-memory settings cache to avoid repeated DB round-trips on hot paths like /api/config.
# Updated automatically on set_setting().
_SETTINGS_CACHE: dict[str, str] = {}


def clear_settings_cache() -> None:
    _SETTINGS_CACHE.clear()


async def get_setting(db: AsyncSession, key: str) -> str:
    if key in _SETTINGS_CACHE:
        return _SETTINGS_CACHE[key]
    row = await db.get(SettingModel, key)
    val = row.value if row else DEFAULTS[key]
    _SETTINGS_CACHE[key] = val
    return val


async def get_settings(db: AsyncSession, keys: list[str]) -> dict[str, str]:
    """Fetch multiple settings from cache, loading any misses in a single IN query."""
    missing = [k for k in keys if k not in _SETTINGS_CACHE]
    if missing:
        rows = (await db.execute(select(SettingModel).where(SettingModel.key.in_(missing)))).scalars().all()
        found = {r.key: r.value for r in rows}
        for k in missing:
            _SETTINGS_CACHE[k] = found.get(k, DEFAULTS[k])
    return {k: _SETTINGS_CACHE[k] for k in keys}


async def set_setting(db: AsyncSession, key: str, value: str):
    row = await db.get(SettingModel, key)
    if row:
        row.value = value
    else:
        db.add(SettingModel(key=key, value=value))
    await db.commit()
    _SETTINGS_CACHE[key] = value


def distance_km(lat: float, lng: float) -> float:
    """Straight-line distance from the bazaar (haversine)."""
    r = 6371.0
    p1, p2 = math.radians(BAZAAR_LAT), math.radians(lat)
    dp, dl = math.radians(lat - BAZAAR_LAT), math.radians(lng - BAZAAR_LNG)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))
