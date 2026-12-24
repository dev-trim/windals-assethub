const path = require('node:path');
const fs = require('node:fs');

function getNodeSqlite() {
  try {
    return require('node:sqlite').DatabaseSync;
  } catch {
    return null;
  }
}

function wrapSqlJs(sqlDb) {
  function cleanParams(params) {
    return params.map(p => (p === undefined ? null : p));
  }

  return {
    exec(sql) {
      sqlDb.run(sql);
    },
    prepare(sql) {
      return {
        get(...params) {
          const stmt = sqlDb.prepare(sql);
          try {
            if (params.length) stmt.bind(cleanParams(params));
            if (stmt.step()) {
              return stmt.getAsObject();
            }
            return undefined;
          } finally {
            stmt.free();
          }
        },
        all(...params) {
          const stmt = sqlDb.prepare(sql);
          const rows = [];
          try {
            if (params.length) stmt.bind(cleanParams(params));
            while (stmt.step()) {
              rows.push(stmt.getAsObject());
            }
            return rows;
          } finally {
            stmt.free();
          }
        },
        run(...params) {
          const stmt = sqlDb.prepare(sql);
          try {
            if (params.length) stmt.bind(cleanParams(params));
            stmt.step();
          } finally {
            stmt.free();
          }
          const changes = sqlDb.getRowsModified();
          const rowStmt = sqlDb.prepare('SELECT last_insert_rowid() AS id');
          let lastInsertRowid = 0;
          try {
            if (rowStmt.step()) lastInsertRowid = rowStmt.getAsObject().id;
          } finally {
            rowStmt.free();
          }
          return { lastInsertRowid, changes };
        }
      };
    }
  };
}

function openDatabase(dbPath) {
  const DatabaseSync = getNodeSqlite();
  if (!DatabaseSync) {
    throw new Error('node:sqlite unavailable; use openDatabaseAsync()');
  }
  const defaultPath = process.env.VERCEL
    ? path.join('/tmp', 'windals_assethub.db')
    : path.join(__dirname, '..', 'data', 'windals_assethub.db');
  const resolved = dbPath || defaultPath;
  const dir = path.dirname(resolved);
  if (resolved !== ':memory:' && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new DatabaseSync(resolved);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  initSchema(db);
  return db;
}

async function openDatabaseAsync(dbPath) {
  const DatabaseSync = getNodeSqlite();
  if (DatabaseSync) {
    return openDatabase(dbPath);
  }
  const initSqlJs = require('sql.js');
  const wasmDir = path.dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
  const SQL = await initSqlJs({
    locateFile: file => path.join(wasmDir, file)
  });
  const sqlDb = new SQL.Database();
  const db = wrapSqlJs(sqlDb);
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  return db;
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS plants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      plant_head TEXT NOT NULL,
      gstin TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      default_useful_life_years INTEGER NOT NULL,
      slm_rate REAL NOT NULL,
      wdv_rate REAL NOT NULL,
      salvage_percent REAL NOT NULL DEFAULT 5.0
    );

    CREATE TABLE IF NOT EXISTS assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_tag TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      plant_id INTEGER NOT NULL REFERENCES plants(id),
      department_id INTEGER NOT NULL REFERENCES departments(id),
      custodian_name TEXT NOT NULL,
      serial_number TEXT NOT NULL,
      manufacturer TEXT NOT NULL,
      vendor_name TEXT NOT NULL,
      po_number TEXT NOT NULL,
      invoice_number TEXT,
      acquisition_date TEXT NOT NULL,
      warranty_expiry TEXT,
      acquisition_cost REAL NOT NULL,
      salvage_value REAL NOT NULL,
      useful_life_years INTEGER NOT NULL,
      depreciation_method TEXT NOT NULL CHECK (depreciation_method IN ('SLM', 'WDV')),
      accumulated_depreciation REAL NOT NULL DEFAULT 0,
      net_book_value REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Under Maintenance', 'In Transit', 'Disposed')),
      condition_rating TEXT NOT NULL DEFAULT 'Good' CHECK (condition_rating IN ('Excellent', 'Good', 'Fair', 'Needs Attention', 'Scrap')),
      last_verified_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS depreciation_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fiscal_year TEXT NOT NULL,
      period_label TEXT NOT NULL,
      run_date TEXT NOT NULL,
      assets_processed INTEGER NOT NULL,
      total_depreciation REAL NOT NULL,
      executed_by TEXT NOT NULL,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS depreciation_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL REFERENCES depreciation_runs(id) ON DELETE CASCADE,
      asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      method TEXT NOT NULL,
      opening_nbv REAL NOT NULL,
      depreciation_amount REAL NOT NULL,
      closing_nbv REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS maintenance_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      work_order_no TEXT NOT NULL UNIQUE,
      asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      maintenance_type TEXT NOT NULL CHECK (maintenance_type IN ('Preventive', 'Breakdown', 'Calibration')),
      priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Critical')),
      scheduled_date TEXT NOT NULL,
      completed_date TEXT,
      technician_or_vendor TEXT NOT NULL,
      cost REAL NOT NULL DEFAULT 0,
      downtime_hours REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Scheduled' CHECK (status IN ('Scheduled', 'In Progress', 'Completed')),
      remarks TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS asset_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transfer_no TEXT NOT NULL UNIQUE,
      asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      from_plant_id INTEGER NOT NULL REFERENCES plants(id),
      to_plant_id INTEGER NOT NULL REFERENCES plants(id),
      from_department_id INTEGER NOT NULL REFERENCES departments(id),
      to_department_id INTEGER NOT NULL REFERENCES departments(id),
      from_custodian TEXT NOT NULL,
      to_custodian TEXT NOT NULL,
      reason TEXT NOT NULL,
      requested_by TEXT NOT NULL,
      requested_date TEXT NOT NULL,
      approved_by TEXT,
      status TEXT NOT NULL DEFAULT 'Requested' CHECK (status IN ('Requested', 'Approved', 'In Transit', 'Received', 'Rejected')),
      received_date TEXT
    );

    CREATE TABLE IF NOT EXISTS verification_campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      plant_id INTEGER NOT NULL REFERENCES plants(id),
      auditor_name TEXT NOT NULL,
      start_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'In Progress' CHECK (status IN ('In Progress', 'Completed'))
    );

    CREATE TABLE IF NOT EXISTS verification_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id INTEGER NOT NULL REFERENCES verification_campaigns(id) ON DELETE CASCADE,
      asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      verification_status TEXT NOT NULL DEFAULT 'Pending' CHECK (verification_status IN ('Pending', 'Verified', 'Discrepancy', 'Missing')),
      physical_condition TEXT,
      verified_by TEXT,
      verified_at TEXT,
      remarks TEXT
    );

    CREATE TABLE IF NOT EXISTS disposals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL UNIQUE REFERENCES assets(id) ON DELETE CASCADE,
      disposal_type TEXT NOT NULL CHECK (disposal_type IN ('Scrap', 'Sale', 'Write-Off')),
      disposal_date TEXT NOT NULL,
      sale_proceeds REAL NOT NULL DEFAULT 0,
      nbv_at_disposal REAL NOT NULL,
      gain_or_loss REAL NOT NULL,
      approved_by TEXT NOT NULL,
      remarks TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_trail (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_assets_plant ON assets(plant_id);
    CREATE INDEX IF NOT EXISTS idx_assets_category ON assets(category_id);
    CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status);
    CREATE INDEX IF NOT EXISTS idx_maint_asset ON maintenance_logs(asset_id);
    CREATE INDEX IF NOT EXISTS idx_transfers_asset ON asset_transfers(asset_id);
    CREATE INDEX IF NOT EXISTS idx_verif_campaign ON verification_items(campaign_id);
  `);
}

module.exports = { openDatabase, openDatabaseAsync, initSchema, wrapSqlJs };
