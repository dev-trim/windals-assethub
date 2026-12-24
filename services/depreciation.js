function round2(val) {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

/**
 * Computes annual depreciation for an asset based on its method (SLM or WDV).
 * Uses Indian Companies Act Schedule II aligned rates or useful life.
 */
function computeAnnualDepreciation(asset, categoryWdvRate = 18.1) {
  const cost = Number(asset.acquisition_cost);
  const salvage = Number(asset.salvage_value);
  const currentNbv = Number(asset.net_book_value);
  const life = Math.max(1, Number(asset.useful_life_years));

  if (currentNbv <= salvage) {
    return 0;
  }

  let rawDep = 0;
  if (asset.depreciation_method === 'SLM') {
    rawDep = (cost - salvage) / life;
  } else {
    // WDV: use category WDV rate or implied rate from cost & salvage
    const rate = categoryWdvRate > 0 ? categoryWdvRate / 100 : 1 - Math.pow(Math.max(salvage, 1) / cost, 1 / life);
    rawDep = currentNbv * rate;
  }

  const maxAllowed = currentNbv - salvage;
  return round2(Math.max(0, Math.min(rawDep, maxAllowed)));
}

/**
 * Generates a full multi-year depreciation projection schedule for an asset.
 */
function buildDepreciationSchedule(asset, categoryWdvRate = 18.1) {
  const cost = Number(asset.acquisition_cost);
  const salvage = Number(asset.salvage_value);
  const life = Math.max(1, Number(asset.useful_life_years));
  const acqYear = Number((asset.acquisition_date || '2024-04-01').slice(0, 4));
  const rate = categoryWdvRate > 0 ? categoryWdvRate / 100 : 1 - Math.pow(Math.max(salvage, 1) / cost, 1 / life);

  const schedule = [];
  let opening = cost;
  let accumulated = 0;

  for (let yr = 1; yr <= life; yr++) {
    let dep = 0;
    if (opening > salvage) {
      if (asset.depreciation_method === 'SLM') {
        dep = (cost - salvage) / life;
      } else {
        dep = opening * rate;
      }
      dep = round2(Math.min(dep, opening - salvage));
    }
    accumulated = round2(accumulated + dep);
    const closing = round2(opening - dep);
    schedule.push({
      yearIndex: yr,
      fiscalYear: `FY ${acqYear + yr - 1}-${String((acqYear + yr) % 100).padStart(2, '0')}`,
      openingNBV: round2(opening),
      depreciation: dep,
      accumulatedDepreciation: accumulated,
      closingNBV: closing
    });
    opening = closing;
  }

  return schedule;
}

/**
 * Executes a batch depreciation run across all active/non-disposed assets.
 */
function executeDepreciationRun(db, { fiscalYear, periodLabel, fractionOfYear = 1, executedBy = 'Finance Controller', actorRole = 'Finance & Accounts', notes = '' }) {
  const assets = db.prepare(`
    SELECT a.*, c.wdv_rate
    FROM assets a
    JOIN categories c ON c.id = a.category_id
    WHERE a.status != 'Disposed' AND a.net_book_value > a.salvage_value
    ORDER BY a.id
  `).all();

  if (assets.length === 0) {
    return { run: null, entriesCount: 0, totalDepreciation: 0 };
  }

  const runDate = new Date().toISOString().slice(0, 10);
  let totalDep = 0;
  const entries = [];

  db.exec('BEGIN');
  try {
    const insertRun = db.prepare(`
      INSERT INTO depreciation_runs (fiscal_year, period_label, run_date, assets_processed, total_depreciation, executed_by, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const runRes = insertRun.run(fiscalYear, periodLabel, runDate, assets.length, 0, executedBy, notes);
    const runId = Number(runRes.lastInsertRowid);

    const insertEntry = db.prepare(`
      INSERT INTO depreciation_entries (run_id, asset_id, method, opening_nbv, depreciation_amount, closing_nbv)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const updateAsset = db.prepare(`
      UPDATE assets
      SET accumulated_depreciation = ?, net_book_value = ?
      WHERE id = ?
    `);

    for (const asset of assets) {
      const annualDep = computeAnnualDepreciation(asset, asset.wdv_rate);
      const periodDep = round2(Math.min(annualDep * fractionOfYear, asset.net_book_value - asset.salvage_value));
      if (periodDep <= 0) continue;

      const opening = round2(asset.net_book_value);
      const closing = round2(opening - periodDep);
      const newAccum = round2(Number(asset.accumulated_depreciation) + periodDep);

      insertEntry.run(runId, asset.id, asset.depreciation_method, opening, periodDep, closing);
      updateAsset.run(newAccum, closing, asset.id);

      totalDep = round2(totalDep + periodDep);
      entries.push({ assetId: asset.id, assetTag: asset.asset_tag, opening, periodDep, closing });
    }

    db.prepare(`UPDATE depreciation_runs SET assets_processed = ?, total_depreciation = ? WHERE id = ?`)
      .run(entries.length, totalDep, runId);

    db.prepare(`
      INSERT INTO audit_trail (entity_type, entity_id, action, actor_name, actor_role, summary)
      VALUES ('DepreciationRun', ?, 'BATCH_RUN', ?, ?, ?)
    `).run(
      String(runId),
      executedBy,
      actorRole,
      `Executed ${periodLabel} (${fiscalYear}) depreciation batch for ${entries.length} assets totalling ₹${totalDep.toLocaleString('en-IN')}`
    );

    db.exec('COMMIT');
    const run = db.prepare(`SELECT * FROM depreciation_runs WHERE id = ?`).get(runId);
    return { run, entriesCount: entries.length, totalDepreciation: totalDep };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = {
  round2,
  computeAnnualDepreciation,
  buildDepreciationSchedule,
  executeDepreciationRun
};
