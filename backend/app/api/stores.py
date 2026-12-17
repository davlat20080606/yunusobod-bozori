from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlalchemy import select, func, or_, exists
from typing import List, Optional
from app.database import get_db
from app.api.reviews import store_ratings, apply_rating
from app.models.schemas import StoreModel, ProductModel, StoreSchema, StoreWithProductsSchema, CategoryModel, CategorySchema, PromoModel

router = APIRouter(prefix="/api/stores", tags=["stores"])

@router.get("", response_model=List[StoreSchema])
async def get_stores(category: Optional[str] = None, db: AsyncSession = Depends(get_db)):
    query = select(StoreModel).where(StoreModel.status == "approved")
    if category:
        # Multi-category discovery: include stores whose primary category matches
        # OR that have at least one available product in the requested category.
        has_cat_product = exists(
            select(ProductModel.id).where(
                ProductModel.store_id == StoreModel.id,
                ProductModel.is_available == True,
                ProductModel.category_slug == category,
            )
        )
        query = query.where(or_(StoreModel.category_slug == category, has_cat_product))

    result = await db.execute(query)
    stores = result.scalars().all()
    if not stores:
        return []

    # Single GROUP BY query instead of N+1 COUNT queries; ratings come from real customer reviews
    store_ids = [s.id for s in stores]
    counts_rows = (
        await db.execute(
            select(ProductModel.store_id, func.count(ProductModel.id))
            .where(ProductModel.store_id.in_(store_ids), ProductModel.is_available == True)
            .group_by(ProductModel.store_id)
        )
    ).all()
    counts_by_store = {store_id: count for store_id, count in counts_rows}

    ratings = await store_ratings(db)
    response = []
    for s in stores:
        s_dict = StoreSchema.from_orm(s)
        s_dict.products_count = counts_by_store.get(s.id, 0)
        response.append(apply_rating(s_dict, ratings))

    return response

@router.get("/categories", response_model=List[CategorySchema])
async def get_categories(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(CategoryModel))
    return result.scalars().all()

@router.get("/{slug}", response_model=StoreWithProductsSchema)
async def get_store_by_slug(slug: str, db: AsyncSession = Depends(get_db)):
    query = select(StoreModel).where(StoreModel.slug == slug, StoreModel.status == "approved").options(
        selectinload(StoreModel.products).selectinload(ProductModel.store)
    )
    result = await db.execute(query)
    store = result.scalars().first()
    if not store:
        raise HTTPException(status_code=404, detail="Do'kon topilmadi / Магазин не найден")

    store_data = StoreWithProductsSchema.from_orm(store)
    store_data.products = [p for p in store_data.products if p.is_available]
    store_data.products_count = len(store_data.products)
    apply_rating(store_data, await store_ratings(db))
    return store_data


@router.get("/promos/active")
async def list_public_promos(db: AsyncSession = Depends(get_db)):
    """Active stall offers, shown on stall pages: "from 400 000 so'm — free taxi"."""
    res = await db.execute(select(PromoModel).where(PromoModel.is_active.is_(True)).order_by(PromoModel.min_amount))
    return [
        {"store_id": p.store_id, "kind": p.kind, "min_amount": p.min_amount, "percent": p.percent,
         "amount": p.amount, "gift_text": p.gift_text, "gift_qty": p.gift_qty}
        for p in res.scalars().all()
    ]
