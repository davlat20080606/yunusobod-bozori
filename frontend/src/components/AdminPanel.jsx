import React, { useState, useEffect, useCallback } from 'react';
import { ArrowLeft, LogOut, AlertCircle, CheckCircle2, RefreshCw, Phone } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { api, adminSession } from '../services/api';
import { triggerHaptic } from '../services/telegram';
import { ROLE_INFO } from './StaffLogin';
import { stallLabel, itemName } from '../services/stall';
import { useLive } from '../services/live';
import AnalyticsPanel from './AnalyticsPanel';
import MonitorPanel from './MonitorPanel';
import KitsPanel from './KitsPanel';

const T = {
  title: { uz: 'Bozorkom kabineti', ru: 'Кабинет базаркома', en: 'Bazaar administration' },
  pin_hint: { uz: "Ma'muriyat PIN-kodini kiriting", ru: 'Введите PIN администрации', en: 'Enter the administration PIN' },
  enter: { uz: 'Kirish', ru: 'Войти', en: 'Sign in' },
  back: { uz: 'Orqaga', ru: 'Назад', en: 'Back' },
  logout: { uz: 'Chiqish', ru: 'Выйти', en: 'Sign out' },
  founder: { uz: '👑 Asoschi', ru: '👑 Основатель', en: '👑 Founder' },
  partner: { uz: '🤝 Hamkor', ru: '🤝 Партнёр', en: '🤝 Partner' },
  // The founder and the partner watch and register stalls with QR sheets; every decision stays with the bozorkom
  attach_sheet: { uz: 'Varaq biriktirish', ru: 'Привязать лист', en: 'Attach a sheet' },
  replace_sheet: { uz: 'Yangi varaq', ru: 'Новый лист', en: 'New sheet' },
  replace_sheet_hint: { uz: "Varaq yo'qolsa: yangisini biriktiring, eskisi bekor bo'ladi", ru: 'Лист потерян: привяжите новый, старый отменится', en: 'Sheet lost: link a new one, the old one is cancelled' },
  view_only: { uz: "Qarorlarni bozorkom qabul qiladi", ru: 'Решения принимает бозорком', en: 'The bozorkom makes the decisions' },
  tabs: {
    uz: ['Umumiy', 'Arizalar', 'Rastalar', 'Xodimlar', 'Buyurtmalar', 'Patta', 'Sozlamalar', 'Xaridorlar', '📊 Tahlil', '📡 Monitoring', '📄 QR varaqlar'],
    ru: ['Обзор', 'Заявки', 'Расты', 'Работники', 'Заказы', 'Патта', 'Настройки', 'Покупатели', '📊 Аналитика', '📡 Мониторинг', '📄 QR-листы'],
    en: ['Overview', 'Requests', 'Stalls', 'Workers', 'Orders', 'Stall fees', 'Settings', 'Customers', '📊 Analytics', '📡 Monitoring', '📄 QR sheets'],
  },
  pending: { uz: 'Yangi arizalar', ru: 'Новые заявки', en: 'New requests' },
  stalls: { uz: 'Faol rastalar', ru: 'Активные расты', en: 'Active stalls' },
  orders24: { uz: 'Buyurtmalar (24 soat)', ru: 'Заказы (24 часа)', en: 'Orders (24h)' },
  revenue: { uz: 'Savdo (24 soat)', ru: 'Продажи (24 часа)', en: 'Sales (24h)' },
  patta_today: { uz: 'Bugungi patta', ru: 'Патта сегодня', en: 'Stall fees today' },
  radius: { uz: 'Yetkazish radiusi', ru: 'Радиус доставки', en: 'Delivery radius' },
  approve: { uz: 'Tasdiqlash', ru: 'Одобрить', en: 'Approve' },
  reject: { uz: 'Rad etish', ru: 'Отклонить', en: 'Reject' },
  block: { uz: 'Bloklash', ru: 'Заблокировать', en: 'Block' },
  unblock: { uz: 'Faollashtirish', ru: 'Разблокировать', en: 'Activate' },
  remove: { uz: "Ro'yxatdan olib tashlash", ru: 'Убрать из списка', en: 'Remove from list' },
  remove_confirm: { uz: "Rastani ro'yxatdan olib tashlaysizmi? U hech kimga ko'rinmaydi.", ru: 'Убрать расту из списка? Её больше никто не увидит.', en: 'Remove this stall from the list? Nobody will see it.' },
  removed: { uz: 'Olib tashlandi', ru: 'Убрано', en: 'Removed' },
  add_pattachi: { uz: "🧾 Pattachi qo'shish", ru: '🧾 Добавить паттачи', en: '🧾 Add a fee collector' },
  add_pattachi_hint: { uz: "Pattachini faqat bozorkom qo'shadi. Telefon va PIN-kodni pattachiga o'zingiz ayting.", ru: 'Паттачи добавляет только бозорком. Телефон и PIN сообщите паттачи сами.', en: 'Only the bozorkom adds fee collectors. Tell them the phone and PIN yourself.' },
  p_name: { uz: 'Ism', ru: 'Имя', en: 'Name' },
  p_phone: { uz: 'Telefon', ru: 'Телефон', en: 'Phone' },
  p_pin: { uz: 'PIN-kod (4–6 raqam)', ru: 'PIN-код (4–6 цифр)', en: 'PIN (4–6 digits)' },
  p_add: { uz: "Qo'shish", ru: 'Добавить', en: 'Add' },
  p_added: { uz: "Pattachi qo'shildi", ru: 'Паттачи добавлен', en: 'Fee collector added' },
  new_pin: { uz: 'Yangi PIN', ru: 'Новый PIN', en: 'New PIN' },
  pin_prompt: { uz: 'Yangi PIN-kod (4–6 raqam):', ru: 'Новый PIN-код (4–6 цифр):', en: 'New PIN (4–6 digits):' },
  pin_done: { uz: "PIN o'zgartirildi", ru: 'PIN изменён', en: 'PIN changed' },
  pin_sent: { uz: "PIN o'zgartirildi va Telegramga yuborildi", ru: 'PIN изменён и отправлен в Telegram', en: 'PIN changed and sent to Telegram' },
  pin_not_sent: { uz: "⚠️ PIN o'zgartirildi. Telegramga yuborilmadi — u hali botga kirmagan, PIN ni o'zingiz ayting", ru: '⚠️ PIN изменён. В Telegram не отправлен — человек ещё не заходил в бот, скажите PIN сами', en: '⚠️ PIN changed. Not sent: they have not opened the bot yet, tell them the PIN yourself' },
  no_requests: { uz: "Yangi ariza yo'q", ru: 'Новых заявок нет', en: 'No new requests' },
  cancel: { uz: 'Bekor qilish', ru: 'Отменить', en: 'Cancel' },
  cancel_confirm: { uz: 'Buyurtmani bekor qilasizmi?', ru: 'Отменить заказ?', en: 'Cancel this order?' },
  save: { uz: 'Saqlash', ru: 'Сохранить', en: 'Save' },
  saved: { uz: 'Saqlandi', ru: 'Сохранено', en: 'Saved' },
  km: { uz: 'km (bozordan)', ru: 'км (от базара)', en: 'km (from the bazaar)' },
  patta_amount: { uz: 'Kunlik patta summasi', ru: 'Ежедневная сумма патты', en: 'Daily stall fee' },
  support_phone: { uz: 'Yordam telefoni (xaridorlar uchun)', ru: 'Телефон поддержки (для покупателей)', en: 'Help phone (for customers)' },
  porter_fee: { uz: "Aravachi narxi (so'm)", ru: 'Цена аравачи (сум)', en: 'Porter fee (UZS)' },
  taxi_fee: { uz: "Taksi narxi (so'm)", ru: 'Цена такси (сум)', en: 'Taxi fee (UZS)' },
  limits: { uz: 'Soxta buyurtmalardan himoya va qoldiq', ru: 'Защита от фейковых заказов и остатки', en: 'Fake-order protection and stock' },
  new_customer_max_total: { uz: "Birinchi buyurtma, so'mgacha", ru: 'Первый заказ, до (сум)', en: 'First order, up to (UZS)' },
  new_customer_max_open: { uz: 'Yangi xaridor: ochiq buyurtma', ru: 'Новый покупатель: открытых заказов', en: 'New customer: open orders' },
  max_open_orders: { uz: 'Har kim: ochiq buyurtma', ru: 'Любой покупатель: открытых заказов', en: 'Any customer: open orders' },
  orders_per_10_min: { uz: 'Urinishlar, 10 daqiqada', ru: 'Попыток за 10 минут', en: 'Tries per 10 minutes' },
  morning_stock_hour: { uz: "«Bugun nima bor?» soati", ru: 'Час вопроса «Что есть сегодня?»', en: 'Hour of «What do you have today?»' },
  no_show_remind_min: { uz: 'Xaridorga eslatma, daq', ru: 'Напомнить покупателю, мин', en: 'Remind the customer, min' },
  no_show_after_min: { uz: '«Xaridor kelmadi» tugmasi, daq', ru: 'Кнопка «Не пришёл», мин', en: '«No-show» button, min' },
  self_no_show_min: { uz: "O'zi olib ketish: kutish, daq", ru: 'Самовывоз: ждать, мин', en: 'Self pickup: wait, min' },
  return_alert_min: { uz: 'Qaytmagan mahsulot signali, daq', ru: 'Сигнал о невозвращённом товаре, мин', en: 'Goods not back alert, min' },
  no_show_strikes: { uz: 'Necha marta kelmasa — yopiladi', ru: 'Сколько неявок — закрыть заказы', en: 'No-shows before ordering is closed' },
  taxi_gate_grace_min: { uz: 'Taksi darvozaga kechiksa, daq', ru: 'Опоздание такси к воротам, мин', en: 'Taxi late to the gate, min' },
  seller_remind_min: { uz: 'Sotuvchiga eslatma (tezkor), daq', ru: 'Напомнить продавцу (срочный), мин', en: 'Remind the seller (express), min' },
  seller_alert_min: { uz: 'Sotuvchi kechiksa bozorkomga, daq', ru: 'Продавец задерживает: бозоркому, мин', en: 'Seller late: tell the bozorkom, min' },
  reliability: { uz: '30 kun: {orders} buyurtma · {late} kechikish', ru: '30 дней: {orders} заказов · {late} задержек', en: '30 days: {orders} orders · {late} late' },
  taxi_trip_max_min: { uz: "Yo'lda ko'pi bilan, daq", ru: 'В пути не дольше, мин', en: 'Trip at most, min' },
  taxi_reassign_alert: { uz: 'Necha marta taksi almashsa — signal', ru: 'Сколько смен такси — сигнал', en: 'Taxi changes before an alert' },
  incidents: { uz: '30 kunda', ru: 'За 30 дней', en: 'Last 30 days' },
  late_to_gate: { uz: 'darvozaga kelmadi', ru: 'не приехал к воротам', en: 'missed the gate' },
  released: { uz: 'qaytardi', ru: 'отказался', en: 'gave back' },
  late_delivery: { uz: 'kechikib yetkazdi', ru: 'долго вёз', en: 'late delivery' },
  no_shows: { uz: 'kelmagan', ru: 'неявок', en: 'no-shows' },
  forgive: { uz: '🤝 Kechirish', ru: '🤝 Простить', en: '🤝 Forgive' },
  forgiven: { uz: 'Kechirildi', ru: 'Прощено', en: 'Forgiven' },
  undo_no_show: { uz: '↩️ Xaridor keldi', ru: '↩️ Покупатель пришёл', en: '↩️ The customer came' },
  self_only: { uz: "Faqat «O'zim olaman»", ru: 'Только самовывоз', en: 'Self pickup only' },
  self_only_hint: { uz: "Yoqilgan: xaridor faqat rastadan oladi. Yetkazish uchun aravachi, taksichi va onlayn to'lov kerak.", ru: 'Включено: покупатель забирает только на расте. Для доставки нужны аравачи, таксисты и онлайн-оплата.', en: 'On: customers collect at the stalls only. Delivery needs porters, taxis and online payment.' },
  limits_hint: { uz: "Yangi xaridor — hali birorta buyurtmani olmagan odam.", ru: 'Новый покупатель — тот, кто ещё не получил ни одного заказа.', en: 'A new customer is one who has not received an order yet.' },
  search: { uz: 'Telefon yoki ism', ru: 'Телефон или имя', en: 'Phone or name' },
  orders_count: { uz: 'buyurtma', ru: 'заказов', en: 'orders' },
  received: { uz: 'olgan', ru: 'получено', en: 'received' },
  cancelled: { uz: 'bekor', ru: 'отменено', en: 'cancelled' },
  block_prompt: { uz: 'Bloklash sababi (ixtiyoriy):', ru: 'Причина блокировки (необязательно):', en: 'Reason for blocking (optional):' },
  blocked_done: { uz: 'Bloklandi', ru: 'Заблокирован', en: 'Blocked' },
  unblocked_done: { uz: 'Blokdan chiqarildi', ru: 'Разблокирован', en: 'Unblocked' },
  no_customers: { uz: "Xaridor topilmadi", ru: 'Покупатели не найдены', en: 'No customers found' },
  paid: { uz: "To'lagan", ru: 'Оплатили', en: 'Paid' },
  not_paid: { uz: "To'lamagan", ru: 'Не оплатили', en: 'Not paid' },
  status: {
    pending: { uz: 'Kutilmoqda', ru: 'Ожидает', en: 'Pending' },
    approved: { uz: 'Faol', ru: 'Активен', en: 'Active' },
    rejected: { uz: 'Rad etilgan', ru: 'Отклонён', en: 'Rejected' },
    blocked: { uz: 'Bloklangan', ru: 'Заблокирован', en: 'Blocked' },
  },
  order_status: {
    pending: '🧾', accepted: '🧾', picking: '🛒', ready: '🛍', at_point: '📍', handed_over: '🤝', on_the_way: '🚗', delivered: '✅', cancelled: '✖️', no_show: '😔', returned: '↩️',
  },
};

const ANALYTICS_TAB = 8;
const MONITOR_TAB = 9;
// 📄 QR sheets: the founder and the partner register stalls at the bazaar too (the bozorkom approves them)
const KITS_TAB = 10;
// The founder and the partner only watch: monitoring first, no settings, no action buttons
const VIEWER_TABS = [MONITOR_TAB, KITS_TAB, 0, 1, 2, 3, 4, 7, ANALYTICS_TAB];
const isViewer = () => ['founder', 'partner'].includes(adminSession.get()?.role);
const LIMIT_KEYS = ['new_customer_max_total', 'new_customer_max_open', 'max_open_orders', 'orders_per_10_min', 'morning_stock_hour',
  'no_show_remind_min', 'no_show_after_min', 'self_no_show_min', 'return_alert_min', 'no_show_strikes',
  'taxi_gate_grace_min', 'taxi_trip_max_min', 'taxi_reassign_alert', 'seller_remind_min', 'seller_alert_min'];
const STATUS_COLOR = { pending: '#d97706', approved: '#16a34a', rejected: '#64748b', blocked: '#dc2626' };
const card = { background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 12, marginBottom: 8 };
const pill = (color) => ({ display: 'inline-block', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 800, color, background: `${color}1a` });
const smallBtn = (bg, color = '#ffffff') => ({ padding: '8px 10px', borderRadius: 10, border: 'none', background: bg, color, fontWeight: 800, fontSize: 12, cursor: 'pointer' });

function AdminLogin({ t, onBack, onSignedIn }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api.adminLogin(pin);
      adminSession.set({ token: res.token, role: res.role || 'admin' });
      triggerHaptic('success');
      onSignedIn();
    } catch (err) {
      triggerHaptic('error');
      setError(err.message);
      setPin('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="animate-fade" style={{ maxWidth: 360, margin: '0 auto', padding: '16px 0 110px', textAlign: 'center' }}>
      {onBack && <button type="button" onClick={onBack} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', color: '#047857', fontWeight: 700, fontSize: 15, cursor: 'pointer', padding: '0 0 14px' }}>
        <ArrowLeft size={18} /> {t('back')}
      </button>}
      <div style={{ fontSize: 44, marginBottom: 8 }}>🏛</div>
      <h2 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 4px' }}>{t('title')}</h2>
      <p style={{ color: '#64748b', fontSize: 14, margin: '0 0 18px' }}>{t('pin_hint')}</p>
      <input type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, '')); setError(''); }} maxLength={12} style={{ width: '100%', boxSizing: 'border-box', padding: 14, borderRadius: 14, border: '1.5px solid #e2e8f0', fontSize: 22, letterSpacing: 6, textAlign: 'center', marginBottom: 12 }} />
      {error && <div style={{ display: 'flex', gap: 8, background: '#fef2f2', color: '#b91c1c', borderRadius: 12, padding: '10px 12px', marginBottom: 12, fontSize: 13, fontWeight: 600, textAlign: 'left' }}><AlertCircle size={16} style={{ flexShrink: 0 }} />{error}</div>}
      <button type="submit" disabled={!pin || busy} style={{ width: '100%', height: 52, borderRadius: 14, border: 'none', background: '#0f172a', color: '#ffffff', fontSize: 16, fontWeight: 800, cursor: 'pointer', opacity: !pin || busy ? 0.5 : 1 }}>{t('enter')}</button>
    </form>
  );
}

export default function AdminPanel({ onBackToMarket }) {
  const { language } = useLanguage();
  const lang = language === 'en' ? 'en' : (language === 'ru' ? 'ru' : 'uz');
  const t = (key) => (typeof T[key] === 'object' && T[key][lang] !== undefined ? T[key][lang] : key);
  const statusName = (s) => T.status[s]?.[lang] || s;

  const [signedIn, setSignedIn] = useState(() => Boolean(adminSession.get()?.token));
  // The bot's evening report opens «Tahlil» straight away
  const [tab, setTab] = useState(() => (new URLSearchParams(window.location.search).get('admin_tab') === 'analytics' ? ANALYTICS_TAB : (isViewer() ? MONITOR_TAB : 0)));
  const [data, setData] = useState({ overview: null, stores: [], staff: [], orders: [], patta: null });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [settingsForm, setSettingsForm] = useState({ radius: '', patta: '', phone: '', porterFee: '', taxiFee: '' });
  const [customers, setCustomers] = useState([]);
  const [customerQuery, setCustomerQuery] = useState('');
  const [categories, setCategories] = useState({});
  const [pattachiForm, setPattachiForm] = useState({ name: '', phone: '+998 ', pin: '' });
  // 📄 Which printed sheet each stall has (Shuhrat, 2026-11-28: a sheet is attached from the stall's own card)
  const [kitsByStore, setKitsByStore] = useState({});
  const [bindStore, setBindStore] = useState(null);

  useEffect(() => {
    api.getCategories().then((list) => setCategories(Object.fromEntries(list.map((c) => [c.slug, c])))).catch(() => {});
  }, []);
  const categoryName = (slug) => {
    const c = categories[slug];
    return c ? `${c.icon || ''} ${c[`name_${language}`] || c.name_uz}`.trim() : slug;
  };

  const load = useCallback(async () => {
    if (!signedIn) return;
    try {
      const [overview, stores, staff, orders, patta] = await Promise.all([
        api.adminOverview(), api.adminStores(), api.adminStaff(), api.adminOrders(), api.adminPatta().catch(() => null)
      ]);
      setData({ overview, stores, staff, orders, patta });
      api.adminKits().then((r) => setKitsByStore(Object.fromEntries(r.kits.filter((k) => k.status === 'bound').map((k) => [k.store_id, k.code])))).catch(() => {});
      setSettingsForm((prev) => prev.radius ? prev : {
        radius: String(overview.delivery_radius_km), patta: String(overview.patta_amount), phone: overview.support_phone || '',
        porterFee: String(overview.porter_fee ?? 5000), taxiFee: String(overview.taxi_fee ?? 10000),
        ...Object.fromEntries(LIMIT_KEYS.map((key) => [key, String(overview[key] ?? '')])),
      });
      setError('');
    } catch (err) {
      if (err.status === 401) setSignedIn(false);
      else setError(err.message);
    }
  }, [signedIn]);

  const live = useLive(signedIn ? ['admin'] : [], load);
  useEffect(() => {
    load();
    const timer = setInterval(load, live ? 60000 : 20000);
    return () => clearInterval(timer);
  }, [load, live]);

  const act = async (action, message) => {
    setError('');
    try {
      await action();
      triggerHaptic('success');
      if (message) {
        setNotice(message);
        setTimeout(() => setNotice(''), 2500);
      }
    } catch (err) {
      triggerHaptic('error');
      setError(err.message);
    }
    load();
  };

  const loadCustomers = (q = customerQuery) => api.adminCustomers(q).then(setCustomers).catch((err) => setError(err.message));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (signedIn && tab === 7) loadCustomers(); }, [signedIn, tab]);

  const blockCustomer = (c) => {
    const reason = window.prompt(t('block_prompt'));
    if (reason === null) return;
    act(() => api.adminBlockCustomer(c.phone, reason).then(() => loadCustomers()), t('blocked_done'));
  };
  const unblockCustomer = (c) => act(() => api.adminUnblockCustomer(c.phone_key).then(() => loadCustomers()), t('unblocked_done'));

  const resetPin = (fn) => {
    const pin = window.prompt(t('pin_prompt'));
    if (!pin || !/^\d{4,6}$/.test(pin)) return;
    // The server says whether the PIN reached the person's Telegram; the notice says so, longer when it did not
    act(async () => {
      const res = await fn(pin);
      setNotice(t(res?.sent ? 'pin_sent' : 'pin_not_sent'));
      setTimeout(() => setNotice(''), res?.sent ? 3500 : 7000);
    });
  };

  if (!signedIn) {
    return <AdminLogin t={t} onBack={onBackToMarket} onSignedIn={() => setSignedIn(true)} />;
  }

  const { overview, stores, staff, orders, patta } = data;
  const pendingStores = stores.filter((s) => s.status === 'pending');
  const pendingStaff = staff.filter((s) => s.status === 'pending');

  const viewer = isViewer();
  const statusButtons = (item, setStatus) => viewer ? null : (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
      {item.status === 'pending' && <>
        <button type="button" style={smallBtn('#16a34a')} onClick={() => act(() => setStatus(item.id, 'approved'))}>{t('approve')}</button>
        <button type="button" style={smallBtn('#f1f5f9', '#334155')} onClick={() => act(() => setStatus(item.id, 'rejected'))}>{t('reject')}</button>
      </>}
      {item.status === 'approved' && <button type="button" style={smallBtn('#fee2e2', '#b91c1c')} onClick={() => act(() => setStatus(item.id, 'blocked'))}>{t('block')}</button>}
      {['blocked', 'rejected'].includes(item.status) && <button type="button" style={smallBtn('#dcfce7', '#15803d')} onClick={() => act(() => setStatus(item.id, 'approved'))}>{t('unblock')}</button>}
    </div>
  );

  const storeCard = (s) => (
    <div key={`store-${s.id}`} style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <b style={{ fontSize: 15 }}>🏪 {stallLabel(s.stall_number, language)}</b>
        <span style={pill(STATUS_COLOR[s.status])}>{statusName(s.status)}</span>
      </div>
      <div style={{ fontSize: 14 }}>{s[`name_${language}`] || s.name_uz}</div>
      <div style={{ fontSize: 13, color: '#64748b' }}>{s.owner_name} · <a href={`tel:${s.owner_phone.replace(/[^\d+]/g, '')}`} style={{ color: 'inherit' }}>{s.owner_phone}</a> · {categoryName(s.category_slug)}</div>
      {['approved', 'pending'].includes(s.status) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
          {kitsByStore[s.id]
            ? <>
                <span data-testid="store-kit" style={pill('#047857')}>📄 {kitsByStore[s.id]}</span>
                {/* A lost sheet: a new one for the same stall; the old one is cancelled and the owner gets it in Telegram */}
                {!viewer && <button type="button" data-testid="store-kit-replace" style={{ ...smallBtn('#f1f5f9', '#334155'), minHeight: 36 }}
                  title={t('replace_sheet_hint')}
                  onClick={() => { triggerHaptic('selection'); setBindStore(s.id); setTab(KITS_TAB); }}>🔄 {t('replace_sheet')}</button>}
              </>
            : <button type="button" data-testid="store-kit-attach" style={{ ...smallBtn('#fef3c7', '#92400e'), minHeight: 36 }}
                onClick={() => { triggerHaptic('selection'); setBindStore(s.id); setTab(KITS_TAB); }}>📄 {t('attach_sheet')}</button>}
        </div>
      )}
      {s.status === 'approved' && (
        <div data-testid="store-reliability" style={{ fontSize: 13, marginTop: 4, fontWeight: 700, color: s.late_30d > 0 ? '#b45309' : '#047857' }}>
          ⏱ {t('reliability').replace('{orders}', s.orders_30d || 0).replace('{late}', s.late_30d || 0)}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        {statusButtons(s, api.adminStoreStatus)}
        {!viewer && ['blocked', 'rejected'].includes(s.status) && (
          <button type="button" data-testid="store-remove" style={{ ...smallBtn('#f1f5f9', '#64748b'), marginTop: 8 }}
            onClick={() => window.confirm(t('remove_confirm')) && act(() => api.adminStoreStatus(s.id, 'archived'), t('removed'))}>
            🗑 {t('remove')}
          </button>
        )}
        {!viewer && s.status === 'approved' && <button type="button" style={{ ...smallBtn('#f1f5f9', '#334155'), marginTop: 8 }} onClick={() => resetPin((pin) => api.adminStorePin(s.id, pin))}>{t('new_pin')}</button>}
      </div>
    </div>
  );

  const staffCard = (s) => (
    <div key={`staff-${s.id}`} style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <b style={{ fontSize: 15 }}>{ROLE_INFO[s.role]?.emoji} {s.name}</b>
        <span style={pill(STATUS_COLOR[s.status])}>{statusName(s.status)}</span>
      </div>
      <div style={{ fontSize: 13, color: '#64748b' }}>
        {ROLE_INFO[s.role]?.[lang]} · <a href={`tel:${s.phone.replace(/[^\d+]/g, '')}`} style={{ color: 'inherit' }}>{s.phone}</a>{s.car ? ` · ${s.car}` : ''}
      </div>
      {Object.keys(s.incidents || {}).length > 0 && (
        <div style={{ fontSize: 12, color: '#b91c1c', fontWeight: 700, marginTop: 4 }}>
          ⚠️ {t('incidents')}: {Object.entries(s.incidents).map(([kind, n]) => `${t(kind)} ${n}`).join(' · ')}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        {statusButtons(s, api.adminStaffStatus)}
        {!viewer && s.status === 'approved' && <button type="button" style={{ ...smallBtn('#f1f5f9', '#334155'), marginTop: 8 }} onClick={() => resetPin((pin) => api.adminStaffPin(s.id, pin))}>{t('new_pin')}</button>}
      </div>
    </div>
  );

  const stat = (label, value, sub, color = '#0f172a', onClick) => (
    <button type="button" onClick={onClick} style={{ ...card, marginBottom: 0, textAlign: 'left', cursor: onClick ? 'pointer' : 'default' }}>
      <div style={{ fontSize: 12, color: '#64748b' }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: '#64748b' }}>{sub}</div>}
    </button>
  );

  return (
    <div className="animate-fade" style={{ paddingTop: 12, paddingBottom: 110 }}>
      <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 12, background: 'var(--naqsh-blue) var(--naqsh-pattern)', color: '#ffffff', border: '2px solid var(--naqsh-gold)', padding: 14 }}>
        <div style={{ fontSize: 30 }}>🏛</div>
        <div style={{ flex: 1, fontSize: 17, fontWeight: 800 }}>
          {t('title')}
          {adminSession.get()?.role === 'founder' && <div data-testid="founder-badge" style={{ fontSize: 12, fontWeight: 700, color: '#fde68a' }}>{t('founder')}</div>}
          {adminSession.get()?.role === 'partner' && <div data-testid="partner-badge" style={{ fontSize: 12, fontWeight: 700, color: '#fde68a' }}>{t('partner')}</div>}
          {viewer && <div data-testid="view-only" style={{ fontSize: 11, fontWeight: 600, color: '#cbd5e1' }}>{t('view_only')}</div>}
        </div>
        <button type="button" onClick={load} aria-label="refresh" style={{ background: 'rgba(255,255,255,0.15)', border: 'none', color: '#ffffff', borderRadius: 10, padding: 8, cursor: 'pointer', display: 'flex' }}><RefreshCw size={16} /></button>
        <button type="button" onClick={() => { adminSession.set(null); setSignedIn(false); }} style={{ background: 'rgba(255,255,255,0.15)', border: 'none', color: '#ffffff', borderRadius: 10, padding: '8px 10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
          <LogOut size={14} /> {t('logout')}
        </button>
      </div>

      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', margin: '0 -12px 12px', padding: '0 12px 4px' }}>
        {(viewer ? VIEWER_TABS : t('tabs').map((_, i) => i)).map((i) => {
          const name = t('tabs')[i];
          // The bozorkom keeps the bazaar's income (patta) out of the bot: no Patta tab unless it is turned on
          if (i === 5 && !overview?.patta_enabled) return null;
          const badge = i === 1 ? pendingStores.length + pendingStaff.length : 0;
          return (
            <button key={name} type="button" onClick={() => { triggerHaptic('selection'); setTab(i); }} style={{ flexShrink: 0, padding: '9px 14px', borderRadius: 999, fontWeight: 800, fontSize: 13, cursor: 'pointer', border: 'none', background: tab === i ? 'var(--naqsh-blue)' : '#ffffff', color: tab === i ? 'var(--naqsh-gold)' : '#334155' }}>
              {name}{badge > 0 && <span style={{ marginLeft: 6, background: '#dc2626', color: '#fff', borderRadius: 999, padding: '0 6px' }}>{badge}</span>}
            </button>
          );
        })}
      </div>

      {error && <div style={{ display: 'flex', gap: 8, background: '#fef2f2', color: '#b91c1c', borderRadius: 12, padding: '10px 12px', marginBottom: 12, fontSize: 13, fontWeight: 600 }}><AlertCircle size={16} style={{ flexShrink: 0 }} />{error}</div>}
      {/* Sticky, so a result is seen while scrolled down to a stall; «⚠️» results (not sent) are amber, not «done» green */}
      {notice && <div data-testid="admin-notice" role="status" style={{ position: 'sticky', top: 'calc(var(--bk-head-h, 0px) + 8px)', zIndex: 20, display: 'flex', gap: 8, borderRadius: 12, padding: '10px 12px', marginBottom: 12, fontSize: 13, fontWeight: 600, lineHeight: 1.45, boxShadow: '0 6px 18px rgba(15,23,42,0.12)',
        ...(notice.startsWith('⚠️') ? { background: '#fffbeb', color: '#92400e', border: '1px solid #fcd34d' } : { background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0' }) }}>
        {!notice.startsWith('⚠️') && <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} />}<span style={{ minWidth: 0 }}>{notice}</span></div>}

      {tab === 0 && overview && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {stat(t('pending'), overview.pending_stores + overview.pending_staff, null, overview.pending_stores + overview.pending_staff ? '#dc2626' : '#0f172a', () => setTab(1))}
          {stat(t('stalls'), overview.stores, null, '#0f172a', () => setTab(2))}
          {stat(`${ROLE_INFO.porter.emoji} ${ROLE_INFO.porter[lang]} · ${ROLE_INFO.taxi.emoji} ${ROLE_INFO.taxi[lang]}`, `${overview.staff.porter} · ${overview.staff.taxi}`, overview.patta_enabled ? `${ROLE_INFO.pattachi.emoji} ${ROLE_INFO.pattachi[lang]}: ${overview.staff.pattachi}` : null, '#0f172a', () => setTab(3))}
          {stat(t('orders24'), overview.orders_24h, Object.entries(overview.orders_by_status).map(([k, v]) => `${T.order_status[k] || k} ${v}`).join('  '), '#0f172a', () => setTab(4))}
          {stat(t('revenue'), Math.round(overview.revenue_24h).toLocaleString(), 'UZS')}
          {overview.patta_enabled && overview.patta_today && stat(t('patta_today'), `${overview.patta_today.paid} / ${overview.patta_today.of}`, `${Math.round(overview.patta_today.total).toLocaleString()} UZS`, '#6d28d9', () => setTab(5))}
          {stat(t('radius'), `${overview.delivery_radius_km} km`, null, '#047857', () => setTab(6))}
        </div>
      )}

      {tab === 1 && (
        <>
          {pendingStores.length + pendingStaff.length === 0 && <div style={{ ...card, textAlign: 'center', color: '#64748b', padding: 24 }}>{t('no_requests')}</div>}
          {pendingStores.map(storeCard)}
          {pendingStaff.map(staffCard)}
        </>
      )}

      {tab === 2 && stores.map(storeCard)}
      {tab === KITS_TAB && (
        <KitsPanel lang={lang} stores={stores} categories={categories} onChanged={load} bindStoreId={bindStore}
          onError={setError} onNotice={(m) => { setNotice(m); setTimeout(() => setNotice(''), m.length > 40 ? 7000 : 2500); }} />
      )}
      {tab === 3 && overview?.patta_enabled && (
        <form data-testid="add-pattachi" style={{ ...card, background: '#f5f3ff', border: '1px solid #ddd6fe' }} onSubmit={(e) => {
          e.preventDefault();
          act(() => api.adminAddPattachi(pattachiForm.name, pattachiForm.phone, pattachiForm.pin).then(() => setPattachiForm({ name: '', phone: '+998 ', pin: '' })), t('p_added'));
        }}>
          <b style={{ fontSize: 15 }}>{t('add_pattachi')}</b>
          <div style={{ fontSize: 12, color: '#64748b', margin: '2px 0 8px' }}>{t('add_pattachi_hint')}</div>
          {[['name', 'p_name', 'text'], ['phone', 'p_phone', 'tel'], ['pin', 'p_pin', 'tel']].map(([key, label, type]) => (
            <input key={key} name={key} type={type} inputMode={key === 'name' ? 'text' : 'numeric'} placeholder={t(label)} value={pattachiForm[key]} maxLength={key === 'pin' ? 6 : 100}
              onChange={(e) => setPattachiForm((f) => ({ ...f, [key]: key === 'pin' ? e.target.value.replace(/\D/g, '') : e.target.value }))}
              style={{ width: '100%', boxSizing: 'border-box', height: 42, borderRadius: 10, border: '1px solid #e2e8f0', padding: '0 12px', fontSize: 15, marginBottom: 6 }} />
          ))}
          <button type="submit" disabled={pattachiForm.name.trim().length < 2 || pattachiForm.phone.replace(/\D/g, '').length < 12 || !/^\d{4,6}$/.test(pattachiForm.pin)}
            style={{ ...smallBtn('#7c3aed'), width: '100%', height: 42, fontSize: 14 }}>{t('p_add')}</button>
        </form>
      )}
      {tab === 3 && staff.filter((s) => overview?.patta_enabled || s.role !== 'pattachi').map(staffCard)}

      {tab === 4 && orders.map((o) => (
        <div key={o.id} style={card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <b>{T.order_status[o.status]} #{o.order_number}</b>
            <span style={{ fontWeight: 800 }}>{Math.round(o.total_amount).toLocaleString()}</span>
          </div>
          <div style={{ fontSize: 13, color: '#475569' }}>
            {o.customer_name} · <a href={`tel:${o.customer_phone.replace(/[^\d+]/g, '')}`} style={{ color: 'inherit' }}><Phone size={11} /> {o.customer_phone}</a>
          </div>
          <div style={{ fontSize: 13, color: '#64748b' }}>{o.delivery_address}</div>
          <div style={{ fontSize: 12, color: '#64748b' }}>
            {o.porter_name && `🛒 ${o.porter_name}`} {o.taxi_name && ` · 🚕 ${o.taxi_name}`} · {o.created_at ? new Date(`${o.created_at}Z`).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : ''}
          </div>
          {!viewer && o.status === 'no_show' && (
            <button type="button" style={{ ...smallBtn('#dcfce7', '#15803d'), marginTop: 8, marginRight: 6 }} onClick={() => act(() => api.adminUndoNoShow(o.id))}>{t('undo_no_show')}</button>
          )}
          {!viewer && !['delivered', 'cancelled', 'no_show', 'returned'].includes(o.status) && (
            <button type="button" style={{ ...smallBtn('#fee2e2', '#b91c1c'), marginTop: 8 }} onClick={() => window.confirm(t('cancel_confirm')) && act(() => api.adminCancelOrder(o.id))}>{t('cancel')}</button>
          )}
        </div>
      ))}

      {tab === 5 && overview?.patta_enabled && patta && (
        <>
          <div style={{ ...card, display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}>
            <span>{patta.day}</span>
            <span>{patta.paid_count} / {patta.stores.length} · {Math.round(patta.total).toLocaleString()} UZS</span>
          </div>
          {patta.stores.map((s) => (
            <div key={s.store_id} style={{ ...card, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: s.paid ? '#f0fdf4' : '#ffffff' }}>
              <div style={{ minWidth: 0 }}>
                <b>{stallLabel(s.stall_number, language)}</b> <span style={{ color: '#64748b', fontSize: 13 }}>{s.owner_name}</span>
                {s.paid && <div style={{ fontSize: 12, color: '#15803d' }}>{s.collector}</div>}
              </div>
              <span style={pill(s.paid ? '#16a34a' : '#dc2626')}>{s.paid ? `${t('paid')} · ${Math.round(s.amount).toLocaleString()}` : t('not_paid')}</span>
            </div>
          ))}
        </>
      )}

      {tab === 6 && (
        <>
        <div data-testid="self-only" style={{ ...card, display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b style={{ fontSize: 14 }}>🙋 {t('self_only')}</b>
            <div style={{ fontSize: 12, color: '#64748b' }}>{t('self_only_hint')}</div>
          </div>
          <button type="button" aria-label="self pickup only" onClick={() => act(() => api.adminSettings({ self_pickup_only: !overview?.self_pickup_only }))} style={{ width: 52, height: 32, flexShrink: 0, borderRadius: 16, border: 'none', background: overview?.self_pickup_only ? '#059669' : '#e2e8f0', position: 'relative', cursor: 'pointer' }}>
            <span style={{ position: 'absolute', top: 3, left: overview?.self_pickup_only ? 23 : 3, width: 26, height: 26, borderRadius: '50%', background: '#ffffff', boxShadow: '0 1px 3px rgba(0,0,0,0.25)' }} />
          </button>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); act(() => api.adminSettings({ delivery_radius_km: Number(settingsForm.radius), patta_amount: Number(settingsForm.patta), support_phone: settingsForm.phone, porter_fee: Number(settingsForm.porterFee || 0), taxi_fee: Number(settingsForm.taxiFee || 0), ...Object.fromEntries(LIMIT_KEYS.filter((key) => settingsForm[key]).map((key) => [key, Number(settingsForm[key])])) }), t('saved')); }} style={card}>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#475569', marginBottom: 6 }}>{t('radius')} ({t('km')})</label>
          <input value={settingsForm.radius} onChange={(e) => setSettingsForm({ ...settingsForm, radius: e.target.value.replace(/[^\d.]/g, '') })} inputMode="decimal" style={{ width: '100%', boxSizing: 'border-box', padding: 12, borderRadius: 12, border: '1.5px solid #e2e8f0', fontSize: 16, marginBottom: 12 }} />
          {overview?.patta_enabled && <label style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#475569', marginBottom: 6 }}>{t('patta_amount')} (UZS)</label>}
          {overview?.patta_enabled && <input value={settingsForm.patta} onChange={(e) => setSettingsForm({ ...settingsForm, patta: e.target.value.replace(/\D/g, '') })} inputMode="numeric" style={{ width: '100%', boxSizing: 'border-box', padding: 12, borderRadius: 12, border: '1.5px solid #e2e8f0', fontSize: 16, marginBottom: 12 }} />}
          <label style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#475569', marginBottom: 6 }}>{t('support_phone')}</label>
          <input value={settingsForm.phone} onChange={(e) => setSettingsForm({ ...settingsForm, phone: e.target.value.replace(/[^\d\s()+-]/g, '') })} type="tel" inputMode="tel" placeholder="+998 71 000 00 00" maxLength={30} style={{ width: '100%', boxSizing: 'border-box', padding: 12, borderRadius: 12, border: '1.5px solid #e2e8f0', fontSize: 16, marginBottom: 12 }} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {[['porterFee', 'porter_fee'], ['taxiFee', 'taxi_fee']].map(([key, label]) => (
              <label key={key} style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#475569', minWidth: 0 }}>
                {t(label)}
                <input value={settingsForm[key]} onChange={(e) => setSettingsForm({ ...settingsForm, [key]: e.target.value.replace(/\D/g, '') })} inputMode="numeric" style={{ width: '100%', boxSizing: 'border-box', padding: 12, borderRadius: 12, border: '1.5px solid #e2e8f0', fontSize: 16, marginTop: 6, marginBottom: 12 }} />
              </label>
            ))}
          </div>
          <div style={{ fontSize: 15, fontWeight: 800, margin: '4px 0 2px' }}>🛡 {t('limits')}</div>
          <div style={{ fontSize: 12, color: '#64748b', marginBottom: 8 }}>{t('limits_hint')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {LIMIT_KEYS.map((key) => (
              <label key={key} style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#475569', minWidth: 0 }}>
                {t(key)}
                <input value={settingsForm[key] ?? ''} onChange={(e) => setSettingsForm({ ...settingsForm, [key]: e.target.value.replace(/\D/g, '') })} inputMode="numeric" style={{ width: '100%', boxSizing: 'border-box', padding: 12, borderRadius: 12, border: '1.5px solid #e2e8f0', fontSize: 16, marginTop: 6, marginBottom: 12 }} />
              </label>
            ))}
          </div>
          <button type="submit" style={{ width: '100%', height: 48, borderRadius: 14, border: 'none', background: '#0f172a', color: '#ffffff', fontWeight: 800, fontSize: 15, cursor: 'pointer' }}>{t('save')}</button>
        </form>
        </>
      )}

      {tab === ANALYTICS_TAB && <AnalyticsPanel lang={lang} readOnly={viewer} />}
      {tab === MONITOR_TAB && <MonitorPanel lang={lang} />}
      {tab === 7 && (
        <>
          <form onSubmit={(e) => { e.preventDefault(); loadCustomers(customerQuery); }} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <input value={customerQuery} onChange={(e) => setCustomerQuery(e.target.value)} placeholder={t('search')} style={{ flex: 1, minWidth: 0, padding: 12, borderRadius: 12, border: '1.5px solid #e2e8f0', fontSize: 16 }} />
            <button type="submit" aria-label="search" style={{ ...smallBtn('#0f172a'), padding: '0 14px' }}>🔍</button>
          </form>
          {customers.length === 0 && <div style={{ ...card, textAlign: 'center', color: '#64748b', padding: 24 }}>{t('no_customers')}</div>}
          {customers.map((c) => (
            <div key={c.phone_key} style={{ ...card, background: c.blocked ? '#fef2f2' : '#ffffff' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <b style={{ fontSize: 15, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.tg_id ? '✈️ ' : ''}{c.name}</b>
                {c.blocked && <span style={pill('#dc2626')}>{statusName('blocked')}</span>}
              </div>
              <div style={{ fontSize: 13, color: '#475569' }}>
                <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} style={{ color: 'inherit' }}><Phone size={11} /> {c.phone}</a>
              </div>
              <div style={{ fontSize: 13, color: '#64748b' }}>
                {c.orders} {t('orders_count')} · ✅ {c.delivered} {t('received')} · ✖️ {c.cancelled} {t('cancelled')}{c.no_shows > 0 && <b style={{ color: '#b91c1c' }}> · 😔 {c.no_shows} {t('no_shows')}</b>} · #{c.last_order}
              </div>
              {c.blocked && c.block_reason && <div style={{ fontSize: 13, color: '#b91c1c' }}>{c.block_reason}</div>}
              {!viewer && <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {c.no_shows > 0 && <button type="button" style={smallBtn('#eff6ff', '#1d4ed8')} onClick={() => act(async () => { await api.adminForgive(c.phone_key); await loadCustomers(customerQuery); }, t('forgiven'))}>{t('forgive')}</button>}
                {c.blocked
                  ? <button type="button" style={smallBtn('#dcfce7', '#15803d')} onClick={() => unblockCustomer(c)}>{t('unblock')}</button>
                  : <button type="button" style={smallBtn('#fee2e2', '#b91c1c')} onClick={() => blockCustomer(c)}>{t('block')}</button>}
              </div>}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
