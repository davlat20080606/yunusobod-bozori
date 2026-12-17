from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel, Field
from sqlalchemy import Column, Integer, String, Float, Boolean, Date, DateTime, ForeignKey, Text, LargeBinary, JSON
from sqlalchemy.orm import relationship
from sqlalchemy import inspect as sa_inspect, false as sa_false
from app.database import Base

# ================= SQLAlchemy ORM Models =================

class CategoryModel(Base):
    __tablename__ = "categories"

    id = Column(Integer, primary_key=True, index=True)
    slug = Column(String(50), unique=True, index=True, nullable=False)
    name_uz = Column(String(100), nullable=False)
    name_ru = Column(String(100), nullable=False)
    name_en = Column(String(100), nullable=False)
    icon = Column(String(50), default="🥕")
    stall_area = Column(String(100), default="Rasta 1")

    stores = relationship("StoreModel", back_populates="category")


class StoreModel(Base):
    __tablename__ = "stores"

    id = Column(Integer, primary_key=True, index=True)
    slug = Column(String(100), unique=True, index=True, nullable=False)
    name_uz = Column(String(150), nullable=False)
    name_ru = Column(String(150), nullable=False)
    name_en = Column(String(150), nullable=False)
    stall_number = Column(String(50), nullable=False)
    owner_name = Column(String(100), nullable=False)
    owner_phone = Column(String(50), default="+998 90 123-45-67")
    telegram_chat_id = Column(String(50), nullable=True)
    seller_pin = Column(String(10), default="1234")
    category_slug = Column(String(50), ForeignKey("categories.slug"), nullable=False)
    avatar_url = Column(String(500), nullable=True)
    banner_url = Column(String(500), nullable=True)
    video_url = Column(String(500), nullable=True)
    description_uz = Column(Text, nullable=True)
    description_ru = Column(Text, nullable=True)
    description_en = Column(Text, nullable=True)
    is_open = Column(Boolean, default=True)
    # The seller's own card (optional). Customers of this stall see it in their order and pay the seller directly;
    # the bot takes no part in payments
    payment_card = Column(String(30), nullable=True)
    # pending → approved by the bazaar administration (bozorkom) → visible to customers
    status = Column(String(20), default="approved")
    rating = Column(Float, default=4.9)
    total_orders = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)

    category = relationship("CategoryModel", back_populates="stores")
    products = relationship("ProductModel", back_populates="store", cascade="all, delete-orphan")
    order_items = relationship("OrderItemModel", back_populates="store")


class ProductModel(Base):
    __tablename__ = "products"

    id = Column(Integer, primary_key=True, index=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False)
    category_slug = Column(String(50), nullable=False)
    name_uz = Column(String(150), nullable=False)
    name_ru = Column(String(150), nullable=False)
    name_en = Column(String(150), nullable=False)
    description_uz = Column(Text, nullable=True)
    description_ru = Column(Text, nullable=True)
    description_en = Column(Text, nullable=True)
    price = Column(Float, nullable=False)
    old_price = Column(Float, nullable=True)
    unit = Column(String(20), default="kg")
    min_weight = Column(Float, default=0.5)
    step_weight = Column(Float, default=0.5)
    image_url = Column(String(500), nullable=True)
    video_url = Column(String(500), nullable=True) # Direct MP4/WebM video reel
    is_available = Column(Boolean, default=True)
    is_featured = Column(Boolean, default=False)
    badge = Column(String(50), default="fresh")
    stock_quantity = Column(Float, default=100.0)
    # Counted stock is the seller's choice per product: a bunch of greens is not worth weighing every morning.
    # When counted, stock_quantity is what is at the stall and stock_reserved what open orders hold of it.
    track_stock = Column(Boolean, default=False, nullable=False, server_default=sa_false())
    stock_reserved = Column(Float, default=0.0, nullable=False, server_default="0")
    low_stock_alert = Column(Float, nullable=True)  # tell the seller when what is left drops to this
    # Removed by the seller: hidden everywhere (is_available is False too), kept for past orders
    is_archived = Column(Boolean, default=False, nullable=False, server_default=sa_false())
    created_at = Column(DateTime, default=datetime.utcnow)

    @property
    def available_quantity(self):
        """What a customer can still order, or None when the seller does not count this product."""
        if not self.track_stock:
            return None
        return max(0.0, round((self.stock_quantity or 0) - (self.stock_reserved or 0), 3))

    store = relationship("StoreModel", back_populates="products")
    order_items = relationship("OrderItemModel", back_populates="product")

    def _loaded_store(self):
        # Only use the stall if the query loaded it (async sessions cannot lazy-load)
        return None if "store" in sa_inspect(self).unloaded else self.store

    @property
    def store_name_uz(self):
        store = self._loaded_store()
        return store.name_uz if store else None

    @property
    def store_name_ru(self):
        store = self._loaded_store()
        return store.name_ru if store else None

    @property
    def store_name_en(self):
        store = self._loaded_store()
        return store.name_en if store else None

    @property
    def stall_number(self):
        store = self._loaded_store()
        return store.stall_number if store else None


class OrderModel(Base):
    __tablename__ = "orders"

    id = Column(Integer, primary_key=True, index=True)
    order_number = Column(String(30), unique=True, index=True, nullable=False)
    customer_name = Column(String(100), nullable=False)
    customer_phone = Column(String(50), nullable=False)
    customer_tg_id = Column(String(50), nullable=True, index=True)
    # Last 9 digits of the phone: the same customer however the number was typed (limits, blocking)
    phone_key = Column(String(9), nullable=True, index=True)
    customer_tg_username = Column(String(100), nullable=True)
    delivery_address = Column(String(300), nullable=False)
    delivery_district = Column(String(100), default="Yunusobod")
    landmark = Column(String(200), nullable=True)
    delivery_lat = Column(Float, nullable=True)
    delivery_lng = Column(Float, nullable=True)
    delivery_time_slot = Column(String(100), default="Express (45-60 min)")
    payment_method = Column(String(50), default="cash")
    payment_status = Column(String(30), default="pending")
    status = Column(String(50), default="pending")
    total_amount = Column(Float, nullable=False)
    delivery_fee = Column(Float, default=15000.0)
    notes = Column(Text, nullable=True)
    porter_name = Column(String(100), nullable=True)
    porter_phone = Column(String(50), nullable=True)
    porter_accepted_at = Column(DateTime, nullable=True)
    taxi_name = Column(String(100), nullable=True)
    taxi_phone = Column(String(50), nullable=True)
    # self: customer collects at the stalls · point: aravachi brings it to a bazaar point · courier: aravachi → taxi → home
    fulfillment = Column(String(20), default="courier")
    handoff_point = Column(String(30), nullable=True)
    discount_amount = Column(Float, default=0.0)
    customer_confirmed_at = Column(DateTime, nullable=True)
    # The customer tells this code to whoever hands the order over (taxi or aravachi)
    handoff_code = Column(String(6), nullable=True)
    handed_over_at = Column(DateTime, nullable=True)  # aravachi called a taxi
    taxi_eta_at = Column(DateTime, nullable=True)  # when the taxi said it would be at the gate
    cold_alert_sent = Column(Boolean, default=False)
    # «Xaridor kelmadi»: the order reached the customer's place (bazaar point, door, packed at the stalls)
    # and they are being waited for; after a while the worker may say they never came
    waiting_since = Column(DateTime, nullable=True)
    search_until = Column(DateTime, nullable=True)  # Express: the customer chooses what to do if no aravachi took it by then
    wait_reminded = Column(Boolean, default=False, nullable=False, server_default=sa_false())
    no_show_at = Column(DateTime, nullable=True)
    no_show_fee = Column(Float, nullable=True)  # what the aravachi/taxi lost on the trip (charged once payments exist)
    no_show_forgiven = Column(Boolean, default=False, nullable=False, server_default=sa_false())  # Bozorkom: does not count
    return_alert_sent = Column(Boolean, default=False, nullable=False, server_default=sa_false())
    returned_at = Column(DateTime, nullable=True)  # every stall got its goods back
    # Taxi control: the gate timer, the trip timer, and where the taxi is (Telegram live location)
    taxi_taken_at = Column(DateTime, nullable=True)
    left_bazaar_at = Column(DateTime, nullable=True)  # «Qabul qildim»: the bag left the gate
    taxi_reassign_count = Column(Integer, default=0, nullable=False, server_default="0")
    taxi_lat = Column(Float, nullable=True)
    taxi_lng = Column(Float, nullable=True)
    taxi_loc_at = Column(DateTime, nullable=True)
    late_alert_sent = Column(Boolean, default=False, nullable=False, server_default=sa_false())
    created_at = Column(DateTime, default=datetime.utcnow)

    items = relationship("OrderItemModel", back_populates="order", cascade="all, delete-orphan")
    bonuses = relationship("OrderBonusModel", back_populates="order", cascade="all, delete-orphan")


class OrderItemModel(Base):
    __tablename__ = "order_items"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("orders.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False)
    product_name = Column(String(150), nullable=False)
    price = Column(Float, nullable=False)
    quantity = Column(Float, nullable=False)
    unit = Column(String(20), default="kg")
    total_price = Column(Float, nullable=False)
    is_picked = Column(Boolean, default=False)  # aravachi: "Qabul qildim"
    # Real bazaar: the scale shows another weight, or the stall ran out
    actual_quantity = Column(Float, nullable=True)
    item_status = Column(String(20), default="ok")  # ok | missing
    weight_status = Column(String(20), nullable=True)  # pending (customer must agree) | approved | rejected
    weight_photo_url = Column(String(500), nullable=True)
    stock_reserved_qty = Column(Float, default=0.0, nullable=False, server_default="0")  # what this line holds of the stall's stock
    seller_ready = Column(Boolean, default=False)  # seller: "Tayyor"
    seller_handed = Column(Boolean, default=False)  # seller: "Topshirdim"
    returned = Column(Boolean, default=False, nullable=False, server_default=sa_false())  # back at the stall after a no-show

    order = relationship("OrderModel", back_populates="items")
    product = relationship("ProductModel", back_populates="order_items")
    store = relationship("StoreModel", back_populates="order_items")

    def _localized_name(self, lang: str):
        # The order keeps the Uzbek name; other languages come from the product when the query loaded it
        if "product" in sa_inspect(self).unloaded or not self.product:
            return None
        name = getattr(self.product, f"name_{lang}", None)
        if not name:
            return None
        return f"🎁 {name}" if (self.product_name or "").startswith("🎁") else name

    @property
    def product_name_ru(self):
        return self._localized_name("ru")

    @property
    def product_name_en(self):
        return self._localized_name("en")


class ReviewModel(Base):
    """A customer's rating of a delivered order; it counts for every stall in that order."""
    __tablename__ = "reviews"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("orders.id"), unique=True, nullable=False)
    rating = Column(Integer, nullable=False)
    comment = Column(Text, nullable=True)
    customer_name = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class CustomerModel(Base):
    """A buyer who registered in the bot (language → phone → name), like Evos / Bellissimo bots."""
    __tablename__ = "customers"

    id = Column(Integer, primary_key=True, index=True)
    tg_id = Column(String(50), unique=True, index=True, nullable=False)
    lang = Column(String(5), nullable=True)
    phone = Column(String(30), nullable=True)
    name = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class TermsAcceptanceModel(Base):
    """Who accepted which version of the platform rules, when, and where (bot or app)."""
    __tablename__ = "terms_acceptances"

    id = Column(Integer, primary_key=True)
    tg_id = Column(String(50), nullable=False, index=True)
    version = Column(String(20), nullable=False)
    lang = Column(String(5), nullable=True)
    source = Column(String(10), nullable=True)
    accepted_at = Column(DateTime, default=datetime.utcnow)


class CustomerBlockModel(Base):
    """A customer the bazaar administration stopped from ordering (fake orders, never collects).
    Matched by phone and, when known, by Telegram account, so a new number alone does not get round it."""
    __tablename__ = "customer_blocks"

    id = Column(Integer, primary_key=True)
    phone_key = Column(String(9), nullable=False, unique=True)
    tg_id = Column(String(50), nullable=True, index=True)
    reason = Column(String(200), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class StaffModel(Base):
    """Bazaar workers: aravachi (porter), taksichi (courier), pattachi (stall-fee collector)."""
    __tablename__ = "staff"

    id = Column(Integer, primary_key=True, index=True)
    role = Column(String(20), nullable=False)  # porter | taxi | pattachi
    name = Column(String(100), nullable=False)
    phone = Column(String(50), nullable=False, index=True)
    pin = Column(String(10), nullable=False)
    status = Column(String(20), default="pending")  # pending | approved | blocked
    tg_id = Column(String(50), nullable=True)
    car = Column(String(100), nullable=True)  # taxi drivers: car and plate number
    payment_card = Column(String(30), nullable=True)  # porters and taxi drivers: customers may pay to this card
    created_at = Column(DateTime, default=datetime.utcnow)


class PattaPaymentModel(Base):
    """One stall-fee (patta) payment per stall per day."""
    __tablename__ = "patta_payments"

    id = Column(Integer, primary_key=True, index=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False)
    day = Column(String(10), nullable=False, index=True)  # YYYY-MM-DD, Tashkent time
    amount = Column(Float, nullable=False)
    collector_id = Column(Integer, ForeignKey("staff.id"), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)


class SettingModel(Base):
    """Values the bazaar administration can change without a new release."""
    __tablename__ = "settings"

    key = Column(String(50), primary_key=True)
    value = Column(String(200), nullable=False)


class StoreMemberModel(Base):
    """A Telegram account that works in a stall: the owner, or a helper (son, apprentice, brother)."""
    __tablename__ = "store_members"

    id = Column(Integer, primary_key=True, index=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False, index=True)
    tg_id = Column(String(50), nullable=False, index=True)
    name = Column(String(100), nullable=True)
    role = Column(String(20), default="helper")  # owner | helper
    created_at = Column(DateTime, default=datetime.utcnow)


class StoreInviteModel(Base):
    """One-time QR code that adds a helper to a stall; it lives 15 minutes."""
    __tablename__ = "store_invites"

    id = Column(Integer, primary_key=True, index=True)
    token = Column(String(40), unique=True, index=True, nullable=False)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False)
    expires_at = Column(DateTime, nullable=False)
    used_at = Column(DateTime, nullable=True)


class VendorKitModel(Base):
    """A printed QR sheet (Shuhrat, 2026-11-26): made blank before going to the bazaar, bound to a stall at its
    registration, handed to the seller. Its QR opens the stall's cabinet for the stall's people; its 4-digit
    activation code lets a new helper in at once (the owner is told, with a button to remove them)."""
    __tablename__ = "vendor_kits"

    id = Column(Integer, primary_key=True)
    token = Column(String(40), unique=True, index=True, nullable=False)   # in the QR: t.me/<bot>?start=kit_<token>
    code = Column(String(20), unique=True, index=True, nullable=False)    # printed under the QR: BZR-0042
    pin = Column(String(8), nullable=False)                               # printed inside: Faollashtirish kodi
    status = Column(String(20), nullable=False, default="unbound")        # unbound | bound | revoked
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    bound_at = Column(DateTime, nullable=True)
    revoked_at = Column(DateTime, nullable=True)


class StallClientModel(Base):
    """👥 A stall's own customer (Shuhrat, 2026-11-28): written by the seller, by the nasiya notebook, or a buyer who
    came by the stall's invite link. Only the stall sees its list. tg_id is set once this person is in the bot."""
    __tablename__ = "stall_clients"

    id = Column(Integer, primary_key=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    phone = Column(String(20), nullable=True, index=True)          # normalized 9 digits
    note = Column(String(200), nullable=True)
    tg_id = Column(String(50), nullable=True, index=True)
    invite_token = Column(String(40), nullable=True, unique=True)   # t.me/<bot>?start=cl_<token>
    source = Column(String(20), nullable=False, default="manual")    # manual | nasiya | link
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class StoreHelperPhoneModel(Base):
    """A helper's phone written down when the stall was registered: that person gets in by sharing their number,
    even when the owner cannot answer."""
    __tablename__ = "store_helper_phones"

    id = Column(Integer, primary_key=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False, index=True)
    phone = Column(String(20), nullable=False, index=True)   # normalized digits
    name = Column(String(100), nullable=True)                 # as the owner wrote it
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class PromoModel(Base):
    """A stall's offer for big orders once its part reaches min_amount:
    a % discount, a delivery bonus worth `amount` so'm, or a gift product added for 0 so'm."""
    __tablename__ = "promos"

    id = Column(Integer, primary_key=True, index=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False, index=True)
    kind = Column(String(20), nullable=False)  # discount | delivery | gift (free_taxi: older name of delivery)
    min_amount = Column(Float, nullable=False)
    percent = Column(Float, nullable=True)  # discount only
    amount = Column(Float, nullable=True)  # delivery bonus value
    gift_text = Column(String(150), nullable=True)  # gift without a product
    gift_product_id = Column(Integer, ForeignKey("products.id"), nullable=True)
    gift_qty = Column(Float, nullable=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class OrderEventModel(Base):
    """One change to an order: who did it and when. Timings, ratings and disputes are read from here.
    kind: created | status | taken | seller_ready | seller_handed | weight | missing | taxi_taken | received"""
    __tablename__ = "order_events"

    id = Column(Integer, primary_key=True)
    order_id = Column(Integer, ForeignKey("orders.id"), nullable=False, index=True)
    kind = Column(String(30), nullable=False)
    from_status = Column(String(50), nullable=True)
    to_status = Column(String(50), nullable=True)
    actor_role = Column(String(20), nullable=False, default="system")  # customer | seller | porter | taxi | admin | system
    actor_id = Column(String(50), nullable=True)
    data = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)


class StaffIncidentModel(Base):
    """Something a worker did wrong on an order. The Bozorkom sees the count next to the worker.
    kind: late_to_gate (never came for the bag) | released (gave the order back) | late_delivery"""
    __tablename__ = "staff_incidents"

    id = Column(Integer, primary_key=True)
    staff_id = Column(Integer, ForeignKey("staff.id"), nullable=False, index=True)
    order_id = Column(Integer, ForeignKey("orders.id"), nullable=True)
    kind = Column(String(30), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class StockMoveModel(Base):
    """Every change to a counted product's stock, for checking a stall's numbers later.
    kind: reserve | release | consume | morning | sold_out | return"""
    __tablename__ = "stock_moves"

    id = Column(Integer, primary_key=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False, index=True)
    order_id = Column(Integer, ForeignKey("orders.id"), nullable=True, index=True)
    kind = Column(String(20), nullable=False)
    quantity_delta = Column(Float, default=0.0, nullable=False)
    reserved_delta = Column(Float, default=0.0, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class OrderBonusModel(Base):
    """What an order got from a stall and what that stall owes for it.
    kind: discount | covers_taxi | covers_porter | delivery_discount | gift"""
    __tablename__ = "order_bonuses"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("orders.id"), nullable=False, index=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False)
    kind = Column(String(20), nullable=False)
    text = Column(String(200), nullable=True)
    text_ru = Column(String(200), nullable=True)
    text_en = Column(String(200), nullable=True)
    amount = Column(Float, default=0.0)

    order = relationship("OrderModel", back_populates="bonuses")


class DebtModel(Base):
    """📒 Nasiya daftari: goods a stall gave on credit, in that stall's own notebook (Shuhrat, 2026-11-21).
    Only that stall sees it, never the bozorkom; the bot reminds, it never holds or guarantees money.
    status: open | paid | cancelled (never deleted: a dispute needs the whole history).
    confirm: waiting (sent to the buyer in the bot) | confirmed | disputed | none (no phone or the buyer is not in the bot)."""
    __tablename__ = "debts"

    id = Column(Integer, primary_key=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False, index=True)
    customer_name = Column(String(100), nullable=False)
    customer_phone = Column(String(30), nullable=True)
    customer_tg_id = Column(String(50), nullable=True, index=True)
    amount = Column(Integer, nullable=False)
    paid = Column(Integer, nullable=False, default=0)
    note = Column(String(200), nullable=True)
    due_date = Column(Date, nullable=False)
    status = Column(String(20), nullable=False, default="open")
    confirm = Column(String(20), nullable=False, default="none")
    cancel_reason = Column(String(200), nullable=True)
    order_id = Column(Integer, ForeignKey("orders.id"), nullable=True)
    # The buyer pressed «Eslatmang»; the last day a reminder went to the buyer
    reminders_off = Column(Boolean, nullable=False, default=False, server_default=sa_false())
    reminded_on = Column(Date, nullable=True)
    # The buyer pressed «💵 To'ladim»: waits for the stall to say «✅ Oldim» (closes it) or «❌ Olmadim»
    paid_claim_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    closed_at = Column(DateTime, nullable=True)


class DebtEventModel(Base):
    """One step in a debt's life. kind: created | sent | confirmed | disputed | payment | snoozed | reminded | cancelled | reminders_off |
    claimed (buyer: «paid») | claim_rejected (stall: «not received»)"""
    __tablename__ = "debt_events"

    id = Column(Integer, primary_key=True)
    debt_id = Column(Integer, ForeignKey("debts.id"), nullable=False, index=True)
    kind = Column(String(20), nullable=False)
    amount = Column(Integer, nullable=True)
    note = Column(String(200), nullable=True)
    actor = Column(String(20), nullable=False, default="seller")  # seller | buyer | system
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class MediaModel(Base):
    """Seller photos/videos kept in the database, so free cloud hosting does not lose them on restart."""
    __tablename__ = "media"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String(100), unique=True, index=True, nullable=False)
    content_type = Column(String(100), nullable=False)
    data = Column(LargeBinary, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)


# ================= Pydantic Schemas =================

class CategorySchema(BaseModel):
    id: int
    slug: str
    name_uz: str
    name_ru: str
    name_en: str
    icon: str
    stall_area: str

    class Config:
        from_attributes = True


class ProductSchema(BaseModel):
    id: int
    store_id: int
    category_slug: str
    name_uz: str
    name_ru: str
    name_en: str
    description_uz: Optional[str] = None
    description_ru: Optional[str] = None
    description_en: Optional[str] = None
    price: float
    old_price: Optional[float] = None
    unit: str
    min_weight: float
    step_weight: float
    image_url: Optional[str] = None
    video_url: Optional[str] = None
    is_available: bool
    is_featured: bool
    badge: Optional[str] = None
    stock_quantity: float
    track_stock: bool = False
    stock_reserved: float = 0.0
    available_quantity: Optional[float] = None
    low_stock_alert: Optional[float] = None
    store_name_uz: Optional[str] = None
    store_name_ru: Optional[str] = None
    store_name_en: Optional[str] = None
    stall_number: Optional[str] = None

    class Config:
        from_attributes = True


class StoreSchema(BaseModel):
    id: int
    slug: str
    name_uz: str
    name_ru: str
    name_en: str
    stall_number: str
    owner_name: str
    owner_phone: str
    category_slug: str
    avatar_url: Optional[str] = None
    banner_url: Optional[str] = None
    video_url: Optional[str] = None
    description_uz: Optional[str] = None
    description_ru: Optional[str] = None
    description_en: Optional[str] = None
    is_open: bool
    rating: float
    total_orders: int
    products_count: Optional[int] = 0
    reviews_count: int = 0
    status: str = "approved"

    class Config:
        from_attributes = True


class StoreWithProductsSchema(StoreSchema):
    products: List[ProductSchema] = []


class OrderItemCreateSchema(BaseModel):
    product_id: int
    store_id: int
    quantity: float = Field(..., gt=0, le=200)


class OrderCreateSchema(BaseModel):
    customer_name: Optional[str] = Field(None, max_length=100)
    customer_phone: Optional[str] = Field(None, max_length=50)
    customer_tg_id: Optional[str] = Field(None, max_length=50)
    customer_tg_username: Optional[str] = Field(None, max_length=100)
    # Only a courier order needs a home address
    delivery_address: Optional[str] = Field(None, max_length=300)
    delivery_district: str = Field("Yunusobod", max_length=100)
    landmark: Optional[str] = Field(None, max_length=200)
    delivery_lat: Optional[float] = Field(None, ge=-90, le=90)
    delivery_lng: Optional[float] = Field(None, ge=-180, le=180)
    delivery_time_slot: str = Field("Express (45-60 min)", max_length=100)
    # The customer's choice: cash or a transfer to the card of the seller, porter or taxi driver (the bot does not handle money)
    payment_method: str = Field("cash", pattern=r"^(cash|card)$")
    notes: Optional[str] = Field(None, max_length=1000)
    fulfillment: str = Field("courier", pattern=r"^(self|point|courier)$")
    handoff_point: Optional[str] = Field(None, max_length=30)
    items: List[OrderItemCreateSchema] = Field(..., min_length=1, max_length=60)


class QuoteSchema(BaseModel):
    fulfillment: str = Field("courier", pattern=r"^(self|point|courier)$")
    items: List[OrderItemCreateSchema] = Field(..., min_length=1, max_length=60)


class PromoCreateSchema(BaseModel):
    kind: str = Field(..., pattern=r"^(discount|delivery|gift)$")
    min_amount: float = Field(..., gt=0, le=100_000_000)
    percent: Optional[float] = Field(None, gt=0, le=50)
    amount: Optional[float] = Field(None, gt=0, le=1_000_000)
    gift_text: Optional[str] = Field(None, max_length=150)
    gift_product_id: Optional[int] = None
    gift_qty: Optional[float] = Field(None, gt=0, le=100)


class OrderItemSchema(BaseModel):
    id: int
    product_id: int
    store_id: int
    product_name: str
    price: float
    quantity: float
    unit: str
    total_price: float
    is_picked: bool
    actual_quantity: Optional[float] = None
    item_status: str = "ok"
    weight_status: Optional[str] = None
    weight_photo_url: Optional[str] = None
    product_name_ru: Optional[str] = None
    product_name_en: Optional[str] = None
    seller_ready: bool = False
    seller_handed: bool = False
    returned: bool = False

    class Config:
        from_attributes = True


class OrderBonusSchema(BaseModel):
    store_id: int
    kind: str
    text: Optional[str] = None
    text_ru: Optional[str] = None
    text_en: Optional[str] = None
    amount: float = 0.0

    class Config:
        from_attributes = True


class OrderSchema(BaseModel):
    id: int
    order_number: str
    customer_name: str
    customer_phone: str
    customer_tg_id: Optional[str] = None
    delivery_address: str
    delivery_district: str
    landmark: Optional[str] = None
    delivery_lat: Optional[float] = None
    delivery_lng: Optional[float] = None
    delivery_time_slot: str
    payment_method: str
    payment_status: str
    status: str
    total_amount: float
    delivery_fee: float
    notes: Optional[str] = None
    porter_name: Optional[str] = None
    porter_phone: Optional[str] = None
    taxi_name: Optional[str] = None
    taxi_phone: Optional[str] = None
    fulfillment: str = "courier"
    handoff_point: Optional[str] = None
    discount_amount: float = 0.0
    customer_confirmed_at: Optional[datetime] = None
    handoff_code: Optional[str] = None
    handed_over_at: Optional[datetime] = None
    taxi_eta_at: Optional[datetime] = None
    # Only while the taxi is driving and the position is fresh (see orders.get_order)
    taxi_lat: Optional[float] = None
    taxi_lng: Optional[float] = None
    taxi_loc_at: Optional[datetime] = None
    waiting_since: Optional[datetime] = None
    search_until: Optional[datetime] = None
    no_show_at: Optional[datetime] = None
    returned_at: Optional[datetime] = None
    created_at: datetime
    items: List[OrderItemSchema] = []
    bonuses: List[OrderBonusSchema] = []
    review_rating: Optional[int] = None
    # Everyone the customer deals with in this order: stalls, porter, taxi; phone and card if given; see orders.get_order
    contacts: List[dict] = []

    class Config:
        from_attributes = True


class UpdatePriceSchema(BaseModel):
    price: float = Field(..., gt=0, le=100_000_000)
    old_price: Optional[float] = Field(None, ge=0, le=100_000_000)


class ToggleAvailabilitySchema(BaseModel):
    is_available: bool


class SellerLoginSchema(BaseModel):
    phone_or_slug: str = Field(..., max_length=100)
    pin: str = Field(..., max_length=10)


PIN_PATTERN = r"^\d{4,6}$"


class ProductCreateSchema(BaseModel):
    name_uz: str = Field(..., min_length=2, max_length=150)
    name_ru: str = Field("", max_length=150)
    category_slug: str = Field(..., max_length=50)
    price: float = Field(..., gt=0, le=100_000_000)
    unit: str = Field("kg", max_length=20)
    min_weight: float = Field(0.5, gt=0, le=1000)
    step_weight: float = Field(0.5, gt=0, le=1000)
    image_url: Optional[str] = Field(None, max_length=500)
    video_url: Optional[str] = Field(None, max_length=500)
    description_uz: Optional[str] = Field(None, max_length=2000)
    description_ru: Optional[str] = Field(None, max_length=2000)
    badge: Optional[str] = Field("fresh", max_length=50)
    stock_quantity: float = Field(50.0, ge=0, le=100000)
    # «Rastada qancha bor»: when given, the product is counted (customers see it and cannot order more)
    stock_count: Optional[float] = Field(None, ge=0, le=100000)


MEDIA_URL = r"^(/(uploads|img)/[\w./-]+|https://[^\s]+)$"
MEDIA_URL_ERROR = "Rasm yuklanmadi, qaytadan tanlang / Фото не загрузилось, выберите ещё раз"


class ProductUpdateSchema(BaseModel):
    """The seller edits a product: every field optional; an empty video_url removes the video, an empty image_url
    puts the default photo back. Media addresses are checked in seller.media_url()."""
    name_uz: Optional[str] = Field(None, min_length=2, max_length=150)
    name_ru: Optional[str] = Field(None, max_length=150)
    category_slug: Optional[str] = Field(None, max_length=50)
    price: Optional[float] = Field(None, gt=0, le=100_000_000)
    old_price: Optional[float] = Field(None, ge=0, le=100_000_000)
    unit: Optional[str] = Field(None, max_length=20)
    min_weight: Optional[float] = Field(None, gt=0, le=1000)
    step_weight: Optional[float] = Field(None, gt=0, le=1000)
    image_url: Optional[str] = Field(None, max_length=500)
    video_url: Optional[str] = Field(None, max_length=500)
    description_uz: Optional[str] = Field(None, max_length=2000)
    description_ru: Optional[str] = Field(None, max_length=2000)
    badge: Optional[str] = Field(None, max_length=50)
    stock_count: Optional[float] = Field(None, ge=0, le=100000)


class StoreUpdateSchema(BaseModel):
    name_uz: Optional[str] = Field(None, min_length=2, max_length=150)
    name_ru: Optional[str] = Field(None, max_length=150)
    owner_name: Optional[str] = Field(None, min_length=2, max_length=100)
    owner_phone: Optional[str] = Field(None, max_length=50)
    stall_number: Optional[str] = Field(None, min_length=1, max_length=50)
    category_slug: Optional[str] = Field(None, max_length=50)
    pin: Optional[str] = Field(None, pattern=PIN_PATTERN)
    description_uz: Optional[str] = Field(None, max_length=2000)
    description_ru: Optional[str] = Field(None, max_length=2000)
    # Empty text removes the card / resets stall media
    payment_card: Optional[str] = Field(None, max_length=40)
    # The stall's photos and video on its page and in search; empty text puts the default back (video: removes it)
    avatar_url: Optional[str] = Field(None, max_length=500)
    banner_url: Optional[str] = Field(None, max_length=500)
    video_url: Optional[str] = Field(None, max_length=500)


class StoreRegisterSchema(BaseModel):
    name_uz: str = Field(..., min_length=2, max_length=150)
    name_ru: str = Field("", max_length=150)
    stall_number: str = Field(..., min_length=1, max_length=50)
    owner_name: str = Field(..., min_length=2, max_length=100)
    owner_phone: str = Field(..., max_length=50)
    category_slug: str = Field(..., max_length=50)
    pin: str = Field(..., pattern=PIN_PATTERN)
    description_uz: Optional[str] = Field(None, max_length=2000)
    description_ru: Optional[str] = Field(None, max_length=2000)


class ReviewCreateSchema(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    comment: Optional[str] = Field(None, max_length=500)


class StaffRegisterSchema(BaseModel):
    role: str = Field(..., pattern=r"^(porter|taxi|pattachi)$")
    name: str = Field(..., min_length=2, max_length=100)
    phone: str = Field(..., max_length=50)
    pin: str = Field(..., pattern=PIN_PATTERN)
    car: Optional[str] = Field(None, max_length=100)


class StaffLoginSchema(BaseModel):
    phone: str = Field(..., max_length=50)
    pin: str = Field(..., max_length=10)
