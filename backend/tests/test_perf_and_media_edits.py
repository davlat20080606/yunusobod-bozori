"""Focused tests for config caching, multi-category store query, and stall/product media edit schemas."""
import asyncio
import sys
from pathlib import Path

from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import Base
from app.models.schemas import (
    CategoryModel, StoreModel, ProductModel,
    StoreUpdateSchema, ProductUpdateSchema,
)
from app.services.config_store import get_setting, get_settings, set_setting, clear_settings_cache
from app.services.local_images import default_store_images
from app.api.stores import get_stores


async def _make_session():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", future=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    return engine, factory


def test_config_store_cache_and_invalidation():
    async def run():
        engine, factory = await _make_session()
        clear_settings_cache()
        async with factory() as db:
            vals = await get_settings(db, ["delivery_radius_km", "porter_fee"])
            assert vals["delivery_radius_km"] == "3"
            assert vals["porter_fee"] == "5000"

            await set_setting(db, "porter_fee", "18000")
            assert await get_setting(db, "porter_fee") == "18000"
            vals2 = await get_settings(db, ["delivery_radius_km", "porter_fee"])
            assert vals2["porter_fee"] == "18000"
        await engine.dispose()

    asyncio.run(run())


def test_default_store_images_match_category():
    meat_av, meat_bn = default_store_images("meat")
    veg_av, veg_bn = default_store_images("vegetables")
    shop_av, shop_bn = default_store_images("shop")
    assert meat_bn != veg_bn
    assert meat_bn != shop_bn
    assert veg_av != meat_av


def test_stores_groupby_counts_and_multicategory_discovery():
    async def run():
        engine, factory = await _make_session()
        async with factory() as db:
            db.add_all([
                CategoryModel(slug="shop", name_uz="Magazin", name_ru="Магазин", name_en="Shop", icon="🏪"),
                CategoryModel(slug="fruits", name_uz="Meva", name_ru="Фрукты", name_en="Fruits", icon="🍇"),
            ])
            s1 = StoreModel(
                slug="shop-1", name_uz="Oziq-ovqat 1", name_ru="Продукты 1", name_en="Shop 1",
                stall_number="25", owner_name="Ali", owner_phone="+998901112233",
                seller_pin="1234", category_slug="shop", status="approved", is_open=True,
            )
            s2 = StoreModel(
                slug="shop-2", name_uz="Meva 2", name_ru="Фрукты 2", name_en="Fruits 2",
                stall_number="26", owner_name="Vali", owner_phone="+998901112244",
                seller_pin="1234", category_slug="fruits", status="approved", is_open=True,
            )
            db.add_all([s1, s2])
            await db.flush()
            db.add_all([
                # s1 is a "shop" store that also sells an available fruit item
                ProductModel(store_id=s1.id, category_slug="fruits", name_uz="Olma", name_ru="Яблоко", name_en="Apple", price=12000, unit="kg", is_available=True),
                ProductModel(store_id=s1.id, category_slug="shop", name_uz="Shakar", name_ru="Сахар", name_en="Sugar", price=14000, unit="kg", is_available=True),
                ProductModel(store_id=s1.id, category_slug="shop", name_uz="Tuz", name_ru="Соль", name_en="Salt", price=3000, unit="kg", is_available=False),
                ProductModel(store_id=s2.id, category_slug="fruits", name_uz="Uzum", name_ru="Виноград", name_en="Grape", price=18000, unit="kg", is_available=True),
            ])
            await db.commit()

            all_stores = await get_stores(category=None, db=db)
            counts = {s.slug: s.products_count for s in all_stores}
            assert counts == {"shop-1": 2, "shop-2": 1}

            fruit_stores = await get_stores(category="fruits", db=db)
            assert {s.slug for s in fruit_stores} == {"shop-1", "shop-2"}
        await engine.dispose()

    asyncio.run(run())


def test_store_and_product_media_update_schemas():
    s = StoreUpdateSchema(banner_url="/img/u/new.jpg", avatar_url="", category_slug="shop")
    assert s.banner_url == "/img/u/new.jpg"
    assert s.avatar_url == ""

    p = ProductUpdateSchema(name_uz="Yangi olma", price=15000, image_url="", video_url="")
    assert p.name_uz == "Yangi olma"
    assert p.image_url == ""
    assert p.video_url == ""
