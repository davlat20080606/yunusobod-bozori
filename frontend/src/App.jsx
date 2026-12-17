import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { useLanguage } from './i18n/LanguageContext';
import { api, getSellerSession } from './services/api';
import { CartContext } from './context/CartContext';
import { initTelegramApp, triggerHaptic, getTelegramInitData } from './services/telegram';
import { useLive } from './services/live';

import Navbar from './components/Navbar';
import WelcomeHero from './components/WelcomeHero';
import AddressBar from './components/AddressBar';
import CategoryGrid from './components/CategoryGrid';
import ReviewsSection from './components/ReviewsSection';
import CategorizedSections from './components/CategorizedSections';
import CatalogView from './components/CatalogView';
import SavedView from './components/SavedView';
import StoreSelector from './components/StoreSelector';
import StoreDetailView from './components/StoreDetailView';
import ProductSheet from './components/ProductSheet';
import SearchResults from './components/SearchResults';
import OrderTracker, { statusTitle, ACTIVE_STATUSES, rememberMyOrder } from './components/OrderTracker';
import MobileBottomNav from './components/MobileBottomNav';
import Footer from './components/Footer';
import { TermsPage, TermsGate, termsStatusOnce } from './components/Terms';

// Heavy non-buyer panels & modals are code-split so buyers download a much smaller initial bundle
const ProductMediaModal = lazy(() => import('./components/ProductMediaModal'));
const CartDrawer = lazy(() => import('./components/CartDrawer'));
const CheckoutModal = lazy(() => import('./components/CheckoutModal'));
const SellerPanel = lazy(() => import('./components/SellerPanel'));
const SellerLogin = lazy(() => import('./components/SellerLogin'));
const SellerHub = lazy(() => import('./components/SellerHub'));
const TaxiPanel = lazy(() => import('./components/TaxiPanel'));
const PattachiPanel = lazy(() => import('./components/PattachiPanel'));
const BozorkomPage = lazy(() => import('./components/BozorkomPage'));
const PorterPanel = lazy(() => import('./components/PorterPanel'));

const PanelFallback = () => (
  <div style={{ padding: '48px 16px', textAlign: 'center', color: '#64748b', fontWeight: 600 }}>
    ⏳
  </div>
);

import { Search, Sparkles, ChevronRight, Store, ShoppingBag, X } from 'lucide-react';

export default function App() {
  const { getLocalized, t, language } = useLanguage();

  // Active Navigation Tab: 'market' | 'catalog' | 'saved' | 'orders' | 'seller' | 'porter'
  const [activeTab, setActiveTab] = useState(() => {
    try {
      // bozorkom.bozorbot.uz: the panel's own address, apart from the market (Shuhrat, 2026-11-26)
      if (/^bozorkom\./i.test(window.location.hostname)) return 'admin';
      // bozorbot.uz/bozorkom: the older address; on the live site the server moves it to the subdomain
      if (/^\/bozorkom\/?$/i.test(window.location.pathname)) return 'admin';
      const urlParams = new URLSearchParams(window.location.search);
      const tab = urlParams.get('tab');
      if (tab && ['market', 'catalog', 'saved', 'orders', 'seller', 'seller_cabinet', 'porter', 'taxi', 'pattachi', 'admin', 'terms'].includes(tab)) return tab;
    } catch {}
    return 'market';
  });

  const [selectedStore, setSelectedStore] = useState(null);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [categories, setCategories] = useState([]);
  const [stores, setStores] = useState([]);
  const [products, setProducts] = useState([]);
  const [activeCategory, setActiveCategory] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  // Media Inspection Modal
  const [selectedMediaProduct, setSelectedMediaProduct] = useState(null);

  // Platform rules are off until the payment gateway is ready (server setting TERMS_ENABLED)
  const [termsOn, setTermsOn] = useState(false);
  useEffect(() => {
    termsStatusOnce().then((r) => {
      setTermsOn(Boolean(r.enabled));
      if (!r.enabled) setActiveTab((tab) => (tab === 'terms' ? 'market' : tab));
    });
  }, []);

  // Cart State (In-session only, resets when user closes and re-enters the bot)
  const [cart, setCart] = useState(() => {
    try {
      // Clear any legacy persistent localStorage cart
      localStorage.removeItem('yunusobod_cart');
      localStorage.removeItem('yunusobod_cart_time');
      const saved = sessionStorage.getItem('yunusobod_session_cart');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Saved / Wishlist State (Local Storage)
  const [savedProductIds, setSavedProductIds] = useState(() => {
    try {
      const saved = localStorage.getItem('yunusobod_saved');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [pickerNotes, setPickerNotes] = useState('');
  const [activeOrderNumber, setActiveOrderNumber] = useState(() => {
    try {
      // Bot messages link straight to the order: ?tab=orders&order=YB-...
      const fromLink = new URLSearchParams(window.location.search).get('order');
      if (fromLink) {
        localStorage.setItem('yunusobod_last_order', fromLink);
        return fromLink;
      }
      return localStorage.getItem('yunusobod_last_order') || '';
    } catch {
      return '';
    }
  });
  // Sellers stay signed in on their phone until they sign out or the session expires
  const [sellerUnlocked, setSellerUnlocked] = useState(() => Boolean(getSellerSession()?.token));
  useEffect(() => {
    const onSignedOut = () => setSellerUnlocked(false);
    window.addEventListener('seller-signed-out', onSignedOut);
    return () => window.removeEventListener('seller-signed-out', onSignedOut);
  }, []);
  const [activeOrderStatus, setActiveOrderStatus] = useState('pending');

  // Every new screen (product, stall, tab, section) opens from the top, not where the last one was scrolled
  useEffect(() => {
    window.scrollTo(0, 0);
    document.scrollingElement?.scrollTo?.(0, 0);
  }, [activeTab, selectedStore?.id, activeCategory]);

  // Initialize Telegram WebApp SDK
  useEffect(() => {
    initTelegramApp();

    const updateDimensions = () => {
      const vh = window.innerHeight * 0.01;
      document.documentElement.style.setProperty('--vh', `${vh}px`);
    };

    updateDimensions();
    window.addEventListener('resize', updateDimensions);
    window.addEventListener('orientationchange', updateDimensions);

    if (window.Telegram?.WebApp) {
      window.Telegram.WebApp.onEvent?.('viewportChanged', updateDimensions);
    }

    return () => {
      window.removeEventListener('resize', updateDimensions);
      window.removeEventListener('orientationchange', updateDimensions);
    };
  }, []);

  // Save Cart to SessionStorage only (erased on bot exit/reopen)
  useEffect(() => {
    try {
      sessionStorage.setItem('yunusobod_session_cart', JSON.stringify(cart));
    } catch (e) {
      console.error(e);
    }
  }, [cart]);

  // Save Wishlist to LocalStorage
  useEffect(() => {
    try {
      localStorage.setItem('yunusobod_saved', JSON.stringify(savedProductIds));
    } catch (e) {
      console.error(e);
    }
  }, [savedProductIds]);

  // Keep the active order banner live via SSE (with a 60s safety-net fallback instead of 15s polling)
  const checkActiveOrder = useCallback(() => {
    if (!activeOrderNumber) return;
    const clear = () => {
      setActiveOrderNumber('');
      try { localStorage.removeItem('yunusobod_last_order'); } catch {}
    };
    api.getOrder(activeOrderNumber)
      .then((order) => {
        // An order from yesterday is not "live" any more, even if nobody pressed Delivered
        const created = order?.created_at ? new Date(/Z|[+-]\d\d:?\d\d$/.test(order.created_at) ? order.created_at : `${order.created_at}Z`) : null;
        const tooOld = created && Date.now() - created.getTime() > 12 * 3600 * 1000;
        if (!order || !ACTIVE_STATUSES.includes(order.status) || tooOld) clear();
        else setActiveOrderStatus(order.status);
      })
      .catch(clear);
  }, [activeOrderNumber]);

  const orderLive = useLive(activeOrderNumber ? [`order:${activeOrderNumber}`] : [], checkActiveOrder);
  useEffect(() => {
    if (!activeOrderNumber) return undefined;
    checkActiveOrder();
    const timer = setInterval(checkActiveOrder, orderLive ? 60000 : 25000);
    return () => clearInterval(timer);
  }, [activeOrderNumber, orderLive, checkActiveOrder]);

  // Load Data from API
  useEffect(() => {
    loadInitialData();
  }, []);

  // A seller may add a product while the app is open: fetch the list again when the customer starts searching
  // and when they come back to the app (throttled to 30s to avoid redundant bursts)
  const lastCatalogRefreshRef = useRef(0);
  const refreshCatalog = async (force = false) => {
    const now = Date.now();
    if (!force && now - lastCatalogRefreshRef.current < 30000) return;
    lastCatalogRefreshRef.current = now;
    try {
      const [storeList, prodList] = await Promise.all([api.getStores(), api.getProducts()]);
      setStores(storeList);
      setProducts(prodList);
    } catch {}
  };
  const searching = searchQuery.trim() !== '';
  useEffect(() => {
    // A new search always fetches: a product the seller added a minute ago must be found (Shuhrat, 2026-11);
    // only coming back to the app is limited to once per 30 s
    if (searching) refreshCatalog(true);
  }, [searching]);
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') refreshCatalog(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const loadInitialData = async () => {
    setLoading(true);
    try {
      const [catList, storeList, prodList] = await Promise.all([
        api.getCategories(),
        api.getStores(),
        api.getProducts()
      ]);
      setCategories(catList);
      setStores(storeList);
      setProducts(prodList);
      // The stall's QR (stuck on the stall) opens that stall's shop: ?store=<id>
      const fromQr = Number(new URLSearchParams(window.location.search).get('store'));
      const stall = fromQr && storeList.find((st) => st.id === fromQr);
      if (stall) {
        setActiveTab('market');
        setSelectedStore(stall);
      }
    } catch (err) {
      console.warn('API error, using local fallback:', err);
    } finally {
      setLoading(false);
    }
  };

  // Toggle Wishlist
  const handleToggleSave = (productId) => {
    setSavedProductIds((prev) => {
      if (prev.includes(productId)) {
        return prev.filter((id) => id !== productId);
      } else {
        return [...prev, productId];
      }
    });
  };

  // Cart Actions
  const handleAddToCart = (product, quantity) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: +(item.quantity + quantity).toFixed(2) }
            : item
        );
      }
      return [...prev, { product, quantity }];
    });
  };

  const handleUpdateCartQuantity = (productId, delta) => {
    setCart((prev) => {
      return prev
        .map((item) => {
          if (item.product.id === productId) {
            const step = item.product.step_weight || 0.5;
            const min = item.product.min_weight || step;
            const newQty = +(item.quantity + delta * step).toFixed(2);
            // Below the minimum weight the item leaves the cart, like delivery apps do
            return newQty >= min - 1e-9 ? { ...item, quantity: newQty } : null;
          }
          return item;
        })
        .filter(Boolean);
    });
  };

  const handleRemoveFromCart = (productId) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const handleClearCart = () => {
    setCart([]);
  };

  const savedProducts = products.filter((p) => savedProductIds.includes(p.id));
  const cartItemsCount = cart.reduce((sum, item) => sum + (item.quantity > 0 ? 1 : 0), 0);
  const cartTotal = cart.reduce((sum, item) => sum + ((item.product?.price || 0) * (item.quantity || 1)), 0);

  // Global Home reset handler (closes product view, store view, search and resets to main market)
  const handleGoHome = () => {
    triggerHaptic('selection');
    setSelectedProduct(null);
    setSelectedStore(null);
    setActiveCategory('');
    setSearchQuery('');
    setActiveTab('market');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cartApi = {
    cart,
    quantityOf: (productId) => cart.find((item) => item.product.id === productId)?.quantity || 0,
    add: handleAddToCart,
    update: handleUpdateCartQuantity,
    // Put exactly this amount in the cart (product sheet "Add" / "Done")
    set: (product, quantity) => setCart((prev) => {
      if (quantity <= 0) return prev.filter((item) => item.product.id !== product.id);
      if (prev.some((item) => item.product.id === product.id)) {
        return prev.map((item) => (item.product.id === product.id ? { ...item, quantity } : item));
      }
      return [...prev, { product, quantity }];
    }),
  };

  // The bozorkom has its own page, apart from the market (Shuhrat, 2026-11-23)
  if (activeTab === 'admin') {
    return (
      <Suspense fallback={<PanelFallback />}>
        <BozorkomPage />
      </Suspense>
    );
  }

  return (
    <CartContext.Provider value={cartApi}>
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-900">
      
      {/* 1. TOP NAVBAR (Pixel-Perfect MedBaza Style) */}
      <Navbar 
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setSelectedProduct(null);
          setSearchQuery('');
          if (tab === 'market') {
            handleGoHome();
          } else {
            setActiveTab(tab);
          }
        }}
        cartItemsCount={cartItemsCount}
        savedItemsCount={savedProductIds.length}
        onOpenCart={() => setCartDrawerOpen(true)}
        selectedStore={selectedStore}
        onBackToStores={handleGoHome}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        onOpenCatalogDrawer={() => {
          setSelectedProduct(null);
          setActiveTab('catalog');
        }}
      />

      {/* 2. MAIN APP CONTENT CONTAINER */}
      {/* ACTIVE ORDER LIVE TRACKER BANNER */}
      {activeOrderNumber && ['market', 'catalog', 'saved'].includes(activeTab) && !selectedProduct && (
        <div className="bozor-container" style={{ paddingTop: '8px', paddingBottom: '0' }}>
          <div 
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('orders');
            }}
            style={{
              background: 'linear-gradient(135deg, #0b2440 0%, #12355b 100%)',
              color: '#ffffff',
              padding: '10px 14px',
              borderRadius: '14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(18,53,91,0.25)',
              border: '1px solid #1f8a8a'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                background: 'rgba(255,255,255,0.2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.1rem'
              }}>
                🛵
              </div>
              <div>
                <div style={{ fontSize: '0.84rem', fontWeight: 800 }}>
                  {t('tracker.title')}: #{activeOrderNumber}
                </div>
                <div style={{ fontSize: '0.72rem', color: '#e9c46a' }}>
                  {statusTitle(activeOrderStatus, language)}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <ChevronRight size={18} color="#e9c46a" />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveOrderNumber('');
                  try { localStorage.removeItem('yunusobod_last_order'); } catch {}
                }}
                style={{
                  background: 'rgba(255,255,255,0.15)',
                  border: 'none',
                  color: '#ffffff',
                  borderRadius: '50%',
                  width: '22px',
                  height: '22px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  padding: 0
                }}
                title="Скрыть"
              >
                <X size={12} />
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 w-full">
        <div className="bozor-container">
          
          {searching && !selectedProduct ? (
            <SearchResults
              query={searchQuery}
              products={products}
              stores={stores}
              onClear={() => setSearchQuery('')}
              onSelectStore={(store) => {
                setSearchQuery('');
                setActiveTab('market');
                setSelectedStore(store);
                window.scrollTo(0, 0);
              }}
              onAddToCart={handleAddToCart}
              onOpenMediaModal={setSelectedProduct}
              savedProductIds={savedProductIds}
              onToggleSave={handleToggleSave}
            />
          ) : (
            <>
              {/* VIEW A0: "Sotuvchi" page — cart, seller and porter entries */}
              {activeTab === 'seller' && (
                <Suspense fallback={<PanelFallback />}>
                  <SellerHub
                    cartItemsCount={cartItemsCount}
                    cartTotal={cartTotal}
                    onOpenCart={() => setCartDrawerOpen(true)}
                    onOpenSellerCabinet={() => setActiveTab('seller_cabinet')}
                    onOpenRole={(role) => { setActiveTab(role); window.scrollTo(0, 0); }}
                  />
                </Suspense>
              )}

              {/* VIEW A: SELLER MANAGEMENT PANEL (PIN-protected) */}
              {activeTab === 'seller_cabinet' && !sellerUnlocked && (
                <Suspense fallback={<PanelFallback />}>
                  <SellerLogin
                    onSignedIn={() => setSellerUnlocked(true)}
                    onCancel={() => setActiveTab('seller')}
                    onOpenPorter={() => setActiveTab('porter')}
                  />
                </Suspense>
              )}
              {activeTab === 'seller_cabinet' && sellerUnlocked && (
                <Suspense fallback={<PanelFallback />}>
                  <SellerPanel 
                    onProductPriceUpdated={loadInitialData}
                    onBackToMarket={() => setActiveTab('seller')}
                    onSignOut={() => {
                      setSellerUnlocked(false);
                      setActiveTab('seller');
                    }}
                  />
                </Suspense>
              )}

              {/* VIEW A2: ARAVACHI (BAZAAR PORTER) PANEL */}
              {activeTab === 'porter' && (
                <Suspense fallback={<PanelFallback />}>
                  <PorterPanel onBackToMarket={() => setActiveTab('seller')} />
                </Suspense>
              )}
              {activeTab === 'taxi' && (
                <Suspense fallback={<PanelFallback />}>
                  <TaxiPanel onBackToMarket={() => setActiveTab('seller')} />
                </Suspense>
              )}
              {activeTab === 'pattachi' && (
                <Suspense fallback={<PanelFallback />}>
                  <PattachiPanel onBackToMarket={() => setActiveTab('seller')} />
                </Suspense>
              )}
              {activeTab === 'terms' && <TermsPage onBack={() => { setActiveTab('market'); window.scrollTo(0, 0); }} />}

              {/* VIEW B: ORDER TRACKER */}
              {activeTab === 'orders' && (
                <OrderTracker 
                  initialOrderNumber={activeOrderNumber}
                  onBackToMarket={() => setActiveTab('market')}
                  onOrderNotFound={() => {
                    setActiveOrderNumber('');
                    try { localStorage.removeItem('yunusobod_last_order'); } catch {}
                  }}
                />
              )}

              {/* VIEW C: SAVED / WISHLIST ITEMS */}
              {activeTab === 'saved' && (
                <SavedView 
                  savedProducts={savedProducts}
                  onAddToCart={handleAddToCart}
                  onOpenMediaModal={setSelectedProduct}
                  savedProductIds={savedProductIds}
                  onToggleSave={handleToggleSave}
                  onBackToMarket={() => setActiveTab('market')}
                />
              )}

              {/* VIEW D: FULL CATALOG VIEW */}
              {activeTab === 'catalog' && (
                <CatalogView 
                  categories={categories}
                  products={products}
                  activeCategory={activeCategory}
                  onSelectCategory={setActiveCategory}
                  onGoHome={handleGoHome}
                  onAddToCart={handleAddToCart}
                  onOpenMediaModal={setSelectedProduct}
                  savedProductIds={savedProductIds}
                  onToggleSave={handleToggleSave}
                  onSelectStore={(store) => {
                    setSelectedStore(store);
                    setActiveTab('market');
                    window.scrollTo(0, 0);
                  }}
                />
              )}

              {/* VIEW E: MAIN BAZAAR HOMEPAGE */}
              {activeTab === 'market' && (
                <>
                  {selectedStore ? (
                    /* STORE DETAIL VIEW (e.g. Karen Aka Meat Stall) */
                    <StoreDetailView 
                      store={selectedStore}
                      products={selectedStore.products?.length > 0 ? selectedStore.products : products.filter((p) => p.store_id === selectedStore.id)}
                      onBack={() => {
                        setSelectedStore(null);
                        window.scrollTo(0, 0);
                      }}
                      onAddToCart={handleAddToCart}
                      onOpenMediaModal={setSelectedProduct}
                    />
                  ) : (
                    /* BAZAAR MAIN STOREFRONT */
                    <div className="animate-fade">
                      
                      {/* 1. «O'zbek naqshi» greeting, then where we deliver and how fast */}
                      <WelcomeHero />
                      <AddressBar />

                      {/* 3. Big photo cards for bazaar sections */}
                      <CategoryGrid
                        categories={categories}
                        products={products}
                        onSelectCategory={(slug) => {
                          setActiveCategory(slug);
                          setActiveTab('catalog');
                        }}
                      />

                      {/* 3. Categorized Sections with Themed Banners (MoboSELL / Uzum layout) */}
                      <CategorizedSections 
                        products={products}
                        categories={categories}
                        onAddToCart={handleAddToCart}
                        onOpenMediaModal={setSelectedProduct}
                        savedProductIds={savedProductIds}
                        onToggleSave={handleToggleSave}
                      />

                      {/* 4. Trusted Bazaar Stalls / Stores Grid */}
                      <StoreSelector 
                        stores={stores}
                        selectedStore={selectedStore}
                        onSelectStore={(store) => {
                          setSelectedStore(store);
                          window.scrollTo(0, 0);
                        }}
                      />

                      {/* 5. Real customer reviews (shown after the first one) */}
                      <ReviewsSection />

                    </div>
                  )}
                </>
              )}
            </>
          )}

        </div>
      </main>

      {/* Footer only on the website, never inside the bot (Shuhrat, 2026-11-23) */}
      {!getTelegramInitData() && <Footer 
        onNavigateCatalog={() => setActiveTab('catalog')}
        onNavigateSaved={() => setActiveTab('saved')}
        onNavigateSeller={() => setActiveTab('seller')}
        onNavigatePorter={() => setActiveTab('porter')}
        onNavigateOrders={() => setActiveTab('orders')}
        onNavigateTerms={() => { setActiveTab('terms'); window.scrollTo(0, 0); }}
        showTerms={termsOn}
      />}

      <TermsGate hidden={activeTab === 'terms'} onReadAll={() => { setActiveTab('terms'); window.scrollTo(0, 0); }} />

      {/* Floating cart pill (Yandex Go style) */}
      {cartItemsCount > 0 && !cartDrawerOpen && !checkoutModalOpen && !selectedProduct && (
        <button
          type="button"
          className="animate-fade"
          onClick={() => { triggerHaptic('medium'); setCartDrawerOpen(true); }}
          style={{ position: 'fixed', right: 14, bottom: 'calc(84px + env(safe-area-inset-bottom))', zIndex: 60, height: 56, padding: '0 20px', borderRadius: 28, background: '#12355b', color: '#ffffff', border: '2px solid #e9c46a', fontSize: 17, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 10, boxShadow: '0 6px 20px rgba(18,53,91,0.35)', cursor: 'pointer' }}
        >
          {Math.round(cartTotal).toLocaleString()} {language === 'ru' ? 'сум' : (language === 'en' ? 'UZS' : "so'm")}
          <span style={{ position: 'relative', display: 'flex' }}>
            <ShoppingBag size={22} />
            <span style={{ position: 'absolute', top: -7, right: -9, minWidth: 18, height: 18, padding: '0 4px', boxSizing: 'border-box', borderRadius: 9, background: '#e9c46a', color: '#12355b', fontSize: 11, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{cartItemsCount}</span>
          </span>
        </button>
      )}

      {/* 3. MOBILE BOTTOM NAV (Floating Blur Bar) */}
      <MobileBottomNav 
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setSelectedProduct(null);
          setSearchQuery('');
          if (tab === 'market') {
            handleGoHome();
          } else {
            setActiveTab(tab);
          }
        }}
        cartItemsCount={cartItemsCount}
        savedItemsCount={savedProductIds.length}
        onOpenCart={() => setCartDrawerOpen(true)}
        onBackToStores={handleGoHome}
        onGoHome={handleGoHome}
      />

      {/* 4. CART DRAWER */}
      {cartDrawerOpen && (
        <Suspense fallback={null}>
          <CartDrawer 
            isOpen={cartDrawerOpen}
            onClose={() => setCartDrawerOpen(false)}
            cart={cart}
            onUpdateQuantity={handleUpdateCartQuantity}
            onRemoveItem={handleRemoveFromCart}
            onClearCart={handleClearCart}
            onCheckout={() => {
              setCartDrawerOpen(false);
              setCheckoutModalOpen(true);
            }}
            pickerNotes={pickerNotes}
            setPickerNotes={setPickerNotes}
            products={products}
            onOpenProduct={setSelectedProduct}
          />
        </Suspense>
      )}

      {/* 5. CHECKOUT MODAL */}
      {checkoutModalOpen && (
        <Suspense fallback={null}>
          <CheckoutModal 
            isOpen={checkoutModalOpen}
            onClose={() => setCheckoutModalOpen(false)}
            cart={cart}
            pickerNotes={pickerNotes}
            grandTotal={cartTotal + (cartTotal > 0 ? 15000 : 0)}
            onOrderSuccess={(orderNum) => {
              setCheckoutModalOpen(false);
              // Go straight to live tracking, even if the order started from a product page
              setSelectedProduct(null);
              setSelectedStore(null);
              setActiveOrderNumber(orderNum);
              setActiveOrderStatus('pending');
              rememberMyOrder(orderNum);
              try {
                localStorage.setItem('yunusobod_last_order', orderNum);
              } catch {}
              handleClearCart();
              setActiveTab('orders');
            }}
          />
        </Suspense>
      )}

      {/* Product sheet (Yandex Go style) */}
      {selectedProduct && (
        <ProductSheet
          product={selectedProduct}
          store={stores.find((st) => st.id === selectedProduct.store_id) || null}
          otherProducts={products}
          categoryName={(() => {
            const cat = categories.find((c) => c.slug === selectedProduct.category_slug);
            return cat ? getLocalized(cat, 'name').replace(/^\p{Extended_Pictographic}\s*/u, '') : null;
          })()}
          isSaved={savedProductIds.includes(selectedProduct.id)}
          savedProductIds={savedProductIds}
          onToggleSave={handleToggleSave}
          onClose={() => setSelectedProduct(null)}
          onSelectProduct={setSelectedProduct}
          onOpenStore={(store) => {
            setSelectedProduct(null);
            setCartDrawerOpen(false);
            setSelectedStore(store);
            setActiveTab('market');
          }}
        />
      )}

      {/* 6. PRODUCT DETAILS (UZUM MARKET STYLE) MODAL */}
      {selectedMediaProduct && (
        <Suspense fallback={null}>
          <ProductMediaModal 
            isOpen={Boolean(selectedMediaProduct)}
            product={selectedMediaProduct}
            onClose={() => setSelectedMediaProduct(null)}
            onAddToCart={(p, qty) => {
              handleAddToCart(p, qty);
            }}
            isSaved={selectedMediaProduct ? savedProductIds.includes(selectedMediaProduct.id) : false}
            onToggleSave={handleToggleSave}
          />
        </Suspense>
      )}

    </div>
    </CartContext.Provider>
  );
}
