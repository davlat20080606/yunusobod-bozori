import { getTelegramInitData } from './telegram';

const API_BASE = '/api';
const SELLER_SESSION_KEY = 'seller_session';

export function getSellerSession() {
  try {
    return JSON.parse(localStorage.getItem(SELLER_SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

export function setSellerSession(session) {
  try {
    if (session) localStorage.setItem(SELLER_SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SELLER_SESSION_KEY);
  } catch {}
}

function sessionStore(key) {
  return {
    get() {
      try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
    },
    set(value) {
      try {
        if (value) localStorage.setItem(key, JSON.stringify(value));
        else localStorage.removeItem(key);
      } catch {}
    }
  };
}

export const staffSession = sessionStore('staff_session');
export const adminSession = sessionStore('admin_session');

function tgHeaders() {
  const initData = getTelegramInitData();
  return initData ? { 'x-telegram-init-data': initData } : {};
}

async function readError(res, fallback) {
  const err = await res.json().catch(() => ({}));
  const detail = Array.isArray(err.detail) ? (err.detail[0]?.msg || fallback) : err.detail;
  const error = new Error(detail || fallback);
  error.status = res.status;
  return error;
}

// Seller requests carry the session token; an expired session signs the seller out
async function sellerFetch(path, options = {}) {
  const session = getSellerSession();
  const headers = { ...(options.headers || {}) };
  if (session?.token) headers['x-seller-token'] = session.token;
  if (options.body && !(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API_BASE}/seller${path}`, { ...options, headers });
  if (res.status === 401) {
    setSellerSession(null);
    window.dispatchEvent(new Event('seller-signed-out'));
  }
  if (!res.ok) throw await readError(res, 'Request failed');
  return res.json();
}

// Same pattern for workers (aravachi, taksichi, pattachi) and the bozorkom
async function tokenFetch(path, session, header, event, options = {}) {
  const current = session.get();
  const headers = { ...(options.headers || {}) };
  if (current?.token) headers[header] = current.token;
  if (options.body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (res.status === 401) {
    session.set(null);
    window.dispatchEvent(new Event(event));
  }
  if (!res.ok) throw await readError(res, 'Request failed');
  return res.json();
}

const staffFetch = (path, options) => tokenFetch(path, staffSession, 'x-staff-token', 'staff-signed-out', options);
const adminFetch = (path, options) => tokenFetch(path, adminSession, 'x-admin-token', 'admin-signed-out', options);
const json = (method, body) => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  // Platform rules: has this Telegram user accepted the current version? Accept it.
  async termsStatus() {
    const res = await fetch(`${API_BASE}/terms/status`, { headers: tgHeaders() });
    if (!res.ok) throw await readError(res, 'Rules check failed');
    return res.json();
  },
  async termsAccept(lang) {
    const res = await fetch(`${API_BASE}/terms/accept`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...tgHeaders() }, body: JSON.stringify({ lang })
    });
    if (!res.ok) throw await readError(res, 'Could not save');
    return res.json();
  },
  async getMe() {
    const res = await fetch(`${API_BASE}/me`, { headers: tgHeaders() });
    if (!res.ok) throw await readError(res, 'Failed to load profile');
    return res.json();
  },

  async getConfig() {
    const res = await fetch(`${API_BASE}/config`);
    if (!res.ok) throw await readError(res, 'Failed to load settings');
    return res.json();
  },

  // Workers
  async staffRegister(data) {
    const res = await fetch(`${API_BASE}/staff/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...tgHeaders() }, body: JSON.stringify(data)
    });
    if (!res.ok) throw await readError(res, 'Registration failed');
    return res.json();
  },
  async staffLogin(phone, pin) {
    const res = await fetch(`${API_BASE}/staff/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...tgHeaders() }, body: JSON.stringify({ phone, pin })
    });
    if (!res.ok) throw await readError(res, 'Login failed');
    return res.json();
  },
  staffSetCard: (card) => staffFetch('/staff/me/card', json('PATCH', { payment_card: card })),
  porterOrders: () => staffFetch('/porter/orders'),
  porterTake: (orderId) => staffFetch(`/porter/orders/${orderId}/take`, json('POST', {})),
  porterPicked: (itemId, isPicked) => staffFetch(`/porter/items/${itemId}/picked`, json('PATCH', { is_picked: isPicked })),
  porterStatus: (orderId, status, code) => staffFetch(`/porter/orders/${orderId}/status`, json('PATCH', { status, code })),
  porterWeight: (itemId, actualQuantity, photoUrl) => staffFetch(`/porter/items/${itemId}/weight`, json('PATCH', { actual_quantity: actualQuantity, photo_url: photoUrl || null })),
  porterMissing: (itemId, missing) => staffFetch(`/porter/items/${itemId}/missing`, json('POST', { missing })),
  async porterPhoto(file) {
    const fd = new FormData();
    fd.append('file', file);
    const session = staffSession.get();
    const res = await fetch(`${API_BASE}/porter/upload-photo`, { method: 'POST', body: fd, headers: session?.token ? { 'x-staff-token': session.token } : {} });
    if (!res.ok) throw await readError(res, 'Upload failed');
    return res.json();
  },
  porterTakeBatch: (orderIds) => staffFetch('/porter/batch/take', json('POST', { order_ids: orderIds })),
  porterRelease: (orderId) => staffFetch(`/porter/orders/${orderId}/release`, json('POST', {})),
  // «Xaridor kelmadi»: role is 'porter' or 'taxi'
  staffArrived: (role, orderId) => staffFetch(`/${role}/orders/${orderId}/arrived`, json('POST', {})),
  staffNoShow: (role, orderId) => staffFetch(`/${role}/orders/${orderId}/no-show`, json('POST', {})),
  staffUndoNoShow: (role, orderId) => staffFetch(`/${role}/orders/${orderId}/undo-no-show`, json('POST', {})),
  taxiOrders: () => staffFetch('/taxi/orders'),
  taxiTake: (orderId, etaMinutes) => staffFetch(`/taxi/orders/${orderId}/take`, json('POST', { eta_minutes: etaMinutes })),
  taxiStatus: (orderId, status, code) => staffFetch(`/taxi/orders/${orderId}/status`, json('PATCH', { status, code })),
  taxiRelease: (orderId) => staffFetch(`/taxi/orders/${orderId}/release`, json('POST', {})),
  pattaToday: () => staffFetch('/patta/today'),
  pattaPay: (storeId, amount) => staffFetch(`/patta/${storeId}`, json('POST', { amount })),
  pattaUndo: (storeId) => staffFetch(`/patta/${storeId}`, { method: 'DELETE' }),

  // Bozorkom
  async adminLogin(pin) {
    const res = await fetch(`${API_BASE}/admin/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...tgHeaders() }, body: JSON.stringify({ pin })
    });
    if (!res.ok) throw await readError(res, 'Login failed');
    return res.json();
  },
  adminOverview: () => adminFetch('/admin/overview'),
  adminStores: () => adminFetch('/admin/stores'),
  // 📄 QR sheets (Shuhrat, 2026-11-26): printed blank, bound to a stall at its registration at the bazaar
  adminKits: (status) => adminFetch(`/admin/kits${status ? `?status=${status}` : ''}`),
  adminMakeKits: (count) => adminFetch('/admin/kits', json('POST', { count })),
  adminPrintKits: (ids) => adminFetch('/admin/kits/print', json('POST', { ids })),
  adminLookupKit: (text) => adminFetch('/admin/kits/lookup', json('POST', { text })),
  adminFieldRegister: (form) => adminFetch('/admin/kits/register', json('POST', form)),
  adminBindKit: (kit, storeId, helperPhones = []) => adminFetch('/admin/kits/bind', json('POST', { kit, store_id: storeId, helper_phones: helperPhones })),
  adminRevokeKit: (id) => adminFetch(`/admin/kits/${id}/revoke`, json('POST', {})),
  adminFixOwnerPhone: (storeId, phone) => adminFetch(`/admin/kits/stores/${storeId}/owner-phone`, json('POST', { owner_phone: phone })),
  adminStoreStatus: (id, status) => adminFetch(`/admin/stores/${id}/status`, json('POST', { status })),
  adminStorePin: (id, pin) => adminFetch(`/admin/stores/${id}/reset-pin`, json('POST', { pin })),
  adminStaff: () => adminFetch('/admin/staff'),
  adminStaffStatus: (id, status) => adminFetch(`/admin/staff/${id}/status`, json('POST', { status })),
  adminAddPattachi: (name, phone, pin) => adminFetch('/admin/staff/pattachi', json('POST', { name, phone, pin })),
  adminStaffPin: (id, pin) => adminFetch(`/admin/staff/${id}/reset-pin`, json('POST', { pin })),
  adminOrders: () => adminFetch('/admin/orders'),
  adminCancelOrder: (id) => adminFetch(`/admin/orders/${id}/cancel`, json('POST', {})),
  adminUndoNoShow: (id) => adminFetch(`/admin/orders/${id}/undo-no-show`, json('POST', {})),
  adminForgive: (key) => adminFetch(`/admin/customers/${key}/forgive`, json('POST', {})),
  adminPatta: (day) => adminFetch(`/admin/patta${day ? `?day=${day}` : ''}`),
  adminSettings: (values) => adminFetch('/admin/settings', json('PUT', values)),
  adminAnalytics: (days) => adminFetch(`/admin/analytics?days=${days}`),
  adminMonitor: (period, date) => adminFetch(`/admin/monitor?period=${period}${date ? `&date=${date}` : ''}`),
  adminFeed: (beforeId) => adminFetch(`/admin/feed?limit=40${beforeId ? `&before_id=${beforeId}` : ''}`),
  adminSystem: () => adminFetch('/admin/system'),
  adminSendCsv: (days) => adminFetch('/admin/analytics/send-csv', json('POST', { days })),
  adminBackupNow: () => adminFetch('/admin/backup', json('POST', {})),
  adminCustomers: (q = '') => adminFetch(`/admin/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  adminBlockCustomer: (phone, reason) => adminFetch('/admin/customers/block', json('POST', { phone, reason })),
  adminUnblockCustomer: (key) => adminFetch(`/admin/customers/block/${key}`, json('DELETE')),

  // Stores & Categories
  async getStores(category = '') {
    const url = category ? `${API_BASE}/stores?category=${category}` : `${API_BASE}/stores`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Failed to fetch stores');
    return res.json();
  },

  async getCategories() {
    const res = await fetch(`${API_BASE}/stores/categories`);
    if (!res.ok) throw new Error('Failed to fetch categories');
    return res.json();
  },

  async getStoreDetail(slug) {
    const res = await fetch(`${API_BASE}/stores/${slug}`);
    if (!res.ok) throw new Error('Failed to fetch store details');
    return res.json();
  },

  // Products
  async getProducts(params = {}) {
    const query = new URLSearchParams();
    if (params.category) query.set('category', params.category);
    if (params.store_id) query.set('store_id', params.store_id);
    if (params.search) query.set('search', params.search);
    if (params.featured_only) query.set('featured_only', 'true');

    const res = await fetch(`${API_BASE}/products?${query.toString()}`);
    if (!res.ok) throw new Error('Failed to fetch products');
    return res.json();
  },

  // Orders
  async createOrder(orderData) {
    const res = await fetch(`${API_BASE}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...tgHeaders() },
      body: JSON.stringify(orderData)
    });
    if (!res.ok) throw await readError(res, 'Failed to place order');
    return res.json();
  },

  // Price with stall offers before ordering
  async quoteOrder(fulfillment, items) {
    const res = await fetch(`${API_BASE}/orders/quote`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fulfillment, items })
    });
    if (!res.ok) throw await readError(res, 'Failed to price the order');
    return res.json();
  },

  async confirmReceived(orderNumber) {
    const res = await fetch(`${API_BASE}/orders/${encodeURIComponent(orderNumber)}/received`, { method: 'POST' });
    if (!res.ok) throw await readError(res, 'Failed to confirm');
    return res.json();
  },

  // «Men shu yerdaman»: tells the aravachi/taxi and the Bozorkom the customer is there
  async customerHere(orderNumber) {
    const res = await fetch(`${API_BASE}/orders/${encodeURIComponent(orderNumber)}/here`, { method: 'POST' });
    if (!res.ok) throw await readError(res, 'Failed to send');
    return res.json();
  },

  async weightDecision(orderNumber, itemId, approve) {
    const res = await fetch(`${API_BASE}/orders/${encodeURIComponent(orderNumber)}/items/${itemId}/weight-decision`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approve })
    });
    if (!res.ok) throw await readError(res, 'Failed to send');
    return res.json();
  },

  // Orders of this Telegram user, kept on the server
  async myOrders() {
    const res = await fetch(`${API_BASE}/orders/mine`, { headers: tgHeaders() });
    if (!res.ok) return [];
    return res.json();
  },

  async getPromos() {
    const res = await fetch(`${API_BASE}/stores/promos/active`);
    if (!res.ok) throw await readError(res, 'Failed to load offers');
    return res.json();
  },

  // No aravachi in 7 minutes: wait 3 more minutes, or collect at the stalls yourself
  async extendSearch(orderNumber) {
    const res = await fetch(`${API_BASE}/orders/${encodeURIComponent(orderNumber)}/extend-search`, { method: 'POST' });
    if (!res.ok) throw await readError(res, 'Failed to send');
    return res.json();
  },

  async switchToSelfPickup(orderNumber) {
    const res = await fetch(`${API_BASE}/orders/${encodeURIComponent(orderNumber)}/self-pickup`, { method: 'POST' });
    if (!res.ok) throw await readError(res, 'Failed to send');
    return res.json();
  },

  async cancelOrder(orderNumber) {
    const res = await fetch(`${API_BASE}/orders/${encodeURIComponent(orderNumber)}/cancel`, { method: 'POST' });
    if (!res.ok) throw await readError(res, 'Failed to cancel order');
    return res.json();
  },

  async getReviews() {
    const res = await fetch(`${API_BASE}/reviews?limit=10`);
    if (!res.ok) throw await readError(res, 'Failed to load reviews');
    return res.json();
  },

  async reviewOrder(orderNumber, rating, comment) {
    const res = await fetch(`${API_BASE}/reviews/${encodeURIComponent(orderNumber)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating, comment })
    });
    if (!res.ok) throw await readError(res, 'Failed to send review');
    return res.json();
  },

  async getOrder(orderNumber) {
    if (!orderNumber) throw new Error('Order number required');
    const cleanNum = String(orderNumber).replace(/^#/, '').trim();
    const res = await fetch(`${API_BASE}/orders/${encodeURIComponent(cleanNum)}`);
    if (!res.ok) throw new Error('Order not found');
    return res.json();
  },

  // Seller API
  async sellerLogin(phone, pin) {
    const res = await fetch(`${API_BASE}/seller/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...tgHeaders() },
      body: JSON.stringify({ phone_or_slug: phone, pin })
    });
    if (!res.ok) throw await readError(res, 'Login failed');
    return res.json();
  },

  async registerStore(storeData) {
    const res = await fetch(`${API_BASE}/seller/register-store`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...tgHeaders() },
      body: JSON.stringify(storeData)
    });
    if (!res.ok) throw await readError(res, 'Failed to register store');
    return res.json();
  },

  async uploadMedia(file) {
    // Photos are shrunk before this, in services/media.js uploadMedia()
    const formData = new FormData();
    formData.append('file', file);
    return sellerFetch('/upload-media', { method: 'POST', body: formData });
  },

  async editProduct(productId, fields) {
    return sellerFetch(`/products/${productId}`, { method: 'PATCH', body: JSON.stringify(fields) });
  },

  async deleteProduct(productId) {
    return sellerFetch(`/products/${productId}`, { method: 'DELETE' });
  },

  async createProduct(productData) {
    return sellerFetch('/stores/me/products', { method: 'POST', body: JSON.stringify(productData) });
  },


  async updateStoreProfile(storeData) {
    return sellerFetch('/stores/me', { method: 'PATCH', body: JSON.stringify(storeData) });
  },

  async getMyStoreDashboard() {
    return sellerFetch('/my-store');
  },

  async updateProductPrice(productId, price, old_price = null) {
    return sellerFetch(`/products/${productId}/price`, { method: 'PATCH', body: JSON.stringify({ price, old_price }) });
  },

  async toggleProductAvailability(productId, is_available) {
    return sellerFetch(`/products/${productId}/availability`, { method: 'PATCH', body: JSON.stringify({ is_available }) });
  },

  async toggleStoreStatus() {
    return sellerFetch('/stores/me/toggle-status', { method: 'PATCH' });
  },

  async getStoreOrders() {
    return sellerFetch('/orders');
  },
  // A stall's team: the owner and helpers who joined by QR code
  async sellerTgLogin() {
    const res = await fetch(`${API_BASE}/seller/tg-login`, { method: 'POST', headers: tgHeaders() });
    if (!res.ok) throw await readError(res, 'Not linked');
    return res.json();
  },
  sellerInvite: () => sellerFetch('/invite', { method: 'POST' }),
  sellerStallQr: () => sellerFetch('/stall-qr'),
  sellerSendStallQr: (image) => sellerFetch('/stall-qr/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image }) }),
  sellerMembers: () => sellerFetch('/members'),
  sellerRemoveMember: (id) => sellerFetch(`/members/${id}`, { method: 'DELETE' }),
  // 📱 Helpers the owner adds by their Telegram number, no QR (Shuhrat, 2026-11-28)
  sellerHelperPhones: () => sellerFetch('/helper-phones'),
  sellerAddHelperPhone: (name, phone) => sellerFetch('/helper-phones', { method: 'POST', body: JSON.stringify({ name, phone }) }),
  sellerDeleteHelperPhone: (id) => sellerFetch(`/helper-phones/${id}`, { method: 'DELETE' }),
  sellerItemWeight: (itemId, actualQuantity) => sellerFetch(`/items/${itemId}/weight`, { method: 'PATCH', body: JSON.stringify({ actual_quantity: actualQuantity }) }),
  sellerItemMissing: (itemId, missing) => sellerFetch(`/items/${itemId}/missing`, { method: 'POST', body: JSON.stringify({ missing }) }),
  sellerOrderReady: (orderId) => sellerFetch(`/orders/${orderId}/ready`, { method: 'POST' }),
  sellerOrderHanded: (orderId) => sellerFetch(`/orders/${orderId}/handed`, { method: 'POST' }),
  sellerOrderReturned: (orderId) => sellerFetch(`/orders/${orderId}/returned`, { method: 'POST' }),
  sellerPromos: () => sellerFetch('/promos'),
  sellerStock: (lines) => sellerFetch('/stock', { method: 'POST', body: JSON.stringify({ lines }) }),
  sellerAddPromo: (promo) => sellerFetch('/promos', { method: 'POST', body: JSON.stringify(promo) }),
  sellerDeletePromo: (id) => sellerFetch(`/promos/${id}`, { method: 'DELETE' }),
  // 📒 Nasiya daftari: only this stall's notebook
  sellerDebts: () => sellerFetch('/debts'),
  sellerDebt: (id) => sellerFetch(`/debts/${id}`),
  sellerAddDebt: (debt) => sellerFetch('/debts', { method: 'POST', body: JSON.stringify(debt) }),
  // 👥 Mijozlarim: the stall's own customers (Shuhrat, 2026-11-28)
  sellerClients: () => sellerFetch('/clients'),
  sellerAddClient: (c) => sellerFetch('/clients', { method: 'POST', body: JSON.stringify(c) }),
  sellerEditClient: (id, c) => sellerFetch(`/clients/${id}`, { method: 'PATCH', body: JSON.stringify(c) }),
  sellerDeleteClient: (id) => sellerFetch(`/clients/${id}`, { method: 'DELETE' }),
  sellerInviteClient: (id) => sellerFetch(`/clients/${id}/invite`, { method: 'POST' }),
  sellerShopLink: () => sellerFetch('/clients/shop-link'),
  sellerDebtPay: (id, amount) => sellerFetch(`/debts/${id}/pay`, { method: 'POST', body: JSON.stringify({ amount }) }),
  sellerDebtSnooze: (id, days) => sellerFetch(`/debts/${id}/snooze`, { method: 'POST', body: JSON.stringify({ days }) }),
  sellerDebtRemind: (id) => sellerFetch(`/debts/${id}/remind`, { method: 'POST' }),
  sellerDebtClaim: (id, accept) => sellerFetch(`/debts/${id}/claim`, { method: 'POST', body: JSON.stringify({ accept }) }),
  sellerDebtCancel: (id, reason) => sellerFetch(`/debts/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),

  // Market stats
  async getMarketStats() {
    const res = await fetch(`${API_BASE}/stats/summary`);
    if (!res.ok) throw new Error('Failed to fetch stats');
    return res.json();
  }
};
