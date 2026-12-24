const state = {
  view: 'dashboard',
  plantId: '',
  search: '',
  role: 'Plant Admin',
  metadata: { plants: [], departments: [], categories: [] },
  assets: [],
  filters: { categoryId: '', status: '' },
  cleanupLineField: null,
  hudTimer: null
};

const CORNERS = `
  <span class="crosshair tl" aria-hidden="true"></span>
  <span class="crosshair tr" aria-hidden="true"></span>
  <span class="crosshair bl" aria-hidden="true"></span>
  <span class="crosshair br" aria-hidden="true"></span>
`;

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function toast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function formatINR(num) {
  const n = Number(num || 0);
  return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
}

function formatCompactINR(num) {
  const n = Number(num || 0);
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return formatINR(n);
}

function statusBadge(status) {
  const map = {
    Active: 'badge-blue',
    'Under Maintenance': 'badge-amber',
    'In Transit': 'badge-blue',
    Disposed: 'badge-red',
    Completed: 'badge-green',
    'In Progress': 'badge-amber',
    Scheduled: 'badge-slate',
    Requested: 'badge-slate',
    Approved: 'badge-blue',
    Received: 'badge-green',
    Rejected: 'badge-red',
    Verified: 'badge-green',
    Pending: 'badge-slate',
    Discrepancy: 'badge-amber',
    Missing: 'badge-red',
    Critical: 'badge-red',
    High: 'badge-amber',
    Medium: 'badge-blue',
    Low: 'badge-slate'
  };
  return `<span class="badge ${map[status] || 'badge-slate'}">${escapeHtml(status)}</span>`;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderQrSvg(text, size = 84) {
  const cells = 15;
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const rects = [];
  const isFinder = (r, c) =>
    (r < 4 && c < 4) || (r < 4 && c >= cells - 4) || (r >= cells - 4 && c < 4);

  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      let on = false;
      if (isFinder(r, c)) {
        const lr = r >= cells - 4 ? r - (cells - 4) : r;
        const lc = c >= cells - 4 ? c - (cells - 4) : c;
        on = lr === 0 || lr === 3 || lc === 0 || lc === 3 || (lr === 1 && lc === 1) || (lr === 2 && lc === 2);
      } else {
        hash = (Math.imul(hash ^ (r * 31 + c), 16777619)) >>> 0;
        on = (hash & 1) === 1;
      }
      if (on) rects.push(`<rect x="${c}" y="${r}" width="1" height="1" fill="#ededed"/>`);
    }
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${cells} ${cells}" style="background:#000;padding:5px;border:1px solid rgba(255,255,255,0.18);border-radius:6px">${rects.join('')}</svg>`;
}

// ---------------- Navigation & Shell ----------------
async function init() {
  state.metadata = await api('/api/metadata');
  const plantSel = document.getElementById('global-plant-filter');
  plantSel.innerHTML = `<option value="">All India plants (${state.metadata.plants.length})</option>` +
    state.metadata.plants.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');

  window.addEventListener('scroll', () => {
    const topbar = document.getElementById('topbar');
    if (topbar) topbar.classList.toggle('scrolled', window.scrollY > 4);
  }, { passive: true });

  document.getElementById('nav-list').addEventListener('click', e => {
    const btn = e.target.closest('.nav-item');
    if (!btn) return;
    switchView(btn.dataset.view);
  });

  plantSel.addEventListener('change', e => {
    state.plantId = e.target.value;
    renderCurrentView();
  });

  let searchTimer;
  document.getElementById('global-search').addEventListener('input', e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.search = e.target.value.trim();
      if (state.view !== 'assets' && state.search) {
        switchView('assets');
      } else {
        renderCurrentView();
      }
    }, 220);
  });

  document.getElementById('role-switcher').addEventListener('change', e => {
    state.role = e.target.value;
    toast(`Switched active persona to ${state.role}`, 'success');
  });

  document.getElementById('btn-acquire-top').addEventListener('click', openAcquireModal);
  document.getElementById('drawer-close').addEventListener('click', closeDrawer);
  document.getElementById('drawer-backdrop').addEventListener('click', closeDrawer);
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-backdrop').addEventListener('click', e => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });

  renderCurrentView();
}

function switchView(view) {
  state.view = view;
  document.querySelectorAll('.nav-item').forEach(b => {
    b.classList.toggle('active', b.dataset.view === view);
  });
  renderCurrentView();
}

async function renderCurrentView() {
  if (state.cleanupLineField) {
    state.cleanupLineField();
    state.cleanupLineField = null;
  }
  if (state.hudTimer) {
    clearInterval(state.hudTimer);
    state.hudTimer = null;
  }

  const root = document.getElementById('view-root');
  try {
    if (state.view === 'dashboard') await renderDashboard(root);
    else if (state.view === 'assets') await renderAssets(root);
    else if (state.view === 'depreciation') await renderDepreciation(root);
    else if (state.view === 'maintenance') await renderMaintenance(root);
    else if (state.view === 'transfers') await renderTransfers(root);
    else if (state.view === 'verification') await renderVerification(root);
    else if (state.view === 'audit') await renderAudit(root);
  } catch (err) {
    root.innerHTML = `<div class="frame-box frame-pad">${CORNERS}<strong>Error:</strong> ${escapeHtml(err.message)}</div>`;
  }
}

// ---------------- 1. Executive Dashboard ----------------
async function renderDashboard(root) {
  const qs = state.plantId ? `?plantId=${state.plantId}` : '';
  const data = await api(`/api/dashboard${qs}`);
  const s = data.summary;
  const maxPlantNbv = Math.max(1, ...data.byPlant.map(p => Number(p.net_book_value)));
  const maxCatNbv = Math.max(1, ...data.byCategory.map(c => Number(c.net_book_value)));
  const verTotal = Number(data.verificationStats.total_items || 0);
  const verDone = Number(data.verificationStats.verified_items || 0);
  const verPct = verTotal ? Math.round((verDone / verTotal) * 100) : 0;

  root.innerHTML = `
    <div class="frame-box">
      ${CORNERS}
      <div class="hero-stage">
        <div class="hero-glow" aria-hidden="true"></div>
        <div class="hero-inner">
          <a class="beta-pill" href="#register" onclick="event.preventDefault(); switchView('verification')">
            <span class="status-dot blue"></span>
            <span>Q3 physical verification is live</span>
            <span class="hide-mobile" style="color:var(--faint)">· View checklist →</span>
          </a>
          <h1 class="hero-h1">Durable lifecycle for plant assets</h1>
          <p class="hero-sub">
            Centralised fixed asset ledger for Windals Precision Pvt. Ltd. across Pune, Aurangabad, Chennai, and Bengaluru.
          </p>
          <div class="hero-actions">
            <button class="btn btn-primary" onclick="openAcquireModal()">Acquire new asset</button>
            <a class="btn" href="/api/reports/export">Export asset register</a>
            <div class="cmd-chip">
              <span>assethub sync --all-plants</span>
              <button class="btn btn-sm" id="copy-cmd-btn" type="button">Copy</button>
            </div>
          </div>
        </div>

        <div class="linefield-wrap">
          <p class="sr-only">Interactive 3D perspective telemetry terrain representing live equipment across Windals India plants, with blue spikes for active assets and amber pulses for maintenance.</p>
          <div class="field-hud-left">
            <div>
              <div class="hud-stat-label">Assets in flight</div>
              <div class="hud-stat-val" id="hud-in-flight">${s.active_portfolio_count}</div>
            </div>
            <div>
              <div class="hud-stat-label">Checks logged today</div>
              <div class="hud-stat-val" id="hud-checks">3,917</div>
            </div>
          </div>
          <div class="field-hud-right">
            <span class="legend-item"><span class="status-dot blue"></span>Active</span>
            <span class="legend-item"><span class="status-dot amber"></span>Maintenance</span>
            <span class="legend-item"><span class="status-dot green"></span>Verified</span>
          </div>
          <canvas id="linefield-canvas" class="linefield-canvas"></canvas>
          <div id="linefield-fallback" class="linefield-fallback hidden" aria-hidden="true"></div>
        </div>
      </div>
    </div>

    <div class="frame-box">
      ${CORNERS}
      <div class="hairline-grid-4">
        <div class="grid-cell">
          <div class="kpi-label">Gross asset block</div>
          <div class="kpi-val num">${formatCompactINR(s.gross_block)}</div>
          <div class="kpi-meta num">${formatINR(s.gross_block)} · ${s.active_portfolio_count} active</div>
        </div>
        <div class="grid-cell">
          <div class="kpi-label">Net book value</div>
          <div class="kpi-val num">${formatCompactINR(s.net_book_value)}</div>
          <div class="kpi-meta num">Accum. dep: ${formatCompactINR(s.total_accum_dep)}</div>
        </div>
        <div class="grid-cell">
          <div class="kpi-label">Operational readiness</div>
          <div class="kpi-val num">${s.operational_count} / ${s.active_portfolio_count}</div>
          <div class="kpi-meta">${s.maintenance_count} maintenance · ${s.transit_count} in transit</div>
        </div>
        <div class="grid-cell">
          <div class="kpi-label">Physical verification</div>
          <div class="kpi-val num">${verPct}%</div>
          <div class="kpi-meta">${verDone} of ${verTotal} campaign items verified</div>
        </div>
      </div>
    </div>

    <div class="frame-box">
      ${CORNERS}
      <div class="hairline-grid-2">
        <div class="grid-cell">
          <div class="card-title">Plant-wise net book value</div>
          ${data.byPlant.map(p => `
            <div class="bar-row">
              <div class="bar-label">
                <span><strong>${escapeHtml(p.code)}</strong> — ${escapeHtml(p.city)} (${p.asset_count} assets)</span>
                <span class="num">${formatCompactINR(p.net_book_value)}</span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width:${Math.round((p.net_book_value / maxPlantNbv) * 100)}%"></div></div>
            </div>
          `).join('')}
        </div>

        <div class="grid-cell">
          <div class="card-title">Asset value by category</div>
          ${data.byCategory.map(c => `
            <div class="bar-row">
              <div class="bar-label">
                <span><strong>${escapeHtml(c.code)}</strong> — ${escapeHtml(c.name)} (${c.asset_count})</span>
                <span class="num">${formatCompactINR(c.net_book_value)}</span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width:${Math.round((c.net_book_value / maxCatNbv) * 100)}%"></div></div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>

    <div class="frame-box">
      ${CORNERS}
      <div class="hairline-grid-2">
        <div class="grid-cell">
          <div class="card-title">
            <span>Open maintenance &amp; calibration</span>
            <button class="btn btn-sm" onclick="switchView('maintenance')">View all</button>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Work order</th><th>Asset</th><th>Type</th><th>Priority</th><th>Status</th></tr></thead>
              <tbody>
                ${data.openMaintenance.length ? data.openMaintenance.map(m => `
                  <tr>
                    <td><span class="tag-code">${escapeHtml(m.work_order_no)}</span></td>
                    <td><div>${escapeHtml(m.asset_tag)}</div><div style="font-size:12px;color:var(--faint)">${escapeHtml(m.asset_name)}</div></td>
                    <td>${escapeHtml(m.maintenance_type)}</td>
                    <td>${statusBadge(m.priority)}</td>
                    <td>${statusBadge(m.status)}</td>
                  </tr>
                `).join('') : '<tr><td colspan="5">No open work orders.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>

        <div class="grid-cell">
          <div class="card-title">
            <span>Recent compliance audit trail</span>
            <button class="btn btn-sm" onclick="switchView('audit')">Full log</button>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Entity</th><th>Action</th><th>Summary</th></tr></thead>
              <tbody>
                ${data.recentAudit.map(a => `
                  <tr>
                    <td><span class="tag-code">${escapeHtml(a.entity_id)}</span></td>
                    <td><div>${escapeHtml(a.action)}</div><div style="font-size:11.5px;color:var(--faint)">${escapeHtml(a.actor_role)}</div></td>
                    <td style="color:var(--secondary)">${escapeHtml(a.summary)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('copy-cmd-btn')?.addEventListener('click', () => {
    navigator.clipboard?.writeText('assethub sync --all-plants');
    toast('Copied CLI command');
  });

  if (window.mountLineField) {
    state.cleanupLineField = window.mountLineField(
      document.getElementById('linefield-canvas'),
      document.getElementById('linefield-fallback')
    );
  }

  let checksCount = 3917;
  state.hudTimer = setInterval(() => {
    checksCount += Math.floor(Math.random() * 3) + 1;
    const el = document.getElementById('hud-checks');
    if (el) el.textContent = checksCount.toLocaleString('en-US');
  }, 1200);
}

// ---------------- 2. Asset Register ----------------
async function renderAssets(root) {
  const params = new URLSearchParams();
  if (state.plantId) params.set('plantId', state.plantId);
  if (state.filters.categoryId) params.set('categoryId', state.filters.categoryId);
  if (state.filters.status) params.set('status', state.filters.status);
  if (state.search) params.set('q', state.search);

  const { assets } = await api(`/api/assets?${params.toString()}`);
  state.assets = assets;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Fixed asset register</h1>
        <p class="page-subtitle">Select any asset row for its 360° lifecycle profile, QR tag, depreciation schedule, and disposal controls.</p>
      </div>
      <div class="actions-row">
        <a class="btn" href="/api/reports/export">Export CSV</a>
        <button class="btn btn-primary" onclick="openAcquireModal()">+ Acquire asset</button>
      </div>
    </div>

    <div class="frame-box frame-pad">
      ${CORNERS}
      <div class="filter-bar">
        <select class="select-ctrl" id="flt-cat">
          <option value="">All categories</option>
          ${state.metadata.categories.map(c => `<option value="${c.id}" ${state.filters.categoryId == c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
        </select>
        <select class="select-ctrl" id="flt-status">
          <option value="">All statuses</option>
          ${['Active', 'Under Maintenance', 'In Transit', 'Disposed'].map(st => `<option value="${st}" ${state.filters.status === st ? 'selected' : ''}>${st}</option>`).join('')}
        </select>
        <span style="margin-left:auto;color:var(--faint);font-size:12.5px">Showing <strong style="color:var(--text)">${assets.length}</strong> assets</span>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Asset tag</th>
              <th>Asset name &amp; make</th>
              <th>Plant / dept</th>
              <th>Custodian</th>
              <th>Method</th>
              <th>Acq. cost</th>
              <th>Net book value</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${assets.map(a => `
              <tr class="clickable" onclick="openAssetDrawer(${a.id})">
                <td><span class="tag-code">${escapeHtml(a.asset_tag)}</span></td>
                <td>
                  <div>${escapeHtml(a.name)}</div>
                  <div class="mono-line" style="font-size:11.5px;color:var(--faint)">${escapeHtml(a.manufacturer)} · ${escapeHtml(a.serial_number)}</div>
                </td>
                <td>
                  <div>${escapeHtml(a.plant_code)}</div>
                  <div style="font-size:12px;color:var(--faint)">${escapeHtml(a.department_name)}</div>
                </td>
                <td>${escapeHtml(a.custodian_name)}</td>
                <td><span class="badge badge-slate">${escapeHtml(a.depreciation_method)}</span></td>
                <td class="num">${formatINR(a.acquisition_cost)}</td>
                <td class="num">${formatINR(a.net_book_value)}</td>
                <td>${statusBadge(a.status)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('flt-cat').addEventListener('change', e => {
    state.filters.categoryId = e.target.value;
    renderAssets(root);
  });
  document.getElementById('flt-status').addEventListener('change', e => {
    state.filters.status = e.target.value;
    renderAssets(root);
  });
}

// ---------------- Asset 360 Drawer ----------------
async function openAssetDrawer(id) {
  const backdrop = document.getElementById('drawer-backdrop');
  const drawer = document.getElementById('asset-drawer');
  backdrop.classList.remove('hidden');
  drawer.classList.remove('hidden');

  const data = await api(`/api/assets/${id}`);
  const a = data.asset;
  document.getElementById('drawer-asset-tag').textContent = a.asset_tag;
  document.getElementById('drawer-asset-name').textContent = a.name;

  const qrPayload = `WPPL|${a.asset_tag}|${a.serial_number}|${a.plant_code}`;
  document.getElementById('drawer-body').innerHTML = `
    <div class="qr-card">
      ${renderQrSvg(qrPayload, 82)}
      <div style="flex:1">
        <div style="font-weight:600;font-size:13.5px">Digital asset tag &amp; verification QR</div>
        <div class="mono-line" style="font-size:11.5px;color:var(--faint);margin:3px 0">${escapeHtml(qrPayload)}</div>
        <div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">
          ${statusBadge(a.status)}
          <span class="badge badge-slate">Condition: ${escapeHtml(a.condition_rating)}</span>
          <span class="badge badge-blue">Verified: ${escapeHtml(a.last_verified_at || 'Never')}</span>
        </div>
      </div>
    </div>

    <div class="detail-grid">
      <div class="detail-item"><div class="detail-k">Plant &amp; department</div><div class="detail-v">${escapeHtml(a.plant_name)} · ${escapeHtml(a.department_name)}</div></div>
      <div class="detail-item"><div class="detail-k">Custodian</div><div class="detail-v">${escapeHtml(a.custodian_name)}</div></div>
      <div class="detail-item"><div class="detail-k">Vendor &amp; PO</div><div class="detail-v">${escapeHtml(a.vendor_name)} (${escapeHtml(a.po_number)})</div></div>
      <div class="detail-item"><div class="detail-k">Acquired / warranty</div><div class="detail-v num">${escapeHtml(a.acquisition_date)} / ${escapeHtml(a.warranty_expiry || 'N/A')}</div></div>
      <div class="detail-item"><div class="detail-k">Gross cost / salvage</div><div class="detail-v num">${formatINR(a.acquisition_cost)} / ${formatINR(a.salvage_value)}</div></div>
      <div class="detail-item"><div class="detail-k">Net book value (${a.depreciation_method})</div><div class="detail-v num">${formatINR(a.net_book_value)}</div></div>
    </div>

    ${a.status !== 'Disposed' ? `
      <div class="actions-row" style="margin-bottom:18px">
        <button class="btn btn-sm" onclick="closeDrawer(); openMaintenanceModal(${a.id})">Log maintenance</button>
        <button class="btn btn-sm" onclick="closeDrawer(); openTransferModal(${a.id})">Request transfer</button>
        <button class="btn btn-sm btn-danger" onclick="openDisposeModal(${a.id}, '${escapeHtml(a.asset_tag)}', ${a.net_book_value})">Retire / dispose</button>
      </div>
    ` : `
      <div class="frame-box frame-pad" style="border-color:rgba(255,95,86,0.35);margin-bottom:18px">
        <strong style="color:var(--red)">Disposed (${escapeHtml(data.disposal?.disposal_type || 'Retired')})</strong> on ${escapeHtml(data.disposal?.disposal_date || '')} —
        Proceeds: <span class="num">${formatINR(data.disposal?.sale_proceeds || 0)}</span>,
        Gain/Loss: <span class="num">${formatINR(data.disposal?.gain_or_loss || 0)}</span>
      </div>
    `}

    <h4 style="margin:14px 0 8px;font-weight:600">Projected depreciation schedule (${a.depreciation_method} · ${a.useful_life_years} yrs)</h4>
    <div class="table-wrap" style="max-height:220px;overflow-y:auto;border:1px solid var(--hairline)">
      <table>
        <thead><tr><th>Fiscal year</th><th>Opening NBV</th><th>Depreciation</th><th>Closing NBV</th></tr></thead>
        <tbody>
          ${data.depreciationSchedule.map(row => `
            <tr>
              <td class="num">${escapeHtml(row.fiscalYear)}</td>
              <td class="num">${formatINR(row.openingNBV)}</td>
              <td class="num">${formatINR(row.depreciation)}</td>
              <td class="num">${formatINR(row.closingNBV)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <div style="margin-top:16px;font-size:12.5px;color:var(--faint)">
      ${data.maintenanceLogs.length} maintenance record(s) · ${data.transfers.length} transfer(s) · ${data.verificationHistory.length} audit check(s)
    </div>
  `;
}

function closeDrawer() {
  document.getElementById('drawer-backdrop').classList.add('hidden');
  document.getElementById('asset-drawer').classList.add('hidden');
}

// ---------------- 3. Depreciation Engine ----------------
async function renderDepreciation(root) {
  const data = await api('/api/depreciation');
  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Depreciation engine</h1>
        <p class="page-subtitle">Automated Straight-Line (SLM) &amp; Written Down Value (WDV) batch processing per Companies Act Schedule II.</p>
      </div>
      <div class="actions-row">
        <button class="btn btn-primary" onclick="openDepRunModal()">Run depreciation batch</button>
      </div>
    </div>

    <div class="frame-box">
      ${CORNERS}
      <div class="hairline-grid-2">
        <div class="grid-cell">
          <div class="card-title">Batch execution history</div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Fiscal year</th><th>Period</th><th>Run date</th><th>Assets</th><th>Total dep.</th></tr></thead>
              <tbody>
                ${data.runs.map(r => `
                  <tr>
                    <td class="num">${escapeHtml(r.fiscal_year)}</td>
                    <td>${escapeHtml(r.period_label)}</td>
                    <td class="num">${escapeHtml(r.run_date)}</td>
                    <td class="num">${r.assets_processed}</td>
                    <td class="num">${formatINR(r.total_depreciation)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="grid-cell">
          <div class="card-title">Category statutory rates</div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Category</th><th>Useful life</th><th>SLM rate</th><th>WDV rate</th></tr></thead>
              <tbody>
                ${state.metadata.categories.map(c => `
                  <tr>
                    <td><span class="tag-code">${escapeHtml(c.code)}</span> ${escapeHtml(c.name)}</td>
                    <td class="num">${c.default_useful_life_years} yrs</td>
                    <td class="num">${c.slm_rate}%</td>
                    <td class="num">${c.wdv_rate}%</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <div class="frame-box frame-pad">
      ${CORNERS}
      <div class="card-title">Recent asset depreciation entries</div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Batch</th><th>Asset tag</th><th>Asset name</th><th>Method</th><th>Opening NBV</th><th>Depreciation</th><th>Closing NBV</th></tr></thead>
          <tbody>
            ${data.recentEntries.map(e => `
              <tr>
                <td>${escapeHtml(e.fiscal_year)} (${escapeHtml(e.period_label)})</td>
                <td><span class="tag-code">${escapeHtml(e.asset_tag)}</span></td>
                <td>${escapeHtml(e.asset_name)}</td>
                <td><span class="badge badge-slate">${escapeHtml(e.method)}</span></td>
                <td class="num">${formatINR(e.opening_nbv)}</td>
                <td class="num">${formatINR(e.depreciation_amount)}</td>
                <td class="num">${formatINR(e.closing_nbv)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// ---------------- 4. Maintenance & Calibration ----------------
async function renderMaintenance(root) {
  const { logs } = await api('/api/maintenance');
  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Maintenance &amp; calibration</h1>
        <p class="page-subtitle">Preventive maintenance, breakdown work orders, and NABL metrology calibration schedules.</p>
      </div>
      <div class="actions-row">
        <button class="btn btn-primary" onclick="openMaintenanceModal()">+ Log work order</button>
      </div>
    </div>

    <div class="frame-box frame-pad">
      ${CORNERS}
      <div class="table-wrap">
        <table>
          <thead><tr><th>Work order</th><th>Asset</th><th>Plant</th><th>Type</th><th>Priority</th><th>Scheduled</th><th>Vendor / tech</th><th>Cost</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${logs.map(m => `
              <tr>
                <td><span class="tag-code">${escapeHtml(m.work_order_no)}</span></td>
                <td><div>${escapeHtml(m.asset_tag)}</div><div style="font-size:12px;color:var(--faint)">${escapeHtml(m.asset_name)}</div></td>
                <td>${escapeHtml(m.plant_code)}</td>
                <td>${escapeHtml(m.maintenance_type)}</td>
                <td>${statusBadge(m.priority)}</td>
                <td class="num">${escapeHtml(m.scheduled_date)}</td>
                <td>${escapeHtml(m.technician_or_vendor)}</td>
                <td class="num">${formatINR(m.cost)}</td>
                <td>${statusBadge(m.status)}</td>
                <td>
                  ${m.status !== 'Completed' ? `<button class="btn btn-sm btn-success" onclick="completeWorkOrder(${m.id})">Mark complete</button>` : '<span style="color:var(--faint);font-size:12px">Closed</span>'}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function completeWorkOrder(id) {
  await api(`/api/maintenance/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'Completed', actor_role: state.role })
  });
  toast('Work order marked Completed and asset restored to Active');
  renderCurrentView();
}

// ---------------- 5. Inter-Plant Transfers ----------------
async function renderTransfers(root) {
  const { transfers } = await api('/api/transfers');
  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Inter-plant &amp; department transfers</h1>
        <p class="page-subtitle">Controlled movement workflow: Request → Approve → Dispatch → Receive.</p>
      </div>
      <div class="actions-row">
        <button class="btn btn-primary" onclick="openTransferModal()">+ Request transfer</button>
      </div>
    </div>

    <div class="frame-box frame-pad">
      ${CORNERS}
      <div class="table-wrap">
        <table>
          <thead><tr><th>Transfer #</th><th>Asset</th><th>From → To</th><th>Custodian change</th><th>Requested</th><th>Status</th><th>Workflow action</th></tr></thead>
          <tbody>
            ${transfers.map(t => `
              <tr>
                <td><span class="tag-code">${escapeHtml(t.transfer_no)}</span></td>
                <td><div>${escapeHtml(t.asset_tag)}</div><div style="font-size:12px;color:var(--faint)">${escapeHtml(t.asset_name)}</div></td>
                <td>${escapeHtml(t.from_plant_code)} → ${escapeHtml(t.to_plant_code)}<div style="font-size:12px;color:var(--faint)">${escapeHtml(t.from_dept_name)} → ${escapeHtml(t.to_dept_name)}</div></td>
                <td>${escapeHtml(t.from_custodian)} → <strong>${escapeHtml(t.to_custodian)}</strong></td>
                <td class="num">${escapeHtml(t.requested_date)}</td>
                <td>${statusBadge(t.status)}</td>
                <td>
                  ${t.status === 'Requested' ? `<button class="btn btn-sm btn-primary" onclick="advanceTransfer(${t.id}, 'Approved')">Approve</button>` : ''}
                  ${t.status === 'Approved' ? `<button class="btn btn-sm btn-primary" onclick="advanceTransfer(${t.id}, 'In Transit')">Dispatch</button>` : ''}
                  ${t.status === 'In Transit' ? `<button class="btn btn-sm btn-success" onclick="advanceTransfer(${t.id}, 'Received')">Confirm receipt</button>` : ''}
                  ${['Received', 'Rejected'].includes(t.status) ? '<span style="color:var(--faint);font-size:12px">Closed</span>' : ''}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function advanceTransfer(id, nextStatus) {
  await api(`/api/transfers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status: nextStatus, actor_role: state.role })
  });
  toast(`Transfer updated to ${nextStatus}`);
  renderCurrentView();
}

// ---------------- 6. Physical Verification ----------------
async function renderVerification(root) {
  const { campaigns, items } = await api('/api/verifications');
  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Physical verification &amp; audit</h1>
        <p class="page-subtitle">Statutory floor-to-book reconciliation via Asset Tag or QR scan.</p>
      </div>
      <div class="actions-row">
        <button class="btn btn-primary" onclick="openCampaignModal()">+ New verification campaign</button>
      </div>
    </div>

    <div class="frame-box">
      ${CORNERS}
      <div class="hairline-grid-2">
        ${campaigns.map(c => {
          const pct = c.total_items ? Math.round((c.verified_items / c.total_items) * 100) : 0;
          return `
            <div class="grid-cell">
              <div class="card-title">
                <span><span class="tag-code">${escapeHtml(c.campaign_code)}</span> ${escapeHtml(c.title)}</span>
                ${statusBadge(c.status)}
              </div>
              <div style="font-size:12.5px;color:var(--secondary);margin-bottom:10px">
                Plant: ${escapeHtml(c.plant_name)} · Auditor: ${escapeHtml(c.auditor_name)} · Due: <span class="num">${escapeHtml(c.due_date)}</span>
              </div>
              <div class="bar-label"><span>Progress (${c.verified_items}/${c.total_items} verified, ${c.flagged_items} flagged)</span><span class="num">${pct}%</span></div>
              <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
            </div>
          `;
        }).join('')}
      </div>
    </div>

    <div class="frame-box frame-pad">
      ${CORNERS}
      <div class="card-title" style="flex-wrap:wrap;gap:10px">
        <span>Verification checklist &amp; quick tag scan</span>
        <div style="display:flex;gap:8px">
          <input class="input-ctrl mono-line" id="quick-scan-tag" placeholder="Scan or enter asset tag (e.g. WPPL-PUN-QCM-003)" style="width:310px" />
          <button class="btn btn-sm btn-success" onclick="quickVerifyTag()">Quick verify</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Asset tag</th><th>Asset name</th><th>Serial no.</th><th>Custodian</th><th>Status</th><th>Remarks</th><th>Verify action</th></tr></thead>
          <tbody>
            ${items.map(it => `
              <tr>
                <td><span class="tag-code">${escapeHtml(it.asset_tag)}</span></td>
                <td>${escapeHtml(it.asset_name)}</td>
                <td class="mono-line" style="color:var(--secondary)">${escapeHtml(it.serial_number)}</td>
                <td>${escapeHtml(it.custodian_name)}</td>
                <td>${statusBadge(it.verification_status)}</td>
                <td style="color:var(--faint)">${escapeHtml(it.remarks || '—')}</td>
                <td>
                  <div style="display:flex;gap:6px">
                    <button class="btn btn-sm btn-success" onclick="markVerifItem(${it.id}, 'Verified')">Verify</button>
                    <button class="btn btn-sm" onclick="markVerifItem(${it.id}, 'Discrepancy')">Flag</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  window.__verifItems = items;
}

async function markVerifItem(itemId, status) {
  await api(`/api/verifications/items/${itemId}`, {
    method: 'PATCH',
    body: JSON.stringify({ verification_status: status, verified_by: state.role })
  });
  toast(`Asset verification updated to ${status}`);
  renderCurrentView();
}

async function quickVerifyTag() {
  const tag = (document.getElementById('quick-scan-tag').value || '').trim().toUpperCase();
  if (!tag) return toast('Enter an Asset Tag to scan', 'error');
  const match = (window.__verifItems || []).find(i => i.asset_tag.toUpperCase() === tag && i.verification_status === 'Pending')
    || (window.__verifItems || []).find(i => i.asset_tag.toUpperCase() === tag);
  if (!match) return toast(`Asset tag ${tag} not found in active verification items`, 'error');
  await markVerifItem(match.id, 'Verified');
}

// ---------------- 7. Audit Trail & Reports ----------------
async function renderAudit(root) {
  const { logs } = await api('/api/audit-trail');
  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Immutable audit trail &amp; reports</h1>
        <p class="page-subtitle">Complete chronological governance log for Windals Precision Pvt. Ltd.</p>
      </div>
      <div class="actions-row">
        <a class="btn btn-primary" href="/api/reports/export">Download fixed asset register (CSV)</a>
      </div>
    </div>

    <div class="frame-box frame-pad">
      ${CORNERS}
      <div class="table-wrap">
        <table>
          <thead><tr><th>Timestamp</th><th>Entity</th><th>ID / tag</th><th>Action</th><th>Actor (role)</th><th>Summary</th></tr></thead>
          <tbody>
            ${logs.map(l => `
              <tr>
                <td class="mono-line" style="white-space:nowrap;color:var(--faint)">${escapeHtml(l.created_at)}</td>
                <td>${escapeHtml(l.entity_type)}</td>
                <td><span class="tag-code">${escapeHtml(l.entity_id)}</span></td>
                <td class="mono-line" style="font-size:12px">${escapeHtml(l.action)}</td>
                <td>${escapeHtml(l.actor_name)} <span style="color:var(--faint)">(${escapeHtml(l.actor_role)})</span></td>
                <td style="color:var(--secondary)">${escapeHtml(l.summary)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// ---------------- Modals ----------------
function openModal(title, html) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal-backdrop').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modal-backdrop').classList.add('hidden');
}

function openAcquireModal() {
  openModal('Acquire & capitalize new fixed asset', `
    <form id="form-acquire" class="form-grid">
      <div class="form-field full"><label>Asset name *</label><input class="input-ctrl" name="name" required placeholder="e.g. Ace Micromatic VMC 850" /></div>
      <div class="form-field"><label>Category *</label>
        <select class="input-ctrl" name="category_id" required>
          ${state.metadata.categories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
        </select>
      </div>
      <div class="form-field"><label>Plant *</label>
        <select class="input-ctrl" name="plant_id" required>
          ${state.metadata.plants.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')}
        </select>
      </div>
      <div class="form-field"><label>Department *</label>
        <select class="input-ctrl" name="department_id" required>
          ${state.metadata.departments.map(d => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('')}
        </select>
      </div>
      <div class="form-field"><label>Custodian name *</label><input class="input-ctrl" name="custodian_name" required placeholder="e.g. Vikram Joshi" /></div>
      <div class="form-field"><label>Manufacturer *</label><input class="input-ctrl" name="manufacturer" required placeholder="e.g. Ace Micromatic" /></div>
      <div class="form-field"><label>Vendor name *</label><input class="input-ctrl" name="vendor_name" required placeholder="e.g. Ace Designers Ltd" /></div>
      <div class="form-field"><label>Serial number *</label><input class="input-ctrl mono-line" name="serial_number" required placeholder="e.g. SN-2026-991" /></div>
      <div class="form-field"><label>PO number *</label><input class="input-ctrl mono-line" name="po_number" required placeholder="e.g. PO-PUN-26011" /></div>
      <div class="form-field"><label>Acquisition date *</label><input class="input-ctrl" type="date" name="acquisition_date" required value="${new Date().toISOString().slice(0, 10)}" /></div>
      <div class="form-field"><label>Acquisition cost (INR) *</label><input class="input-ctrl num" type="number" name="acquisition_cost" required min="1000" step="100" placeholder="4500000" /></div>
      <div class="form-field"><label>Depreciation method</label>
        <select class="input-ctrl" name="depreciation_method"><option value="SLM">SLM (Straight Line)</option><option value="WDV">WDV (Written Down Value)</option></select>
      </div>
      <div class="form-field"><label>Useful life (years)</label><input class="input-ctrl num" type="number" name="useful_life_years" min="1" max="40" value="15" /></div>
      <div class="form-actions full">
        <button type="button" class="btn" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Capitalize asset</button>
      </div>
    </form>
  `);
  document.getElementById('form-acquire').addEventListener('submit', async e => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    payload.actor_role = state.role;
    const res = await api('/api/assets', { method: 'POST', body: JSON.stringify(payload) });
    closeModal();
    toast(`Capitalized ${res.asset.asset_tag}`);
    renderCurrentView();
  });
}

function openDepRunModal() {
  openModal('Execute depreciation batch run', `
    <form id="form-dep-run" class="form-grid">
      <div class="form-field"><label>Fiscal year *</label><input class="input-ctrl" name="fiscal_year" value="FY 2026-27" required /></div>
      <div class="form-field"><label>Period label *</label><input class="input-ctrl" name="period_label" value="Q3 FY26-27 Batch" required /></div>
      <div class="form-field"><label>Period fraction</label>
        <select class="input-ctrl" name="fraction_of_year">
          <option value="0.25">Quarterly (0.25 yr)</option>
          <option value="0.5">Half-Yearly (0.50 yr)</option>
          <option value="1">Annual (1.00 yr)</option>
        </select>
      </div>
      <div class="form-field"><label>Executed by</label><input class="input-ctrl" name="executed_by" value="CA Priya Menon" required /></div>
      <div class="form-actions full">
        <button type="button" class="btn" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Run batch now</button>
      </div>
    </form>
  `);
  document.getElementById('form-dep-run').addEventListener('submit', async e => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    payload.actor_role = state.role;
    const res = await api('/api/depreciation/run', { method: 'POST', body: JSON.stringify(payload) });
    closeModal();
    toast(`Processed ${res.entriesCount} assets · Total Dep: ${formatINR(res.totalDepreciation)}`);
    renderCurrentView();
  });
}

async function openMaintenanceModal(preselectAssetId = '') {
  const { assets } = await api('/api/assets');
  const activeAssets = assets.filter(a => a.status !== 'Disposed');
  openModal('Log maintenance / calibration work order', `
    <form id="form-maint" class="form-grid">
      <div class="form-field full"><label>Asset *</label>
        <select class="input-ctrl" name="asset_id" required>
          ${activeAssets.map(a => `<option value="${a.id}" ${a.id == preselectAssetId ? 'selected' : ''}>${escapeHtml(a.asset_tag)} — ${escapeHtml(a.name)}</option>`).join('')}
        </select>
      </div>
      <div class="form-field"><label>Type *</label>
        <select class="input-ctrl" name="maintenance_type"><option>Preventive</option><option>Breakdown</option><option>Calibration</option></select>
      </div>
      <div class="form-field"><label>Priority</label>
        <select class="input-ctrl" name="priority"><option>Medium</option><option>High</option><option>Critical</option><option>Low</option></select>
      </div>
      <div class="form-field"><label>Scheduled date *</label><input class="input-ctrl" type="date" name="scheduled_date" value="${new Date().toISOString().slice(0, 10)}" required /></div>
      <div class="form-field"><label>Estimated cost (INR)</label><input class="input-ctrl num" type="number" name="cost" value="25000" min="0" /></div>
      <div class="form-field full"><label>Technician / vendor *</label><input class="input-ctrl" name="technician_or_vendor" required placeholder="e.g. DMG MORI Field Service" /></div>
      <div class="form-field full"><label>Remarks</label><input class="input-ctrl" name="remarks" placeholder="Scope of inspection or repair" /></div>
      <div class="form-actions full">
        <button type="button" class="btn" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Create work order</button>
      </div>
    </form>
  `);
  document.getElementById('form-maint').addEventListener('submit', async e => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    payload.actor_role = state.role;
    const res = await api('/api/maintenance', { method: 'POST', body: JSON.stringify(payload) });
    closeModal();
    toast(`Created work order ${res.log.work_order_no}`);
    renderCurrentView();
  });
}

async function openTransferModal(preselectAssetId = '') {
  const { assets } = await api('/api/assets');
  const activeAssets = assets.filter(a => a.status === 'Active');
  openModal('Request inter-plant / department transfer', `
    <form id="form-trf" class="form-grid">
      <div class="form-field full"><label>Asset *</label>
        <select class="input-ctrl" name="asset_id" required>
          ${activeAssets.map(a => `<option value="${a.id}" ${a.id == preselectAssetId ? 'selected' : ''}>${escapeHtml(a.asset_tag)} — ${escapeHtml(a.name)} (${escapeHtml(a.plant_code)})</option>`).join('')}
        </select>
      </div>
      <div class="form-field"><label>Destination plant *</label>
        <select class="input-ctrl" name="to_plant_id" required>
          ${state.metadata.plants.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')}
        </select>
      </div>
      <div class="form-field"><label>Destination department *</label>
        <select class="input-ctrl" name="to_department_id" required>
          ${state.metadata.departments.map(d => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('')}
        </select>
      </div>
      <div class="form-field"><label>New custodian *</label><input class="input-ctrl" name="to_custodian" required placeholder="e.g. Arvind Krishnan" /></div>
      <div class="form-field"><label>Requested by</label><input class="input-ctrl" name="requested_by" value="Plant Operations" /></div>
      <div class="form-field full"><label>Justification / reason *</label><input class="input-ctrl" name="reason" required placeholder="e.g. Capacity rebalancing for EV line" /></div>
      <div class="form-actions full">
        <button type="button" class="btn" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Submit transfer request</button>
      </div>
    </form>
  `);
  document.getElementById('form-trf').addEventListener('submit', async e => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    payload.actor_role = state.role;
    const res = await api('/api/transfers', { method: 'POST', body: JSON.stringify(payload) });
    closeModal();
    toast(`Transfer ${res.transfer.transfer_no} requested`);
    renderCurrentView();
  });
}

function openCampaignModal() {
  openModal('Create physical verification campaign', `
    <form id="form-camp" class="form-grid">
      <div class="form-field full"><label>Campaign title *</label><input class="input-ctrl" name="title" required placeholder="e.g. Q4 FY26-27 Physical Audit — Aurangabad" /></div>
      <div class="form-field"><label>Plant *</label>
        <select class="input-ctrl" name="plant_id" required>
          ${state.metadata.plants.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')}
        </select>
      </div>
      <div class="form-field"><label>Auditor / team *</label><input class="input-ctrl" name="auditor_name" required value="Internal Audit Team" /></div>
      <div class="form-field"><label>Due date *</label><input class="input-ctrl" type="date" name="due_date" required value="2027-01-15" /></div>
      <div class="form-actions full">
        <button type="button" class="btn" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Launch campaign</button>
      </div>
    </form>
  `);
  document.getElementById('form-camp').addEventListener('submit', async e => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    const res = await api('/api/verifications', { method: 'POST', body: JSON.stringify(payload) });
    closeModal();
    toast(`Launched ${res.campaign.campaign_code} (${res.itemsCount} assets queued)`);
    renderCurrentView();
  });
}

function openDisposeModal(id, tag, nbv) {
  openModal(`Retire / dispose asset (${tag})`, `
    <form id="form-dispose" class="form-grid">
      <div class="form-field full">
        <div style="background:rgba(245,166,35,0.08);border:1px solid rgba(245,166,35,0.28);padding:10px;border-radius:8px;font-size:12.5px;color:var(--amber)">
          Current Net Book Value: <strong class="num">${formatINR(nbv)}</strong>. Gain/Loss will be automatically calculated against sale/scrap proceeds.
        </div>
      </div>
      <div class="form-field"><label>Disposal type</label>
        <select class="input-ctrl" name="disposal_type"><option>Scrap</option><option>Sale</option><option>Write-Off</option></select>
      </div>
      <div class="form-field"><label>Proceeds (INR)</label><input class="input-ctrl num" type="number" name="sale_proceeds" value="0" min="0" /></div>
      <div class="form-field full"><label>Approved by</label><input class="input-ctrl" name="approved_by" value="Finance Controller" required /></div>
      <div class="form-field full"><label>Remarks</label><input class="input-ctrl" name="remarks" placeholder="End-of-life scrap certificate / buyer details" /></div>
      <div class="form-actions full">
        <button type="button" class="btn" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-danger">Confirm disposal</button>
      </div>
    </form>
  `);
  document.getElementById('form-dispose').addEventListener('submit', async e => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    payload.actor_role = state.role;
    const res = await api(`/api/assets/${id}/dispose`, { method: 'POST', body: JSON.stringify(payload) });
    closeModal();
    closeDrawer();
    toast(`Asset ${tag} disposed (Gain/Loss: ${formatINR(res.gain_or_loss)})`);
    renderCurrentView();
  });
}

init();
