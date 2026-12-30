import { API_BASE_URL } from './config.js';

const TOKEN_KEY = 'q7_admin_token';
const REFRESH_KEY = 'q7_admin_refresh';

export function getAdminToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

function getAdminRefreshToken() {
  return localStorage.getItem(REFRESH_KEY) || '';
}

export function setAdminToken(token, refreshToken) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
    if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
  } else {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
  }
}

let refreshPromise = null;

async function refreshAdminSession() {
  const refreshToken = getAdminRefreshToken();
  if (!refreshToken) return false;
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.token) return false;
        setAdminToken(data.token, data.refresh_token || refreshToken);
        return true;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function request(path, options = {}, allowRetry = true) {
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

  if (res.status === 401 && allowRetry && path !== '/api/auth/login' && path !== '/api/auth/refresh' && getAdminRefreshToken()) {
    if (await refreshAdminSession()) return request(path, options, false);
  }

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
  updateOrderPayment: (id, payment_status) => request(`/api/admin/orders/${id}/payment`, {
    method: 'PATCH',
    body: JSON.stringify({ payment_status })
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
  getAuditLogs: () => request('/api/admin/audit-logs'),

  // Custom T-shirt designs
  getCustomDesigns: () => request('/api/admin/custom-designs'),
  getCustomDesign: (id) => request(`/api/admin/custom-designs/${id}`),
  updateCustomDesignStatus: (id, status) => request(`/api/admin/custom-designs/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status })
  }),
  deleteCustomDesign: (id) => request(`/api/admin/custom-designs/${id}`, {
    method: 'DELETE'
  }),

  // Employees & Roles (developer only)
  getUsers: () => request('/api/admin/users'),
  createUser: (payload) => request('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),
  updateUser: (id, payload) => request(`/api/admin/users/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload)
  }),
  deleteUser: (id) => request(`/api/admin/users/${id}`, {
    method: 'DELETE'
  })
};
