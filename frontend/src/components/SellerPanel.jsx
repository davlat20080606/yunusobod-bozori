import React, { useState, useEffect } from 'react';
import SellerPromos from './SellerPromos';
import SellerTeam from './SellerTeam';
import SellerStock from './SellerStock';
import SellerOrderBody from './SellerOrderBody';
import SellerDebts from './SellerDebts';
import SellerClients from './SellerClients';
import { newIdsWatcher } from '../services/sound';
import { createPortal } from 'react-dom';
import { useLanguage } from '../i18n/LanguageContext';
import { api, getSellerSession, setSellerSession } from '../services/api';
import { Store, DollarSign, CheckCircle2, ToggleLeft, ToggleRight, RefreshCw, Package, Check, Save, PlusCircle, X, Image, Video, Sparkles, Upload, Lock, ShieldCheck, Camera, LogOut, Settings, Edit3, Trash2 } from 'lucide-react';
import { triggerHaptic } from '../services/telegram';
import { formatUnit } from './ProductCard';
import { UNITS, unitDefaults } from '../services/units';
import { stallLabel, itemName } from '../services/stall';
import { useLive } from '../services/live';

const PHOTO_PRESETS = [
  { name: { uz: "🥩 Go'sht", ru: '🥩 Мясо', en: '🥩 Meat' }, image: '/img/p/ef38b94878f0.jpg', video: '' },
  { name: { uz: '🍅 Sabzavot', ru: '🍅 Овощи', en: '🍅 Vegetables' }, image: '/img/p/66ff63f3f334.jpg', video: '' },
  { name: { uz: '🍈 Meva', ru: '🍈 Фрукты', en: '🍈 Fruit' }, image: '/img/p/d2ef82ecd095.jpg', video: '' },
  { name: { uz: '🥖 Non', ru: '🥖 Выпечка', en: '🥖 Bakery' }, image: '/img/p/f3cdfa490b92.jpg', video: '' },
  { name: { uz: '🥜 Quruq meva', ru: '🥜 Орехи', en: '🥜 Nuts' }, image: '/img/p/4474d3c91c5b.jpg', video: '' },
  { name: { uz: '🧀 Sut mahsulotlari', ru: '🧀 Молочка', en: '🧀 Dairy' }, image: '/img/p/1b2087837e43.jpg', video: '' },
  { name: { uz: '🏪 Oziq-ovqat', ru: '🏪 Продукты', en: '🏪 Grocery' }, image: '/img/p/b2fb288e8c9b.jpg', video: '' },
];

// Messages the seller cabinet shows outside the shared dictionaries
const MSG = {
  video_failed: { uz: 'Videoni yuklab bo\'lmadi', ru: 'Не удалось загрузить видео', en: 'Could not upload the video' },
  price_failed: { uz: 'Narxni saqlab bo\'lmadi', ru: 'Не удалось сохранить цену', en: 'Could not save the price' },
  error: { uz: 'Xatolik yuz berdi', ru: 'Произошла ошибка', en: 'Something went wrong' },
  added: { uz: 'qo\'shildi!', ru: 'добавлен!', en: 'added!' },
  no_orders: {
    uz: "Hozircha yangi buyurtmalar yo'q. Xaridorlar buyurtma berishi bilan bu yerda va Telegramda ko'rinadi!",
    ru: 'Новых заказов пока нет. Как только покупатели закажут, заказ появится здесь и в Telegram!',
    en: 'No new orders yet. As soon as customers order, you will see it here and in Telegram!',
  },
  pin_example: { uz: 'Masalan: 2222', ru: 'Например: 2222', en: 'For example: 2222' },
};

export default function SellerPanel({ onProductPriceUpdated, onBackToMarket, onSignOut }) {
  const { getLocalized, t, language } = useLanguage();
  const msg = (key) => MSG[key][language] || MSG[key].uz;
  const [selectedStoreId, setSelectedStoreId] = useState(null);
  const [storeData, setStoreData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [editingPrices, setEditingPrices] = useState({});
  const [successMsg, setSuccessMsg] = useState('');
  const [incomingOrders, setIncomingOrders] = useState([]);

  // Monetization Modals

  // Categories for store/product editing
  const [categories, setCategories] = useState([]);

  // Store Edit Settings Modal
  const [showEditStoreModal, setShowEditStoreModal] = useState(false);
  const [editStoreForm, setEditStoreForm] = useState({
    name_uz: '',
    owner_name: '',
    owner_phone: '',
    stall_number: '',
    category_slug: '',
    description_uz: '',
    banner_url: '',
    avatar_url: '',
    payment_card: '',
    pin: ''
  });
  const [bannerUploading, setBannerUploading] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [editStoreLoading, setEditStoreLoading] = useState(false);

  // Edit Existing Product Modal (full edit + photo replace/remove)
  const [editingProduct, setEditingProduct] = useState(null);
  const [editProductForm, setEditProductForm] = useState({
    name_uz: '',
    category_slug: 'meat',
    price: '',
    unit: 'kg',
    min_weight: 0.5,
    step_weight: 0.5,
    description_uz: '',
    image_url: '',
    video_url: ''
  });
  const [editProdImageUploading, setEditProdImageUploading] = useState(false);
  const [editProdVideoUploading, setEditProdVideoUploading] = useState(false);
  const [editProductLoading, setEditProductLoading] = useState(false);

  // Add Product Modal & Media Upload
  const [showAddProductModal, setShowAddProductModal] = useState(false);
  const [productForm, setProductForm] = useState({
    name_uz: '',
    name_ru: '',
    category_slug: 'meat',
    price: '',
    unit: 'kg',
    min_weight: 0.5,
    step_weight: 0.5,
    stock_count: '',
    image_url: PHOTO_PRESETS[0].image,
    video_url: PHOTO_PRESETS[0].video,
    description_uz: '',
    description_ru: ''
  });
  const [imageUploading, setImageUploading] = useState(false);
  const [videoUploading, setVideoUploading] = useState(false);
  const [addProductLoading, setAddProductLoading] = useState(false);

  // The signed-in seller only ever sees their own stall
  useEffect(() => {
    const session = getSellerSession();
    if (session?.store?.id) selectStore(session.store.id);
    api.getCategories().then(setCategories).catch(() => {});
  }, []);

  const selectStore = async (storeId) => {
    setSelectedStoreId(storeId);
    setLoading(true);
    try {
      const data = await api.getMyStoreDashboard();
      setStoreData(data);
      
      // Pre-fill edit form
      setEditStoreForm({
        name_uz: data.store.name_uz || '',
        owner_name: data.store.owner_name || '',
        owner_phone: data.store.owner_phone || '',
        stall_number: data.store.stall_number || '',
        category_slug: data.store.category_slug || '',
        description_uz: data.store.description_uz || '',
        banner_url: data.store.banner_url || '',
        avatar_url: data.store.avatar_url || '',
        payment_card: data.payment_card || '',
        pin: ''
      });
      setProductForm(prev => ({ ...prev, category_slug: data.store.category_slug || prev.category_slug }));

      const initialPrices = {};
      data.products.forEach(p => {
        initialPrices[p.id] = p.price;
      });
      setEditingPrices(initialPrices);

      const orders = await api.getStoreOrders();
      setIncomingOrders(orders);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const [watchNew] = useState(() => newIdsWatcher());
  // A new order rings, so a seller with busy hands hears it
  const reloadOrders = () => api.getStoreOrders().then((list) => { setIncomingOrders(list); watchNew(list.map((o) => o.id)); }).catch(() => {});

  // New orders and other stalls' progress arrive while the cabinet is open
  const live = useLive(selectedStoreId ? [`store:${selectedStoreId}`] : [], reloadOrders);
  useEffect(() => {
    if (!selectedStoreId) return undefined;
    const timer = setInterval(reloadOrders, live ? 60000 : 20000);
    return () => clearInterval(timer);
  }, [selectedStoreId, live]);

  const handleLogout = () => {
    setSellerSession(null);
    if (onSignOut) onSignOut();
    else if (onBackToMarket) onBackToMarket();
  };

  // Direct Gallery / Camera Image Upload Handler
  const handleImageFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImageUploading(true);
    try {
      const res = await api.uploadMedia(file);
      triggerHaptic('light');
      setProductForm(prev => ({ ...prev, image_url: res.url }));
    } catch (err) {
      const reader = new FileReader();
      reader.onload = () => {
        setProductForm(prev => ({ ...prev, image_url: reader.result }));
      };
      reader.readAsDataURL(file);
    } finally {
      setImageUploading(false);
    }
  };

  // Direct Gallery / Camera Video Upload Handler
  const handleVideoFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setVideoUploading(true);
    try {
      const res = await api.uploadMedia(file);
      triggerHaptic('light');
      setProductForm(prev => ({ ...prev, video_url: res.url }));
    } catch (err) {
      alert(msg('video_failed'));
    } finally {
      setVideoUploading(false);
    }
  };

  const handlePriceChange = (productId, newPrice) => {
    setEditingPrices(prev => ({
      ...prev,
      [productId]: Number(newPrice)
    }));
  };

  const handleSavePrice = async (productId) => {
    triggerHaptic('medium');
    const newPrice = editingPrices[productId];
    try {
      await api.updateProductPrice(productId, newPrice);
      setSuccessMsg(`${t('seller.price_updated_success')} (${newPrice.toLocaleString()} UZS)`);
      setTimeout(() => setSuccessMsg(''), 2500);
      if (onProductPriceUpdated) onProductPriceUpdated();
    } catch (e) {
      alert(msg('price_failed'));
    }
  };

  const handleToggleStock = async (product) => {
    triggerHaptic('light');
    try {
      const res = await api.toggleProductAvailability(product.id, !product.is_available);
      setStoreData(prev => ({
        ...prev,
        products: prev.products.map(p => p.id === product.id ? { ...p, is_available: res.is_available } : p)
      }));
      if (onProductPriceUpdated) onProductPriceUpdated();
    } catch (e) {
      console.error(e);
    }
  };

  const handleToggleStoreStatus = async () => {
    triggerHaptic('medium');
    try {
      const res = await api.toggleStoreStatus();
      setStoreData(prev => ({
        ...prev,
        store: { ...prev.store, is_open: res.is_open }
      }));
    } catch (e) {
      console.error(e);
    }
  };

  // Stall Banner / Avatar Image Upload Handler
  const handleStoreImageFileChange = async (field, e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const setBusy = field === 'banner_url' ? setBannerUploading : setAvatarUploading;
    setBusy(true);
    try {
      const res = await api.uploadMedia(file);
      triggerHaptic('light');
      setEditStoreForm(prev => ({ ...prev, [field]: res.url }));
    } catch (err) {
      alert(err.message || msg('error'));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  // Edit Existing Product Modal Handlers
  const openEditProductModal = (product) => {
    setEditingProduct(product);
    setEditProductForm({
      name_uz: product.name_uz || '',
      category_slug: product.category_slug || storeData?.store?.category_slug || 'meat',
      price: String(product.price ?? ''),
      unit: product.unit || 'kg',
      min_weight: product.min_weight ?? 0.5,
      step_weight: product.step_weight ?? 0.5,
      description_uz: product.description_uz || '',
      image_url: product.image_url || '',
      video_url: product.video_url || ''
    });
  };

  const handleEditProductImageChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEditProdImageUploading(true);
    try {
      const res = await api.uploadMedia(file);
      triggerHaptic('light');
      setEditProductForm(prev => ({ ...prev, image_url: res.url }));
    } catch (err) {
      alert(err.message || msg('error'));
    } finally {
      setEditProdImageUploading(false);
      e.target.value = '';
    }
  };

  const handleEditProductVideoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEditProdVideoUploading(true);
    try {
      const res = await api.uploadMedia(file);
      triggerHaptic('light');
      setEditProductForm(prev => ({ ...prev, video_url: res.url }));
    } catch (err) {
      alert(msg('video_failed'));
    } finally {
      setEditProdVideoUploading(false);
      e.target.value = '';
    }
  };

  const handleEditProductSubmit = async (e) => {
    e.preventDefault();
    if (!editingProduct) return;
    setEditProductLoading(true);
    try {
      const res = await api.updateProduct(editingProduct.id, {
        name_uz: editProductForm.name_uz,
        name_ru: editProductForm.name_uz,
        category_slug: editProductForm.category_slug,
        price: Number(editProductForm.price),
        unit: editProductForm.unit,
        min_weight: Number(editProductForm.min_weight),
        step_weight: Number(editProductForm.step_weight),
        description_uz: editProductForm.description_uz,
        description_ru: editProductForm.description_uz,
        image_url: editProductForm.image_url,
        video_url: editProductForm.video_url
      });
      triggerHaptic('success');
      setStoreData(prev => ({
        ...prev,
        products: prev.products.map(p => p.id === editingProduct.id ? res.product : p)
      }));
      setEditingPrices(prev => ({ ...prev, [editingProduct.id]: res.product.price }));
      setEditingProduct(null);
      setSuccessMsg(`✅ "${getLocalized(res.product, 'name')}" ${language === 'ru' ? 'обновлён' : (language === 'en' ? 'updated' : 'yangilandi')}`);
      setTimeout(() => setSuccessMsg(''), 3000);
      if (onProductPriceUpdated) onProductPriceUpdated();
    } catch (err) {
      alert(err.message || msg('error'));
    } finally {
      setEditProductLoading(false);
    }
  };

  const handleEditStoreSubmit = async (e) => {
    e.preventDefault();
    if (!selectedStoreId) return;
    setEditStoreLoading(true);
    try {
      const payload = {
        name_uz: editStoreForm.name_uz,
        name_ru: editStoreForm.name_uz,
        owner_name: editStoreForm.owner_name,
        owner_phone: editStoreForm.owner_phone,
        stall_number: editStoreForm.stall_number,
        description_uz: editStoreForm.description_uz,
        description_ru: editStoreForm.description_uz,
        banner_url: editStoreForm.banner_url,
        avatar_url: editStoreForm.avatar_url,
        payment_card: editStoreForm.payment_card || ''
      };
      if (editStoreForm.category_slug) payload.category_slug = editStoreForm.category_slug;
      if (editStoreForm.pin) payload.pin = editStoreForm.pin;

      const res = await api.updateStoreProfile(payload);
      triggerHaptic('success');
      setShowEditStoreModal(false);
      setStoreData(prev => ({ ...prev, store: res.store, payment_card: res.payment_card ?? prev.payment_card }));
      setEditStoreForm(f => ({
        ...f,
        banner_url: res.store.banner_url || '',
        avatar_url: res.store.avatar_url || '',
        payment_card: res.payment_card ?? f.payment_card,
        pin: ''
      }));
      // A new PIN comes with a new session token
      const session = getSellerSession();
      setSellerSession({ ...session, store: res.store, token: res.token || session?.token });
      setSuccessMsg(`✅ Ma'lumotlar saqlandi: ${res.store.owner_name} (${res.store.owner_phone})`);
      setTimeout(() => setSuccessMsg(''), 3500);
      if (onProductPriceUpdated) onProductPriceUpdated();
    } catch (err) {
      alert(err.message || msg('error'));
    } finally {
      setEditStoreLoading(false);
    }
  };

  const handleAddProductSubmit = async (e) => {
    e.preventDefault();
    if (!selectedStoreId) return;
    setAddProductLoading(true);
    try {
      const res = await api.createProduct({
        ...productForm,
        price: Number(productForm.price),
        min_weight: Number(productForm.min_weight),
        step_weight: Number(productForm.step_weight),
        stock_count: String(productForm.stock_count).trim() === '' ? null : Number(String(productForm.stock_count).replace(',', '.'))
      });
      triggerHaptic('success');
      setShowAddProductModal(false);
      await selectStore(selectedStoreId);
      setSuccessMsg(`🎉 "${getLocalized(res.product, 'name')}" ${msg('added')}`);
      setTimeout(() => setSuccessMsg(''), 3000);
      if (onProductPriceUpdated) onProductPriceUpdated();
    } catch (err) {
      alert(err.message || msg('error'));
    } finally {
      setAddProductLoading(false);
    }
  };

  // SELLER DASHBOARD (shown after SellerLogin)

  // 2. AUTHENTICATED SELLER DASHBOARD
  return (
    <div className="bozor-container animate-fade" style={{ paddingTop: '20px' }}>
      {/* Seller Header */}
      <div 
        style={{
          background: 'linear-gradient(135deg, #1e293b, #0f172a)',
          color: '#ffffff',
          borderRadius: 'var(--radius-lg)',
          padding: '24px',
          marginBottom: '24px',
          boxShadow: 'var(--shadow-md)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#f59e0b', color: '#000', padding: '3px 10px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 800, marginBottom: '8px' }}>
              🏪 {t('seller.title')}
            </div>
            <h2 style={{ fontSize: '1.45rem', fontWeight: 800 }}>{t('seller.panel_title')}</h2>
            <p style={{ fontSize: '0.85rem', color: '#94a3b8' }}>{t('seller.desc')}</p>
          </div>

          {/* Quick Actions & Logout */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {storeData?.store && (
              <span style={{ background: '#334155', color: '#ffffff', padding: '8px 12px', borderRadius: '10px', fontSize: '0.85rem', fontWeight: 700 }}>
                {stallLabel(storeData.store.stall_number, language)} — {getLocalized(storeData.store, 'name')}
              </span>
            )}

            <button 
              onClick={handleLogout}
              style={{ background: '#475569', color: '#fff', border: 'none', padding: '8px 12px', borderRadius: '10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.8rem' }}
              title={t('seller.logout')}
            >
              <LogOut size={16} />
              <span>{t('seller.logout')}</span>
            </button>
          </div>
        </div>
      </div>

      {successMsg && (
        <div style={{ padding: '12px 18px', background: '#dcfce7', color: '#15803d', borderRadius: '10px', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
          <CheckCircle2 size={18} />
          <span>{successMsg}</span>
        </div>
      )}

      {storeData && (
        <div>
          {/* Store Info Banner, Settings Button & Open/Close Switch */}
          <div 
            style={{
              background: '#ffffff',
              border: '1px solid var(--border-color)',
              borderRadius: 'var(--radius-md)',
              padding: '16px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '24px',
              flexWrap: 'wrap',
              gap: '12px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
              <div style={{ position: 'relative', width: '76px', height: '56px', borderRadius: '10px', overflow: 'hidden', border: '1px solid #e2e8f0', flexShrink: 0, background: '#f8fafc' }}>
                <img
                  src={storeData.store.banner_url || '/img/p/b2fb288e8c9b.jpg'}
                  alt={getLocalized(storeData.store, 'name')}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              </div>
              <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 800 }}>{getLocalized(storeData.store, 'name')}</h3>
                {/* Only the owner edits the stall profile, photos and PIN; helpers sell */}
                {getSellerSession()?.role !== 'helper' && (
                <button
                  onClick={() => setShowEditStoreModal(true)}
                  style={{
                    background: '#f1f5f9',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    padding: '4px 10px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    color: '#0f172a',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    cursor: 'pointer'
                  }}
                  title={t('seller.edit_profile')}
                >
                  <Camera size={13} />
                  <span>{language === 'ru' ? 'Профиль и фото' : (language === 'en' ? 'Profile & photo' : 'Profil va rasm')}</span>
                </button>
                )}
              </div>
              <div style={{ fontSize: '0.85rem', color: '#64748b', marginTop: '4px' }}>
                📍 {stallLabel(storeData.store.stall_number, language)} | 👤 <strong>{storeData.store.owner_name}</strong> ({storeData.store.owner_phone})
              </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
              <button 
                onClick={() => setShowAddProductModal(true)}
                style={{
                  background: '#047857',
                  color: '#ffffff',
                  border: 'none',
                  padding: '8px 16px',
                  borderRadius: '10px',
                  fontWeight: 700,
                  fontSize: '0.85rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer'
                }}
              >
                <PlusCircle size={16} />
                <span>{t('seller.add_product')}</span>
              </button>

              <button 
                onClick={handleToggleStoreStatus}
                style={{
                  background: storeData.store.is_open ? '#10b981' : '#ef4444',
                  color: '#ffffff',
                  border: 'none',
                  padding: '8px 16px',
                  borderRadius: '10px',
                  fontWeight: 700,
                  fontSize: '0.85rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer'
                }}
              >
                {storeData.store.is_open ? t('seller.store_open') : t('seller.store_closed')}
              </button>
            </div>
          </div>

          <SellerDebts language={language} isOwner={getSellerSession()?.role !== 'helper'} />

          <SellerClients language={language} />

          <SellerStock language={language} products={storeData.products} onSaved={(products) => setStoreData((prev) => ({ ...prev, products }))} />

          {/* Products & Real-time Price Management */}
          <div className="section-header">
            <h3>{t('seller.my_products')} ({storeData.products.length})</h3>
            <span style={{ fontSize: '0.82rem', color: '#64748b' }}>{t('seller.price_hint')}</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))', gap: '16px', marginBottom: '36px' }}>
            {storeData.products.map(product => {
              const currentEditPrice = editingPrices[product.id] ?? product.price;
              const hasChanged = currentEditPrice !== product.price;

              return (
                <div 
                  key={product.id}
                  style={{
                    background: '#ffffff',
                    border: `1.5px solid ${hasChanged ? '#f59e0b' : '#e2e8f0'}`,
                    borderRadius: 'var(--radius-md)',
                    padding: '16px',
                    boxShadow: 'var(--shadow-sm)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px'
                  }}
                >
                  <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                    <img 
                      src={product.image_url} 
                      alt={getLocalized(product, 'name')}
                      style={{ width: '60px', height: '60px', borderRadius: '10px', objectFit: 'cover' }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h4 style={{ fontSize: '0.95rem', fontWeight: 700 }}>{getLocalized(product, 'name')}</h4>
                      <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                        {t('seller.current_price')}: <strong style={{ color: '#064e3b' }}>{product.price.toLocaleString()} UZS</strong> / {formatUnit(product.unit, language)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditProductModal(product)}
                      style={{
                        background: '#f1f5f9',
                        border: '1px solid #cbd5e1',
                        borderRadius: '8px',
                        padding: '6px 10px',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        color: '#334155',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        cursor: 'pointer',
                        flexShrink: 0
                      }}
                      title={language === 'ru' ? 'Изменить товар и фото' : (language === 'en' ? 'Edit product & photo' : 'Mahsulot va rasmni tahrirlash')}
                    >
                      <Edit3 size={13} />
                      <span>{language === 'ru' ? 'Изм.' : (language === 'en' ? 'Edit' : 'Tahrir')}</span>
                    </button>
                  </div>

                  {/* Price input field & Quick Controls */}
                  <div>
                    <label className="form-label" style={{ fontSize: '0.78rem' }}>{t('seller.new_price')} / {formatUnit(product.unit, language)}:</label>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input 
                        type="number"
                        className="form-input"
                        value={currentEditPrice}
                        onChange={(e) => handlePriceChange(product.id, e.target.value)}
                        style={{ fontWeight: 800, color: '#064e3b', fontSize: '1.05rem' }}
                      />

                      <button 
                        className="add-cart-btn"
                        onClick={() => handleSavePrice(product.id)}
                        style={{
                          width: 'auto',
                          padding: '0 16px',
                          background: hasChanged ? '#f59e0b' : '#047857',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        <Save size={16} />
                        <span>{t('seller.save')}</span>
                      </button>
                    </div>
                  </div>

                  {/* Stock Availability Toggle */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: product.is_available ? '#059669' : '#94a3b8' }}>
                      {product.is_available ? `✅ ${t('seller.status_in_stock')}` : `❌ ${t('seller.status_out_of_stock')}`}
                    </span>
                    <button 
                      onClick={() => handleToggleStock(product)}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '0.8rem', color: '#3b82f6', fontWeight: 700 }}
                    >
                      {product.is_available ? t('seller.mark_out_of_stock') : t('seller.mark_in_stock')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <SellerPromos language={language} products={storeData?.products || []} />
          <SellerTeam language={language} store={storeData?.store} />

          {/* Incoming Orders Section */}
          <div className="section-header">
            <h3>{t('seller.incoming_orders')} ({incomingOrders.length})</h3>
          </div>

          {incomingOrders.length === 0 ? (
            <div style={{ padding: '32px', textAlign: 'center', background: '#ffffff', borderRadius: '12px', color: '#64748b' }}>
              <Package size={32} style={{ margin: '0 auto 8px', color: '#94a3b8' }} />
              <p>{msg('no_orders')}</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {incomingOrders.map(order => (
                <div 
                  key={order.id}
                  style={{
                    background: '#ffffff',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-md)',
                    padding: '16px',
                    boxShadow: 'var(--shadow-sm)'
                  }}
                >
                  <SellerOrderBody order={order} language={language} onChanged={reloadOrders} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Edit Store Profile Modal (Change Name, Phone, Stall, PIN) */}
      {/* Edit Store Profile Modal (Change Name, Phone, Stall, PIN) */}
      {showEditStoreModal && createPortal(
        <div style={{ position: 'fixed', inset: 0, background: '#ffffff', zIndex: 99999, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '16px', overflowY: 'auto' }} onClick={() => setShowEditStoreModal(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#ffffff', width: '100%', maxWidth: '480px', paddingTop: '10px' }}>
            <div style={{ width: '40px', height: '4px', background: '#e2e8f0', borderRadius: '4px', margin: '0 auto 20px' }} />
            <div className="modal-header" style={{ padding: '0 0 16px 0', background: 'transparent', borderBottom: 'none' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Edit3 size={20} color="#064e3b" />
                <h3>{language === 'ru' ? 'Редактировать магазин / продавца' : (language === 'en' ? 'Edit Store / Seller' : 'Do\'kon / Sotuvchi ma\'lumotlarini tahrirlash')}</h3>
              </div>
              <button className="close-btn" onClick={() => setShowEditStoreModal(false)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleEditStoreSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              <div className="modal-body">
                {/* Stall Main Image (Banner) & Avatar Editor */}
                <div className="form-group">
                  <label className="form-label">
                    {language === 'ru' ? '🖼️ Главное фото прилавка (Баннер)' : (language === 'en' ? '🖼️ Stall Main Image (Banner)' : '🖼️ Rasta asosiy rasmi (Banner)')}
                  </label>
                  <div style={{ position: 'relative', height: '130px', borderRadius: '12px', overflow: 'hidden', border: '1.5px solid #cbd5e1', marginBottom: '10px', background: '#f8fafc' }}>
                    <img
                      src={editStoreForm.banner_url || '/img/p/b2fb288e8c9b.jpg'}
                      alt="Banner"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
                    <label
                      style={{
                        flex: 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        padding: '10px',
                        border: '2px dashed #059669',
                        borderRadius: '10px',
                        background: '#ecfdf5',
                        color: '#064e3b',
                        fontWeight: 700,
                        fontSize: '0.82rem',
                        cursor: 'pointer'
                      }}
                    >
                      <Camera size={16} />
                      <span>{bannerUploading ? (language === 'ru' ? 'Загрузка...' : (language === 'en' ? 'Uploading...' : 'Yuklanmoqda...')) : (language === 'ru' ? 'Заменить фото' : (language === 'en' ? 'Replace photo' : 'Rasmni almashtirish'))}</span>
                      <input type="file" accept="image/*" onChange={(e) => handleStoreImageFileChange('banner_url', e)} style={{ display: 'none' }} />
                    </label>
                    <button
                      type="button"
                      onClick={() => setEditStoreForm(prev => ({ ...prev, banner_url: '' }))}
                      style={{
                        padding: '10px 12px',
                        border: '1px solid #fecaca',
                        borderRadius: '10px',
                        background: '#fef2f2',
                        color: '#b91c1c',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                      title={language === 'ru' ? 'Сбросить на стандартное фото раздела' : (language === 'en' ? 'Reset to category default' : "Bo'lim standart rasmiga qaytarish")}
                    >
                      <Trash2 size={15} />
                      <span>{language === 'ru' ? 'Сброс' : (language === 'en' ? 'Reset' : "O'chirish")}</span>
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginBottom: '12px' }}>
                    {PHOTO_PRESETS.map((preset, idx) => (
                      <button
                        type="button"
                        key={idx}
                        onClick={() => setEditStoreForm(prev => ({ ...prev, banner_url: preset.image }))}
                        style={{
                          border: editStoreForm.banner_url === preset.image ? '2px solid #059669' : '1px solid #e2e8f0',
                          background: editStoreForm.banner_url === preset.image ? '#ecfdf5' : '#ffffff',
                          padding: '5px 4px',
                          borderRadius: '8px',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          textAlign: 'center'
                        }}
                      >
                        {preset.name[language] || preset.name.uz}
                      </button>
                    ))}
                  </div>

                  {/* Stall Avatar / Logo */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                    <img
                      src={editStoreForm.avatar_url || '/img/p/b2fb288e8c9b.jpg'}
                      alt="Avatar"
                      style={{ width: '48px', height: '48px', borderRadius: '10px', objectFit: 'cover', border: '1.5px solid #cbd5e1', flexShrink: 0 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0f172a', marginBottom: '4px' }}>
                        {language === 'ru' ? 'Аватар / логотип прилавка' : (language === 'en' ? 'Stall Avatar / Logo' : "Do'kon avatari / logotipi")}
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#047857', cursor: 'pointer' }}>
                          {avatarUploading ? '...' : (language === 'ru' ? '📷 Загрузить' : (language === 'en' ? '📷 Upload' : '📷 Yuklash'))}
                          <input type="file" accept="image/*" onChange={(e) => handleStoreImageFileChange('avatar_url', e)} style={{ display: 'none' }} />
                        </label>
                        <button
                          type="button"
                          onClick={() => setEditStoreForm(prev => ({ ...prev, avatar_url: '' }))}
                          style={{ border: 'none', background: 'transparent', color: '#dc2626', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                        >
                          {language === 'ru' ? 'Сбросить' : (language === 'en' ? 'Reset' : "O'chirish")}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? 'Имя продавца *' : (language === 'en' ? 'Seller Name *' : 'Sotuvchi ismi *')}</label>
                  <input 
                    type="text" 
                    className="form-input"
                    placeholder={language === 'ru' ? 'Например: Карен / Жасур' : (language === 'en' ? 'E.g. Karen / Jasur' : 'Masalan: Karen / Jasur')}
                    value={editStoreForm.owner_name}
                    onChange={(e) => setEditStoreForm({ ...editStoreForm, owner_name: e.target.value })}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? 'Номер телефона *' : (language === 'en' ? 'Phone Number *' : 'Telefon raqam *')}</label>
                  <input 
                    type="tel" 
                    className="form-input"
                    placeholder="+998 90 987-65-43"
                    value={editStoreForm.owner_phone}
                    onChange={(e) => setEditStoreForm({ ...editStoreForm, owner_phone: e.target.value })}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? '💳 Номер карты (по желанию)' : (language === 'en' ? '💳 Card number (optional)' : '💳 Karta raqami (ixtiyoriy)')}</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    data-testid="seller-card"
                    className="form-input"
                    placeholder="8600 0000 0000 0000"
                    value={editStoreForm.payment_card}
                    onChange={(e) => setEditStoreForm({ ...editStoreForm, payment_card: e.target.value })}
                  />
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                    {language === 'ru' ? 'Покупатели вашей расты увидят его в своём заказе и смогут перевести вам напрямую. Бот в оплате не участвует.' : (language === 'en' ? 'Your customers see it in their order and can transfer to you directly. The bot takes no part in payment.' : "Rastangiz xaridorlari uni buyurtmasida ko'radi va sizga to'g'ridan-to'g'ri o'tkaza oladi. Bot to'lovda qatnashmaydi.")}
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? 'Название прилавка *' : (language === 'en' ? 'Stall Name *' : 'Do\'kon / Rasta nomi *')}</label>
                  <input 
                    type="text" 
                    className="form-input"
                    placeholder={language === 'ru' ? 'Например: Карен Ака — Отборное мясо' : (language === 'en' ? 'E.g. Karen Aka — Premium Meat' : 'Masalan: Karen Aka — Saralangan Go\'sht')}
                    value={editStoreForm.name_uz}
                    onChange={(e) => setEditStoreForm({ ...editStoreForm, name_uz: e.target.value })}
                    required
                  />
                </div>

                {categories.length > 0 && (
                  <div className="form-group">
                    <label className="form-label">{language === 'ru' ? 'Основной раздел' : (language === 'en' ? 'Main Category' : "Asosiy bo'lim")}</label>
                    <select
                      className="form-select"
                      value={editStoreForm.category_slug}
                      onChange={(e) => setEditStoreForm({ ...editStoreForm, category_slug: e.target.value })}
                    >
                      {categories.map((cat) => (
                        <option key={cat.slug} value={cat.slug}>{getLocalized(cat, 'name')}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? 'Описание прилавка' : (language === 'en' ? 'Stall Description' : 'Rasta haqida qisqacha')}</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder={language === 'ru' ? 'Свежие отборные продукты' : (language === 'en' ? 'Fresh selected products' : 'Yangi saralangan mahsulotlar')}
                    value={editStoreForm.description_uz}
                    onChange={(e) => setEditStoreForm({ ...editStoreForm, description_uz: e.target.value })}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">{language === 'ru' ? 'Ряд & Место *' : (language === 'en' ? 'Stall & Place *' : 'Rasta & Joy *')}</label>
                    <input 
                      type="text" 
                      className="form-input"
                      placeholder={language === 'ru' ? 'Ряд 14, Место №2' : (language === 'en' ? 'Stall 14, Place №2' : 'Rasta 14, Joy №2')}
                      value={editStoreForm.stall_number}
                      onChange={(e) => setEditStoreForm({ ...editStoreForm, stall_number: e.target.value })}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{language === 'ru' ? 'Новый PIN-код (необязательно)' : (language === 'en' ? 'New PIN-code (optional)' : 'Yangi PIN-kod (ixtiyoriy)')}</label>
                    <input 
                      type="password"
                      maxLength="4" 
                      className="form-input"
                      placeholder={msg('pin_example')}
                      value={editStoreForm.pin}
                      onChange={(e) => setEditStoreForm({ ...editStoreForm, pin: e.target.value })}
                    />
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button 
                  type="submit" 
                  className="add-cart-btn"
                  disabled={editStoreLoading || bannerUploading || avatarUploading}
                  style={{ height: '46px' }}
                >
                  {editStoreLoading ? (language === 'ru' ? 'Сохранение...' : (language === 'en' ? 'Saving...' : 'Saqlanmoqda...')) : (language === 'ru' ? '💾 Сохранить изменения' : (language === 'en' ? '💾 Save changes' : '💾 O\'zgarishlarni saqlash'))}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Edit Existing Product Modal (Full Edit + Photo Replace/Remove) */}
      {editingProduct && createPortal(
        <div style={{ position: 'fixed', inset: 0, background: '#ffffff', zIndex: 99999, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '16px', overflowY: 'auto' }} onClick={() => setEditingProduct(null)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#ffffff', width: '100%', maxWidth: '480px', paddingTop: '10px' }}>
            <div style={{ width: '40px', height: '4px', background: '#e2e8f0', borderRadius: '4px', margin: '0 auto 20px' }} />
            <div className="modal-header" style={{ padding: '0 0 16px 0', background: 'transparent', borderBottom: 'none' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Edit3 size={20} color="#064e3b" />
                <h3>{language === 'ru' ? 'Редактировать товар' : (language === 'en' ? 'Edit Product' : 'Mahsulotni tahrirlash')}</h3>
              </div>
              <button className="close-btn" onClick={() => setEditingProduct(null)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleEditProductSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? 'Название товара *' : (language === 'en' ? 'Product Name *' : 'Mahsulot nomi *')}</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editProductForm.name_uz}
                    onChange={(e) => setEditProductForm({ ...editProductForm, name_uz: e.target.value })}
                    required
                  />
                </div>

                {categories.length > 0 && (
                  <div className="form-group">
                    <label className="form-label">{language === 'ru' ? 'Раздел' : (language === 'en' ? 'Category' : "Bo'lim")}</label>
                    <select
                      className="form-select"
                      value={editProductForm.category_slug}
                      onChange={(e) => setEditProductForm({ ...editProductForm, category_slug: e.target.value })}
                    >
                      {categories.map((cat) => (
                        <option key={cat.slug} value={cat.slug}>{getLocalized(cat, 'name')}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">{language === 'ru' ? 'Цена (UZS) *' : (language === 'en' ? 'Price (UZS) *' : 'Narxi (UZS) *')}</label>
                    <input
                      type="number"
                      className="form-input"
                      value={editProductForm.price}
                      onChange={(e) => setEditProductForm({ ...editProductForm, price: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{language === 'ru' ? 'Ед. измерения *' : (language === 'en' ? 'Unit *' : "O'lchov birligi *")}</label>
                    <select
                      className="form-select"
                      value={editProductForm.unit}
                      onChange={(e) => setEditProductForm({ ...editProductForm, unit: e.target.value, ...unitDefaults(e.target.value) })}
                    >
                      {UNITS.map((u) => <option key={u.key} value={u.key}>{formatUnit(u.key, language)}</option>)}
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? 'Описание' : (language === 'en' ? 'Description' : 'Tavsif')}</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editProductForm.description_uz}
                    onChange={(e) => setEditProductForm({ ...editProductForm, description_uz: e.target.value })}
                  />
                </div>

                {/* Product Photo Replace / Remove */}
                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? '📸 Фото товара' : (language === 'en' ? '📸 Product Photo' : '📸 Mahsulot fotosi')}</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                    <img
                      src={editProductForm.image_url || '/img/p/b2fb288e8c9b.jpg'}
                      alt="Product preview"
                      style={{ width: '64px', height: '64px', borderRadius: '10px', objectFit: 'cover', border: '2px solid #059669' }}
                    />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          padding: '8px 10px',
                          border: '2px dashed #059669',
                          borderRadius: '10px',
                          background: '#ecfdf5',
                          color: '#064e3b',
                          fontWeight: 700,
                          fontSize: '0.8rem',
                          cursor: 'pointer'
                        }}
                      >
                        <Camera size={16} />
                        <span>{editProdImageUploading ? (language === 'ru' ? 'Загрузка...' : (language === 'en' ? 'Uploading...' : 'Yuklanmoqda...')) : (language === 'ru' ? 'Заменить фото' : (language === 'en' ? 'Replace photo' : 'Rasmni almashtirish'))}</span>
                        <input type="file" accept="image/*" onChange={handleEditProductImageChange} style={{ display: 'none' }} />
                      </label>
                      <button
                        type="button"
                        onClick={() => setEditProductForm(prev => ({ ...prev, image_url: '' }))}
                        style={{
                          padding: '6px 10px',
                          border: '1px solid #fecaca',
                          borderRadius: '8px',
                          background: '#fef2f2',
                          color: '#b91c1c',
                          fontWeight: 700,
                          fontSize: '0.75rem',
                          cursor: 'pointer'
                        }}
                      >
                        {language === 'ru' ? '🗑 Удалить фото (сброс)' : (language === 'en' ? '🗑 Remove photo (reset)' : "🗑 Rasmni o'chirish")}
                      </button>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                    {PHOTO_PRESETS.map((preset, idx) => (
                      <button
                        type="button"
                        key={idx}
                        onClick={() => setEditProductForm(prev => ({ ...prev, image_url: preset.image }))}
                        style={{
                          border: editProductForm.image_url === preset.image ? '2px solid #059669' : '1px solid #e2e8f0',
                          background: editProductForm.image_url === preset.image ? '#ecfdf5' : '#ffffff',
                          padding: '5px 4px',
                          borderRadius: '8px',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          textAlign: 'center'
                        }}
                      >
                        {preset.name[language] || preset.name.uz}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Product Video Replace / Remove */}
                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? '🎥 Видео товара' : (language === 'en' ? '🎥 Product Video' : '🎥 Mahsulot videosi')}</label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <label
                      style={{
                        flex: 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        padding: '9px',
                        border: '1.5px dashed #3b82f6',
                        borderRadius: '10px',
                        background: '#eff6ff',
                        color: '#1d4ed8',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        cursor: 'pointer'
                      }}
                    >
                      <Video size={16} />
                      <span>{editProdVideoUploading ? '...' : (language === 'ru' ? 'Загрузить видео' : (language === 'en' ? 'Upload video' : 'Video yuklash'))}</span>
                      <input type="file" accept="video/*" onChange={handleEditProductVideoChange} style={{ display: 'none' }} />
                    </label>
                    {editProductForm.video_url && (
                      <button
                        type="button"
                        onClick={() => setEditProductForm(prev => ({ ...prev, video_url: '' }))}
                        style={{
                          padding: '9px 12px',
                          border: '1px solid #fecaca',
                          borderRadius: '10px',
                          background: '#fef2f2',
                          color: '#b91c1c',
                          fontWeight: 700,
                          fontSize: '0.78rem',
                          cursor: 'pointer'
                        }}
                      >
                        {language === 'ru' ? 'Удалить' : (language === 'en' ? 'Remove' : "O'chirish")}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="submit"
                  className="add-cart-btn"
                  disabled={editProductLoading || editProdImageUploading || editProdVideoUploading}
                  style={{ height: '46px' }}
                >
                  {editProductLoading ? (language === 'ru' ? 'Сохранение...' : (language === 'en' ? 'Saving...' : 'Saqlanmoqda...')) : (language === 'ru' ? '💾 Сохранить товар' : (language === 'en' ? '💾 Save product' : '💾 Mahsulotni saqlash'))}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Add New Product Modal with Direct Gallery Upload */}
      {/* Add New Product Modal with Direct Gallery Upload */}
      {showAddProductModal && createPortal(
        <div style={{ position: 'fixed', inset: 0, background: '#ffffff', zIndex: 99999, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '16px', overflowY: 'auto' }} onClick={() => setShowAddProductModal(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#ffffff', width: '100%', maxWidth: '480px', paddingTop: '10px' }}>
            <div style={{ width: '40px', height: '4px', background: '#e2e8f0', borderRadius: '4px', margin: '0 auto 20px' }} />
            <div className="modal-header" style={{ padding: '0 0 16px 0', background: 'transparent', borderBottom: 'none' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <PlusCircle size={20} color="#064e3b" />
                <h3>{language === 'ru' ? 'Добавить товар' : (language === 'en' ? 'Add product' : 'Yangi mahsulot qo\'shish')}</h3>
              </div>
              <button className="close-btn" onClick={() => setShowAddProductModal(false)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAddProductSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? 'Название товара *' : (language === 'en' ? 'Product Name *' : 'Mahsulot nomi *')}</label>
                  <input 
                    type="text" 
                    className="form-input"
                    placeholder={language === 'ru' ? 'Например: Молодая баранина' : (language === 'en' ? 'E.g. Young Mutton' : 'Masalan: Yosh Qo\'y Go\'shti')}
                    value={productForm.name_uz}
                    onChange={(e) => setProductForm({ ...productForm, name_uz: e.target.value, name_ru: e.target.value })}
                    required
                  />
                </div>

                {categories.length > 0 && (
                  <div className="form-group">
                    <label className="form-label">{language === 'ru' ? 'Раздел товара' : (language === 'en' ? 'Product Category' : "Mahsulot bo'limi")}</label>
                    <select
                      className="form-select"
                      value={productForm.category_slug}
                      onChange={(e) => setProductForm({ ...productForm, category_slug: e.target.value })}
                    >
                      {categories.map((cat) => (
                        <option key={cat.slug} value={cat.slug}>{getLocalized(cat, 'name')}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">{language === 'ru' ? 'Цена (UZS) *' : (language === 'en' ? 'Price (UZS) *' : 'Narxi (UZS) *')}</label>
                    <input 
                      type="number" 
                      className="form-input"
                      placeholder="105000"
                      value={productForm.price}
                      onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{language === 'ru' ? 'Ед. измерения *' : (language === 'en' ? 'Unit *' : 'O\'lchov birligi *')}</label>
                    <select 
                      className="form-select"
                      value={productForm.unit}
                      onChange={(e) => setProductForm({ ...productForm, unit: e.target.value, ...unitDefaults(e.target.value) })}
                    >
                      {UNITS.map((u) => <option key={u.key} value={u.key}>{formatUnit(u.key, language)}</option>)}
                    </select>
                  </div>
                </div>
                <div className="form-hint" style={{ margin: '-6px 0 12px', fontSize: '0.78rem', color: '#64748b' }}>
                  {language === 'ru' ? `Цена за 1 ${formatUnit(productForm.unit, language)}. Покупатель увидит: «${Number(productForm.price || 0).toLocaleString()} сум / ${formatUnit(productForm.unit, language)}»` : `1 ${formatUnit(productForm.unit, language)} narxi. Xaridor ko'radi: «${Number(productForm.price || 0).toLocaleString()} so'm / ${formatUnit(productForm.unit, language)}»`}
                </div>

                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? `Сколько на прилавке (${formatUnit(productForm.unit, language)})` : `Rastada qancha bor (${formatUnit(productForm.unit, language)})`}</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    className="form-input"
                    placeholder={language === 'ru' ? 'Например, 20' : 'Masalan, 20'}
                    value={productForm.stock_count}
                    onChange={(e) => setProductForm({ ...productForm, stock_count: e.target.value })}
                  />
                  <div style={{ marginTop: 4, fontSize: '0.75rem', color: '#64748b' }}>
                    {language === 'ru' ? 'Покупатели увидят остаток, а больше этого заказать не смогут. Пусто — не считать.' : "Xaridorlar qoldiqni ko'radi va undan ko'p buyurtma bera olmaydi. Bo'sh qoldirsangiz — sanalmaydi."}
                  </div>
                </div>

                {/* 1. PHOTO SELECTION: Gallery Upload or 1-Click Preset */}
                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? '📸 Фото товара:' : (language === 'en' ? '📸 Product Photo:' : '📸 Mahsulot fotosi:')}</label>
                  
                  {/* Gallery / Camera Input */}
                  <label 
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      padding: '12px',
                      border: '2px dashed #059669',
                      borderRadius: '10px',
                      background: '#ecfdf5',
                      color: '#064e3b',
                      fontWeight: 700,
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      marginBottom: '10px'
                    }}
                  >
                    <Camera size={20} />
                    <span>{imageUploading ? (language === 'ru' ? 'Загрузка...' : (language === 'en' ? 'Uploading...' : 'Rasm yuklanmoqda...')) : (language === 'ru' ? '📁 Выбрать из галереи / Снять' : (language === 'en' ? '📁 Choose from gallery / Capture' : '📁 Galereyadan rasm tanlash'))}</span>
                    <input 
                      type="file" 
                      accept="image/*" 
                      onChange={handleImageFileChange}
                      style={{ display: 'none' }}
                    />
                  </label>

                  {/* Photo Preview & 1-Click Presets */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                    <img 
                      src={productForm.image_url} 
                      alt="Tanlangan rasm"
                      style={{ width: '56px', height: '56px', borderRadius: '10px', objectFit: 'cover', border: '2px solid #059669' }}
                    />
                    <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                      {language === 'ru' ? 'Или выберите готовый шаблон:' : (language === 'en' ? 'Or choose a ready template:' : 'Yoki tayyor shablonni tanlang:')}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                    {PHOTO_PRESETS.map((preset, idx) => (
                      <button
                        type="button"
                        key={idx}
                        onClick={() => setProductForm({ ...productForm, image_url: preset.image, video_url: preset.video })}
                        style={{
                          border: productForm.image_url === preset.image ? '2px solid #059669' : '1px solid #e2e8f0',
                          background: productForm.image_url === preset.image ? '#ecfdf5' : '#ffffff',
                          padding: '6px',
                          borderRadius: '8px',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          textAlign: 'center'
                        }}
                      >
                        {preset.name[language] || preset.name.uz}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2. VIDEO REEL SELECTION: Gallery Upload */}
                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? '🎥 Видео товара (Reel):' : (language === 'en' ? '🎥 Video Reel:' : '🎥 Video Reel:')}</label>
                  
                  <label 
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      padding: '10px',
                      border: '1.5px dashed #3b82f6',
                      borderRadius: '10px',
                      background: '#eff6ff',
                      color: '#1d4ed8',
                      fontWeight: 700,
                      fontSize: '0.85rem',
                      cursor: 'pointer'
                    }}
                  >
                    <Video size={18} />
                    <span>{videoUploading ? (language === 'ru' ? 'Загрузка...' : (language === 'en' ? 'Uploading...' : 'Video yuklanmoqda...')) : (language === 'ru' ? '📁 Выбрать видео (MP4)' : (language === 'en' ? '📁 Choose video (MP4)' : '📁 Galereyadan video tanlash (MP4)'))}</span>
                    <input 
                      type="file" 
                      accept="video/*" 
                      onChange={handleVideoFileChange}
                      style={{ display: 'none' }}
                    />
                  </label>
                </div>
              </div>

              <div className="modal-footer">
                <button 
                  type="submit" 
                  className="add-cart-btn"
                  disabled={addProductLoading || imageUploading || videoUploading}
                  style={{ height: '46px' }}
                >
                  {addProductLoading ? (language === 'ru' ? 'Добавление...' : (language === 'en' ? 'Adding...' : 'Qo\'shilmoqda...')) : (language === 'ru' ? '✅ Сохранить и опубликовать' : (language === 'en' ? '✅ Save and publish' : '✅ Mahsulotni saqlash va chiqarish'))}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Register New Store Modal */}
      {/* Register New Store Modal */}
    </div>
  );
}
