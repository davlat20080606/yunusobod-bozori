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
import { Store, DollarSign, CheckCircle2, ToggleLeft, ToggleRight, RefreshCw, Package, Check, Save, PlusCircle, X, Image, Video, Sparkles, Upload, Lock, ShieldCheck, Camera, LogOut, Settings, Edit3 } from 'lucide-react';
import { triggerHaptic } from '../services/telegram';
import { formatUnit } from './ProductCard';
import { UNITS, unitDefaults, unitKey } from '../services/units';
import { uploadMedia } from '../services/media';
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

  // Store Edit Settings Modal
  const [showEditStoreModal, setShowEditStoreModal] = useState(false);
  const [editStoreForm, setEditStoreForm] = useState({
    name_uz: '',
    owner_name: '',
    owner_phone: '',
    stall_number: '',
    payment_card: '',
    avatar_url: '',
    banner_url: '',
    category_slug: '',
    description_uz: '',
    pin: ''
  });
  const [editStoreLoading, setEditStoreLoading] = useState(false);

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

  // Bazaar sections for the add form; a new product starts in the stall's own section
  const [categories, setCategories] = useState([]);
  useEffect(() => { api.getCategories().then((c) => setCategories(Array.isArray(c) ? c : [])).catch(() => {}); }, []);
  // One form for a new product and for changing one (Shuhrat, 2026-12-04)
  const [editingProduct, setEditingProduct] = useState(null);
  const openAddProduct = () => {
    setEditingProduct(null);
    setMediaError('');
    setProductForm((f) => ({ ...f, name_uz: '', name_ru: '', price: '', stock_count: '', description_uz: '',
      image_url: PHOTO_PRESETS[0].image, video_url: PHOTO_PRESETS[0].video,
      category_slug: storeData?.store?.category_slug || f.category_slug }));
    setShowAddProductModal(true);
  };
  const openEditProduct = (product) => {
    setEditingProduct(product);
    setMediaError('');
    setProductForm((f) => ({ ...f, name_uz: product.name_uz || '', name_ru: product.name_ru || '', price: product.price,
      unit: unitKey(product.unit), min_weight: product.min_weight, step_weight: product.step_weight,
      category_slug: product.category_slug, image_url: product.image_url || '', video_url: product.video_url || '',
      description_uz: product.description_uz || '', stock_count: '' }));
    setShowAddProductModal(true);
  };
  const [deletingProduct, setDeletingProduct] = useState(false);
  const handleDeleteProduct = async () => {
    if (!editingProduct) return;
    const name = getLocalized(editingProduct, 'name');
    const sure = window.confirm(language === 'ru' ? `Удалить «${name}»? Покупатели его больше не увидят.` : `«${name}» o'chirilsinmi? Xaridorlar uni boshqa ko'rmaydi.`);
    if (!sure) return;
    setDeletingProduct(true);
    try {
      await api.deleteProduct(editingProduct.id);
      triggerHaptic('success');
      setShowAddProductModal(false);
      await selectStore(selectedStoreId);
      setSuccessMsg(language === 'ru' ? `🗑 «${name}» удалён` : `🗑 «${name}» o'chirildi`);
      setTimeout(() => setSuccessMsg(''), 3000);
      if (onProductPriceUpdated) onProductPriceUpdated();
    } catch (err) {
      setMediaError(err.message || msg('error'));
    } finally {
      setDeletingProduct(false);
    }
  };

  // The signed-in seller only ever sees their own stall
  useEffect(() => {
    const session = getSellerSession();
    if (session?.store?.id) selectStore(session.store.id);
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
        payment_card: data.payment_card || '',
        avatar_url: data.store.avatar_url || '',
        banner_url: data.store.banner_url || '',
        category_slug: data.store.category_slug || '',
        description_uz: data.store.description_uz || '',
        pin: ''
      });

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
  // Photo / video for the product form: shrunk on the phone, uploaded, or a clear sentence under the button
  const [mediaError, setMediaError] = useState('');
  const handleImageFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMediaError('');
    setImageUploading(true);
    try {
      const url = await uploadMedia(file, language);
      triggerHaptic('light');
      setProductForm(prev => ({ ...prev, image_url: url }));
    } catch (err) {
      triggerHaptic('error');
      setMediaError(err.message);
    } finally {
      setImageUploading(false);
    }
  };

  const handleVideoFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMediaError('');
    setVideoUploading(true);
    try {
      const url = await uploadMedia(file, language);
      triggerHaptic('light');
      setProductForm(prev => ({ ...prev, video_url: url }));
    } catch (err) {
      triggerHaptic('error');
      setMediaError(err.message);
    } finally {
      setVideoUploading(false);
    }
  };

  // The stall's own photo in the profile
  // and its banner (the wide picture on its page and in the stall list; Shuhrat's PR, 2026-12-17)
  const [stallPicBusy, setStallPicBusy] = useState('');   // '' | 'avatar_url' | 'banner_url'
  const [avatarError, setAvatarError] = useState('');
  const avatarUploading = Boolean(stallPicBusy);
  const handleStallPicture = (field) => async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarError('');
    setStallPicBusy(field);
    try {
      const url = await uploadMedia(file, language);
      setEditStoreForm(f => ({ ...f, [field]: url }));
    } catch (err) {
      setAvatarError(err.message);
    } finally {
      setStallPicBusy('');
    }
  };
  const handleAvatarChange = handleStallPicture('avatar_url');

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
        payment_card: editStoreForm.payment_card || '',
        avatar_url: editStoreForm.avatar_url || '',
        banner_url: editStoreForm.banner_url || '',
        description_uz: editStoreForm.description_uz,
        description_ru: editStoreForm.description_uz
      };
      if (editStoreForm.category_slug) payload.category_slug = editStoreForm.category_slug;
      if (editStoreForm.pin) payload.pin = editStoreForm.pin;

      const res = await api.updateStoreProfile(payload);
      triggerHaptic('success');
      setShowEditStoreModal(false);
      setStoreData(prev => ({ ...prev, store: res.store, payment_card: res.payment_card }));
      setEditStoreForm(f => ({ ...f, payment_card: res.payment_card || '' }));
      // A new PIN comes with a new session token
      const session = getSellerSession();
      setSellerSession({ ...session, store: res.store, token: res.token || session?.token });
      setSuccessMsg(`✅ Ma'lumotlar saqlandi: ${res.store.owner_name} (${res.store.owner_phone})`);
      setTimeout(() => setSuccessMsg(''), 3500);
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
    if (editingProduct) {
      try {
        const res = await api.editProduct(editingProduct.id, {
          name_uz: productForm.name_uz,
          category_slug: productForm.category_slug,
          price: Number(productForm.price),
          unit: productForm.unit,
          min_weight: Number(productForm.min_weight),
          step_weight: Number(productForm.step_weight),
          image_url: productForm.image_url || '',
          video_url: productForm.video_url || '',
        });
        triggerHaptic('success');
        setShowAddProductModal(false);
        await selectStore(selectedStoreId);
        setSuccessMsg(`✅ "${getLocalized(res.product, 'name')}" ${language === 'ru' ? 'сохранён' : 'saqlandi'}`);
        setTimeout(() => setSuccessMsg(''), 3000);
        if (onProductPriceUpdated) onProductPriceUpdated();
      } catch (err) {
        setMediaError(err.message || msg('error'));
      } finally {
        setAddProductLoading(false);
      }
      return;
    }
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
      setMediaError(err.message || msg('error'));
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
            {/* The stall's banner next to its name, so the seller sees what buyers see (Shuhrat's PR) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
            <img src={storeData.store.banner_url || '/img/p/b2fb288e8c9b.jpg'} alt="" data-testid="stall-banner-thumb"
              style={{ width: 76, height: 56, borderRadius: 10, objectFit: 'cover', border: '1px solid #e2e8f0', flexShrink: 0, background: '#f8fafc' }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 800 }}>{getLocalized(storeData.store, 'name')}</h3>
                {/* Only the owner edits the stall profile and PIN; helpers sell */}
                {getSellerSession()?.role !== 'helper' && (
                <button
                  onClick={() => setShowEditStoreModal(true)}
                  style={{
                    background: '#f1f5f9',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    padding: '4px 8px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    color: '#475569',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    cursor: 'pointer'
                  }}
                  title={t('seller.edit_profile')}
                >
                  <Edit3 size={13} />
                  <span>{t('seller.edit_profile')}</span>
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
                onClick={openAddProduct}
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
                      <h4 style={{ fontSize: '0.95rem', fontWeight: 700, overflowWrap: 'anywhere' }}>{getLocalized(product, 'name')}</h4>
                      <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                        {t('seller.current_price')}: <strong style={{ color: '#064e3b' }}>{product.price.toLocaleString()} UZS</strong> / {formatUnit(product.unit, language)}
                      </div>
                    </div>
                  </div>

                  <button type="button" data-testid="edit-product" onClick={() => openEditProduct(product)}
                    style={{ minHeight: 44, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', borderRadius: 10, fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    <Edit3 size={15} /> {language === 'ru' ? 'Изменить: название, фото, видео, раздел' : (language === 'en' ? 'Edit: name, photo, video, section' : "Tahrirlash: nom, rasm, video, bo'lim")}
                  </button>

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
                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? '📸 Фото расты' : (language === 'en' ? '📸 Stall photo' : '📸 Rasta rasmi')}</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <img src={editStoreForm.avatar_url || '/img/p/da60021c8357.jpg'} alt="" style={{ width: 64, height: 64, borderRadius: 14, objectFit: 'cover', border: '1px solid #e2e8f0' }} />
                    <label style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 14px', borderRadius: 10, border: '1.5px dashed #059669', background: '#ecfdf5', color: '#064e3b', fontWeight: 700, fontSize: '0.85rem', cursor: avatarUploading ? 'not-allowed' : 'pointer' }}>
                      <Camera size={16} />
                      {avatarUploading ? (language === 'ru' ? 'Загрузка…' : 'Yuklanmoqda…') : (language === 'ru' ? 'Выбрать фото' : 'Rasm tanlash')}
                      <input type="file" accept="image/*" onChange={handleAvatarChange} disabled={avatarUploading} style={{ display: 'none' }} />
                    </label>
                    {editStoreForm.avatar_url && (
                      <button type="button" onClick={() => setEditStoreForm(f => ({ ...f, avatar_url: '' }))}
                        style={{ minHeight: 44, padding: '0 12px', border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', borderRadius: 10, fontWeight: 700, cursor: 'pointer' }}>
                        {language === 'ru' ? 'Убрать' : 'Olib tashlash'}
                      </button>
                    )}
                  </div>
                  {avatarError && <div role="alert" style={{ marginTop: 6, color: '#b91c1c', fontSize: '0.82rem', fontWeight: 600 }}>⚠️ {avatarError}</div>}
                </div>
                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? '🖼️ Главное фото расты (баннер)' : (language === 'en' ? '🖼️ Stall banner' : '🖼️ Rasta asosiy rasmi (banner)')}</label>
                  <div style={{ position: 'relative', height: 120, borderRadius: 12, overflow: 'hidden', border: '1px solid #e2e8f0', background: '#f8fafc', marginBottom: 8 }}>
                    <img src={editStoreForm.banner_url || '/img/p/b2fb288e8c9b.jpg'} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <label data-testid="stall-banner-pick" style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 14px', borderRadius: 10, border: '1.5px dashed #059669', background: '#ecfdf5', color: '#064e3b', fontWeight: 700, fontSize: '0.85rem', cursor: avatarUploading ? 'not-allowed' : 'pointer' }}>
                      <Camera size={16} />
                      {stallPicBusy === 'banner_url' ? (language === 'ru' ? 'Загрузка…' : 'Yuklanmoqda…') : (language === 'ru' ? 'Выбрать баннер' : 'Banner tanlash')}
                      <input type="file" accept="image/*" onChange={handleStallPicture('banner_url')} disabled={avatarUploading} style={{ display: 'none' }} />
                    </label>
                    {editStoreForm.banner_url && (
                      <button type="button" onClick={() => setEditStoreForm(f => ({ ...f, banner_url: '' }))}
                        style={{ minHeight: 44, padding: '0 12px', border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', borderRadius: 10, fontWeight: 700, cursor: 'pointer' }}>
                        {language === 'ru' ? 'Убрать' : 'Olib tashlash'}
                      </button>
                    )}
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? 'Раздел расты' : (language === 'en' ? 'Stall section' : "Rasta bo'limi")}</label>
                  <select className="form-input" data-testid="stall-category" value={editStoreForm.category_slug}
                    onChange={(e) => setEditStoreForm({ ...editStoreForm, category_slug: e.target.value })}>
                    {categories.map((c) => <option key={c.slug} value={c.slug}>{`${c.icon || ''} ${getLocalized(c, 'name')}`.trim()}</option>)}
                  </select>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 4 }}>
                    {language === 'ru' ? 'Новые товары по умолчанию попадают в этот раздел' : "Yangi mahsulotlar shu bo'limga tushadi (o'zgartirsa bo'ladi)"}
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? 'О расте' : (language === 'en' ? 'About the stall' : 'Rasta haqida')}</label>
                  <textarea className="form-input" rows={3} maxLength={2000} value={editStoreForm.description_uz}
                    placeholder={language === 'ru' ? 'Например: свежая баранина каждое утро' : "Masalan: har tongda yangi qo'y go'shti"}
                    onChange={(e) => setEditStoreForm({ ...editStoreForm, description_uz: e.target.value })} style={{ resize: 'vertical' }} />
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
                  disabled={editStoreLoading || avatarUploading}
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

      {/* Add New Product Modal with Direct Gallery Upload */}
      {/* Add New Product Modal with Direct Gallery Upload */}
      {showAddProductModal && createPortal(
        <div style={{ position: 'fixed', inset: 0, background: '#ffffff', zIndex: 99999, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '16px', overflowY: 'auto' }} onClick={() => setShowAddProductModal(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#ffffff', width: '100%', maxWidth: '480px', paddingTop: '10px' }}>
            <div style={{ width: '40px', height: '4px', background: '#e2e8f0', borderRadius: '4px', margin: '0 auto 20px' }} />
            <div className="modal-header" style={{ padding: '0 0 16px 0', background: 'transparent', borderBottom: 'none' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {editingProduct ? <Edit3 size={20} color="#064e3b" /> : <PlusCircle size={20} color="#064e3b" />}
                <h3>{editingProduct
                  ? (language === 'ru' ? 'Изменить товар' : (language === 'en' ? 'Edit product' : 'Mahsulotni tahrirlash'))
                  : (language === 'ru' ? 'Добавить товар' : (language === 'en' ? 'Add product' : 'Yangi mahsulot qo\'shish'))}</h3>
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

                <div className="form-group">
                  <label className="form-label">{language === 'ru' ? 'Раздел *' : (language === 'en' ? 'Section *' : "Bo'lim *")}</label>
                  <select
                    data-testid="product-category"
                    className="form-select"
                    value={productForm.category_slug}
                    onChange={(e) => setProductForm({ ...productForm, category_slug: e.target.value })}
                  >
                    {categories.map((c) => <option key={c.slug} value={c.slug}>{`${c.icon || ''} ${getLocalized(c, 'name')}`.trim()}</option>)}
                  </select>
                </div>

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

                {!editingProduct && <div className="form-group">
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
                </div>}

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
                  {productForm.video_url && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8, fontSize: '0.8rem', color: '#1d4ed8', fontWeight: 700 }}>
                      <span>🎥 {language === 'ru' ? 'Видео добавлено' : "Video qo'shilgan"}</span>
                      <button type="button" data-testid="remove-video" onClick={() => setProductForm(f => ({ ...f, video_url: '' }))}
                        style={{ minHeight: 44, padding: '0 12px', border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', borderRadius: 10, fontWeight: 700, cursor: 'pointer' }}>
                        {language === 'ru' ? 'Убрать видео' : 'Videoni olib tashlash'}
                      </button>
                    </div>
                  )}
                </div>

                {mediaError && (
                  <div role="alert" data-testid="media-error" style={{ margin: '4px 0 8px', padding: '10px 12px', borderRadius: 10, background: '#fef2f2', color: '#b91c1c', fontSize: '0.85rem', fontWeight: 600, lineHeight: 1.45 }}>
                    ⚠️ {mediaError}
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <button 
                  type="submit" 
                  className="add-cart-btn"
                  disabled={addProductLoading || imageUploading || videoUploading}
                  style={{ height: '46px' }}
                >
                  {addProductLoading ? (language === 'ru' ? 'Сохранение...' : (language === 'en' ? 'Saving...' : 'Saqlanmoqda...'))
                    : editingProduct ? (language === 'ru' ? '✅ Сохранить изменения' : (language === 'en' ? '✅ Save changes' : "✅ O'zgarishlarni saqlash"))
                    : (language === 'ru' ? '✅ Сохранить и опубликовать' : (language === 'en' ? '✅ Save and publish' : '✅ Mahsulotni saqlash va chiqarish'))}
                </button>
                {editingProduct && (
                  <button type="button" data-testid="delete-product" onClick={handleDeleteProduct} disabled={deletingProduct || addProductLoading}
                    style={{ marginTop: 10, width: '100%', minHeight: 46, border: '1px solid #fecaca', background: '#ffffff', color: '#b91c1c', borderRadius: 12, fontWeight: 800, cursor: deletingProduct ? 'not-allowed' : 'pointer' }}>
                    {deletingProduct ? '…' : (language === 'ru' ? '🗑 Удалить товар' : (language === 'en' ? '🗑 Remove product' : "🗑 Mahsulotni o'chirish"))}
                  </button>
                )}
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
