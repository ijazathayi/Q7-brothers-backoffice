import { API_BASE_URL } from './config.js';

const TOKEN_KEY = 'q7_admin_token';

export function getAdminToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setAdminToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request(path, options = {}) {
  const token = getAdminToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== '/api/auth/login') {
      setAdminToken('');
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const adminApi = {
  login: (email, password) => request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  me: () => request('/api/auth/me'),
  dashboard: () => request('/api/admin/dashboard'),
  uploadImage: (dataUrl) => request('/api/admin/upload', {
    method: 'POST',
    body: JSON.stringify({ dataUrl })
  }),

  // Products
  getProducts: () => request('/api/admin/products'),
  createProduct: (payload) => request('/api/admin/products', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),
  updateProduct: (id, payload) => request(`/api/admin/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload)
  }),
  deleteProduct: (id) => request(`/api/admin/products/${id}`, {
    method: 'DELETE'
  }),

  // Categories
  getCategories: () => request('/api/admin/categories'),
  createCategory: (payload) => request('/api/admin/categories', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),
  updateCategory: (id, payload) => request(`/api/admin/categories/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload)
  }),
  deleteCategory: (id) => request(`/api/admin/categories/${id}`, {
    method: 'DELETE'
  }),

  // Orders
  getOrders: (params = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v && v !== 'all') qs.set(k, v);
    }
    const q = qs.toString();
    return request(`/api/admin/orders${q ? `?${q}` : ''}`);
  },
  updateOrderStatus: (id, status) => request(`/api/admin/orders/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status })
  }),

  // Coupons
  getCoupons: () => request('/api/admin/coupons'),
  createCoupon: (payload) => request('/api/admin/coupons', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),
  updateCoupon: (id, payload) => request(`/api/admin/coupons/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  }),
  deleteCoupon: (id) => request(`/api/admin/coupons/${id}`, {
    method: 'DELETE'
  }),

  // Storefront Settings & CMS
  getSettings: () => request('/api/admin/settings'),
  saveSettings: (settings) => request('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ settings })
  }),
  getBanners: () => request('/api/admin/banners'),
  createBanner: (payload) => request('/api/admin/banners', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),
  updateBanner: (id, payload) => request(`/api/admin/banners/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload)
  }),
  deleteBanner: (id) => request(`/api/admin/banners/${id}`, {
    method: 'DELETE'
  }),

  // Customers & Logs
  getCustomers: () => request('/api/admin/customers'),
  getAuditLogs: () => request('/api/admin/audit-logs')
};
