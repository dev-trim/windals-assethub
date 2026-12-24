const { buildDepreciationSchedule, executeDepreciationRun, round2 } = require('../services/depreciation');

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function sendCsv(res, filename, csvText) {
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Content-Length': Buffer.byteLength(csvText)
  });
  res.end(csvText);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function logAudit(db, { entityType, entityId, action, actorName = 'System User', actorRole = 'Plant Admin', summary }) {
  db.prepare(`
    INSERT INTO audit_trail (entity_type, entity_id, action, actor_name, actor_role, summary)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(entityType, String(entityId), action, actorName, actorRole, summary);
}

function csvEscape(v) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function handleApi(req, res, db) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  const method = req.method.toUpperCase();

  try {
    // Health
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, service: 'WINDALS ASSETHUB', timestamp: new Date().toISOString() });
    }

    // Metadata
    if (method === 'GET' && pathname === '/api/metadata') {
      const plants = db.prepare('SELECT * FROM plants ORDER BY id').all();
      const departments = db.prepare('SELECT * FROM departments ORDER BY id').all();
      const categories = db.prepare('SELECT * FROM categories ORDER BY id').all();
      return sendJson(res, 200, { plants, departments, categories });
    }

    // Dashboard KPIs & Analytics
    if (method === 'GET' && pathname === '/api/dashboard') {
      const plantId = url.searchParams.get('plantId');
      const whereClause = plantId ? 'WHERE a.plant_id = ?' : '';
      const params = plantId ? [Number(plantId)] : [];

      const summary = db.prepare(`
        SELECT
          COUNT(*) AS total_assets,
          SUM(CASE WHEN a.status != 'Disposed' THEN 1 ELSE 0 END) AS active_portfolio_count,
          SUM(CASE WHEN a.status = 'Active' THEN 1 ELSE 0 END) AS operational_count,
          SUM(CASE WHEN a.status = 'Under Maintenance' THEN 1 ELSE 0 END) AS maintenance_count,
          SUM(CASE WHEN a.status = 'In Transit' THEN 1 ELSE 0 END) AS transit_count,
          SUM(CASE WHEN a.status = 'Disposed' THEN 1 ELSE 0 END) AS disposed_count,
          COALESCE(SUM(CASE WHEN a.status != 'Disposed' THEN a.acquisition_cost ELSE 0 END), 0) AS gross_block,
          COALESCE(SUM(CASE WHEN a.status != 'Disposed' THEN a.accumulated_depreciation ELSE 0 END), 0) AS total_accum_dep,
          COALESCE(SUM(CASE WHEN a.status != 'Disposed' THEN a.net_book_value ELSE 0 END), 0) AS net_book_value
        FROM assets a
        ${whereClause}
      `).get(...params);

      const byPlant = db.prepare(`
        SELECT p.id, p.code, p.name, p.city,
          COUNT(a.id) AS asset_count,
          COALESCE(SUM(CASE WHEN a.status != 'Disposed' THEN a.acquisition_cost ELSE 0 END), 0) AS gross_block,
          COALESCE(SUM(CASE WHEN a.status != 'Disposed' THEN a.net_book_value ELSE 0 END), 0) AS net_book_value
        FROM plants p
        LEFT JOIN assets a ON a.plant_id = p.id
        GROUP BY p.id
        ORDER BY net_book_value DESC
      `).all();

      const byCategory = db.prepare(`
        SELECT c.id, c.code, c.name,
          COUNT(a.id) AS asset_count,
          COALESCE(SUM(CASE WHEN a.status != 'Disposed' THEN a.net_book_value ELSE 0 END), 0) AS net_book_value
        FROM categories c
        LEFT JOIN assets a ON a.category_id = c.id ${plantId ? 'AND a.plant_id = ?' : ''}
        GROUP BY c.id
        ORDER BY net_book_value DESC
      `).all(...params);

      const openMaintenance = db.prepare(`
        SELECT m.*, a.asset_tag, a.name AS asset_name, p.code AS plant_code
        FROM maintenance_logs m
        JOIN assets a ON a.id = m.asset_id
        JOIN plants p ON p.id = a.plant_id
        WHERE m.status != 'Completed'
        ORDER BY CASE m.priority WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 WHEN 'Medium' THEN 3 ELSE 4 END, m.scheduled_date ASC
        LIMIT 6
      `).all();

      const pendingTransfers = db.prepare(`
        SELECT t.*, a.asset_tag, a.name AS asset_name, pf.code AS from_plant_code, pt.code AS to_plant_code
        FROM asset_transfers t
        JOIN assets a ON a.id = t.asset_id
        JOIN plants pf ON pf.id = t.from_plant_id
        JOIN plants pt ON pt.id = t.to_plant_id
        WHERE t.status IN ('Requested', 'Approved', 'In Transit')
        ORDER BY t.id DESC
        LIMIT 5
      `).all();

      const verificationStats = db.prepare(`
        SELECT
          COUNT(*) AS total_items,
          SUM(CASE WHEN verification_status = 'Verified' THEN 1 ELSE 0 END) AS verified_items,
          SUM(CASE WHEN verification_status = 'Pending' THEN 1 ELSE 0 END) AS pending_items,
          SUM(CASE WHEN verification_status IN ('Discrepancy', 'Missing') THEN 1 ELSE 0 END) AS flagged_items
        FROM verification_items
      `).get();

      const recentAudit = db.prepare(`SELECT * FROM audit_trail ORDER BY id DESC LIMIT 8`).all();

      return sendJson(res, 200, {
        summary,
        byPlant,
        byCategory,
        openMaintenance,
        pendingTransfers,
        verificationStats,
        recentAudit
      });
    }

    // List Assets
    if (method === 'GET' && pathname === '/api/assets') {
      const plantId = url.searchParams.get('plantId');
      const categoryId = url.searchParams.get('categoryId');
      const status = url.searchParams.get('status');
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();

      const conds = [];
      const params = [];
      if (plantId) { conds.push('a.plant_id = ?'); params.push(Number(plantId)); }
      if (categoryId) { conds.push('a.category_id = ?'); params.push(Number(categoryId)); }
      if (status) { conds.push('a.status = ?'); params.push(status); }
      if (q) {
        conds.push('(LOWER(a.asset_tag) LIKE ? OR LOWER(a.name) LIKE ? OR LOWER(a.serial_number) LIKE ? OR LOWER(a.custodian_name) LIKE ?)');
        const like = `%${q}%`;
        params.push(like, like, like, like);
      }

      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      const rows = db.prepare(`
        SELECT a.*,
          p.code AS plant_code, p.name AS plant_name, p.city AS plant_city,
          d.code AS department_code, d.name AS department_name,
          c.code AS category_code, c.name AS category_name, c.wdv_rate, c.slm_rate
        FROM assets a
        JOIN plants p ON p.id = a.plant_id
        JOIN departments d ON d.id = a.department_id
        JOIN categories c ON c.id = a.category_id
        ${where}
        ORDER BY a.id DESC
      `).all(...params);

      return sendJson(res, 200, { assets: rows });
    }

    // Asset 360 Detail
    const assetDetailMatch = pathname.match(/^\/api\/assets\/(\d+)$/);
    if (method === 'GET' && assetDetailMatch) {
      const id = Number(assetDetailMatch[1]);
      const asset = db.prepare(`
        SELECT a.*,
          p.code AS plant_code, p.name AS plant_name, p.city AS plant_city,
          d.code AS department_code, d.name AS department_name,
          c.code AS category_code, c.name AS category_name, c.wdv_rate, c.slm_rate
        FROM assets a
        JOIN plants p ON p.id = a.plant_id
        JOIN departments d ON d.id = a.department_id
        JOIN categories c ON c.id = a.category_id
        WHERE a.id = ?
      `).get(id);

      if (!asset) return sendJson(res, 404, { error: 'Asset not found' });

      const depreciationSchedule = buildDepreciationSchedule(asset, asset.wdv_rate);
      const maintenanceLogs = db.prepare('SELECT * FROM maintenance_logs WHERE asset_id = ? ORDER BY id DESC').all(id);
      const transfers = db.prepare(`
        SELECT t.*, pf.name AS from_plant_name, pt.name AS to_plant_name,
          df.name AS from_dept_name, dt.name AS to_dept_name
        FROM asset_transfers t
        JOIN plants pf ON pf.id = t.from_plant_id
        JOIN plants pt ON pt.id = t.to_plant_id
        JOIN departments df ON df.id = t.from_department_id
        JOIN departments dt ON dt.id = t.to_department_id
        WHERE t.asset_id = ?
        ORDER BY t.id DESC
      `).all(id);
      const verificationHistory = db.prepare(`
        SELECT vi.*, vc.campaign_code, vc.title
        FROM verification_items vi
        JOIN verification_campaigns vc ON vc.id = vi.campaign_id
        WHERE vi.asset_id = ?
        ORDER BY vi.id DESC
      `).all(id);
      const disposal = db.prepare('SELECT * FROM disposals WHERE asset_id = ?').get(id) || null;

      return sendJson(res, 200, {
        asset,
        depreciationSchedule,
        maintenanceLogs,
        transfers,
        verificationHistory,
        disposal
      });
    }

    // Create / Acquire Asset
    if (method === 'POST' && pathname === '/api/assets') {
      const b = await readBody(req);
      const required = ['name', 'category_id', 'plant_id', 'department_id', 'custodian_name', 'serial_number', 'manufacturer', 'vendor_name', 'po_number', 'acquisition_date', 'acquisition_cost'];
      for (const field of required) {
        if (b[field] === undefined || b[field] === null || String(b[field]).trim() === '') {
          return sendJson(res, 400, { error: `Missing required field: ${field}` });
        }
      }

      const plant = db.prepare('SELECT * FROM plants WHERE id = ?').get(Number(b.plant_id));
      const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(b.category_id));
      const dept = db.prepare('SELECT * FROM departments WHERE id = ?').get(Number(b.department_id));
      if (!plant || !cat || !dept) {
        return sendJson(res, 400, { error: 'Invalid plant_id, category_id, or department_id' });
      }

      const cost = round2(b.acquisition_cost);
      if (!(cost > 0)) return sendJson(res, 400, { error: 'acquisition_cost must be greater than 0' });

      const seqRow = db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS next_id FROM assets').get();
      const plantPrefix = plant.code.split('-')[0];
      const assetTag = b.asset_tag && String(b.asset_tag).trim()
        ? String(b.asset_tag).trim().toUpperCase()
        : `WPPL-${plantPrefix}-${cat.code}-${String(seqRow.next_id).padStart(3, '0')}`;

      const salvage = b.salvage_value !== undefined && b.salvage_value !== ''
        ? round2(b.salvage_value)
        : round2(cost * (cat.salvage_percent / 100));
      const usefulLife = Number(b.useful_life_years) || cat.default_useful_life_years;
      const depMethod = b.depreciation_method === 'WDV' ? 'WDV' : 'SLM';

      const resInsert = db.prepare(`
        INSERT INTO assets (
          asset_tag, name, description, category_id, plant_id, department_id,
          custodian_name, serial_number, manufacturer, vendor_name, po_number, invoice_number,
          acquisition_date, warranty_expiry, acquisition_cost, salvage_value, useful_life_years,
          depreciation_method, accumulated_depreciation, net_book_value, status, condition_rating
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'Active', ?)
      `).run(
        assetTag,
        String(b.name).trim(),
        b.description ? String(b.description).trim() : '',
        cat.id,
        plant.id,
        dept.id,
        String(b.custodian_name).trim(),
        String(b.serial_number).trim(),
        String(b.manufacturer).trim(),
        String(b.vendor_name).trim(),
        String(b.po_number).trim(),
        b.invoice_number ? String(b.invoice_number).trim() : null,
        b.acquisition_date,
        b.warranty_expiry || null,
        cost,
        salvage,
        usefulLife,
        depMethod,
        cost,
        b.condition_rating || 'Excellent'
      );

      const newId = Number(resInsert.lastInsertRowid);
      logAudit(db, {
        entityType: 'Asset',
        entityId: assetTag,
        action: 'ACQUIRED',
        actorName: b.actor_name || 'Plant Procurement',
        actorRole: b.actor_role || 'Plant Admin',
        summary: `Capitalized ${assetTag} (${b.name}) at ${plant.name} for ₹${cost.toLocaleString('en-IN')}`
      });

      const created = db.prepare('SELECT * FROM assets WHERE id = ?').get(newId);
      return sendJson(res, 201, { asset: created });
    }

    // Dispose / Retire Asset
    const disposeMatch = pathname.match(/^\/api\/assets\/(\d+)\/dispose$/);
    if (method === 'POST' && disposeMatch) {
      const id = Number(disposeMatch[1]);
      const b = await readBody(req);
      const asset = db.prepare('SELECT * FROM assets WHERE id = ?').get(id);
      if (!asset) return sendJson(res, 404, { error: 'Asset not found' });
      if (asset.status === 'Disposed') return sendJson(res, 409, { error: 'Asset is already disposed' });

      const disposalType = ['Scrap', 'Sale', 'Write-Off'].includes(b.disposal_type) ? b.disposal_type : 'Scrap';
      const proceeds = round2(b.sale_proceeds || 0);
      const nbv = round2(asset.net_book_value);
      const gainOrLoss = round2(proceeds - nbv);
      const disposalDate = b.disposal_date || new Date().toISOString().slice(0, 10);

      db.exec('BEGIN');
      try {
        db.prepare(`
          INSERT INTO disposals (asset_id, disposal_type, disposal_date, sale_proceeds, nbv_at_disposal, gain_or_loss, approved_by, remarks)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(id, disposalType, disposalDate, proceeds, nbv, gainOrLoss, b.approved_by || 'Finance Controller', b.remarks || '');

        db.prepare(`UPDATE assets SET status = 'Disposed', condition_rating = 'Scrap' WHERE id = ?`).run(id);

        logAudit(db, {
          entityType: 'Asset',
          entityId: asset.asset_tag,
          action: 'DISPOSED',
          actorName: b.actor_name || 'Finance Controller',
          actorRole: b.actor_role || 'Finance & Accounts',
          summary: `Disposed ${asset.asset_tag} via ${disposalType} (Proceeds: ₹${proceeds.toLocaleString('en-IN')}, Gain/Loss: ₹${gainOrLoss.toLocaleString('en-IN')})`
        });
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      return sendJson(res, 200, { ok: true, gain_or_loss: gainOrLoss });
    }

    // Depreciation Runs
    if (method === 'GET' && pathname === '/api/depreciation') {
      const runs = db.prepare('SELECT * FROM depreciation_runs ORDER BY id DESC').all();
      const recentEntries = db.prepare(`
        SELECT de.*, a.asset_tag, a.name AS asset_name, dr.fiscal_year, dr.period_label
        FROM depreciation_entries de
        JOIN assets a ON a.id = de.asset_id
        JOIN depreciation_runs dr ON dr.id = de.run_id
        ORDER BY de.id DESC
        LIMIT 30
      `).all();
      return sendJson(res, 200, { runs, recentEntries });
    }

    if (method === 'POST' && pathname === '/api/depreciation/run') {
      const b = await readBody(req);
      const fiscalYear = b.fiscal_year || 'FY 2026-27';
      const periodLabel = b.period_label || 'Q3 Depreciation Batch';
      const fractionOfYear = Number(b.fraction_of_year) || 0.25;
      const result = executeDepreciationRun(db, {
        fiscalYear,
        periodLabel,
        fractionOfYear,
        executedBy: b.executed_by || 'CA Priya Menon',
        actorRole: b.actor_role || 'Finance & Accounts',
        notes: b.notes || 'Automated Companies Act Schedule II batch run'
      });
      return sendJson(res, 201, result);
    }

    // Maintenance Logs
    if (method === 'GET' && pathname === '/api/maintenance') {
      const logs = db.prepare(`
        SELECT m.*, a.asset_tag, a.name AS asset_name, p.code AS plant_code, p.name AS plant_name
        FROM maintenance_logs m
        JOIN assets a ON a.id = m.asset_id
        JOIN plants p ON p.id = a.plant_id
        ORDER BY CASE m.status WHEN 'In Progress' THEN 1 WHEN 'Scheduled' THEN 2 ELSE 3 END, m.scheduled_date ASC
      `).all();
      return sendJson(res, 200, { logs });
    }

    if (method === 'POST' && pathname === '/api/maintenance') {
      const b = await readBody(req);
      if (!b.asset_id || !b.maintenance_type || !b.scheduled_date || !b.technician_or_vendor) {
        return sendJson(res, 400, { error: 'asset_id, maintenance_type, scheduled_date, and technician_or_vendor are required' });
      }
      const asset = db.prepare('SELECT * FROM assets WHERE id = ?').get(Number(b.asset_id));
      if (!asset) return sendJson(res, 404, { error: 'Asset not found' });

      const seq = db.prepare('SELECT COALESCE(MAX(id), 0) + 101 AS n FROM maintenance_logs').get().n;
      const wo = `WO-2026-${seq}`;
      const status = b.maintenance_type === 'Breakdown' ? 'In Progress' : (b.status || 'Scheduled');

      db.exec('BEGIN');
      try {
        const ins = db.prepare(`
          INSERT INTO maintenance_logs (work_order_no, asset_id, maintenance_type, priority, scheduled_date, technician_or_vendor, cost, downtime_hours, status, remarks)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          wo,
          asset.id,
          b.maintenance_type,
          b.priority || 'Medium',
          b.scheduled_date,
          String(b.technician_or_vendor).trim(),
          round2(b.cost || 0),
          Number(b.downtime_hours || 0),
          status,
          b.remarks || ''
        );

        if (status === 'In Progress' && asset.status === 'Active') {
          db.prepare(`UPDATE assets SET status = 'Under Maintenance' WHERE id = ?`).run(asset.id);
        }

        logAudit(db, {
          entityType: 'Maintenance',
          entityId: wo,
          action: 'WORK_ORDER_CREATED',
          actorName: b.actor_name || 'Maintenance Lead',
          actorRole: b.actor_role || 'Maintenance Engineer',
          summary: `Created ${b.maintenance_type} work order ${wo} for ${asset.asset_tag}`
        });
        db.exec('COMMIT');
        const created = db.prepare('SELECT * FROM maintenance_logs WHERE id = ?').get(Number(ins.lastInsertRowid));
        return sendJson(res, 201, { log: created });
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }

    const maintMatch = pathname.match(/^\/api\/maintenance\/(\d+)$/);
    if (method === 'PATCH' && maintMatch) {
      const id = Number(maintMatch[1]);
      const b = await readBody(req);
      const existing = db.prepare('SELECT * FROM maintenance_logs WHERE id = ?').get(id);
      if (!existing) return sendJson(res, 404, { error: 'Work order not found' });

      const newStatus = b.status || existing.status;
      const completedDate = newStatus === 'Completed' ? (b.completed_date || new Date().toISOString().slice(0, 10)) : existing.completed_date;
      const cost = b.cost !== undefined ? round2(b.cost) : existing.cost;
      const downtime = b.downtime_hours !== undefined ? Number(b.downtime_hours) : existing.downtime_hours;
      const remarks = b.remarks !== undefined ? b.remarks : existing.remarks;

      db.exec('BEGIN');
      try {
        db.prepare(`
          UPDATE maintenance_logs
          SET status = ?, completed_date = ?, cost = ?, downtime_hours = ?, remarks = ?
          WHERE id = ?
        `).run(newStatus, completedDate, cost, downtime, remarks, id);

        if (newStatus === 'In Progress') {
          db.prepare(`UPDATE assets SET status = 'Under Maintenance' WHERE id = ? AND status = 'Active'`).run(existing.asset_id);
        } else if (newStatus === 'Completed') {
          const otherOpen = db.prepare(`SELECT COUNT(*) AS cnt FROM maintenance_logs WHERE asset_id = ? AND status = 'In Progress'`).get(existing.asset_id).cnt;
          if (otherOpen === 0) {
            db.prepare(`UPDATE assets SET status = 'Active' WHERE id = ? AND status = 'Under Maintenance'`).run(existing.asset_id);
          }
        }

        logAudit(db, {
          entityType: 'Maintenance',
          entityId: existing.work_order_no,
          action: `STATUS_${newStatus.toUpperCase().replace(/\s+/g, '_')}`,
          actorName: b.actor_name || 'Maintenance Lead',
          actorRole: b.actor_role || 'Maintenance Engineer',
          summary: `Updated ${existing.work_order_no} to ${newStatus} (Cost: ₹${cost.toLocaleString('en-IN')})`
        });
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      const updated = db.prepare('SELECT * FROM maintenance_logs WHERE id = ?').get(id);
      return sendJson(res, 200, { log: updated });
    }

    // Asset Transfers
    if (method === 'GET' && pathname === '/api/transfers') {
      const transfers = db.prepare(`
        SELECT t.*, a.asset_tag, a.name AS asset_name,
          pf.code AS from_plant_code, pf.name AS from_plant_name,
          pt.code AS to_plant_code, pt.name AS to_plant_name,
          df.name AS from_dept_name, dt.name AS to_dept_name
        FROM asset_transfers t
        JOIN assets a ON a.id = t.asset_id
        JOIN plants pf ON pf.id = t.from_plant_id
        JOIN plants pt ON pt.id = t.to_plant_id
        JOIN departments df ON df.id = t.from_department_id
        JOIN departments dt ON dt.id = t.to_department_id
        ORDER BY t.id DESC
      `).all();
      return sendJson(res, 200, { transfers });
    }

    if (method === 'POST' && pathname === '/api/transfers') {
      const b = await readBody(req);
      if (!b.asset_id || !b.to_plant_id || !b.to_department_id || !b.to_custodian || !b.reason) {
        return sendJson(res, 400, { error: 'asset_id, to_plant_id, to_department_id, to_custodian, and reason are required' });
      }
      const asset = db.prepare('SELECT * FROM assets WHERE id = ?').get(Number(b.asset_id));
      if (!asset) return sendJson(res, 404, { error: 'Asset not found' });
      if (asset.status === 'Disposed') return sendJson(res, 409, { error: 'Cannot transfer a disposed asset' });

      const seq = db.prepare('SELECT COALESCE(MAX(id), 0) + 42 AS n FROM asset_transfers').get().n;
      const trfNo = `TRF-2026-${String(seq).padStart(3, '0')}`;
      const reqDate = new Date().toISOString().slice(0, 10);

      const ins = db.prepare(`
        INSERT INTO asset_transfers (
          transfer_no, asset_id, from_plant_id, to_plant_id, from_department_id, to_department_id,
          from_custodian, to_custodian, reason, requested_by, requested_date, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Requested')
      `).run(
        trfNo, asset.id, asset.plant_id, Number(b.to_plant_id), asset.department_id, Number(b.to_department_id),
        asset.custodian_name, String(b.to_custodian).trim(), String(b.reason).trim(),
        b.requested_by || 'Plant Operations', reqDate
      );

      logAudit(db, {
        entityType: 'Transfer',
        entityId: trfNo,
        action: 'REQUESTED',
        actorName: b.requested_by || 'Plant Operations',
        actorRole: b.actor_role || 'Plant Admin',
        summary: `Requested transfer ${trfNo} for ${asset.asset_tag} to custodian ${b.to_custodian}`
      });

      const created = db.prepare('SELECT * FROM asset_transfers WHERE id = ?').get(Number(ins.lastInsertRowid));
      return sendJson(res, 201, { transfer: created });
    }

    const trfMatch = pathname.match(/^\/api\/transfers\/(\d+)$/);
    if (method === 'PATCH' && trfMatch) {
      const id = Number(trfMatch[1]);
      const b = await readBody(req);
      const trf = db.prepare('SELECT * FROM asset_transfers WHERE id = ?').get(id);
      if (!trf) return sendJson(res, 404, { error: 'Transfer not found' });

      const valid = ['Requested', 'Approved', 'In Transit', 'Received', 'Rejected'];
      if (!valid.includes(b.status)) return sendJson(res, 400, { error: 'Invalid transfer status' });

      db.exec('BEGIN');
      try {
        const approvedBy = b.status === 'Approved' ? (b.actor_name || 'Plant Head') : trf.approved_by;
        const receivedDate = b.status === 'Received' ? new Date().toISOString().slice(0, 10) : trf.received_date;

        db.prepare(`
          UPDATE asset_transfers
          SET status = ?, approved_by = ?, received_date = ?
          WHERE id = ?
        `).run(b.status, approvedBy, receivedDate, id);

        if (b.status === 'In Transit') {
          db.prepare(`UPDATE assets SET status = 'In Transit' WHERE id = ?`).run(trf.asset_id);
        } else if (b.status === 'Received') {
          db.prepare(`
            UPDATE assets
            SET plant_id = ?, department_id = ?, custodian_name = ?, status = 'Active'
            WHERE id = ?
          `).run(trf.to_plant_id, trf.to_department_id, trf.to_custodian, trf.asset_id);
        } else if (b.status === 'Rejected') {
          db.prepare(`UPDATE assets SET status = 'Active' WHERE id = ? AND status = 'In Transit'`).run(trf.asset_id);
        }

        logAudit(db, {
          entityType: 'Transfer',
          entityId: trf.transfer_no,
          action: b.status.toUpperCase().replace(/\s+/g, '_'),
          actorName: b.actor_name || 'Plant Head',
          actorRole: b.actor_role || 'Plant Admin',
          summary: `Transfer ${trf.transfer_no} transitioned to ${b.status}`
        });
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      const updated = db.prepare('SELECT * FROM asset_transfers WHERE id = ?').get(id);
      return sendJson(res, 200, { transfer: updated });
    }

    // Physical Verification Campaigns
    if (method === 'GET' && pathname === '/api/verifications') {
      const campaigns = db.prepare(`
        SELECT vc.*, p.code AS plant_code, p.name AS plant_name,
          (SELECT COUNT(*) FROM verification_items vi WHERE vi.campaign_id = vc.id) AS total_items,
          (SELECT COUNT(*) FROM verification_items vi WHERE vi.campaign_id = vc.id AND vi.verification_status = 'Verified') AS verified_items,
          (SELECT COUNT(*) FROM verification_items vi WHERE vi.campaign_id = vc.id AND vi.verification_status = 'Pending') AS pending_items,
          (SELECT COUNT(*) FROM verification_items vi WHERE vi.campaign_id = vc.id AND vi.verification_status IN ('Discrepancy', 'Missing')) AS flagged_items
        FROM verification_campaigns vc
        JOIN plants p ON p.id = vc.plant_id
        ORDER BY vc.id DESC
      `).all();

      const items = db.prepare(`
        SELECT vi.*, a.asset_tag, a.name AS asset_name, a.serial_number, a.custodian_name, c.name AS category_name
        FROM verification_items vi
        JOIN assets a ON a.id = vi.asset_id
        JOIN categories c ON c.id = a.category_id
        ORDER BY vi.campaign_id DESC, vi.id ASC
      `).all();

      return sendJson(res, 200, { campaigns, items });
    }

    if (method === 'POST' && pathname === '/api/verifications') {
      const b = await readBody(req);
      if (!b.plant_id || !b.title || !b.auditor_name || !b.due_date) {
        return sendJson(res, 400, { error: 'plant_id, title, auditor_name, and due_date are required' });
      }
      const plant = db.prepare('SELECT * FROM plants WHERE id = ?').get(Number(b.plant_id));
      if (!plant) return sendJson(res, 404, { error: 'Plant not found' });

      const plantAssets = db.prepare(`SELECT id FROM assets WHERE plant_id = ? AND status != 'Disposed'`).all(plant.id);
      const seq = db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM verification_campaigns').get().n;
      const code = `PV-${plant.code.split('-')[0]}-${String(seq).padStart(2, '0')}`;
      const startDate = b.start_date || new Date().toISOString().slice(0, 10);

      db.exec('BEGIN');
      try {
        const resCamp = db.prepare(`
          INSERT INTO verification_campaigns (campaign_code, title, plant_id, auditor_name, start_date, due_date, status)
          VALUES (?, ?, ?, ?, ?, ?, 'In Progress')
        `).run(code, String(b.title).trim(), plant.id, String(b.auditor_name).trim(), startDate, b.due_date);

        const campId = Number(resCamp.lastInsertRowid);
        const insItem = db.prepare(`INSERT INTO verification_items (campaign_id, asset_id) VALUES (?, ?)`);
        for (const a of plantAssets) insItem.run(campId, a.id);

        logAudit(db, {
          entityType: 'Verification',
          entityId: code,
          action: 'CAMPAIGN_CREATED',
          actorName: b.auditor_name,
          actorRole: 'Auditor',
          summary: `Created verification campaign ${code} for ${plant.name} (${plantAssets.length} assets)`
        });
        db.exec('COMMIT');
        const campaign = db.prepare('SELECT * FROM verification_campaigns WHERE id = ?').get(campId);
        return sendJson(res, 201, { campaign, itemsCount: plantAssets.length });
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }

    const verifItemMatch = pathname.match(/^\/api\/verifications\/items\/(\d+)$/);
    if (method === 'PATCH' && verifItemMatch) {
      const itemId = Number(verifItemMatch[1]);
      const b = await readBody(req);
      const item = db.prepare(`
        SELECT vi.*, a.asset_tag
        FROM verification_items vi
        JOIN assets a ON a.id = vi.asset_id
        WHERE vi.id = ?
      `).get(itemId);
      if (!item) return sendJson(res, 404, { error: 'Verification item not found' });

      const vStatus = ['Pending', 'Verified', 'Discrepancy', 'Missing'].includes(b.verification_status)
        ? b.verification_status
        : 'Verified';
      const nowDate = new Date().toISOString().slice(0, 10);

      db.exec('BEGIN');
      try {
        db.prepare(`
          UPDATE verification_items
          SET verification_status = ?, physical_condition = ?, verified_by = ?, verified_at = ?, remarks = ?
          WHERE id = ?
        `).run(
          vStatus,
          b.physical_condition || 'Good',
          b.verified_by || 'Internal Audit Team',
          nowDate,
          b.remarks || '',
          itemId
        );

        if (vStatus === 'Verified') {
          db.prepare(`UPDATE assets SET last_verified_at = ?, condition_rating = COALESCE(?, condition_rating) WHERE id = ?`)
            .run(nowDate, b.physical_condition || null, item.asset_id);
        }

        const pendingLeft = db.prepare(`SELECT COUNT(*) AS cnt FROM verification_items WHERE campaign_id = ? AND verification_status = 'Pending'`).get(item.campaign_id).cnt;
        if (pendingLeft === 0) {
          db.prepare(`UPDATE verification_campaigns SET status = 'Completed' WHERE id = ?`).run(item.campaign_id);
        }

        logAudit(db, {
          entityType: 'Verification',
          entityId: item.asset_tag,
          action: `VERIFIED_${vStatus.toUpperCase()}`,
          actorName: b.verified_by || 'Internal Audit Team',
          actorRole: 'Auditor',
          summary: `Marked ${item.asset_tag} as ${vStatus} during physical verification`
        });
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      const updated = db.prepare('SELECT * FROM verification_items WHERE id = ?').get(itemId);
      return sendJson(res, 200, { item: updated });
    }

    // Audit Trail
    if (method === 'GET' && pathname === '/api/audit-trail') {
      const logs = db.prepare('SELECT * FROM audit_trail ORDER BY id DESC LIMIT 100').all();
      return sendJson(res, 200, { logs });
    }

    // CSV Export
    if (method === 'GET' && pathname === '/api/reports/export') {
      const rows = db.prepare(`
        SELECT a.asset_tag, a.name, c.name AS category, p.name AS plant, d.name AS department,
          a.custodian_name, a.serial_number, a.manufacturer, a.po_number, a.acquisition_date,
          a.acquisition_cost, a.salvage_value, a.useful_life_years, a.depreciation_method,
          a.accumulated_depreciation, a.net_book_value, a.status, a.condition_rating, a.last_verified_at
        FROM assets a
        JOIN plants p ON p.id = a.plant_id
        JOIN departments d ON d.id = a.department_id
        JOIN categories c ON c.id = a.category_id
        ORDER BY a.asset_tag
      `).all();

      const headers = [
        'Asset Tag', 'Asset Name', 'Category', 'Plant', 'Department', 'Custodian',
        'Serial Number', 'Manufacturer', 'PO Number', 'Acquisition Date',
        'Acquisition Cost (INR)', 'Salvage Value (INR)', 'Useful Life (Yrs)', 'Dep Method',
        'Accumulated Dep (INR)', 'Net Book Value (INR)', 'Status', 'Condition', 'Last Verified'
      ];
      const lines = [headers.join(',')];
      for (const r of rows) {
        lines.push([
          r.asset_tag, r.name, r.category, r.plant, r.department, r.custodian_name,
          r.serial_number, r.manufacturer, r.po_number, r.acquisition_date,
          r.acquisition_cost, r.salvage_value, r.useful_life_years, r.depreciation_method,
          r.accumulated_depreciation, r.net_book_value, r.status, r.condition_rating, r.last_verified_at || ''
        ].map(csvEscape).join(','));
      }
      return sendCsv(res, 'windals_fixed_asset_register.csv', lines.join('\n'));
    }

    return sendJson(res, 404, { error: 'API endpoint not found' });
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
}

module.exports = { handleApi };
