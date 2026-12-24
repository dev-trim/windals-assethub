function seedDatabase(db) {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM plants').get();
  if (existing.cnt > 0) return;

  db.exec('BEGIN');
  try {
    // 1. Plants across India
    const insertPlant = db.prepare(`
      INSERT INTO plants (code, name, city, state, plant_head, gstin)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const plants = [
      ['PUN-CHK', 'Pune Chakan Plant (HQ)', 'Pune', 'Maharashtra', 'Rajesh Deshmukh', '27AAACW4821M1Z5'],
      ['AUR-WLJ', 'Aurangabad Waluj Plant', 'Chh. Sambhajinagar', 'Maharashtra', 'Suresh Kulkarni', '27AAACW4821M2Z4'],
      ['CHN-SPR', 'Chennai Sriperumbudur Plant', 'Chennai', 'Tamil Nadu', 'Karthik Subramanian', '33AAACW4821M1Z2'],
      ['BLR-PNY', 'Bengaluru Peenya Tooling R&D', 'Bengaluru', 'Karnataka', 'Ananya Rao', '29AAACW4821M1Z8']
    ];
    for (const p of plants) insertPlant.run(...p);

    // 2. Departments
    const insertDept = db.prepare(`INSERT INTO departments (code, name) VALUES (?, ?)`);
    const depts = [
      ['PROD', 'Production & Machining'],
      ['FORG', 'Forging & Heat Treatment'],
      ['QUAL', 'Quality Assurance & Metrology'],
      ['LOGI', 'Stores & Material Handling'],
      ['UTIL', 'Plant Utilities & Facilities'],
      ['ITEC', 'Enterprise IT & Automation']
    ];
    for (const d of depts) insertDept.run(...d);

    // 3. Asset Categories (Companies Act 2013 Schedule II rates)
    const insertCat = db.prepare(`
      INSERT INTO categories (code, name, default_useful_life_years, slm_rate, wdv_rate, salvage_percent)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const cats = [
      ['CNC', 'CNC & VMC Machining Centers', 15, 6.33, 18.10, 5.0],
      ['PRG', 'Presses, Forging & Furnaces', 15, 6.33, 18.10, 5.0],
      ['QCM', 'Quality, CMM & Metrology', 10, 9.50, 25.89, 5.0],
      ['MHE', 'Material Handling & Forklifts', 8, 11.88, 31.23, 5.0],
      ['UTL', 'Utilities, DG Sets & Compressors', 15, 6.33, 18.10, 5.0],
      ['ITE', 'IT Infrastructure & Servers', 6, 15.83, 39.30, 5.0]
    ];
    for (const c of cats) insertCat.run(...c);

    // Lookup IDs
    const plantMap = Object.fromEntries(db.prepare('SELECT code, id FROM plants').all().map(r => [r.code, r.id]));
    const deptMap = Object.fromEntries(db.prepare('SELECT code, id FROM departments').all().map(r => [r.code, r.id]));
    const catMap = Object.fromEntries(db.prepare('SELECT code, id FROM categories').all().map(r => [r.code, r.id]));

    // 4. Assets
    const insertAsset = db.prepare(`
      INSERT INTO assets (
        asset_tag, name, description, category_id, plant_id, department_id,
        custodian_name, serial_number, manufacturer, vendor_name, po_number, invoice_number,
        acquisition_date, warranty_expiry, acquisition_cost, salvage_value, useful_life_years,
        depreciation_method, accumulated_depreciation, net_book_value, status, condition_rating, last_verified_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const assets = [
      ['WPPL-PUN-CNC-001', '5-Axis CNC Machining Center (DMU 50)', 'High-precision 5-axis milling for EV differential housings', 'CNC', 'PUN-CHK', 'PROD', 'Vikram Joshi', 'DMG-2023-88412', 'DMG MORI', 'DMG MORI India Pvt Ltd', 'PO-PUN-23041', 'INV-DMG-9921', '2023-04-15', '2026-04-14', 18500000, 925000, 15, 'SLM', 3513150, 14986850, 'Active', 'Excellent', '2026-09-18'],
      ['WPPL-PUN-CNC-002', 'BFW BMV 60+ Vertical Machining Center', '3-axis VMC for precision bracket machining', 'CNC', 'PUN-CHK', 'PROD', 'Vikram Joshi', 'BFW-2022-44109', 'Bharat Fritz Werner', 'BFW Automation Ltd', 'PO-PUN-22118', 'INV-BFW-3102', '2022-07-10', '2025-07-09', 6400000, 320000, 15, 'WDV', 3250000, 3150000, 'Active', 'Good', '2026-09-18'],
      ['WPPL-PUN-QCM-003', 'Carl Zeiss Contura CMM 10/12/6', 'Bridge-type Coordinate Measuring Machine with VAST XT probe', 'QCM', 'PUN-CHK', 'QUAL', 'Meera Nair', 'CZ-CMM-77210', 'Carl Zeiss', 'Carl Zeiss India Pvt Ltd', 'PO-PUN-23089', 'INV-CZ-4401', '2023-09-01', '2026-08-31', 7800000, 390000, 10, 'SLM', 1852500, 5947500, 'Active', 'Excellent', '2026-09-19'],
      ['WPPL-PUN-UTL-004', 'Kirloskar 500 kVA Silent DG Set', 'Primary backup diesel generator for Chakan bay 1 & 2', 'UTL', 'PUN-CHK', 'UTIL', 'Ramesh Shinde', 'KOEL-500-99104', 'Kirloskar Oil Engines', 'Kirloskar Powergen Pune', 'PO-PUN-21055', 'INV-KOEL-1208', '2021-05-20', '2024-05-19', 4200000, 210000, 15, 'WDV', 2480000, 1720000, 'Active', 'Good', '2026-09-18'],
      ['WPPL-PUN-ITE-005', 'Dell PowerEdge R750 ERP Server Cluster', 'On-prem SAP/MES application and telemetry server', 'ITE', 'PUN-CHK', 'ITEC', 'Siddharth Kulkarni', 'DELL-R750-33910', 'Dell Technologies', 'Dell India Pvt Ltd', 'PO-PUN-24012', 'INV-DELL-7811', '2024-02-12', '2027-02-11', 2450000, 122500, 6, 'WDV', 1180000, 1270000, 'Active', 'Excellent', '2026-09-20'],

      ['WPPL-AUR-PRG-006', '1600T Mechanical Forging Press', 'Heavy-duty hot forging press for axle shafts', 'PRG', 'AUR-WLJ', 'FORG', 'PrashantPatil', 'ISG-1600-55012', 'ISGEC Heavy Engg', 'ISGEC Press Division', 'PO-AUR-22019', 'INV-ISG-2204', '2022-03-18', '2025-03-17', 22500000, 1125000, 15, 'SLM', 5700000, 16800000, 'Active', 'Good', '2026-08-12'],
      ['WPPL-AUR-PRG-007', 'Continuous Gas Carburizing Furnace', 'Sealed quench & gas carburizing heat treatment line', 'PRG', 'AUR-WLJ', 'FORG', 'Prashant Patil', 'HTF-880-21044', 'Fluidtherm', 'Fluidtherm Technology Pvt Ltd', 'PO-AUR-23077', 'INV-FT-8910', '2023-11-05', '2026-11-04', 9600000, 480000, 15, 'SLM', 1520000, 8080000, 'Under Maintenance', 'Needs Attention', '2026-08-12'],
      ['WPPL-AUR-MHE-008', 'Godrej 3T Electric Counterbalance Forklift', 'Battery-operated forklift for forging billet yard', 'MHE', 'AUR-WLJ', 'LOGI', 'Amol Jadhav', 'GMH-30E-61203', 'Godrej & Boyce', 'Godrej Material Handling', 'PO-AUR-24031', 'INV-GMH-5532', '2024-06-14', '2026-06-13', 1650000, 82500, 8, 'WDV', 680000, 970000, 'Active', 'Good', '2026-08-12'],
      ['WPPL-AUR-CNC-009', 'Jyoti DX 200 CNC Turning Center', 'High-speed slant-bed CNC lathe for rough turning', 'CNC', 'AUR-WLJ', 'PROD', 'Santosh More', 'JYT-DX200-19822', 'Jyoti CNC', 'Jyoti CNC Automation Ltd', 'PO-AUR-21088', 'INV-JYT-3309', '2021-08-25', '2024-08-24', 3850000, 192500, 15, 'WDV', 2190000, 1660000, 'Active', 'Fair', '2026-08-12'],

      ['WPPL-CHN-CNC-010', 'Ace Micromatic Jobber XL CNC Lathe', 'Production turning center for EV rotor shafts', 'CNC', 'CHN-SPR', 'PROD', 'Arvind Krishnan', 'ACE-JXL-77401', 'Ace Micromatic', 'Ace Designers Ltd', 'PO-CHN-24008', 'INV-ACE-6610', '2024-04-22', '2027-04-21', 4600000, 230000, 15, 'SLM', 582400, 4017600, 'Active', 'Excellent', '2026-10-04'],
      ['WPPL-CHN-QCM-011', 'Mitutoyo Contracer Contour Measuring System', 'Surface roughness and contour profiler for EV gears', 'QCM', 'CHN-SPR', 'QUAL', 'Divya Lakshmi', 'MIT-CV-32009', 'Mitutoyo', 'Mitutoyo South Asia Pvt Ltd', 'PO-CHN-23102', 'INV-MIT-1140', '2023-12-10', '2026-12-09', 3100000, 155000, 10, 'WDV', 1420000, 1680000, 'Active', 'Good', '2026-10-04'],
      ['WPPL-CHN-UTL-012', 'Atlas Copco GA 90+ VSD Screw Compressor', 'Variable speed drive rotary screw air compressor', 'UTL', 'CHN-SPR', 'UTIL', 'Murali Babu', 'AC-GA90-54110', 'Atlas Copco', 'Atlas Copco India Ltd', 'PO-CHN-22067', 'INV-AC-9088', '2022-09-15', '2025-09-14', 2950000, 147500, 15, 'SLM', 746900, 2203100, 'Active', 'Good', '2026-10-04'],
      ['WPPL-CHN-MHE-013', 'Toyota 2.5T Reach Truck', 'Narrow-aisle warehouse reach truck for finished goods', 'MHE', 'CHN-SPR', 'LOGI', 'Senthil Kumar', 'TOY-RT25-88201', 'Toyota Material Handling', 'Toyota MH India', 'PO-CHN-23044', 'INV-TOY-4120', '2023-05-19', '2025-05-18', 2100000, 105000, 8, 'WDV', 1120000, 980000, 'In Transit', 'Good', '2026-10-04'],

      ['WPPL-BLR-CNC-014', 'Makino F5 Vertical Machining Center', 'Ultra-high precision die & mould machining center', 'CNC', 'BLR-PNY', 'PROD', 'Nikhil Gowda', 'MAK-F5-90211', 'Makino', 'Makino India Pvt Ltd', 'PO-BLR-24019', 'INV-MAK-7745', '2024-08-01', '2027-07-31', 14800000, 740000, 15, 'SLM', 1405000, 13395000, 'Active', 'Excellent', '2026-11-02'],
      ['WPPL-BLR-QCM-015', 'Hexagon Absolute Arm 7-Axis Laser Scanner', 'Portable 3D laser metrology arm for tool room', 'QCM', 'BLR-PNY', 'QUAL', 'Ananya Rao', 'HEX-AA-44018', 'Hexagon', 'Hexagon Metrology India', 'PO-BLR-25003', 'INV-HEX-1092', '2025-01-18', '2028-01-17', 5400000, 270000, 10, 'SLM', 513000, 4887000, 'Active', 'Excellent', '2026-11-02'],
      ['WPPL-BLR-ITE-016', 'Legacy HP ProLiant DL380 Gen9 Server', 'Decommissioned local CAD file server', 'ITE', 'BLR-PNY', 'ITEC', 'Rohan Hegde', 'HPE-DL380-11029', 'HPE', 'Hewlett Packard Enterprise India', 'PO-BLR-19014', 'INV-HPE-0441', '2019-06-01', '2022-05-31', 1200000, 60000, 6, 'SLM', 1140000, 60000, 'Disposed', 'Scrap', '2025-11-10']
    ];

    const assetIdByTag = {};
    for (const a of assets) {
      const res = insertAsset.run(
        a[0], a[1], a[2],
        catMap[a[3]], plantMap[a[4]], deptMap[a[5]],
        a[6], a[7], a[8], a[9], a[10], a[11],
        a[12], a[13], a[14], a[15], a[16],
        a[17], a[18], a[19], a[20], a[21], a[22]
      );
      assetIdByTag[a[0]] = Number(res.lastInsertRowid);
    }

    // 5. Historical Depreciation Run
    const runRes = db.prepare(`
      INSERT INTO depreciation_runs (fiscal_year, period_label, run_date, assets_processed, total_depreciation, executed_by, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run('FY 2025-26', 'Annual Closing Run', '2026-03-31', 15, 8425600, 'CA Priya Menon', 'Statutory Companies Act Schedule II closing run for FY 2025-26');

    const runId = Number(runRes.lastInsertRowid);
    db.prepare(`
      INSERT INTO depreciation_entries (run_id, asset_id, method, opening_nbv, depreciation_amount, closing_nbv)
      VALUES (?, ?, 'SLM', 16157900, 1171050, 14986850)
    `).run(runId, assetIdByTag['WPPL-PUN-CNC-001']);

    // 6. Maintenance & Calibration Logs
    const insertMaint = db.prepare(`
      INSERT INTO maintenance_logs (work_order_no, asset_id, maintenance_type, priority, scheduled_date, completed_date, technician_or_vendor, cost, downtime_hours, status, remarks)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertMaint.run('WO-2026-101', assetIdByTag['WPPL-AUR-PRG-007'], 'Breakdown', 'Critical', '2026-12-20', null, 'Fluidtherm Field Service', 185000, 36, 'In Progress', 'Radiant tube burner replacement & thermocouple recalibration');
    insertMaint.run('WO-2026-102', assetIdByTag['WPPL-PUN-QCM-003'], 'Calibration', 'High', '2026-12-28', null, 'Carl Zeiss NABL Lab', 68000, 8, 'Scheduled', 'Annual ISO 10360 volumetric accuracy calibration');
    insertMaint.run('WO-2026-103', assetIdByTag['WPPL-PUN-CNC-001'], 'Preventive', 'Medium', '2026-11-15', '2026-11-15', 'DMG MORI Service Team', 92000, 6, 'Completed', 'Spindle coolant flush, axis backlash check & lubrication');
    insertMaint.run('WO-2026-104', assetIdByTag['WPPL-CHN-QCM-011'], 'Calibration', 'High', '2026-12-30', null, 'Mitutoyo Calibration India', 42000, 4, 'Scheduled', 'Annual stylus & contour standard verification');

    // 7. Inter-Plant Transfers
    const insertTransfer = db.prepare(`
      INSERT INTO asset_transfers (transfer_no, asset_id, from_plant_id, to_plant_id, from_department_id, to_department_id, from_custodian, to_custodian, reason, requested_by, requested_date, approved_by, status, received_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertTransfer.run(
      'TRF-2026-041', assetIdByTag['WPPL-CHN-MHE-013'],
      plantMap['CHN-SPR'], plantMap['PUN-CHK'],
      deptMap['LOGI'], deptMap['LOGI'],
      'Senthil Kumar', 'Mahesh Pawar',
      'Additional finished-goods rack capacity required at Chakan Dispatch Bay 3',
      'Karthik Subramanian', '2026-12-18', 'Rajesh Deshmukh', 'In Transit', null
    );
    insertTransfer.run(
      'TRF-2026-038', assetIdByTag['WPPL-AUR-CNC-009'],
      plantMap['PUN-CHK'], plantMap['AUR-WLJ'],
      deptMap['PROD'], deptMap['PROD'],
      'Vikram Joshi', 'Santosh More',
      'Rebalanced rough-turning capacity to Waluj Forging cell',
      'Suresh Kulkarni', '2026-10-02', 'Rajesh Deshmukh', 'Received', '2026-10-09'
    );

    // 8. Physical Verification Campaign
    const campRes = db.prepare(`
      INSERT INTO verification_campaigns (campaign_code, title, plant_id, auditor_name, start_date, due_date, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run('PV-PUN-Q3-26', 'Q3 FY26-27 Statutory Physical Verification — Pune Chakan', plantMap['PUN-CHK'], 'KPMG / Internal Audit Team', '2026-12-15', '2026-12-31', 'In Progress');

    const campId = Number(campRes.lastInsertRowid);
    const insertVerifItem = db.prepare(`
      INSERT INTO verification_items (campaign_id, asset_id, verification_status, physical_condition, verified_by, verified_at, remarks)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertVerifItem.run(campId, assetIdByTag['WPPL-PUN-CNC-001'], 'Verified', 'Excellent', 'Internal Audit Team', '2026-12-16', 'QR tag intact on front enclosure');
    insertVerifItem.run(campId, assetIdByTag['WPPL-PUN-CNC-002'], 'Verified', 'Good', 'Internal Audit Team', '2026-12-16', 'Verified running on Bay 2');
    insertVerifItem.run(campId, assetIdByTag['WPPL-PUN-QCM-003'], 'Pending', null, null, null, 'Scheduled for calibration room check');
    insertVerifItem.run(campId, assetIdByTag['WPPL-PUN-UTL-004'], 'Pending', null, null, null, 'DG yard inspection pending');
    insertVerifItem.run(campId, assetIdByTag['WPPL-PUN-ITE-005'], 'Verified', 'Excellent', 'Internal Audit Team', '2026-12-17', 'Rack 2 Server Room verified');

    // 9. Disposal record for legacy server
    db.prepare(`
      INSERT INTO disposals (asset_id, disposal_type, disposal_date, sale_proceeds, nbv_at_disposal, gain_or_loss, approved_by, remarks)
      VALUES (?, 'Scrap', '2026-04-10', 45000, 60000, -15000, 'CFO & IT Head', 'E-waste certified recycler disposal after 6-year lifecycle')
    `).run(assetIdByTag['WPPL-BLR-ITE-016']);

    // 10. Audit Trail
    const insertAudit = db.prepare(`
      INSERT INTO audit_trail (entity_type, entity_id, action, actor_name, actor_role, summary, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertAudit.run('Asset', 'WPPL-BLR-ITE-016', 'DISPOSED', 'Ananya Rao', 'Plant Admin', 'Disposed Legacy HP ProLiant DL380 Gen9 Server as Scrap (Proceeds: ₹45,000)', '2026-04-10 14:20:00');
    insertAudit.run('Transfer', 'TRF-2026-041', 'DISPATCHED', 'Karthik Subramanian', 'Plant Admin', 'Dispatched Toyota 2.5T Reach Truck from Chennai to Pune Chakan', '2026-12-19 09:45:00');
    insertAudit.run('Maintenance', 'WO-2026-101', 'BREAKDOWN_LOGGED', 'Prashant Patil', 'Maintenance Engineer', 'Logged critical breakdown on Continuous Gas Carburizing Furnace at Aurangabad', '2026-12-20 11:15:00');
    insertAudit.run('Verification', 'PV-PUN-Q3-26', 'CAMPAIGN_STARTED', 'Internal Audit Team', 'Auditor', 'Initiated Q3 FY26-27 Physical Verification at Pune Chakan Plant', '2026-12-15 10:00:00');

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { seedDatabase };
