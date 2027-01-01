import { API_BASE_URL, mediaUrl } from './config.js';
import { adminApi, getAdminToken, setAdminToken } from './api.js';
import { initImageLoaders } from './img-loader.js';
import { initPasswordToggles } from './password-toggle.js';
import { initDesignViewer } from './design-viewer.js';

const $ = (id) => document.getElementById(id);

const state = {
  user: null,
  currentView: 'dashboard',
  currency: '₹',
  categories: [],
  products: [],
  orders: [],
  coupons: [],
  banners: [],
  employees: [],
  settings: {},
  pendingProductChanges: new Map(),
  sheetErrors: [],
  ordersTab: 'all'
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function money(n) {
  return `${state.currency}${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function toast(msg, type = 'info') {
  const stack = $('toastStack');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function openModal(html) {
  $('adminModalBody').innerHTML = html;
  $('adminModal').classList.remove('hidden');
}

function closeModal() {
  $('adminModal').classList.add('hidden');
  $('adminModalBody').innerHTML = '';
}

function statusPillClass(status) {
  switch (status) {
    case 'delivered': return 'green';
    case 'shipped': return 'blue';
    case 'packed':
    case 'confirmed': return 'gold';
    case 'pending': return 'amber';
    case 'cancelled': return 'red';
    default: return 'gray';
  }
}

// UPI payment helpers. Delivery status and payment status are separate.
function isUpiOrder(order) {
  return String(order.payment_method || '').toUpperCase() === 'UPI';
}
function isUpiUnpaid(order) {
  return isUpiOrder(order) && String(order.payment_status || 'pending') !== 'paid' && order.status !== 'cancelled';
}
function paymentStatusLabel(order) {
  if (!isUpiOrder(order)) return 'COD';
  const ps = String(order.payment_status || 'pending');
  if (ps === 'paid') return 'Paid';
  if (ps === 'submitted') return 'UTR submitted';
  return 'Payment pending';
}
function paymentPillClass(order) {
  if (!isUpiOrder(order)) return 'gray';
  const ps = String(order.payment_status || 'pending');
  if (ps === 'paid') return 'green';
  if (ps === 'submitted') return 'blue';
  return 'amber';
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ==================== VIEW ROUTING ====================

const VIEW_META = {
  dashboard: ['Dashboard Overview', 'Real-time KPIs pulled from the Q7 SQLite database'],
  products: ['Products Manager', 'Add, edit, price, and publish tees & jerseys to the database'],
  multiEdit: ['Multi Edit Sheet', 'Edit many products at once, like an Excel sheet'],
  inventory: ['Inventory Control', 'Fast inline stock updates reflected instantly on the live catalog'],
  categories: ['Categories Manager', 'Organize storefront collections and display order'],
  orders: ['Orders Manager', 'Process customer orders and update live tracking statuses'],
  coupons: ['Coupons & Promotions', 'Manage discount codes validated by the backend'],
  cms: ['Storefront Data (CMS)', 'Update announcement bar, branding, shipping, contact & copy'],
  banners: ['Hero Banners', 'Control homepage hero slides stored in the database'],
  customDesigns: ['Custom T-Shirt Designs', 'Designs saved from the storefront Custom T-Shirts Editor'],
  customers: ['Customers & Subscribers', 'Registered shoppers and newsletter inner circle'],
  employees: ['Employees & Roles', 'Create accounts, edit details, change roles, and delete users — developer only'],
  logs: ['Audit Logs', 'History of all back-office mutations committed to SQLite']
};

async function switchView(view) {
  state.currentView = view;
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  const [title, sub] = VIEW_META[view] || ['Back Office', ''];
  $('pageTitle').textContent = title;
  $('pageSubtitle').textContent = sub;
  $('sidebar').classList.remove('open');

  const area = $('contentArea');
  area.innerHTML = '<div class="panel-card"><p style="color:var(--muted)">Loading from backend database...</p></div>';

  try {
    switch (view) {
      case 'dashboard': await renderDashboard(area); break;
      case 'products': await renderProducts(area); break;
      case 'multiEdit': await renderMultiEdit(area); break;
      case 'inventory': await renderInventory(area); break;
      case 'categories': await renderCategories(area); break;
      case 'orders': await renderOrders(area); break;
      case 'coupons': await renderCoupons(area); break;
      case 'cms': await renderCms(area); break;
      case 'banners': await renderBanners(area); break;
      case 'customDesigns': await renderCustomDesigns(area); break;
      case 'customers': await renderCustomers(area); break;
      case 'employees': await renderEmployees(area); break;
      case 'logs': await renderLogs(area); break;
    }
  } catch (err) {
    area.innerHTML = `<div class="error-box">${esc(err.message)}</div>`;
    toast(err.message, 'error');
  }
}

// ==================== DASHBOARD ====================

async function renderDashboard(area) {
  const data = await adminApi.dashboard();
  const k = data.kpis;
  const settingsData = await adminApi.getSettings();
  state.currency = settingsData.settings?.currency_symbol || '₹';

  const pendingBadge = $('pendingOrdersBadge');
  pendingBadge.textContent = k.pending_orders;
  pendingBadge.classList.toggle('hidden', k.pending_orders <= 0);

  const maxStatus = Math.max(1, ...data.statusBreakdown.map(s => s.count));
  const maxStock = Math.max(1, ...data.categoryBreakdown.map(c => c.total_stock));

  area.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card highlight">
        <span class="kpi-label">Total Revenue</span>
        <div class="kpi-val">${money(k.total_revenue)}</div>
        <span class="kpi-sub">${k.total_orders} non-cancelled order(s)</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Pending Orders</span>
        <div class="kpi-val">${k.pending_orders}</div>
        <span class="kpi-sub">Awaiting confirmation / dispatch</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Active Products</span>
        <div class="kpi-val">${k.active_products} / ${k.total_products}</div>
        <span class="kpi-sub">${k.low_stock_count} low stock • ${k.out_of_stock_count} sold out</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Customers & Audience</span>
        <div class="kpi-val">${k.customers}</div>
        <span class="kpi-sub">${k.subscribers} newsletter subscriber(s)</span>
      </div>
    </div>

    <div class="grid-2">
      <div class="panel-card">
        <div class="panel-head">
          <h3>Orders by Status</h3>
          <span class="pill green">${data.liveStorefrontListeners} Live DB Stream Client(s)</span>
        </div>
        ${data.statusBreakdown.length ? data.statusBreakdown.map(s => `
          <div class="bar-row">
            <div class="bar-label">
              <strong style="text-transform:uppercase">${esc(s.status)}</strong>
              <span>${s.count} order(s) • ${money(s.revenue)}</span>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${(s.count / maxStatus) * 100}%"></div></div>
          </div>
        `).join('') : '<p style="color:var(--muted)">No orders recorded yet.</p>'}
      </div>

      <div class="panel-card">
        <div class="panel-head"><h3>Inventory by Category</h3></div>
        ${data.categoryBreakdown.map(c => `
          <div class="bar-row">
            <div class="bar-label">
              <strong>${esc(c.name)}</strong>
              <span>${c.total_stock} units (${c.product_count} SKU)</span>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${(c.total_stock / maxStock) * 100}%"></div></div>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="grid-2">
      <div class="panel-card">
        <div class="panel-head">
          <h3>Recent Orders</h3>
          <button class="btn-outline btn-sm" id="dashGoOrders">View All</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Order #</th><th>Customer</th><th>Total</th><th>Status</th></tr></thead>
            <tbody>
              ${data.recentOrders.map(o => `
                <tr>
                  <td><strong>${esc(o.order_number)}</strong></td>
                  <td>${esc(o.customer_name)}</td>
                  <td>${money(o.total)}</td>
                  <td><span class="pill ${statusPillClass(o.status)}">${esc(o.status)}</span></td>
                </tr>
              `).join('') || '<tr><td colspan="4" style="color:var(--muted)">No orders yet</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel-card">
        <div class="panel-head">
          <h3>Low Stock Watchlist</h3>
          <button class="btn-outline btn-sm" id="dashGoInv">Restock</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Product</th><th>SKU</th><th>Stock</th></tr></thead>
            <tbody>
              ${data.lowStockProducts.map(p => `
                <tr>
                  <td>${esc(p.name)}</td>
                  <td><code>${esc(p.sku)}</code></td>
                  <td><span class="pill ${p.stock_qty === 0 ? 'red' : 'amber'}">${p.stock_qty} left</span></td>
                </tr>
              `).join('') || '<tr><td colspan="3" style="color:var(--muted)">All items well stocked ✓</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  $('dashGoOrders')?.addEventListener('click', () => switchView('orders'));
  $('dashGoInv')?.addEventListener('click', () => switchView('inventory'));
}

// ==================== PRODUCTS MANAGER ====================

async function renderProducts(area) {
  const [prodRes, catRes] = await Promise.all([adminApi.getProducts(), adminApi.getCategories()]);
  state.products = prodRes.products || [];
  state.categories = catRes.categories || [];

  area.innerHTML = `
    <div class="panel-card">
      <div class="panel-head">
        <h3>Catalog (${state.products.length} Products)</h3>
        <div class="toolbar-row">
          <input type="search" id="prodSearch" class="search-input" placeholder="Search name or SKU..." />
          <button class="btn-outline" id="multiEditBtn">Multi Edit</button>
          <button class="btn-gold" id="addProductBtn">+ Add New Product</button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Item</th><th>SKU</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th>Actions</th>
            </tr>
          </thead>
          <tbody id="productsTbody"></tbody>
        </table>
      </div>
    </div>
  `;

  const paint = (filter = '') => {
    const q = filter.toLowerCase();
    const list = state.products.filter(p =>
      !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || (p.category_name || '').toLowerCase().includes(q)
    );
    $('productsTbody').innerHTML = list.map(p => `
      <tr>
        <td>
          <div style="display:flex;align-items:center;gap:12px">
            <img src="${esc(mediaUrl(p.image_url))}" class="thumb" alt="${esc(p.name)}" />
            <div>
              <strong>${esc(p.name)}</strong>
              <div style="font-size:11.5px;color:var(--muted)">
                ${p.badge ? `<span class="pill gold" style="margin-right:4px">${esc(p.badge)}</span>` : ''}
                ${p.featured ? '★ Featured' : ''}
              </div>
            </div>
          </div>
        </td>
        <td><code>${esc(p.sku)}</code></td>
        <td>${esc(p.category_name)}</td>
        <td>
          <strong>${money(p.price)}</strong>
          ${p.compare_price ? `<div style="font-size:11px;color:var(--muted);text-decoration:line-through">${money(p.compare_price)}</div>` : ''}
        </td>
        <td>
          <span class="pill ${p.stock_qty === 0 ? 'red' : p.stock_qty <= p.low_stock_threshold ? 'amber' : 'green'}">
            ${p.stock_qty} units
          </span>
        </td>
        <td><span class="pill ${p.active ? 'green' : 'gray'}">${p.active ? 'Active' : 'Hidden'}</span></td>
        <td>
          <div style="display:flex;gap:6px">
            <button class="btn-outline btn-sm" data-edit-prod="${p.id}">Edit</button>
            <button class="btn-danger" data-del-prod="${p.id}">Delete</button>
          </div>
        </td>
      </tr>
    `).join('') || '<tr><td colspan="7" style="color:var(--muted);text-align:center">No products found.</td></tr>';

    $('productsTbody').querySelectorAll('[data-edit-prod]').forEach(btn => {
      btn.addEventListener('click', () => {
        const prod = state.products.find(x => x.id === Number(btn.dataset.editProd));
        if (prod) openProductModal(prod);
      });
    });
    $('productsTbody').querySelectorAll('[data-del-prod]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const prod = state.products.find(x => x.id === Number(btn.dataset.delProd));
        if (!prod || !confirm(`Delete "${prod.name}" from the database permanently?`)) return;
        try {
          await adminApi.deleteProduct(prod.id);
          toast(`Deleted "${prod.name}" from DB`, 'success');
          renderProducts(area);
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  };

  paint();
  $('prodSearch').addEventListener('input', (e) => paint(e.target.value));
  $('addProductBtn').addEventListener('click', () => openProductModal(null));
  $('multiEditBtn').addEventListener('click', () => switchView('multiEdit'));
}

// ==================== MULTI EDIT SHEET ====================

const SHEET_COLS = [
  { key: 'sku', label: 'SKU', type: 'text', width: 130 },
  { key: 'name', label: 'Product Name', type: 'text', width: 230 },
  { key: 'category', label: 'Category', type: 'text', width: 150 },
  { key: 'price', label: 'Price', type: 'number', width: 90 },
  { key: 'compare_price', label: 'Compare / MRP', type: 'number', width: 110 },
  { key: 'stock_qty', label: 'Stock', type: 'number', width: 80 },
  { key: 'low_stock_threshold', label: 'Low Stock Alert', type: 'number', width: 110 },
  { key: 'badge', label: 'Badge', type: 'text', width: 110 },
  { key: 'material', label: 'Material', type: 'text', width: 190 },
  { key: 'fit', label: 'Fit', type: 'text', width: 130 },
  { key: 'sizes', label: 'Sizes (comma separated)', type: 'text', width: 160 },
  { key: 'colors', label: 'Colors (Name:#hex, comma separated)', type: 'text', width: 220 },
  { key: 'description', label: 'Description', type: 'text', width: 280 },
  { key: 'images', label: 'Images (URLs, comma separated, first = main)', type: 'text', width: 280 },
  { key: 'active', label: 'Active', type: 'checkbox', width: 60 },
  { key: 'featured', label: 'Featured', type: 'checkbox', width: 70 }
];

// Value of one product field as shown in the sheet.
function sheetOriginal(p, key) {
  switch (key) {
    case 'category':
      return p.category_id ? (p.category_name === 'Uncategorized' ? '' : (p.category_name || '')) : '';
    case 'sizes':
      return (Array.isArray(p.sizes) ? p.sizes : []).join(', ');
    case 'colors':
      return (Array.isArray(p.colors) ? p.colors : []).map(c => `${c.name}:${c.hex || '#111111'}`).join(', ');
    case 'images':
      return (Array.isArray(p.gallery) && p.gallery.length ? p.gallery : (p.image_url ? [p.image_url] : [])).join(', ');
    case 'active':
      return p.active !== false;
    case 'featured':
      return Boolean(p.featured);
    case 'compare_price':
      return p.compare_price === null || p.compare_price === undefined ? '' : String(p.compare_price);
    default:
      return p[key] === null || p[key] === undefined ? '' : String(p[key]);
  }
}

async function renderMultiEdit(area) {
  const [prodRes, catRes] = await Promise.all([adminApi.getProducts(), adminApi.getCategories()]);
  state.products = prodRes.products || [];
  state.categories = catRes.categories || [];
  const pending = state.pendingProductChanges;

  // Remove unsaved changes for products that no longer exist.
  for (const id of [...pending.keys()]) {
    if (!state.products.some(p => p.id === id)) pending.delete(id);
  }

  area.innerHTML = `
    <div class="panel-card">
      <div class="panel-head">
        <div>
          <h3>Multi Edit Sheet <span class="pill gold">${state.products.length} Products</span></h3>
          <p class="sheet-hint">Change any cell for any product. You can also paste a column or a block copied from Excel. Only changed cells are saved. Check the changed cells, then click Save All Changes.</p>
        </div>
        <div class="toolbar-row">
          <input type="search" id="sheetSearch" class="search-input" placeholder="Search name, SKU or category..." />
          <button class="btn-outline" id="sheetDiscardBtn">Discard Changes</button>
          <button class="btn-outline" id="sheetBackBtn">Back to Products</button>
          <button class="btn-gold" id="sheetSaveBtn">Save All Changes</button>
        </div>
      </div>
      <div id="sheetErrors"></div>
      <div class="sheet-status" id="sheetStatus"></div>
      <div class="sheet-wrap">
        <table class="sheet-table" id="sheetTable">
          <thead>
            <tr>
              <th class="sheet-sticky-col sheet-row-num">#</th>
              ${SHEET_COLS.map(c => `<th style="min-width:${c.width}px">${esc(c.label)}</th>`).join('')}
            </tr>
          </thead>
          <tbody id="sheetBody"></tbody>
        </table>
      </div>
    </div>
  `;

  if (state.sheetErrors.length) {
    $('sheetErrors').innerHTML = `
      <div class="error-box sheet-errors">
        <strong>${state.sheetErrors.length} row problem(s). These rows were not saved. Fix them and save again.</strong>
        <ul>${state.sheetErrors.map(e => `<li>${esc(e)}</li>`).join('')}</ul>
      </div>
    `;
  }

  const originalOf = (p, key) => sheetOriginal(p, key);
  const sameAsOriginal = (p, key, val) => {
    const orig = originalOf(p, key);
    if (typeof orig === 'boolean') return Boolean(val) === orig;
    return String(val ?? '') === String(orig ?? '');
  };

  const updateStatus = () => {
    let cells = 0;
    for (const map of pending.values()) cells += Object.keys(map).length;
    const status = $('sheetStatus');
    if (!status) return;
    status.textContent = pending.size
      ? `${pending.size} product(s) changed, ${cells} cell(s) changed. Click Save All Changes to write to the database.`
      : 'No unsaved changes.';
    status.classList.toggle('has-changes', pending.size > 0);
    const saveBtn = $('sheetSaveBtn');
    if (saveBtn) {
      saveBtn.textContent = pending.size ? `Save All Changes (${pending.size})` : 'Save All Changes';
      saveBtn.disabled = pending.size === 0;
    }
  };

  const paintRows = () => {
    const q = String($('sheetSearch').value || '').trim().toLowerCase();
    const list = state.products.filter(p =>
      !q || String(p.name || '').toLowerCase().includes(q) || String(p.sku || '').toLowerCase().includes(q) || String(p.category_name || '').toLowerCase().includes(q)
    );
    $('sheetBody').innerHTML = list.map((p, rowIdx) => {
      const rowChanges = pending.get(p.id) || {};
      const cells = SHEET_COLS.map((c, colIdx) => {
        const field = c.key;
        const hasChange = Object.prototype.hasOwnProperty.call(rowChanges, field);
        const attrs = `data-prod="${p.id}" data-field="${field}" data-row="${rowIdx}" data-col="${colIdx}"`;
        if (c.type === 'checkbox') {
          const checked = hasChange ? Boolean(rowChanges[field]) : Boolean(originalOf(p, field));
          return `<td class="sheet-cell sheet-cell-center"><input type="checkbox" class="sheet-check${hasChange ? ' cell-dirty' : ''}" ${attrs} ${checked ? 'checked' : ''} /></td>`;
        }
        const val = hasChange ? rowChanges[field] : originalOf(p, field);
        const type = c.type === 'number' ? 'number" step="0.01" min="0' : 'text';
        return `<td class="sheet-cell"><input type="${type}" class="sheet-input${hasChange ? ' cell-dirty' : ''}" ${attrs} value="${esc(String(val))}" title="${esc(String(val))}" autocomplete="off" spellcheck="false" /></td>`;
      }).join('');
      return `<tr class="${pending.has(p.id) ? 'row-dirty' : ''}">
        <td class="sheet-sticky-col sheet-row-num">${rowIdx + 1}<span class="sheet-row-dot" title="This row has unsaved changes"></span></td>
        ${cells}
      </tr>`;
    }).join('') || `<tr><td colspan="${SHEET_COLS.length + 1}" class="sheet-empty">No products found.</td></tr>`;
  };

  const onEdit = (input) => {
    const prod = state.products.find(p => p.id === Number(input.dataset.prod));
    if (!prod) return;
    const key = input.dataset.field;
    const raw = input.type === 'checkbox' ? input.checked : input.value;
    const map = pending.get(prod.id) || {};
    const dirty = !sameAsOriginal(prod, key, raw);
    if (dirty) map[key] = raw; else delete map[key];
    if (Object.keys(map).length) pending.set(prod.id, map); else pending.delete(prod.id);
    input.classList.toggle('cell-dirty', dirty);
    if (input.type !== 'checkbox') input.title = input.value;
    const tr = input.closest('tr');
    if (tr) tr.classList.toggle('row-dirty', pending.has(prod.id));
    updateStatus();
  };

  paintRows();

  const body = $('sheetBody');
  body.addEventListener('input', (e) => {
    const input = e.target.closest('.sheet-input, .sheet-check');
    if (input) onEdit(input);
  });
  body.addEventListener('change', (e) => {
    const input = e.target.closest('.sheet-check');
    if (input) onEdit(input);
  });

  // Enter moves to the same column in the next row, like Excel.
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const input = e.target.closest('.sheet-input, .sheet-check');
    if (!input) return;
    e.preventDefault();
    const next = body.querySelector(`[data-row="${Number(input.dataset.row) + 1}"][data-col="${input.dataset.col}"]`);
    if (next) { next.focus(); if (next.select) next.select(); }
  });

  // Paste a column or a block copied from Excel. Values fill down and right from the cell.
  body.addEventListener('paste', (e) => {
    const target = e.target.closest('.sheet-input, .sheet-check');
    if (!target) return;
    const text = (e.clipboardData || window.clipboardData).getData('text/plain') || '';
    if (!/[\t\r\n]/.test(text)) return;
    e.preventDefault();
    const startRow = Number(target.dataset.row);
    const startCol = Number(target.dataset.col);
    const lines = text.replace(/\r/g, '').split('\n');
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    const rows = [...body.querySelectorAll('tr')];
    let filled = 0;
    lines.forEach((line, r) => {
      line.split('\t').forEach((cellText, c) => {
        const rowEl = rows[startRow + r];
        if (!rowEl) return;
        const input = rowEl.querySelector(`[data-col="${startCol + c}"]`);
        if (!input) return;
        const val = cellText.trim();
        if (input.type === 'checkbox') {
          const low = val.toLowerCase();
          if (['1', 'true', 'yes', 'y', 'active', 'featured', 'on'].includes(low)) input.checked = true;
          else if (['0', 'false', 'no', 'n', 'hidden', 'off', ''].includes(low)) input.checked = false;
          else return;
        } else {
          input.value = val;
        }
        onEdit(input);
        filled += 1;
      });
    });
    if (filled) toast(`${filled} cell(s) pasted. They are not saved yet.`, 'info');
  });

  $('sheetSearch').addEventListener('input', paintRows);

  $('sheetDiscardBtn').addEventListener('click', async () => {
    if (!pending.size) { toast('No changes to discard', 'info'); return; }
    if (!confirm('Discard all unsaved changes in the Multi Edit sheet?')) return;
    pending.clear();
    state.sheetErrors = [];
    await renderMultiEdit($('contentArea'));
  });

  $('sheetBackBtn').addEventListener('click', () => {
    if (pending.size && !confirm('You have unsaved changes. Leave the Multi Edit sheet and lose them?')) return;
    pending.clear();
    state.sheetErrors = [];
    switchView('products');
  });

  $('sheetSaveBtn').addEventListener('click', async () => {
    if (!pending.size) return;
    const btn = $('sheetSaveBtn');
    btn.disabled = true;
    btn.textContent = 'Saving...';
    const errors = [];
    const createdCats = [];
    let saved = 0;

    for (const id of [...pending.keys()]) {
      const prod = state.products.find(p => p.id === id);
      const map = pending.get(id);
      if (!prod || !map) { pending.delete(id); continue; }
      const payload = {};
      let bad = false;
      const fail = (msg) => { errors.push(`"${prod.name || prod.sku}": ${msg}`); bad = true; };

      for (const [key, raw] of Object.entries(map)) {
        const text = typeof raw === 'string' ? raw.trim() : raw;
        if (key === 'sku') {
          const v = String(text).toUpperCase();
          if (!v) fail('SKU cannot be empty'); else payload.sku = v;
        } else if (key === 'name') {
          if (!String(text)) fail('product name cannot be empty'); else payload.name = String(text);
        } else if (key === 'category') {
          payload._category = String(text);
        } else if (key === 'price' || key === 'compare_price' || key === 'stock_qty' || key === 'low_stock_threshold') {
          const label = key === 'compare_price' ? 'compare / MRP' : key === 'low_stock_threshold' ? 'low stock alert' : key;
          if (key === 'compare_price' && (text === '' || text === null)) { payload.compare_price = null; continue; }
          if (text === '') { fail(`${label} is required`); continue; }
          const n = Number(text);
          if (!Number.isFinite(n) || n < 0) { fail(`${label} must be 0 or more`); continue; }
          if ((key === 'stock_qty' || key === 'low_stock_threshold') && !Number.isInteger(n)) { fail(`${label} must be a whole number`); continue; }
          payload[key] = n;
        } else if (key === 'badge') {
          payload.badge = String(text).toUpperCase();
        } else if (key === 'material' || key === 'fit') {
          if (!String(text)) fail(`${key} cannot be empty`); else payload[key] = String(text);
        } else if (key === 'sizes') {
          payload.sizes = [...new Set(String(text).split(',').map(s => s.trim().toUpperCase()).filter(Boolean))];
        } else if (key === 'colors') {
          const colors = [];
          for (const part of String(text).split(',')) {
            const item = part.trim();
            if (!item) continue;
            const idx = item.indexOf(':');
            const name = (idx === -1 ? item : item.slice(0, idx)).trim();
            let hex = idx === -1 ? '' : item.slice(idx + 1).trim();
            if (!name) continue;
            if (!/^#[0-9a-f]{6}$/i.test(hex)) hex = hex ? `#${hex.replace(/[^0-9a-f]/gi, '').padEnd(6, '0').slice(0, 6)}` : '#111111';
            colors.push({ name, hex });
          }
          payload.colors = colors;
        } else if (key === 'description') {
          payload.description = String(text);
        } else if (key === 'images') {
          const gallery = String(text).split(/[,\n]/).map(u => u.trim()).filter(Boolean);
          payload.gallery = gallery;
          payload.image_url = gallery[0] || '';
        } else if (key === 'active' || key === 'featured') {
          payload[key] = Boolean(raw);
        }
      }
      if (bad) continue;

      // Turn the category name into a category id. A new name makes a new category.
      if (payload._category !== undefined) {
        const catName = payload._category;
        if (!catName) {
          payload.category_id = null;
        } else {
          let cat = state.categories.find(c => String(c.name).toLowerCase() === catName.toLowerCase());
          if (!cat) {
            try {
              const res = await adminApi.createCategory({ name: catName, active: true });
              cat = res && res.category ? res.category : null;
              if (cat) { state.categories.push(cat); createdCats.push(catName); }
            } catch (err) {
              fail(`category "${catName}" could not be created: ${err.message}`);
            }
          }
          if (cat) payload.category_id = cat.id;
        }
        delete payload._category;
      }
      if (bad) continue;
      if (!Object.keys(payload).length) { pending.delete(id); continue; }

      try {
        const res = await adminApi.updateProduct(id, payload);
        if (res && res.product) {
          const idx = state.products.findIndex(p => p.id === id);
          if (idx !== -1) state.products[idx] = res.product;
        }
        pending.delete(id);
        saved += 1;
      } catch (err) {
        fail(err.message);
      }
    }

    state.sheetErrors = errors;
    if (saved) toast(`Saved ${saved} product(s) to the database`, 'success');
    if (createdCats.length) toast(`New category added: ${[...new Set(createdCats)].join(', ')}`, 'success');
    if (errors.length) toast(`${errors.length} problem(s). Some rows were not saved.`, 'error');
    if (!saved && !errors.length) toast('No changes to save', 'info');
    await renderMultiEdit($('contentArea'));
  });

  updateStatus();
}

// Single-field combo: click to see saved values, or type a new value.
function setupSingleCombo({ input, list, options }) {
  const close = () => list.classList.add('hidden');
  const render = () => {
    const filter = input.value.trim();
    const f = filter.toLowerCase();
    const shown = options.filter(o => !f || o.label.toLowerCase().includes(f));
    const exact = options.some(o => o.label.toLowerCase() === f);
    list.innerHTML = (shown.length
      ? shown.map(o => `<div class="combo-item ${f === o.label.toLowerCase() ? 'active' : ''}" data-value="${esc(o.value)}">${esc(o.label)}</div>`).join('')
      : '<div class="combo-empty">No saved values yet</div>')
      + (filter && !exact ? `<div class="combo-item combo-add" data-add="1">+ Add "${esc(filter)}"</div>` : '');
  };
  const open = () => {
    document.querySelectorAll('.combo-list').forEach(l => { if (l !== list) l.classList.add('hidden'); });
    render();
    list.classList.remove('hidden');
  };
  const choose = (label) => {
    const val = label.trim();
    if (!val) return;
    const existing = options.find(o => o.label.toLowerCase() === val.toLowerCase());
    if (!existing) options.push({ value: val, label: val, isNew: true });
    input.value = existing ? existing.label : val;
    close();
  };
  list.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const item = e.target.closest('.combo-item');
    if (!item) return;
    if (item.dataset.add) { choose(input.value); return; }
    const opt = options.find(o => String(o.value) === item.dataset.value);
    if (opt) input.value = opt.label;
    close();
  });
  input.addEventListener('focus', open);
  input.addEventListener('click', open);
  input.addEventListener('input', () => { render(); list.classList.remove('hidden'); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const f = input.value.trim();
      if (!f) return;
      const match = options.find(o => o.label.toLowerCase() === f.toLowerCase());
      if (match) { input.value = match.label; close(); } else choose(f);
    } else if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
  const root = input.closest('.combo');
  const arrow = root ? root.querySelector('.combo-arrow') : null;
  if (arrow) arrow.addEventListener('mousedown', (e) => { e.preventDefault(); input.focus(); open(); });
}

// Multi-value combo: tick saved values, or type a new one. Selected values show as chips.
function setupMultiCombo({ input, list, chips, options, selected, hasHex = false, upper = false }) {
  const close = () => list.classList.add('hidden');
  const renderChips = () => {
    chips.innerHTML = [...selected].map(val => {
      const opt = options.find(o => o.value === val) || { label: val };
      return `<span class="combo-chip">${opt.hex ? `<span class="color-dot" style="background:${esc(opt.hex)}"></span>` : ''}${esc(opt.label)}<button type="button" data-remove="${esc(val)}" aria-label="Remove">&times;</button></span>`;
    }).join('');
  };
  const renderList = () => {
    const filter = input.value.trim();
    const f = filter.toLowerCase();
    const typed = upper ? filter.toUpperCase() : filter;
    const shown = options.filter(o => !f || o.label.toLowerCase().includes(f));
    const exact = options.some(o => o.label.toLowerCase() === f);
    list.innerHTML = (shown.length
      ? shown.map(o => `<div class="combo-item ${selected.has(o.value) ? 'active' : ''}" data-value="${esc(o.value)}">${o.hex ? `<span class="color-dot" style="background:${esc(o.hex)}"></span>` : ''}${selected.has(o.value) ? '<span class="combo-tick">&#10003;</span>' : ''}${esc(o.label)}</div>`).join('')
      : '<div class="combo-empty">No saved values yet</div>')
      + (filter && !exact ? `<div class="combo-item combo-add" data-add="1">${hasHex ? `<input type="color" class="combo-add-hex" value="${esc((options.find(o => o.hex) || {}).hex || '#111111')}" />` : ''}+ Add "${esc(typed)}"</div>` : '');
  };
  const open = () => {
    document.querySelectorAll('.combo-list').forEach(l => { if (l !== list) l.classList.add('hidden'); });
    renderList();
    list.classList.remove('hidden');
  };
  const ensureOption = (label, hex) => {
    let val = String(label || '').trim();
    if (!val) return null;
    if (upper) val = val.toUpperCase();
    let opt = options.find(o => o.label.toLowerCase() === val.toLowerCase());
    if (!opt) {
      opt = { value: val, label: val, hex: hex || (options.find(o => o.hex) || {}).hex || '#111111', isNew: true };
      options.push(opt);
    }
    return opt;
  };
  const addValue = (label, hex) => {
    const opt = ensureOption(label, hex);
    if (!opt) return;
    selected.add(opt.value);
    renderChips();
    renderList();
  };
  chips.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove]');
    if (!btn) return;
    e.preventDefault();
    selected.delete(btn.dataset.remove);
    renderChips();
    if (!list.classList.contains('hidden')) renderList();
  });
  list.addEventListener('mousedown', (e) => {
    if (e.target.closest('.combo-add-hex')) return;
    e.preventDefault();
    const item = e.target.closest('.combo-item');
    if (!item) return;
    if (item.dataset.add) {
      const filter = input.value.trim();
      const hexEl = item.querySelector('.combo-add-hex');
      addValue(upper ? filter.toUpperCase() : filter, hexEl ? hexEl.value : undefined);
      input.value = '';
      renderList();
      return;
    }
    const val = item.dataset.value;
    if (selected.has(val)) selected.delete(val); else selected.add(val);
    renderChips();
    renderList();
  });
  input.addEventListener('focus', open);
  input.addEventListener('click', open);
  input.addEventListener('input', () => { renderList(); list.classList.remove('hidden'); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const f = input.value.trim();
      if (!f) return;
      const match = options.find(o => o.label.toLowerCase() === f.toLowerCase());
      addValue(match ? match.label : f);
      input.value = '';
      renderList();
    } else if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', (e) => {
    if (e.relatedTarget && e.relatedTarget.classList && e.relatedTarget.classList.contains('combo-add-hex')) return;
    setTimeout(close, 150);
  });
  const root = input.closest('.combo');
  const arrow = root ? root.querySelector('.combo-arrow') : null;
  if (arrow) arrow.addEventListener('mousedown', (e) => { e.preventDefault(); input.focus(); open(); });
  // Align saved values with option labels (case-insensitive).
  const aligned = [...selected].map(s => {
    const opt = options.find(o => o.label.toLowerCase() === String(s).toLowerCase());
    return opt ? opt.value : s;
  });
  selected.clear();
  aligned.forEach(s => selected.add(s));
  renderChips();
  return {
    getSelected: () => [...selected],
    commitTyped: () => {
      const f = input.value.trim();
      if (!f) return;
      const match = options.find(o => o.label.toLowerCase() === f.toLowerCase());
      addValue(match ? match.label : f);
      input.value = '';
    }
  };
}

function openProductModal(prod) {
  const isEdit = Boolean(prod);
  const uniq = (arr) => [...new Set(arr.map(v => String(v || '').trim()).filter(Boolean))];
  // Options come from values already saved on products. A value you add is shown next time.
  const materialOptions = uniq([
    ...(prod?.material ? [prod.material] : []),
    ...state.products.map(p => p.material)
  ]);
  if (!materialOptions.length) materialOptions.push('100% Combed Bio-Washed Cotton (240 GSM)');
  const fitOptions = uniq([
    ...(prod?.fit ? [prod.fit] : []),
    ...state.products.map(p => p.fit)
  ]);
  if (!fitOptions.length) fitOptions.push('Regular Fit');
  const sizeOptions = uniq([
    ...state.products.flatMap(p => (Array.isArray(p.sizes) ? p.sizes : [])),
    ...(prod?.sizes || [])
  ]).map(s => s.toUpperCase());
  if (!sizeOptions.length) sizeOptions.push('S', 'M', 'L', 'XL', 'XXL');
  const colorMap = new Map();
  for (const c of [...state.products.flatMap(p => (Array.isArray(p.colors) ? p.colors : [])), ...(prod?.colors || [])]) {
    if (c && c.name) colorMap.set(`${c.name}|${c.hex || '#111111'}`, { name: c.name, hex: c.hex || '#111111' });
  }
  if (!colorMap.size) colorMap.set('Obsidian Black|#111111', { name: 'Obsidian Black', hex: '#111111' });
  const colorOptions = [...colorMap.values()];
  const DEFAULT_COLORS = colorOptions;
  const matVal = prod?.material || '';
  const fitVal = prod?.fit || '';
  const catVal = (state.categories.find(c => c.id === prod?.category_id) || {}).name || '';
  const selectedSizes = new Set((prod?.sizes || ['S', 'M', 'L', 'XL', 'XXL']).map(s => String(s).toUpperCase()));
  const selectedColors = new Set((prod?.colors || DEFAULT_COLORS).map(c => `${c.name}|${c.hex || '#111111'}`));
  const imgUrl = prod?.image_url || '';
  const galleryImages = (Array.isArray(prod?.gallery) && prod.gallery.length ? prod.gallery : [imgUrl]).filter(Boolean);

  openModal(`
    <h3>${isEdit ? 'Edit Product' : 'Add New Product'}</h3>
    <form id="productForm" class="stack-form">
      <div class="form-grid-2">
        <div class="form-group">
          <label>Product Name *</label>
          <input type="text" id="pfName" value="${esc(prod?.name || '')}" required />
        </div>
        <div class="form-group">
          <label>SKU *</label>
          <input type="text" id="pfSku" value="${esc(prod?.sku || '')}" placeholder="Q7-TS-101" style="text-transform:uppercase" required />
        </div>
      </div>

      <div class="form-grid-3">
        <div class="form-group">
          <label>Category</label>
          <div class="combo">
            <input type="text" id="pfCategory" value="${esc(catVal)}" placeholder="Select or type a category" autocomplete="off" />
            <button type="button" class="combo-arrow" tabindex="-1" aria-label="Show categories">&#9662;</button>
            <div class="combo-list hidden" id="pfCategoryList"></div>
          </div>
        </div>
        <div class="form-group">
          <label>Selling Price (${state.currency}) *</label>
          <input type="number" id="pfPrice" step="0.01" min="0" value="${prod?.price ?? 899}" required />
        </div>
        <div class="form-group">
          <label>Compare / MRP (${state.currency})</label>
          <input type="number" id="pfCompare" step="0.01" min="0" value="${prod?.compare_price ?? ''}" placeholder="Optional" />
        </div>
      </div>

      <div class="form-grid-3">
        <div class="form-group">
          <label>Stock Quantity *</label>
          <input type="number" id="pfStock" min="0" value="${prod?.stock_qty ?? 25}" required />
        </div>
        <div class="form-group">
          <label>Low Stock Alert At</label>
          <input type="number" id="pfLowStock" min="0" value="${prod?.low_stock_threshold ?? 10}" />
        </div>
        <div class="form-group">
          <label>Badge</label>
          <select id="pfBadge">
            <option value="" ${!prod?.badge ? 'selected' : ''}>None</option>
            <option value="NEW" ${prod?.badge === 'NEW' ? 'selected' : ''}>NEW</option>
            <option value="BESTSELLER" ${prod?.badge === 'BESTSELLER' ? 'selected' : ''}>BESTSELLER</option>
            <option value="LIMITED" ${prod?.badge === 'LIMITED' ? 'selected' : ''}>LIMITED</option>
            <option value="SALE" ${prod?.badge === 'SALE' ? 'selected' : ''}>SALE</option>
          </select>
        </div>
      </div>

      <div class="form-grid-2">
        <div class="form-group">
          <label>Material</label>
          <div class="combo">
            <input type="text" id="pfMaterial" value="${esc(matVal)}" placeholder="Select or type a material" autocomplete="off" />
            <button type="button" class="combo-arrow" tabindex="-1" aria-label="Show materials">&#9662;</button>
            <div class="combo-list hidden" id="pfMaterialList"></div>
          </div>
        </div>
        <div class="form-group">
          <label>Fit</label>
          <div class="combo">
            <input type="text" id="pfFit" value="${esc(fitVal)}" placeholder="Select or type a fit" autocomplete="off" />
            <button type="button" class="combo-arrow" tabindex="-1" aria-label="Show fits">&#9662;</button>
            <div class="combo-list hidden" id="pfFitList"></div>
          </div>
        </div>
      </div>

      <div class="form-group">
        <label>Sizes</label>
        <div class="combo combo-multi">
          <div class="combo-chips" id="pfSizesChips"></div>
          <input type="text" id="pfSizesInput" placeholder="Select or type a size" autocomplete="off" />
          <button type="button" class="combo-arrow" tabindex="-1" aria-label="Show sizes">&#9662;</button>
          <div class="combo-list hidden" id="pfSizesList"></div>
        </div>
      </div>

      <div class="form-group">
        <label>Colors</label>
        <div class="combo combo-multi">
          <div class="combo-chips" id="pfColorsChips"></div>
          <input type="text" id="pfColorsInput" placeholder="Select or type a color" autocomplete="off" />
          <button type="button" class="combo-arrow" tabindex="-1" aria-label="Show colors">&#9662;</button>
          <div class="combo-list hidden" id="pfColorsList"></div>
        </div>
      </div>

      <div class="form-group">
        <label>Description</label>
        <textarea id="pfDesc" rows="3">${esc(prod?.description || '')}</textarea>
      </div>

      <div class="form-group">
        <label>Product Images (first image is the main image, others are sub images)</label>
        <div id="pfGallery" class="pf-gallery"></div>
        <div class="upload-box" style="margin-top:10px">
          <div style="flex:1;display:flex;flex-direction:column;gap:8px">
            <input type="file" id="pfFileInput" accept="image/png,image/jpeg,image/webp,image/gif" multiple />
            <div style="display:flex;gap:8px">
              <input type="text" id="pfImageUrl" placeholder="/uploads/... or https://... (adds an image)" style="flex:1" />
              <button type="button" class="btn-outline btn-sm" id="pfAddUrl">Add Image</button>
            </div>
          </div>
        </div>
      </div>

      <div style="display:flex;gap:10px 24px;flex-wrap:wrap">
        <label class="checkbox-row"><input type="checkbox" id="pfActive" ${prod?.active !== false ? 'checked' : ''} /> Active (Visible on Storefront)</label>
        <label class="checkbox-row"><input type="checkbox" id="pfFeatured" ${prod?.featured ? 'checked' : ''} /> Featured Drop</label>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;margin-top:8px">
        <button type="button" class="btn-outline" id="pfCancel">Cancel</button>
        <button type="submit" class="btn-gold">${isEdit ? 'Save Changes to DB' : 'Create Product in DB'}</button>
      </div>
    </form>
  `);

  $('pfCancel').addEventListener('click', closeModal);

  $('pfSku').addEventListener('input', (e) => {
    const pos = e.target.selectionStart;
    e.target.value = e.target.value.toUpperCase();
    if (pos !== null) e.target.setSelectionRange(pos, pos);
  });

  setupSingleCombo({
    input: $('pfCategory'),
    list: $('pfCategoryList'),
    options: state.categories.map(c => ({ value: String(c.id), label: c.name }))
  });
  setupSingleCombo({
    input: $('pfMaterial'),
    list: $('pfMaterialList'),
    options: materialOptions.map(m => ({ value: m, label: m }))
  });
  setupSingleCombo({
    input: $('pfFit'),
    list: $('pfFitList'),
    options: fitOptions.map(f => ({ value: f, label: f }))
  });
  const sizesCombo = setupMultiCombo({
    input: $('pfSizesInput'),
    list: $('pfSizesList'),
    chips: $('pfSizesChips'),
    options: sizeOptions.map(s => ({ value: s, label: s })),
    selected: selectedSizes,
    upper: true
  });
  const colorOptionList = colorOptions.map(c => ({ value: c.name, label: c.name, hex: c.hex }));
  const colorsCombo = setupMultiCombo({
    input: $('pfColorsInput'),
    list: $('pfColorsList'),
    chips: $('pfColorsChips'),
    options: colorOptionList,
    selected: new Set([...selectedColors].map(v => v.split('|')[0])),
    hasHex: true
  });

  function renderProductGallery() {
    const box = $('pfGallery');
    if (!box) return;
    if (galleryImages.length === 0) {
      box.innerHTML = '<div style="padding:14px;text-align:center;color:var(--muted);border:1px dashed var(--border);border-radius:8px">No images yet. Upload a product image below.</div>';
      return;
    }
    box.innerHTML = galleryImages.map((url, i) => `
      <div class="pf-gallery-item">
        <img src="${esc(mediaUrl(url))}" alt="Product image ${i + 1}" />
        ${i === 0
          ? '<span class="pf-gallery-main">Main</span>'
          : `<button type="button" class="btn-outline btn-sm" data-gallery-main="${i}">Set Main</button>`}
        <button type="button" class="btn-outline btn-sm" data-gallery-remove="${i}">Remove</button>
      </div>
    `).join('');
    box.querySelectorAll('[data-gallery-main]').forEach(btn => btn.addEventListener('click', () => {
      const [picked] = galleryImages.splice(Number(btn.dataset.galleryMain), 1);
      galleryImages.unshift(picked);
      renderProductGallery();
    }));
    box.querySelectorAll('[data-gallery-remove]').forEach(btn => btn.addEventListener('click', () => {
      galleryImages.splice(Number(btn.dataset.galleryRemove), 1);
      renderProductGallery();
    }));
  }
  renderProductGallery();

  $('pfAddUrl').addEventListener('click', () => {
    const url = $('pfImageUrl').value.trim();
    if (!url) return;
    galleryImages.push(url);
    $('pfImageUrl').value = '';
    renderProductGallery();
  });

  $('pfFileInput').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    let uploaded = 0;
    for (const file of files) {
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const res = await adminApi.uploadImage(dataUrl);
        galleryImages.push(res.url);
        uploaded += 1;
        renderProductGallery();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
    e.target.value = '';
    if (uploaded > 0) {
      toast(`${uploaded} image${uploaded > 1 ? 's' : ''} uploaded to backend storage!`, 'success');
    }
  });

  $('productForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const material = $('pfMaterial').value.trim();
    const fit = $('pfFit').value.trim();
    if (!material) { toast('Pick a material or type a new one', 'error'); return; }
    if (!fit) { toast('Pick a fit or type a new one', 'error'); return; }
    sizesCombo.commitTyped();
    colorsCombo.commitTyped();
    const sizes = sizesCombo.getSelected();
    const colors = colorsCombo.getSelected().map(name => {
      const opt = colorOptionList.find(c => c.value === name);
      return { name, hex: (opt && opt.hex) || '#111111' };
    }).filter(c => c.name);
    const typedCat = $('pfCategory').value.trim();

    try {
      let categoryId = null;
      if (typedCat) {
        const matchCat = state.categories.find(c => String(c.name).toLowerCase() === typedCat.toLowerCase());
        if (matchCat) {
          categoryId = matchCat.id;
        } else {
          const catRes = await adminApi.createCategory({ name: typedCat, active: true });
          categoryId = catRes && catRes.category ? catRes.category.id : null;
          toast(`New category "${typedCat}" added`, 'success');
        }
      }

      const payload = {
        name: $('pfName').value.trim(),
        sku: $('pfSku').value.trim().toUpperCase(),
        category_id: categoryId,
        price: Number($('pfPrice').value),
        compare_price: $('pfCompare').value === '' ? null : Number($('pfCompare').value),
        stock_qty: Number($('pfStock').value),
        low_stock_threshold: Number($('pfLowStock').value),
        badge: $('pfBadge').value,
        material,
        fit,
        sizes,
        colors,
        description: $('pfDesc').value.trim(),
        image_url: galleryImages[0] || '',
        gallery: galleryImages,
        active: $('pfActive').checked,
        featured: $('pfFeatured').checked
      };

      if (isEdit) {
        await adminApi.updateProduct(prod.id, payload);
        toast(`Updated "${payload.name}" in database`, 'success');
      } else {
        await adminApi.createProduct(payload);
        toast(`Created "${payload.name}" in database`, 'success');
      }
      closeModal();
      renderProducts($('contentArea'));
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ==================== INVENTORY CONTROL ====================

async function renderInventory(area) {
  const { products } = await adminApi.getProducts();
  state.products = products || [];
  const stockState = (p) => (p.stock_qty === 0 ? 'out' : p.stock_qty <= p.low_stock_threshold ? 'low' : 'in');
  const tabs = [
    { key: 'all', label: 'All Products' },
    { key: 'in', label: 'In Stock' },
    { key: 'low', label: 'Low Stock' },
    { key: 'out', label: 'Out of Stock' }
  ];
  let activeTab = 'all';

  area.innerHTML = `
    <div class="panel-card">
      <div class="panel-head">
        <h3>Real-Time Stock Adjustments</h3>
        <span class="pill gold">Writes directly to the database</span>
      </div>
      <div class="status-tabs" id="invTabs"></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Product</th><th>SKU</th><th>Price</th><th>Status</th><th>Stock Qty</th><th>Quick Save</th></tr></thead>
          <tbody id="invTbody"></tbody>
        </table>
      </div>
    </div>
  `;

  const paint = () => {
    $('invTabs').innerHTML = tabs.map(t => `
      <button type="button" class="status-tab ${activeTab === t.key ? 'active' : ''}" data-inv-tab="${t.key}">
        ${esc(t.label)} <span class="count">${t.key === 'all' ? state.products.length : state.products.filter(p => stockState(p) === t.key).length}</span>
      </button>
    `).join('');
    const list = state.products.filter(p => activeTab === 'all' || stockState(p) === activeTab);
    $('invTbody').innerHTML = list.map(p => `
      <tr>
        <td>
          <div style="display:flex;align-items:center;gap:10px">
            <img src="${esc(mediaUrl(p.image_url))}" class="thumb" alt="${esc(p.name)}" />
            <strong>${esc(p.name)}</strong>
          </div>
        </td>
        <td><code>${esc(p.sku)}</code></td>
        <td>${money(p.price)}</td>
        <td><span class="pill ${p.stock_qty === 0 ? 'red' : p.stock_qty <= p.low_stock_threshold ? 'amber' : 'green'}">${p.stock_qty === 0 ? 'Sold Out' : p.stock_qty <= p.low_stock_threshold ? 'Low Stock' : 'In Stock'}</span></td>
        <td><input type="number" class="inline-input" min="0" value="${p.stock_qty}" id="invQty_${p.id}" /></td>
        <td><button class="btn-gold btn-sm" data-save-inv="${p.id}">Update DB</button></td>
      </tr>
    `).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--muted)">No products in this list.</td></tr>';

    $('invTabs').querySelectorAll('[data-inv-tab]').forEach(btn => {
      btn.addEventListener('click', () => { activeTab = btn.dataset.invTab; paint(); });
    });
    $('invTbody').querySelectorAll('[data-save-inv]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.saveInv);
        const qty = Math.max(0, Number($(`invQty_${id}`).value));
        try {
          const res = await adminApi.updateProduct(id, { stock_qty: qty });
          const item = state.products.find(p => p.id === id);
          if (item) item.stock_qty = res?.product?.stock_qty ?? qty;
          toast('Inventory updated in database', 'success');
          paint();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  };
  paint();
}

// ==================== CATEGORIES MANAGER ====================

async function renderCategories(area) {
  const { categories } = await adminApi.getCategories();
  state.categories = categories || [];

  area.innerHTML = `
    <div class="panel-card">
      <div class="panel-head">
        <h3>Categories (${state.categories.length})</h3>
        <button class="btn-gold" id="addCatBtn">+ Add Category</button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Category</th><th>Slug</th><th>Products</th><th>Order</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${state.categories.map(c => `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:10px">
                    <img src="${esc(mediaUrl(c.image_url))}" class="thumb" />
                    <div><strong>${esc(c.name)}</strong><div style="font-size:11.5px;color:var(--muted)">${esc(c.description)}</div></div>
                  </div>
                </td>
                <td><code>${esc(c.slug)}</code></td>
                <td>${c.product_count}</td>
                <td>${c.sort_order}</td>
                <td><span class="pill ${c.active ? 'green' : 'gray'}">${c.active ? 'Active' : 'Hidden'}</span></td>
                <td>
                  <div style="display:flex;gap:6px">
                    <button class="btn-outline btn-sm" data-edit-cat="${c.id}">Edit</button>
                    <button class="btn-danger" data-del-cat="${c.id}">Delete</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  $('addCatBtn').addEventListener('click', () => openCategoryModal(null));
  area.querySelectorAll('[data-edit-cat]').forEach(btn => {
    btn.addEventListener('click', () => {
      const cat = state.categories.find(x => x.id === Number(btn.dataset.editCat));
      if (cat) openCategoryModal(cat);
    });
  });
  area.querySelectorAll('[data-del-cat]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.delCat);
      if (!confirm('Delete this category? Products in it will remain uncategorized.')) return;
      try {
        await adminApi.deleteCategory(id);
        toast('Category deleted from DB', 'success');
        renderCategories(area);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

function openCategoryModal(cat) {
  const isEdit = Boolean(cat);
  openModal(`
    <h3>${isEdit ? 'Edit Category' : 'Add Category'}</h3>
    <form id="catForm" class="stack-form">
      <div class="form-grid-2">
        <div class="form-group"><label>Name *</label><input id="cfName" value="${esc(cat?.name || '')}" required /></div>
        <div class="form-group"><label>Sort Order</label><input type="number" id="cfSort" value="${cat?.sort_order ?? 1}" /></div>
      </div>
      <div class="form-group"><label>Description</label><textarea id="cfDesc" rows="2">${esc(cat?.description || '')}</textarea></div>
      <div class="form-group"><label>Image URL</label><input id="cfImg" value="${esc(cat?.image_url || '/uploads/q7-brothers.png')}" /></div>
      <label class="checkbox-row"><input type="checkbox" id="cfActive" ${cat?.active !== 0 ? 'checked' : ''} /> Visible on Storefront</label>
      <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap">
        <button type="button" class="btn-outline" id="cfCancel">Cancel</button>
        <button type="submit" class="btn-gold">Save to DB</button>
      </div>
    </form>
  `);
  $('cfCancel').addEventListener('click', closeModal);
  $('catForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      name: $('cfName').value.trim(),
      description: $('cfDesc').value.trim(),
      image_url: $('cfImg').value.trim(),
      sort_order: Number($('cfSort').value),
      active: $('cfActive').checked
    };
    try {
      if (isEdit) await adminApi.updateCategory(cat.id, payload);
      else await adminApi.createCategory(payload);
      toast('Category saved to database', 'success');
      closeModal();
      renderCategories($('contentArea'));
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ==================== ORDERS MANAGER ====================

async function renderOrders(area) {
  const { orders } = await adminApi.getOrders();
  state.orders = orders || [];

  const statuses = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'];
  const statusTabs = [
    { key: 'all', label: 'All Orders' },
    { key: 'pending', label: 'New / Received' },
    { key: 'confirmed', label: 'Confirmed' },
    { key: 'packed', label: 'Packed' },
    { key: 'shipped', label: 'Shipped' },
    { key: 'delivered', label: 'Delivered' },
    { key: 'cancelled', label: 'Cancelled' },
    { key: 'payment_pending', label: 'Payment Pending' }
  ];
  let activeTab = state.ordersTab || 'all';

  area.innerHTML = `
    <div class="panel-card">
      <div class="panel-head">
        <h3>Customer Orders (${state.orders.length})</h3>
        <div class="toolbar-row">
          <select id="orderViewMode" class="search-input" style="min-width:120px">
            <option value="list">List view</option>
            <option value="grid">Grid view</option>
            <option value="images">Image view</option>
          </select>
          <input type="search" id="orderSearch" class="search-input" placeholder="Search order #, customer..." />
        </div>
      </div>
      <div class="status-tabs" id="orderTabs"></div>
      <div id="ordersContainer"></div>
    </div>
  `;

  const tabCount = (key) => {
    if (key === 'all') return state.orders.length;
    if (key === 'payment_pending') return state.orders.filter(o => isUpiUnpaid(o)).length;
    return state.orders.filter(o => o.status === key).length;
  };
  const renderTabs = () => {
    $('orderTabs').innerHTML = statusTabs.map(t => `
      <button type="button" class="status-tab ${activeTab === t.key ? 'active' : ''}" data-order-tab="${t.key}">
        ${esc(t.label)} <span class="count">${tabCount(t.key)}</span>
      </button>
    `).join('');
    $('orderTabs').querySelectorAll('[data-order-tab]').forEach(btn => {
      btn.addEventListener('click', () => { activeTab = btn.dataset.orderTab; state.ordersTab = activeTab; renderTabs(); paint(); });
    });
  };

  const paint = () => {
    const sf = activeTab;
    const q = $('orderSearch').value.trim().toLowerCase();
    const mode = $('orderViewMode') ? $('orderViewMode').value : 'list';
    const list = state.orders.filter(o => {
      if (sf === 'payment_pending') { if (!isUpiUnpaid(o)) return false; }
      else if (sf !== 'all' && o.status !== sf) return false;
      if (q && !o.order_number.toLowerCase().includes(q) && !o.customer_name.toLowerCase().includes(q) && !o.email.toLowerCase().includes(q)) return false;
      return true;
    });

    const container = $('ordersContainer');
    if (!container) return;

    const orderThumbs = (o, max = 3) => {
      const imgs = (o.items || []).slice(0, max).map(i =>
        `<img src="${esc(mediaUrl(i.image_url || ''))}" alt="${esc(i.product_name)}" title="${esc(i.product_name)}" />`
      ).join('');
      const more = (o.items || []).length > max ? `<span style="font-size:11px;color:var(--muted)">+${o.items.length - max}</span>` : '';
      return `<div class="order-thumbs">${imgs}${more}</div>`;
    };

    const NEXT_STEP = {
      pending: { next: 'confirmed', label: 'Confirm Order' },
      confirmed: { next: 'packed', label: 'Mark Packed' },
      packed: { next: 'shipped', label: 'Mark Shipped' },
      shipped: { next: 'delivered', label: 'Mark Delivered' }
    };
    const statusPillHtml = (o) => `<span class="pill ${statusPillClass(o.status)}">${esc(o.status)}</span>`;
    const paymentPillHtml = (o) => `<span class="pill ${paymentPillClass(o)}">${esc(paymentStatusLabel(o))}</span>`;
    const orderActionButtons = (o) => {
      const step = NEXT_STEP[o.status];
      const canCancel = ['pending', 'confirmed', 'packed'].includes(o.status);
      const unpaidUpi = isUpiUnpaid(o);
      // Unpaid UPI orders must be marked paid before they can be confirmed.
      const blockedConfirm = unpaidUpi && step && step.next === 'confirmed';
      return `
        ${unpaidUpi ? `<button class="btn-gold btn-sm" data-order-paid="${o.id}">Mark Paid</button>` : ''}
        ${step && !blockedConfirm ? `<button class="btn-gold btn-sm" data-order-action="${o.id}" data-next-status="${step.next}">${step.label}</button>` : ''}
        ${blockedConfirm ? '<span style="font-size:11px;color:var(--amber)">Mark paid first</span>' : ''}
        ${canCancel ? `<button class="btn-outline btn-sm" data-order-action="${o.id}" data-next-status="cancelled">Cancel</button>` : ''}
        ${!step && !canCancel ? '<span style="font-size:11px;color:var(--muted)">No more changes</span>' : ''}
      `;
    };

    const detailsBtn = (o) => `<button class="btn-outline btn-sm" data-view-order="${o.id}">Details</button>`;

    if (mode === 'list') {
      container.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Order #</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th><th>Action</th></tr></thead>
            <tbody id="ordersTbody"></tbody>
          </table>
        </div>
      `;
      const tbody = container.querySelector('#ordersTbody');
      tbody.innerHTML = list.map(o => `
        <tr>
          <td><strong>${esc(o.order_number)}</strong><div style="font-size:11px;color:var(--muted)">${esc(o.created_at.slice(0, 16))}</div></td>
          <td><strong>${esc(o.customer_name)}</strong><div style="font-size:11.5px;color:var(--muted)">${esc(o.email)} • ${esc(o.phone)}</div></td>
          <td><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">${orderThumbs(o)}<span style="font-size:12px;color:var(--muted)">${o.items.length} item(s)</span></div></td>
          <td><strong>${money(o.total)}</strong></td>
          <td><div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start">${paymentPillHtml(o)}${isUpiOrder(o) && o.upi_utr ? `<span style="font-size:11px;color:var(--muted)">UTR: ${esc(o.upi_utr)}</span>` : ''}</div></td>
          <td>${statusPillHtml(o)}</td>
          <td><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${orderActionButtons(o)}${detailsBtn(o)}</div></td>
        </tr>
      `).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--muted)">No matching orders.</td></tr>';
    } else if (mode === 'grid') {
      container.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px">
          ${list.map(o => `
            <div class="panel-card" style="padding:12px">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <strong>${esc(o.order_number)}</strong>
                <span style="font-size:11px;color:var(--muted)">${esc(o.created_at.slice(0, 16))}</span>
              </div>
              ${orderThumbs(o)}
              <div style="font-size:13px;margin-bottom:4px;margin-top:8px"><strong>${esc(o.customer_name)}</strong></div>
              <div style="font-size:11.5px;color:var(--muted);margin-bottom:8px">${esc(o.email)}</div>
              <div style="font-size:12px;margin-bottom:6px">${o.items.length} item(s) • ${money(o.total)}</div>
              <div style="margin-bottom:8px;display:flex;gap:6px;flex-wrap:wrap">${statusPillHtml(o)}${paymentPillHtml(o)}</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${orderActionButtons(o)}${detailsBtn(o)}</div>
            </div>
          `).join('') || '<p style="color:var(--muted)">No matching orders.</p>'}
        </div>
      `;
    } else {
      // image view: show product images for each order
      container.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px">
          ${list.map(o => `
            <div class="panel-card" style="padding:12px">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
                <strong>${esc(o.order_number)}</strong>
                <span style="font-size:11px;color:var(--muted)">${esc(o.created_at.slice(0, 16))}</span>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
                ${o.items.map(i => `<img src="${esc(mediaUrl(i.image_url || ''))}" alt="${esc(i.product_name)}" title="${esc(i.product_name)}" style="width:56px;height:56px;object-fit:cover;border-radius:6px;border:1px solid var(--border);background:#0a0a0d" />`).join('')}
              </div>
              <div style="font-size:13px;margin-bottom:4px"><strong>${esc(o.customer_name)}</strong></div>
              <div style="font-size:12px;margin-bottom:6px">${o.items.length} item(s) • ${money(o.total)}</div>
              <div style="margin-bottom:8px;display:flex;gap:6px;flex-wrap:wrap">${statusPillHtml(o)}${paymentPillHtml(o)}</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${orderActionButtons(o)}${detailsBtn(o)}</div>
            </div>
          `).join('') || '<p style="color:var(--muted)">No matching orders.</p>'}
        </div>
      `;
    }

    container.querySelectorAll('[data-order-action]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const orderId = Number(btn.dataset.orderAction);
        const next = btn.dataset.nextStatus;
        if (next === 'cancelled' && !confirm('Cancel this order? This is final. The stock will be returned.')) return;
        btn.disabled = true;
        try {
          await adminApi.updateOrderStatus(orderId, next);
          const item = state.orders.find(x => x.id === orderId);
          if (item) item.status = next;
          toast(`Order moved to ${next.toUpperCase()}`, 'success');
          renderTabs();
          paint();
        } catch (err) {
          btn.disabled = false;
          toast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('[data-order-paid]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const orderId = Number(btn.dataset.orderPaid);
        const o = state.orders.find(x => x.id === orderId);
        const amount = o ? money(o.total) : '';
        if (!confirm(`Mark order ${o?.order_number || ''} as PAID?\n\nCheck your bank statement first. Confirm that ${amount} arrived in your account.`)) return;
        btn.disabled = true;
        try {
          const res = await adminApi.updateOrderPayment(orderId, 'paid');
          if (o && res.order) Object.assign(o, res.order);
          toast('Payment confirmed. You can now confirm the order.', 'success');
          renderTabs();
          paint();
        } catch (err) {
          btn.disabled = false;
          toast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('[data-view-order]').forEach(btn => {
      btn.addEventListener('click', () => {
        const o = state.orders.find(x => x.id === Number(btn.dataset.viewOrder));
        if (!o) return;
        openModal(`
          <h3>Order ${esc(o.order_number)}</h3>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-bottom:16px;font-size:13px">
            <div class="panel-card" style="padding:12px">
              <strong style="color:var(--gold-bright)">Customer</strong>
              <div>${esc(o.customer_name)}</div>
              <div style="color:var(--muted)">${esc(o.email)}</div>
              <div style="color:var(--muted)">${esc(o.phone)}</div>
            </div>
            <div class="panel-card" style="padding:12px">
              <strong style="color:var(--gold-bright)">Shipping Address</strong>
              <div>${esc(o.address)}</div>
              <div>${esc(o.city)}, ${esc(o.state)} ${esc(o.postal_code)}</div>
            </div>
            <div class="panel-card" style="padding:12px">
              <strong style="color:var(--gold-bright)">Payment</strong>
              <div>${esc(o.payment_method)} — <span class="pill ${paymentPillClass(o)}">${esc(paymentStatusLabel(o))}</span></div>
              ${isUpiOrder(o) ? `<div style="color:var(--muted)">UTR: ${esc(o.upi_utr || 'Not entered')}</div>` : ''}
              ${o.paid_at ? `<div style="color:var(--muted)">Paid at: ${esc(String(o.paid_at).slice(0, 16).replace('T', ' '))}</div>` : ''}
              ${o.paid_by ? `<div style="color:var(--muted)">Checked by: ${esc(o.paid_by)}</div>` : ''}
            </div>
          </div>
          <div class="table-wrap" style="margin-bottom:14px">
            <table class="data-table">
              <thead><tr><th>Image</th><th>Item</th><th>Size</th><th>Color</th><th>Qty</th><th>Total</th></tr></thead>
              <tbody>
                ${o.items.map(i => `
                  <tr>
                    <td><img src="${esc(mediaUrl(i.image_url || ''))}" class="thumb" alt="${esc(i.product_name)}" /></td>
                    <td>${esc(i.product_name)}</td>
                    <td>${esc(i.size)}</td>
                    <td>${esc(i.color)}</td>
                    <td>${i.qty}</td>
                    <td>${money(i.line_total)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div style="text-align:right;font-size:13.5px">
            <div>Subtotal: ${money(o.subtotal)}</div>
            ${o.discount > 0 ? `<div>Discount (${esc(o.coupon_code)}): -${money(o.discount)}</div>` : ''}
            <div>Shipping: ${o.shipping === 0 ? 'FREE' : money(o.shipping)}</div>
            <div style="font-size:18px;font-weight:800;color:var(--gold-bright);margin-top:6px">Grand Total: ${money(o.total)}</div>
          </div>
        `);
      });
    });
  };

  renderTabs();
  paint();
  $('orderSearch').addEventListener('input', paint);
  if ($('orderViewMode')) $('orderViewMode').addEventListener('change', paint);
}

// ==================== COUPONS ====================

function couponDiscountText(c) {
  if (c.type === 'shipping') return 'Free shipping';
  if (c.type === 'fixed') return money(c.value);
  let text = `${esc(c.value)}%`;
  if (Number(c.max_discount) > 0) text += ` <span style="color:var(--text-muted)">(max ${money(c.max_discount)})</span>`;
  if (Array.isArray(c.tiers) && c.tiers.length) {
    text += `<div style="color:var(--text-muted);font-size:12px">${c.tiers.map(t => `${money(t.min_order)}+ → ${esc(t.percent)}%`).join(', ')}</div>`;
  }
  return text;
}

function couponRulesText(c) {
  const tags = [];
  if (c.first_order_only) tags.push('First order only');
  if (c.min_items > 0) tags.push(`Min ${c.min_items} item(s)`);
  if (c.per_customer_limit) tags.push(`${c.per_customer_limit} per customer`);
  if (c.applies_to === 'categories') tags.push(`${(c.category_ids || []).length} category(s)`);
  if (c.applies_to === 'products') tags.push(`${(c.product_ids || []).length} product(s)`);
  if (c.show_on_storefront === false) tags.push('Hidden from storefront');
  return tags.length
    ? tags.map(t => `<span class="pill gray" style="margin:0 4px 4px 0">${esc(t)}</span>`).join('')
    : '<span style="color:var(--text-muted)">All products</span>';
}

function openCouponModal(area, coupon) {
  const isEdit = !!coupon;
  const c = coupon || {
    type: 'percent', value: '', min_order: 0, max_discount: '', tiers: [], max_uses: '', expires_at: '',
    starts_at: '', title: '', description: '', notes: '', per_customer_limit: '', first_order_only: false,
    min_items: 0, applies_to: 'all', category_ids: [], product_ids: [], show_on_storefront: true, priority: 0
  };
  const tiers = Array.isArray(c.tiers) ? c.tiers : [];
  const exp = c.expires_at ? String(c.expires_at).slice(0, 10) : '';
  const startDate = c.starts_at ? String(c.starts_at).slice(0, 10) : '';
  const val = c.value !== '' && c.value !== 0 && c.value !== undefined && c.value !== null ? c.value : '';
  const catIds = new Set((c.category_ids || []).map(Number));
  const prodIds = new Set((c.product_ids || []).map(Number));
  const categories = state.categories || [];
  const products = state.products || [];

  openModal(`
    <h3>${isEdit ? `Edit Coupon ${esc(c.code)}` : 'Create Promo Coupon'}</h3>
    <form id="couponForm" class="stack-form">
      <div class="cp-section">
        <h4 class="cp-section-title">Basic details</h4>
        <div class="form-grid-2">
          <div class="form-group"><label>Code *</label><input id="cpCode" placeholder="Q7DROP20" value="${esc(isEdit ? c.code : '')}" ${isEdit ? 'disabled' : 'required'} /></div>
          <div class="form-group"><label>Internal title (only in back office)</label><input id="cpTitle" maxlength="80" placeholder="Diwali Sale" value="${esc(c.title || '')}" /></div>
        </div>
        <div class="form-grid-3">
          <div class="form-group"><label>Discount Type</label>
            <select id="cpType">
              <option value="percent">Percent (%)</option>
              <option value="fixed">Fixed Amount (₹)</option>
              <option value="shipping">Free Shipping</option>
            </select>
          </div>
          <div class="form-group" id="cpValGroup"><label id="cpValLabel">Percent off *</label><input type="number" id="cpVal" min="0" step="0.01" value="${esc(val)}" /></div>
          <div class="form-group" id="cpCapGroup"><label>Max Discount (₹, 0 = no cap)</label><input type="number" id="cpCap" min="0" step="0.01" value="${esc(c.max_discount ?? 0)}" /></div>
        </div>
      </div>

      <div class="cp-section">
        <h4 class="cp-section-title">Order value and usage limits</h4>
        <p class="cp-help">Leave a limit as 0 if you do not want a limit.</p>
        <div class="form-grid-3">
          <div class="form-group"><label>Min Order (₹)</label><input type="number" id="cpMin" min="0" step="0.01" value="${esc(c.min_order ?? 0)}" /></div>
          <div class="form-group"><label>Min Items in cart</label><input type="number" id="cpMinItems" min="0" value="${esc(c.min_items ?? 0)}" /></div>
          <div class="form-group"><label>Total Uses (0 = no limit)</label><input type="number" id="cpMaxUses" min="0" value="${esc(c.max_uses ?? 0)}" /></div>
          <div class="form-group"><label>Uses per customer (0 = no limit)</label><input type="number" id="cpPerCustomer" min="0" value="${esc(c.per_customer_limit ?? 0)}" /></div>
          <div class="form-group"><label>Start Date</label><input type="date" id="cpStart" value="${esc(startDate)}" /></div>
          <div class="form-group"><label>Expiry Date</label><input type="date" id="cpExp" value="${esc(exp)}" /></div>
        </div>
        <label class="checkbox-row"><input type="checkbox" id="cpFirstOrder" ${c.first_order_only ? 'checked' : ''} /> First order only (customer has no other order)</label>
      </div>

      <div class="cp-section" id="cpTiersGroup">
        <h4 class="cp-section-title">Spend more, get more (optional slabs)</h4>
        <p class="cp-help">Example: 10% on ₹599, then 20% on ₹999 and 30% on ₹1499. The best matching slab is used.</p>
        <div id="cpTiers"></div>
        <button type="button" class="btn-outline btn-sm" id="cpAddTier">+ Add Slab</button>
      </div>

      <div class="cp-section">
        <h4 class="cp-section-title">Where it applies</h4>
        <p class="cp-help">"All products" gives the discount on the full cart. Selected categories or products give the discount only on the matching items. The minimum order and slabs then use only those items.</p>
        <div class="form-grid-2">
          <div class="form-group"><label>Applies to</label>
            <select id="cpApplies">
              <option value="all">All products</option>
              <option value="categories">Selected categories</option>
              <option value="products">Selected products</option>
            </select>
          </div>
        </div>
        <div class="cp-check-list hidden" id="cpCategories">
          ${categories.map(cat => `<label class="checkbox-row"><input type="checkbox" class="cp-cat" value="${cat.id}" ${catIds.has(Number(cat.id)) ? 'checked' : ''} /> ${esc(cat.name)}</label>`).join('') || '<span class="cp-help">No categories yet.</span>'}
        </div>
        <div class="cp-check-list hidden" id="cpProducts">
          ${products.map(p => `<label class="checkbox-row"><input type="checkbox" class="cp-prod" value="${p.id}" ${prodIds.has(Number(p.id)) ? 'checked' : ''} /> ${esc(p.name)} <span style="color:var(--text-muted)">(${esc(p.sku)})</span></label>`).join('') || '<span class="cp-help">No products yet.</span>'}
        </div>
      </div>

      <div class="cp-section">
        <h4 class="cp-section-title">Storefront display</h4>
        <div class="form-grid-2">
          <div class="form-group"><label>Display priority (higher shows first)</label><input type="number" id="cpPriority" value="${esc(c.priority ?? 0)}" /></div>
        </div>
        <label class="checkbox-row"><input type="checkbox" id="cpShowStorefront" ${c.show_on_storefront !== false ? 'checked' : ''} /> Show this coupon in the storefront promo strip</label>
      </div>

      <div class="cp-section">
        <h4 class="cp-section-title">Customer note and internal note</h4>
        <div class="form-group"><label>Customer note (shown in the cart with the applied code)</label><textarea id="cpDesc" rows="2" maxlength="300" placeholder="Example: Valid on full price t-shirts only.">${esc(c.description || '')}</textarea></div>
        <div class="form-group"><label>Internal note (only in back office)</label><textarea id="cpNotes" rows="2" maxlength="500" placeholder="Example: Approved for Instagram campaign.">${esc(c.notes || '')}</textarea></div>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap">
        <button type="button" class="btn-outline" id="cpCancel">Cancel</button>
        <button type="submit" class="btn-gold">${isEdit ? 'Save Changes' : 'Save Coupon to DB'}</button>
      </div>
    </form>
  `);

  const tiersWrap = $('cpTiers');
  function addTierRow(t = {}) {
    const row = document.createElement('div');
    row.className = 'form-grid-2 tier-row';
    row.style.marginBottom = '8px';
    row.innerHTML = `
      <div class="form-group"><label>Order value (₹) or more</label><input type="number" class="tier-min" min="0" step="0.01" placeholder="999" value="${esc(t.min_order ?? '')}" /></div>
      <div class="form-group"><label>Percent off</label><div style="display:flex;gap:8px;align-items:center"><input type="number" class="tier-pct" min="1" max="100" step="0.01" placeholder="20" value="${esc(t.percent ?? '')}" /><button type="button" class="btn-danger tier-remove">Remove</button></div></div>
    `;
    row.querySelector('.tier-remove').addEventListener('click', () => row.remove());
    tiersWrap.appendChild(row);
  }
  tiers.forEach(addTierRow);
  $('cpAddTier').addEventListener('click', () => addTierRow());

  $('cpType').value = c.type || 'percent';
  function syncType() {
    const type = $('cpType').value;
    $('cpValGroup').style.display = type === 'shipping' ? 'none' : '';
    $('cpValLabel').textContent = type === 'percent' ? 'Percent off *' : 'Amount off (₹) *';
    $('cpVal').max = type === 'percent' ? '100' : '';
    $('cpCapGroup').style.display = type === 'percent' ? '' : 'none';
    $('cpTiersGroup').style.display = type === 'percent' ? '' : 'none';
  }
  syncType();
  $('cpType').addEventListener('change', syncType);

  $('cpApplies').value = c.applies_to || 'all';
  function syncApplies() {
    const mode = $('cpApplies').value;
    $('cpCategories').classList.toggle('hidden', mode !== 'categories');
    $('cpProducts').classList.toggle('hidden', mode !== 'products');
  }
  syncApplies();
  $('cpApplies').addEventListener('change', syncApplies);

  $('cpCancel').addEventListener('click', closeModal);
  $('couponForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const type = $('cpType').value;
    const appliesTo = $('cpApplies').value;
    const categoryIds = appliesTo === 'categories' ? [...document.querySelectorAll('.cp-cat:checked')].map(x => Number(x.value)) : [];
    const productIds = appliesTo === 'products' ? [...document.querySelectorAll('.cp-prod:checked')].map(x => Number(x.value)) : [];
    if (appliesTo === 'categories' && !categoryIds.length) { toast('Pick at least one category.', 'error'); return; }
    if (appliesTo === 'products' && !productIds.length) { toast('Pick at least one product.', 'error'); return; }
    const payload = {
      type,
      value: type === 'shipping' ? 0 : Number($('cpVal').value),
      min_order: Number($('cpMin').value || 0),
      max_discount: type === 'percent' ? Number($('cpCap').value || 0) : 0,
      max_uses: Number($('cpMaxUses').value || 0),
      starts_at: $('cpStart').value || null,
      expires_at: $('cpExp').value || null,
      title: $('cpTitle').value.trim(),
      description: $('cpDesc').value.trim(),
      notes: $('cpNotes').value.trim(),
      per_customer_limit: Number($('cpPerCustomer').value || 0),
      first_order_only: $('cpFirstOrder').checked,
      min_items: Number($('cpMinItems').value || 0),
      applies_to: appliesTo,
      category_ids: categoryIds,
      product_ids: productIds,
      show_on_storefront: $('cpShowStorefront').checked,
      priority: Number($('cpPriority').value || 0)
    };
    if (type === 'percent') {
      payload.tiers = [];
      for (const row of tiersWrap.querySelectorAll('.tier-row')) {
        const minRaw = row.querySelector('.tier-min').value.trim();
        const pctRaw = row.querySelector('.tier-pct').value.trim();
        if (minRaw === '' && pctRaw === '') continue;
        if (minRaw === '' || pctRaw === '') {
          toast('Fill both fields for each slab, or remove the empty slab.', 'error');
          return;
        }
        payload.tiers.push({ min_order: Number(minRaw), percent: Number(pctRaw) });
      }
    }
    try {
      if (isEdit) {
        await adminApi.updateCoupon(c.id, payload);
        toast('Coupon updated in database', 'success');
      } else {
        payload.code = $('cpCode').value.trim().toUpperCase();
        await adminApi.createCoupon(payload);
        toast('Coupon saved to database', 'success');
      }
      closeModal();
      renderCoupons(area);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

async function renderCoupons(area) {
  const [couponRes, catRes, prodRes] = await Promise.all([
    adminApi.getCoupons(),
    adminApi.getCategories(),
    adminApi.getProducts()
  ]);
  state.coupons = couponRes.coupons || [];
  state.categories = catRes.categories || [];
  state.products = prodRes.products || [];

  area.innerHTML = `
    <div class="panel-card">
      <div class="panel-head">
        <h3>Promo Codes (${state.coupons.length})</h3>
        <button class="btn-gold" id="addCouponBtn">+ Create Coupon</button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Code</th><th>Discount</th><th>Rules</th><th>Min Order</th><th>Used</th><th>Valid</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${state.coupons.map(c => `
              <tr>
                <td><strong style="color:var(--gold-bright)">${esc(c.code)}</strong>${c.title ? `<div style="font-size:11.5px;color:var(--text-muted)">${esc(c.title)}</div>` : ''}</td>
                <td>${couponDiscountText(c)}</td>
                <td>${couponRulesText(c)}</td>
                <td>${money(c.min_order)}</td>
                <td>${c.used_count}${c.max_uses ? ` / ${c.max_uses}` : ''}</td>
                <td style="font-size:12px">${esc(c.starts_at || 'Now')} → ${esc(c.expires_at || 'Never')}</td>
                <td><span class="pill ${c.active ? 'green' : 'gray'}">${c.active ? 'Active' : 'Paused'}</span></td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap">
                    <button class="btn-outline btn-sm" data-edit-coupon="${c.id}">Edit</button>
                    <button class="btn-outline btn-sm" data-toggle-coupon="${c.id}" data-active="${c.active}">${c.active ? 'Pause' : 'Enable'}</button>
                    <button class="btn-danger" data-del-coupon="${c.id}">Delete</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  $('addCouponBtn').addEventListener('click', () => openCouponModal(area, null));

  area.querySelectorAll('[data-edit-coupon]').forEach(btn => {
    btn.addEventListener('click', () => {
      const c = state.coupons.find(x => String(x.id) === String(btn.dataset.editCoupon));
      if (c) openCouponModal(area, c);
    });
  });

  area.querySelectorAll('[data-toggle-coupon]').forEach(btn => {
    btn.addEventListener('click', async () => {
      try {
        await adminApi.updateCoupon(Number(btn.dataset.toggleCoupon), { active: btn.dataset.active !== '1' });
        toast('Coupon updated in DB', 'success');
        renderCoupons(area);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  area.querySelectorAll('[data-del-coupon]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this coupon?')) return;
      try {
        await adminApi.deleteCoupon(Number(btn.dataset.delCoupon));
        toast('Coupon deleted', 'success');
        renderCoupons(area);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

// ==================== STOREFRONT CMS SETTINGS ====================

async function renderCms(area) {
  const { settings } = await adminApi.getSettings();
  state.settings = settings || {};
  const s = state.settings;

  area.innerHTML = `
    <div class="panel-card">
      <div class="panel-head">
        <h3>Storefront Content & Business Settings</h3>
        <span class="pill gold">Updates reflect from DB automatically</span>
      </div>
      <form id="cmsForm" class="stack-form">
        <div class="form-grid-3">
          <div class="form-group"><label>Brand Name</label><input id="sBrand" value="${esc(s.brand_name || 'Q7 Brothers')}" /></div>
          <div class="form-group"><label>Tagline</label><input id="sTagline" value="${esc(s.tagline || '')}" /></div>
          <div class="form-group"><label>Sub-Tagline</label><input id="sSubTag" value="${esc(s.sub_tagline || '')}" /></div>
        </div>

        <div class="form-group">
          <label>Top Announcement Bar Text</label>
          <input id="sAnnText" value="${esc(s.announcement_text || '')}" />
        </div>
        <div style="display:flex;gap:24px;flex-wrap:wrap">
          <label class="checkbox-row"><input type="checkbox" id="sAnnOn" ${s.announcement_enabled !== false ? 'checked' : ''} /> Show Announcement Bar</label>
          <label class="checkbox-row"><input type="checkbox" id="sMaint" ${s.maintenance_mode === true ? 'checked' : ''} /> Maintenance Mode (Hides storefront catalog)</label>
        </div>

        <div class="form-grid-3">
          <div class="form-group"><label>Currency Symbol</label><input id="sCurr" value="${esc(s.currency_symbol || '₹')}" /></div>
          <div class="form-group"><label>Free Shipping Threshold</label><input type="number" id="sFreeShip" value="${s.free_shipping_threshold ?? 1499}" /></div>
          <div class="form-group"><label>Flat Shipping Fee</label><input type="number" id="sShipFee" value="${s.shipping_fee ?? 99}" /></div>
        </div>

        <div class="form-grid-2">
          <div class="form-group"><label>Contact Email</label><input id="sEmail" value="${esc(s.contact_email || '')}" /></div>
          <div class="form-group"><label>Contact Phone</label><input id="sPhone" value="${esc(s.contact_phone || '')}" /></div>
        </div>

        <div class="form-grid-2">
          <div class="form-group"><label>Studio Address</label><input id="sAddr" value="${esc(s.contact_address || '')}" /></div>
          <div class="form-group"><label>Instagram Handle</label><input id="sInsta" value="${esc(s.instagram_handle || '@q7_brothers')}" /></div>
        </div>

        <div class="form-group"><label>About Section Heading</label><input id="sAboutHead" value="${esc(s.about_heading || '')}" /></div>
        <div class="form-group"><label>About Section Copy</label><textarea id="sAboutText" rows="3">${esc(s.about_text || '')}</textarea></div>

        <h4 class="form-section-title">Owner Profile (About Section)</h4>
        <div class="form-grid-2">
          <div class="form-group"><label for="sOwnerName">Owner Name</label><input id="sOwnerName" value="${esc(s.owner_name || '')}" maxlength="100" placeholder="Owner full name" /></div>
          <div class="form-group"><label for="sOwnerTitle">Owner Title / Role</label><input id="sOwnerTitle" value="${esc(s.owner_title || '')}" maxlength="100" placeholder="Founder, Q7 Brothers" /></div>
        </div>
        <div class="form-group"><label for="sOwnerBio">About the Owner (details & description)</label><textarea id="sOwnerBio" rows="4" maxlength="1500" placeholder="Short story and details about the owner.">${esc(s.owner_bio || '')}</textarea></div>
        <div class="form-group">
          <label for="sOwnerImageUrl">Owner Photo (upload an image or paste a URL)</label>
          <div class="upload-box">
            <img id="sOwnerPreview" src="${esc(mediaUrl(s.owner_image || '/uploads/q7-brothers.png'))}" class="upload-preview" alt="Owner photo preview" />
            <div style="flex:1;display:flex;flex-direction:column;gap:8px">
              <input type="text" id="sOwnerImageUrl" value="${esc(s.owner_image || '')}" placeholder="/uploads/... or https://..." />
              <input type="file" id="sOwnerFile" accept="image/png,image/jpeg,image/webp,image/gif" />
            </div>
          </div>
        </div>

        <h4 class="form-section-title">UPI Payment</h4>
        <div style="display:flex;gap:24px;flex-wrap:wrap;margin-bottom:10px">
          <label class="checkbox-row"><input type="checkbox" id="sUpiOn" ${s.upi_enabled === true ? 'checked' : ''} /> Enable UPI payment at checkout</label>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label for="sUpiId">Business UPI ID (VPA)</label><input id="sUpiId" value="${esc(s.upi_id || '')}" placeholder="q7brothers@bank" autocomplete="off" /></div>
          <div class="form-group"><label for="sUpiName">Payee Name (shown in the payment app)</label><input id="sUpiName" value="${esc(s.upi_payee_name || s.brand_name || 'Q7 Brothers')}" placeholder="Q7 Brothers" maxlength="80" /></div>
        </div>
        <p class="form-hint">Use a business/current-account UPI ID. Customers pay the fixed order amount by UPI link or QR. Check your bank statement, then mark the order as paid in Orders.</p>

        <div class="form-group"><label>Footer Copyright Text</label><input id="sFooter" value="${esc(s.footer_text || '')}" /></div>

        <div style="display:flex;justify-content:flex-end">
          <button type="submit" class="btn-gold">Save Storefront Data to Database</button>
        </div>
      </form>
    </div>
  `;

  $('sOwnerImageUrl').addEventListener('input', () => {
    $('sOwnerPreview').src = mediaUrl($('sOwnerImageUrl').value.trim());
  });

  $('sOwnerFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await adminApi.uploadImage(dataUrl);
      $('sOwnerImageUrl').value = res.url;
      $('sOwnerPreview').src = mediaUrl(res.url);
      toast('Owner photo uploaded', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('cmsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      brand_name: $('sBrand').value.trim(),
      tagline: $('sTagline').value.trim(),
      sub_tagline: $('sSubTag').value.trim(),
      announcement_text: $('sAnnText').value.trim(),
      announcement_enabled: $('sAnnOn').checked,
      maintenance_mode: $('sMaint').checked,
      currency_symbol: $('sCurr').value.trim() || '₹',
      free_shipping_threshold: Number($('sFreeShip').value),
      shipping_fee: Number($('sShipFee').value),
      contact_email: $('sEmail').value.trim(),
      contact_phone: $('sPhone').value.trim(),
      contact_address: $('sAddr').value.trim(),
      instagram_handle: $('sInsta').value.trim(),
      about_heading: $('sAboutHead').value.trim(),
      about_text: $('sAboutText').value.trim(),
      owner_name: $('sOwnerName').value.trim(),
      owner_title: $('sOwnerTitle').value.trim(),
      owner_bio: $('sOwnerBio').value.trim(),
      owner_image: $('sOwnerImageUrl').value.trim(),
      upi_enabled: $('sUpiOn').checked,
      upi_id: $('sUpiId').value.trim(),
      upi_payee_name: $('sUpiName').value.trim(),
      footer_text: $('sFooter').value.trim()
    };
    try {
      await adminApi.saveSettings(payload);
      state.currency = payload.currency_symbol;
      toast('Storefront settings saved!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ==================== HERO BANNERS CMS ====================

async function renderBanners(area) {
  const { banners } = await adminApi.getBanners();
  state.banners = banners || [];

  area.innerHTML = `
    <div class="panel-card">
      <div class="panel-head">
        <h3>Homepage Hero Banners (${state.banners.length})</h3>
        <button class="btn-gold" id="addBannerBtn">+ Add Hero Banner</button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Banner</th><th>CTA</th><th>Order</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${state.banners.map(b => `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:12px">
                    <img src="${esc(mediaUrl(b.image_url))}" class="thumb" style="width:68px;height:48px" />
                    <div>
                      <strong>${esc(b.title)}</strong>
                      <div style="font-size:11.5px;color:var(--muted)">${esc(b.badge)} • ${esc(b.subtitle.slice(0, 60))}...</div>
                    </div>
                  </div>
                </td>
                <td>${esc(b.cta_text)} → <code>${esc(b.cta_link)}</code></td>
                <td>${b.sort_order}</td>
                <td><span class="pill ${b.active ? 'green' : 'gray'}">${b.active ? 'Live' : 'Hidden'}</span></td>
                <td>
                  <div style="display:flex;gap:6px">
                    <button class="btn-outline btn-sm" data-edit-banner="${b.id}">Edit</button>
                    <button class="btn-danger" data-del-banner="${b.id}">Delete</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  $('addBannerBtn').addEventListener('click', () => openBannerModal(null));
  area.querySelectorAll('[data-edit-banner]').forEach(btn => {
    btn.addEventListener('click', () => {
      const b = state.banners.find(x => x.id === Number(btn.dataset.editBanner));
      if (b) openBannerModal(b);
    });
  });
  area.querySelectorAll('[data-del-banner]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this hero banner?')) return;
      try {
        await adminApi.deleteBanner(Number(btn.dataset.delBanner));
        toast('Banner deleted from DB', 'success');
        renderBanners(area);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

function openBannerModal(b) {
  const isEdit = Boolean(b);
  openModal(`
    <h3>${isEdit ? 'Edit Hero Banner' : 'Add Hero Banner'}</h3>
    <form id="bannerForm" class="stack-form">
      <div class="form-grid-2">
        <div class="form-group"><label>Headline Title *</label><input id="bfTitle" value="${esc(b?.title || '')}" required /></div>
        <div class="form-group"><label>Badge Text</label><input id="bfBadge" value="${esc(b?.badge || 'NEW DROP')}" /></div>
      </div>
      <div class="form-group"><label>Subtitle</label><textarea id="bfSub" rows="2">${esc(b?.subtitle || '')}</textarea></div>
      <div class="form-grid-3">
        <div class="form-group"><label>CTA Button Text</label><input id="bfCta" value="${esc(b?.cta_text || 'Shop Now')}" /></div>
        <div class="form-group"><label>CTA Target</label><input id="bfLink" value="${esc(b?.cta_link || '#catalog')}" /></div>
        <div class="form-group"><label>Sort Order</label><input type="number" id="bfSort" value="${b?.sort_order ?? 1}" /></div>
      </div>
      <div class="form-group"><label>Banner Image URL</label><input id="bfImg" value="${esc(b?.image_url || '/uploads/q7-brothers.png')}" /></div>
      <label class="checkbox-row"><input type="checkbox" id="bfActive" ${b?.active !== 0 ? 'checked' : ''} /> Active on Homepage</label>
      <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap">
        <button type="button" class="btn-outline" id="bfCancel">Cancel</button>
        <button type="submit" class="btn-gold">Save Banner to DB</button>
      </div>
    </form>
  `);
  $('bfCancel').addEventListener('click', closeModal);
  $('bannerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      title: $('bfTitle').value.trim(),
      badge: $('bfBadge').value.trim(),
      subtitle: $('bfSub').value.trim(),
      cta_text: $('bfCta').value.trim(),
      cta_link: $('bfLink').value.trim(),
      sort_order: Number($('bfSort').value),
      image_url: $('bfImg').value.trim(),
      active: $('bfActive').checked
    };
    try {
      if (isEdit) await adminApi.updateBanner(b.id, payload);
      else await adminApi.createBanner(payload);
      toast('Hero banner saved to database', 'success');
      closeModal();
      renderBanners($('contentArea'));
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ==================== CUSTOMERS & SUBSCRIBERS ====================

async function renderCustomers(area) {
  const { customers, subscribers } = await adminApi.getCustomers();
  area.innerHTML = `
    <div class="grid-2">
      <div class="panel-card">
        <div class="panel-head"><h3>Registered Customers (${customers.length})</h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Name</th><th>Email</th><th>Orders</th><th>Spent</th></tr></thead>
            <tbody>
              ${customers.map(c => `
                <tr>
                  <td><strong>${esc(c.name)}</strong><div style="font-size:11px;color:var(--muted)">${esc(c.phone || '')}</div></td>
                  <td>${esc(c.email)}</td>
                  <td>${c.order_count}</td>
                  <td>${money(c.total_spent)}</td>
                </tr>
              `).join('') || '<tr><td colspan="4" style="color:var(--muted)">No registered customers yet</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel-card">
        <div class="panel-head"><h3>Newsletter Subscribers (${subscribers.length})</h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Email</th><th>Subscribed On</th></tr></thead>
            <tbody>
              ${subscribers.map(s => `
                <tr><td>${esc(s.email)}</td><td>${esc(s.created_at.slice(0, 10))}</td></tr>
              `).join('') || '<tr><td colspan="2" style="color:var(--muted)">No subscribers yet</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

// ==================== EMPLOYEES & ROLES (DEVELOPER) ====================

const ROLE_OPTIONS = [
  ['customer', 'Customer — storefront shopper only'],
  ['admin', 'Admin — full Back Office access'],
  ['developer', 'Developer — full Back Office access + this dashboard'],
  ['admin,developer', 'Admin + Developer — both staff roles']
];

function roleParts(role) {
  return String(role || '').split(',').map(r => r.trim()).filter(Boolean);
}

function hasRole(role, wanted) {
  return roleParts(role).includes(wanted);
}

function isDeveloper() {
  return Boolean(state.user && hasRole(state.user.role, 'developer'));
}

function roleLabel(role) {
  const parts = roleParts(role);
  if (parts.includes('admin') && parts.includes('developer')) return 'Admin + Developer';
  if (parts.includes('developer')) return 'Developer';
  if (parts.includes('admin')) return 'Admin';
  return 'Customer';
}

function rolePillClass(role) {
  const parts = roleParts(role);
  if (parts.includes('developer')) return 'gold';
  if (parts.includes('admin')) return 'blue';
  return 'gray';
}

async function renderEmployees(area) {
  if (!isDeveloper()) {
    area.innerHTML = '<div class="error-box">Only a developer account can manage employees and roles.</div>';
    return;
  }
  const { users } = await adminApi.getUsers();
  state.employees = users || [];
  const staffCount = state.employees.filter(u => hasRole(u.role, 'admin') || hasRole(u.role, 'developer')).length;

  area.innerHTML = `
    <div class="panel-card">
      <div class="panel-head">
        <div>
          <h3>Team &amp; User Accounts (${state.employees.length})</h3>
          <p class="panel-sub">${staffCount} staff account(s). You are signed in as <strong>${esc(state.user.email)}</strong>.</p>
        </div>
        <button class="btn-gold" id="addEmployeeBtn">+ Add Employee</button>
      </div>
      <div class="toolbar-row" style="margin-bottom:14px">
        <select id="empRoleFilter" class="search-input" style="min-width:190px">
          <option value="all">All Roles</option>
          <option value="staff">Staff (Admin / Developer)</option>
          <option value="customer">Customers</option>
          <option value="developer">Developer</option>
          <option value="admin">Admin</option>
        </select>
        <input type="search" id="empSearch" class="search-input" placeholder="Search name, email, mobile..." />
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Employee / User</th><th>Email</th><th>Mobile</th><th>Role</th><th>Orders</th><th>Sign-In</th><th>Actions</th></tr></thead>
          <tbody id="empTbody"></tbody>
        </table>
      </div>
    </div>
  `;

  const paint = () => {
    const rf = $('empRoleFilter').value;
    const q = $('empSearch').value.trim().toLowerCase();
    const list = state.employees.filter(u => {
      const isStaff = hasRole(u.role, 'admin') || hasRole(u.role, 'developer');
      if (rf === 'staff' && !isStaff) return false;
      if (rf === 'customer' && isStaff) return false;
      if (rf === 'developer' && !hasRole(u.role, 'developer')) return false;
      if (rf === 'admin' && !hasRole(u.role, 'admin')) return false;
      if (q && !`${u.name} ${u.email} ${u.phone || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });

    $('empTbody').innerHTML = list.map(u => {
      const isSelf = Number(u.id) === Number(state.user.id);
      return `
        <tr>
          <td>
            <strong>${esc(u.name)}</strong>${isSelf ? ' <span class="pill green">You</span>' : ''}
            <div style="font-size:11px;color:var(--muted)">#${u.id} • Joined ${esc(String(u.created_at || '').slice(0, 10))}</div>
          </td>
          <td>${esc(u.email)}</td>
          <td>${esc(u.phone || '—')}</td>
          <td><span class="pill ${rolePillClass(u.role)}">${esc(roleLabel(u.role))}</span></td>
          <td>${Number(u.order_count || 0)}</td>
          <td><span class="pill ${u.auth_linked ? 'green' : 'amber'}">${u.auth_linked ? 'Linked' : 'No login'}</span></td>
          <td>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button class="btn-outline btn-sm" data-edit-user="${u.id}">Edit</button>
              ${isSelf ? '' : `<button class="btn-danger" data-del-user="${u.id}">Delete</button>`}
            </div>
          </td>
        </tr>
      `;
    }).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--muted)">No accounts match this filter.</td></tr>';

    $('empTbody').querySelectorAll('[data-edit-user]').forEach(btn => {
      btn.addEventListener('click', () => {
        const u = state.employees.find(x => Number(x.id) === Number(btn.dataset.editUser));
        if (u) openEmployeeModal(u);
      });
    });

    $('empTbody').querySelectorAll('[data-del-user]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const u = state.employees.find(x => Number(x.id) === Number(btn.dataset.delUser));
        if (!u) return;
        if (!confirm(`Delete "${u.name}" (${u.email})?\n\nThis removes the sign-in account and profile. Past orders stay in the database.`)) return;
        try {
          await adminApi.deleteUser(u.id);
          toast(`Deleted ${u.name}`, 'success');
          renderEmployees(area);
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  };

  $('empRoleFilter').addEventListener('change', paint);
  $('empSearch').addEventListener('input', paint);
  $('addEmployeeBtn').addEventListener('click', () => openEmployeeModal(null));
  paint();
}

function openEmployeeModal(user) {
  const isEdit = Boolean(user);
  const isSelf = isEdit && Number(user.id) === Number(state.user.id);
  const currentRole = isEdit && ROLE_OPTIONS.some(o => o[0] === user.role) ? user.role : 'admin';

  openModal(`
    <h3>${isEdit ? 'Edit Employee / User' : 'Add Employee'}</h3>
    <form id="employeeForm" class="stack-form">
      <div class="form-grid-2">
        <div class="form-group"><label for="efName">Full Name *</label><input id="efName" value="${esc(user?.name || '')}" maxlength="100" required /></div>
        <div class="form-group"><label for="efPhone">Mobile Number *</label><input id="efPhone" value="${esc(user?.phone || '')}" placeholder="+91 98765 43210" required /></div>
      </div>
      <div class="form-group"><label for="efEmail">Login Email *</label><input type="email" id="efEmail" value="${esc(user?.email || '')}" required /></div>
      <div class="form-grid-2">
        <div class="form-group">
          <label for="efRole">Role</label>
          <select id="efRole" ${isSelf ? 'disabled' : ''}>
            ${ROLE_OPTIONS.map(([val, label]) => `<option value="${val}" ${val === currentRole ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label for="efPassword">${isEdit ? 'New Password (optional)' : 'Password *'}</label>
          <input type="password" id="efPassword" autocomplete="new-password" minlength="6" placeholder="${isEdit ? 'Leave empty to keep current password' : 'At least 6 characters'}" ${isEdit ? '' : 'required'} />
        </div>
      </div>
      ${isSelf ? '<p class="form-hint">You cannot change your own role or delete your own account. Ask another developer to do it.</p>' : ''}
      ${isEdit
        ? '<p class="form-hint">A new email or password works at the next sign-in. A role change applies the next time that person loads the Back Office.</p>'
        : '<p class="form-hint">The new account can sign in at once with this email and password. Admin and developer roles get full Back Office access.</p>'}
      <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap">
        <button type="button" class="btn-outline" id="efCancel">Cancel</button>
        <button type="submit" class="btn-gold">${isEdit ? 'Save Changes' : 'Create Account'}</button>
      </div>
    </form>
  `);

  initPasswordToggles($('adminModalBody'));
  $('efCancel').addEventListener('click', closeModal);
  $('employeeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      name: $('efName').value.trim(),
      email: $('efEmail').value.trim(),
      phone: $('efPhone').value.trim(),
      role: $('efRole').value,
      password: $('efPassword').value
    };
    if (isEdit && !payload.password) delete payload.password;
    const btn = e.submitter || e.target.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      if (isEdit) {
        await adminApi.updateUser(user.id, payload);
        toast(`Saved ${payload.name}`, 'success');
        if (isSelf) {
          try {
            const { user: fresh } = await adminApi.me();
            state.user = fresh;
            $('officerName').textContent = fresh.name;
            $('officerEmail').textContent = fresh.email;
          } catch { /* keep the current officer display */ }
        }
      } else {
        const res = await adminApi.createUser(payload);
        toast(res.email_confirmation_required
          ? 'Employee created. They must confirm their email before the first sign-in.'
          : `Employee ${payload.name} created`, 'success');
      }
      closeModal();
      renderEmployees($('contentArea'));
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

// ==================== AUDIT LOGS ====================

async function renderLogs(area) {
  const { logs } = await adminApi.getAuditLogs();
  area.innerHTML = `
    <div class="panel-card">
      <div class="panel-head"><h3>Back-Office Database Audit Trail</h3></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Timestamp</th><th>Officer</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
          <tbody>
            ${logs.map(l => `
              <tr>
                <td style="white-space:nowrap;color:var(--muted)">${esc(l.created_at)}</td>
                <td>${esc(l.admin_email)}</td>
                <td><span class="pill gold">${esc(l.action)}</span></td>
                <td>${esc(l.entity)} ${l.entity_id ? `#${esc(l.entity_id)}` : ''}</td>
                <td>${esc(l.details)}</td>
              </tr>
            `).join('') || '<tr><td colspan="5" style="color:var(--muted)">No audit logs yet</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// ==================== LIVE ORDER UPDATES ====================
// The backend sends a live event when an order is placed or changed.
// The Back Office then updates the pending badge and refreshes the open view.
let orderStream = null;
let orderStreamRetry = null;
let orderRefreshTimer = null;

function updatePendingBadge(count) {
  const badge = $('pendingOrdersBadge');
  if (!badge) return;
  badge.textContent = count;
  badge.classList.toggle('hidden', Number(count) <= 0);
}

async function refreshOrdersView() {
  const modalOpen = !$('adminModal')?.classList.contains('hidden');
  if (modalOpen) return;
  try {
    const data = await adminApi.dashboard();
    if (data && data.kpis) updatePendingBadge(data.kpis.pending_orders);
  } catch { /* ignore */ }
  const area = $('contentArea');
  if (!area) return;
  if (state.currentView === 'dashboard') {
    renderDashboard(area).catch(() => {});
  } else if (state.currentView === 'orders') {
    const search = $('orderSearch');
    if (!search || search.value.trim() === '') {
      renderOrders(area).catch(() => {});
    }
  }
}

function scheduleOrderRefresh(evt) {
  if (evt && evt.action === 'created') toast('New order received!', 'success');
  if (orderRefreshTimer) return;
  orderRefreshTimer = setTimeout(() => {
    orderRefreshTimer = null;
    refreshOrdersView();
  }, 700);
}

function startOrderStream() {
  if (orderStream || typeof EventSource === 'undefined') return;
  orderStream = new EventSource(`${API_BASE_URL}/api/events`);
  orderStream.onmessage = (e) => {
    try {
      const payload = JSON.parse(e.data);
      if (payload.type === 'db_change' && payload.entity === 'orders') scheduleOrderRefresh(payload);
    } catch { /* ignore heartbeat and malformed data */ }
  };
  orderStream.onerror = () => {
    try { orderStream?.close(); } catch { /* ignore */ }
    orderStream = null;
    clearTimeout(orderStreamRetry);
    orderStreamRetry = setTimeout(startOrderStream, 4000);
  };
}

function stopOrderStream() {
  clearTimeout(orderStreamRetry);
  clearTimeout(orderRefreshTimer);
  orderRefreshTimer = null;
  try { orderStream?.close(); } catch { /* ignore */ }
  orderStream = null;
}

// ==================== AUTH & BOOT ====================

function showLogin() {
  stopOrderStream();
  $('loadingScreen')?.classList.add('hidden');
  $('loginScreen').classList.remove('hidden');
  $('adminApp').classList.add('hidden');
}

function showApp(user) {
  state.user = user;
  $('officerName').textContent = user.name;
  $('officerEmail').textContent = user.email;
  $('dbApiLabel').textContent = `Backend: ${API_BASE_URL}`;
  const dev = hasRole(user.role, 'developer');
  $('navEmployees').classList.toggle('hidden', !dev);
  if (!dev && state.currentView === 'employees') state.currentView = 'dashboard';
  $('loadingScreen')?.classList.add('hidden');
  $('loginScreen').classList.add('hidden');
  $('adminApp').classList.remove('hidden');
  switchView(state.currentView);
  startOrderStream();
}

function wireEvents() {
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  $('sidebarToggle').addEventListener('click', () => {
    $('sidebar').classList.toggle('open');
  });

  $('refreshViewBtn').addEventListener('click', () => switchView(state.currentView));
  $('closeAdminModal').addEventListener('click', closeModal);
  $('adminModal').addEventListener('click', (e) => {
    if (e.target.id === 'adminModal') closeModal();
  });

  $('logoutBtn').addEventListener('click', async () => {
    try { await adminApi.logout(); } catch { /* ignore */ }
    setAdminToken('');
    showLogin();
  });

  $('adminLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = $('loginError');
    errBox.classList.add('hidden');
    const btn = $('loginSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Authenticating...';
    try {
      const { token, refresh_token, user } = await adminApi.login($('loginEmail').value.trim(), $('loginPassword').value);
      const roles = String(user.role || '').split(',').map(r => r.trim());
      if (!roles.includes('admin') && !roles.includes('developer')) {
        throw new Error('This account does not have Back Office officer privileges.');
      }
      setAdminToken(token, refresh_token);
      toast(`Welcome, ${user.name}`, 'success');
      showApp(user);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign In to Back Office';
    }
  });
}

async function renderCustomDesigns(area) {
  const data = await adminApi.getCustomDesigns();
  const designs = data.designs || [];
  area.innerHTML = `
    <div class="panel-card">
      <div class="panel-head"><h3>Custom T-Shirt Designs (${designs.length})</h3></div>
      ${designs.length ? designs.map(d => `
        <div class="panel-card" style="margin-bottom:14px">
          <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">
            <div style="flex:0 0 160px">
              ${d.image_front_url ? `<img src="${esc(mediaUrl(d.image_front_url))}" alt="Front design" style="width:100%;border-radius:8px;border:1px solid var(--border)" />` : '<div style="width:100%;height:160px;display:flex;align-items:center;justify-content:center;background:var(--surface-2);border-radius:8px;color:var(--muted)">No front image</div>'}
              <div style="font-size:11px;color:var(--muted);margin-top:4px;text-align:center">Front 2D</div>
            </div>
            <div style="flex:0 0 160px">
              ${d.image_back_url ? `<img src="${esc(mediaUrl(d.image_back_url))}" alt="Back design" style="width:100%;border-radius:8px;border:1px solid var(--border)" />` : '<div style="width:100%;height:160px;display:flex;align-items:center;justify-content:center;background:var(--surface-2);border-radius:8px;color:var(--muted)">No back image</div>'}
              <div style="font-size:11px;color:var(--muted);margin-top:4px;text-align:center">Back 2D</div>
            </div>
            <div style="flex:1;min-width:220px">
              <div style="font-weight:700;font-size:15px;margin-bottom:4px">${esc(d.name || 'Untitled design')} <span class="pill ${d.status === 'new' ? 'gold' : 'gray'}" style="margin-left:8px">${esc(d.status || 'new')}</span></div>
              <div style="font-size:12px;color:var(--muted);margin-bottom:8px">${esc(d.created_at || '')}${d.customer_email ? ' • ' + esc(d.customer_email) : ''}</div>
              <div style="font-size:12px;margin-bottom:8px"><strong>3D metadata:</strong> ${d.metadata && d.metadata.sides ? Object.keys(d.metadata.sides).map(s => `${s}: ${(d.metadata.sides[s] || []).length} layer(s)`).join(', ') : 'none'}</div>
              ${Array.isArray(d.raw_images) && d.raw_images.length ? `
                <div style="font-size:12px;margin-bottom:8px"><strong>Raw uploads:</strong></div>
                <div style="display:flex;gap:6px;flex-wrap:wrap">
                  ${d.raw_images.map(u => `<img src="${esc(mediaUrl(u))}" alt="raw" style="width:48px;height:48px;object-fit:cover;border-radius:6px;border:1px solid var(--border)" />`).join('')}
                </div>
              ` : ''}
              ${d.metadata ? `<details style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;color:var(--muted)">View full metadata</summary><pre style="font-size:11px;white-space:pre-wrap;max-height:240px;overflow:auto;background:var(--surface-2);padding:8px;border-radius:6px;margin-top:6px">${esc(JSON.stringify(d.metadata, null, 2))}</pre></details>` : ''}
              <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
                <button class="btn-gold btn-sm" data-design-view3d="${d.id}" data-front="${esc(d.image_front_url || '')}" data-back="${esc(d.image_back_url || '')}">View 3D</button>
                <button class="btn-outline btn-sm" data-design-status="${d.id}" data-status="in_progress">Mark In Progress</button>
                <button class="btn-outline btn-sm" data-design-status="${d.id}" data-status="done">Mark Done</button>
                <button class="btn-outline btn-sm" data-design-delete="${d.id}" style="color:#ef4444">Delete</button>
              </div>
            </div>
          </div>
        </div>
      `).join('') : '<p style="color:var(--muted)">No custom designs saved yet.</p>'}
    </div>
  `;

  area.querySelectorAll('[data-design-status]').forEach(btn => {
    btn.addEventListener('click', async () => {
      try {
        await adminApi.updateCustomDesignStatus(Number(btn.dataset.designStatus), btn.dataset.status);
        toast('Status updated', 'success');
        await renderCustomDesigns(area);
      } catch (e) { toast(e.message, 'error'); }
    });
  });
  area.querySelectorAll('[data-design-delete]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this design?')) return;
      try {
        await adminApi.deleteCustomDesign(Number(btn.dataset.designDelete));
        toast('Design deleted', 'success');
        await renderCustomDesigns(area);
      } catch (e) { toast(e.message, 'error'); }
    });
  });
  area.querySelectorAll('[data-design-view3d]').forEach(btn => {
    btn.addEventListener('click', () => {
      const front = btn.dataset.front || '';
      const back = btn.dataset.back || '';
      openModal(`<div style="height:420px;width:100%"><div id="designViewerContainer" style="width:100%;height:100%"></div></div>`);
      const c = document.getElementById('designViewerContainer');
      initDesignViewer(c, front, back).catch(err => { c.textContent = '3D failed: ' + (err && err.message ? err.message : err); });
    });
  });
}

async function init() {
  initImageLoaders();
  wireEvents();
  initPasswordToggles();
  if (!getAdminToken()) {
    showLogin();
    return;
  }
  // Hide the sign-in form while we verify the saved session, so it does not flash.
  $('loginScreen').classList.add('hidden');
  $('loadingScreen')?.classList.remove('hidden');
  try {
    const { user } = await adminApi.me();
    const roles = String(user.role || '').split(',').map(r => r.trim());
    if (!roles.includes('admin') && !roles.includes('developer')) {
      setAdminToken('');
      showLogin();
      return;
    }
    showApp(user);
  } catch {
    setAdminToken('');
    showLogin();
  }
}

init();
