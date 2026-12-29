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
  settings: {}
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
  const matVal = prod?.material || materialOptions[0] || '';
  const fitVal = prod?.fit || fitOptions[0] || '';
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
          <select id="pfCategory">
            ${state.categories.map(c => `<option value="${c.id}" ${prod?.category_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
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
          <select id="pfMaterial">
            ${materialOptions.map(m => `<option value="${esc(m)}" ${m === matVal ? 'selected' : ''}>${esc(m)}</option>`).join('')}
          </select>
          <input type="text" id="pfMaterialNew" placeholder="Or type a new material and press Enter" style="margin-top:8px" autocomplete="off" />
        </div>
        <div class="form-group">
          <label>Fit</label>
          <select id="pfFit">
            ${fitOptions.map(f => `<option value="${esc(f)}" ${f === fitVal ? 'selected' : ''}>${esc(f)}</option>`).join('')}
          </select>
          <input type="text" id="pfFitNew" placeholder="Or type a new fit and press Enter" style="margin-top:8px" autocomplete="off" />
        </div>
      </div>

      <div class="form-group">
        <label>Sizes (tick all that apply, or type a new size and press Enter)</label>
        <div class="chip-list" id="pfSizes">
          ${sizeOptions.map(s => `<label class="chip-check"><input type="checkbox" value="${esc(s)}" ${selectedSizes.has(s) ? 'checked' : ''} /><span>${esc(s)}</span></label>`).join('')}
        </div>
        <input type="text" id="pfNewSize" list="pfSizeList" placeholder="Type a new size (e.g. 3XL)" style="margin-top:8px" autocomplete="off" />
        <datalist id="pfSizeList">
          ${sizeOptions.map(s => `<option value="${esc(s)}"></option>`).join('')}
        </datalist>
      </div>

      <div class="form-group">
        <label>Colors (tick all that apply, or type a new color name and press Enter)</label>
        <div class="chip-list" id="pfColors">
          ${colorOptions.map(c => `<label class="chip-check"><input type="checkbox" value="${esc(c.name)}|${esc(c.hex)}" ${selectedColors.has(`${c.name}|${c.hex}`) ? 'checked' : ''} /><span class="color-dot" style="background:${esc(c.hex)}"></span><span>${esc(c.name)}</span></label>`).join('')}
        </div>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
          <input type="text" id="pfNewColorName" list="pfColorList" placeholder="Type a new color name (e.g. Navy Blue)" style="flex:1;min-width:140px" autocomplete="off" />
          <input type="color" id="pfNewColorHex" value="#111111" title="Pick the color" style="width:48px;height:40px;padding:2px" />
        </div>
        <datalist id="pfColorList">
          ${colorOptions.map(c => `<option value="${esc(c.name)}"></option>`).join('')}
        </datalist>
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

  // Type a new value in the box under the dropdown. Enter or Save adds it to the dropdown.
  const bindAddOption = (selId, inputId) => {
    const sel = $(selId);
    const input = $(inputId);
    const add = () => {
      const val = input.value.trim();
      if (!val) return;
      const existing = [...sel.options].find(o => o.value.toLowerCase() === val.toLowerCase());
      if (existing) {
        sel.value = existing.value;
      } else {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = val;
        sel.appendChild(opt);
        sel.value = val;
      }
      input.value = '';
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); add(); }
    });
    input.addEventListener('change', add);
    return add;
  };
  const addMaterialOption = bindAddOption('pfMaterial', 'pfMaterialNew');
  const addFitOption = bindAddOption('pfFit', 'pfFitNew');

  const addSizeChip = () => {
    const input = $('pfNewSize');
    const val = input.value.trim().toUpperCase();
    if (!val) return;
    const box = $('pfSizes');
    const existing = [...box.querySelectorAll('input[type="checkbox"]')].find(c => c.value === val);
    if (existing) {
      existing.checked = true;
    } else {
      const label = document.createElement('label');
      label.className = 'chip-check';
      label.innerHTML = `<input type="checkbox" value="${esc(val)}" checked /><span>${esc(val)}</span>`;
      box.appendChild(label);
    }
    input.value = '';
  };
  $('pfNewSize').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addSizeChip(); }
  });
  $('pfNewSize').addEventListener('change', addSizeChip);

  const addColorChip = () => {
    const nameInput = $('pfNewColorName');
    const name = nameInput.value.trim();
    const hex = $('pfNewColorHex').value || '#111111';
    if (!name) return;
    const val = `${name}|${hex}`;
    const box = $('pfColors');
    const existing = [...box.querySelectorAll('input[type="checkbox"]')].find(c => c.value.toLowerCase() === val.toLowerCase());
    const sameName = [...box.querySelectorAll('input[type="checkbox"]')].find(c => c.value.split('|')[0].toLowerCase() === name.toLowerCase());
    if (existing) {
      existing.checked = true;
    } else if (sameName) {
      sameName.checked = true;
    } else {
      const label = document.createElement('label');
      label.className = 'chip-check';
      label.innerHTML = `<input type="checkbox" value="${esc(val)}" checked /><span class="color-dot" style="background:${esc(hex)}"></span><span>${esc(name)}</span>`;
      box.appendChild(label);
    }
    nameInput.value = '';
  };
  $('pfNewColorName').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addColorChip(); }
  });
  $('pfNewColorName').addEventListener('change', addColorChip);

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
    const sizes = [...$('pfSizes').querySelectorAll('input[type="checkbox"]:checked')].map(c => c.value.toUpperCase());
    const colors = [...$('pfColors').querySelectorAll('input[type="checkbox"]:checked')].map(c => {
      const [name, hex] = c.value.split('|');
      return { name: (name || 'Black').trim(), hex: (hex || '#111111').trim() };
    }).filter(c => c.name);
    addMaterialOption();
    addFitOption();
    const material = $('pfMaterial').value.trim();
    const fit = $('pfFit').value.trim();
    if (!material) { toast('Pick a material or type a new one', 'error'); return; }
    if (!fit) { toast('Pick a fit or type a new one', 'error'); return; }

    const payload = {
      name: $('pfName').value.trim(),
      sku: $('pfSku').value.trim().toUpperCase(),
      category_id: Number($('pfCategory').value) || null,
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

    try {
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
    { key: 'cancelled', label: 'Cancelled' }
  ];
  let activeTab = 'all';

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

  const renderTabs = () => {
    $('orderTabs').innerHTML = statusTabs.map(t => `
      <button type="button" class="status-tab ${activeTab === t.key ? 'active' : ''}" data-order-tab="${t.key}">
        ${esc(t.label)} <span class="count">${t.key === 'all' ? state.orders.length : state.orders.filter(o => o.status === t.key).length}</span>
      </button>
    `).join('');
    $('orderTabs').querySelectorAll('[data-order-tab]').forEach(btn => {
      btn.addEventListener('click', () => { activeTab = btn.dataset.orderTab; renderTabs(); paint(); });
    });
  };

  const paint = () => {
    const sf = activeTab;
    const q = $('orderSearch').value.trim().toLowerCase();
    const mode = $('orderViewMode') ? $('orderViewMode').value : 'list';
    const list = state.orders.filter(o => {
      if (sf !== 'all' && o.status !== sf) return false;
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
    const orderActionButtons = (o) => {
      const step = NEXT_STEP[o.status];
      const canCancel = ['pending', 'confirmed', 'packed'].includes(o.status);
      return `
        ${step ? `<button class="btn-gold btn-sm" data-order-action="${o.id}" data-next-status="${step.next}">${step.label}</button>` : ''}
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
          <td>${esc(o.payment_method)}</td>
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
              <div style="margin-bottom:8px">${statusPillHtml(o)}</div>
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
              <div style="font-size:12px;margin-bottom:6px">${o.items.length} item(s) • ${money(o.total)} • ${esc(o.payment_method)}</div>
              <div style="margin-bottom:8px">${statusPillHtml(o)}</div>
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

async function renderCoupons(area) {
  const { coupons } = await adminApi.getCoupons();
  state.coupons = coupons || [];

  area.innerHTML = `
    <div class="panel-card">
      <div class="panel-head">
        <h3>Promo Codes (${state.coupons.length})</h3>
        <button class="btn-gold" id="addCouponBtn">+ Create Coupon</button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Code</th><th>Discount</th><th>Min Order</th><th>Used</th><th>Expires</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${state.coupons.map(c => `
              <tr>
                <td><strong style="color:var(--gold-bright)">${esc(c.code)}</strong></td>
                <td>${c.type === 'percent' ? `${c.value}%` : money(c.value)}</td>
                <td>${money(c.min_order)}</td>
                <td>${c.used_count}${c.max_uses ? ` / ${c.max_uses}` : ''}</td>
                <td>${esc(c.expires_at || 'Never')}</td>
                <td><span class="pill ${c.active ? 'green' : 'gray'}">${c.active ? 'Active' : 'Paused'}</span></td>
                <td>
                  <div style="display:flex;gap:6px">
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

  $('addCouponBtn').addEventListener('click', () => {
    openModal(`
      <h3>Create Promo Coupon</h3>
      <form id="couponForm" class="stack-form">
        <div class="form-grid-2">
          <div class="form-group"><label>Code *</label><input id="cpCode" placeholder="Q7DROP20" required /></div>
          <div class="form-group"><label>Type</label><select id="cpType"><option value="percent">Percent (%)</option><option value="fixed">Fixed Amount</option></select></div>
        </div>
        <div class="form-grid-3">
          <div class="form-group"><label>Value *</label><input type="number" id="cpVal" min="1" required /></div>
          <div class="form-group"><label>Min Order</label><input type="number" id="cpMin" min="0" value="0" /></div>
          <div class="form-group"><label>Expiry Date</label><input type="date" id="cpExp" /></div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap">
          <button type="button" class="btn-outline" id="cpCancel">Cancel</button>
          <button type="submit" class="btn-gold">Save Coupon to DB</button>
        </div>
      </form>
    `);
    $('cpCancel').addEventListener('click', closeModal);
    $('couponForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await adminApi.createCoupon({
          code: $('cpCode').value.trim().toUpperCase(),
          type: $('cpType').value,
          value: Number($('cpVal').value),
          min_order: Number($('cpMin').value),
          expires_at: $('cpExp').value || null
        });
        toast('Coupon saved to database', 'success');
        closeModal();
        renderCoupons(area);
      } catch (err) {
        toast(err.message, 'error');
      }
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

// ==================== AUTH & BOOT ====================

function showLogin() {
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
  $('loginScreen').classList.add('hidden');
  $('adminApp').classList.remove('hidden');
  switchView(state.currentView);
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
