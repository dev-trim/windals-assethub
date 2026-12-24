const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/server');

let server;
let baseUrl;

async function request(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const ct = res.headers.get('content-type') || '';
  const body = ct.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, body };
}

describe('WINDALS ASSETHUB End-to-End Lifecycle API', () => {
  before(async () => {
    const app = await createApp(':memory:');
    server = app.server;
    await new Promise(resolve => server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    }));
  });

  after((_, done) => {
    server.close(done);
  });

  it('returns health, metadata, and seeded dashboard KPIs', async () => {
    const health = await request('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);

    const meta = await request('/api/metadata');
    assert.equal(meta.status, 200);
    assert.equal(meta.body.plants.length, 4);
    assert.equal(meta.body.categories.length, 6);

    const dash = await request('/api/dashboard');
    assert.equal(dash.status, 200);
    assert.ok(dash.body.summary.total_assets >= 16);
    assert.ok(dash.body.summary.net_book_value > 0);
  });

  it('acquires a new asset, views 360 profile, and runs depreciation batch', async () => {
    const acq = await request('/api/assets', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Ace Jobber CNC Turning Center',
        category_id: 1,
        plant_id: 1,
        department_id: 1,
        custodian_name: 'Vikram Joshi',
        serial_number: 'ACE-TEST-2026',
        manufacturer: 'Ace Micromatic',
        vendor_name: 'Ace Designers Ltd',
        po_number: 'PO-TEST-001',
        acquisition_date: '2026-04-01',
        acquisition_cost: 5000000,
        depreciation_method: 'SLM',
        useful_life_years: 15
      })
    });
    assert.equal(acq.status, 201);
    assert.match(acq.body.asset.asset_tag, /^WPPL-PUN-CNC-/);
    const assetId = acq.body.asset.id;

    const detail = await request(`/api/assets/${assetId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.depreciationSchedule.length, 15);

    const depRun = await request('/api/depreciation/run', {
      method: 'POST',
      body: JSON.stringify({
        fiscal_year: 'FY 2026-27',
        period_label: 'Q3 Test Run',
        fraction_of_year: 0.25
      })
    });
    assert.equal(depRun.status, 201);
    assert.ok(depRun.body.entriesCount >= 15);
    assert.ok(depRun.body.totalDepreciation > 0);
  });

  it('manages maintenance breakdown -> completion and inter-plant transfer lifecycle', async () => {
    const assetsRes = await request('/api/assets');
    const target = assetsRes.body.assets.find(a => a.status === 'Active');
    assert.ok(target);

    // Breakdown sets asset Under Maintenance
    const wo = await request('/api/maintenance', {
      method: 'POST',
      body: JSON.stringify({
        asset_id: target.id,
        maintenance_type: 'Breakdown',
        priority: 'High',
        scheduled_date: '2026-12-24',
        technician_or_vendor: 'Internal Maint Team',
        cost: 15000
      })
    });
    assert.equal(wo.status, 201);

    let check = await request(`/api/assets/${target.id}`);
    assert.equal(check.body.asset.status, 'Under Maintenance');

    // Completing restores Active
    const doneWo = await request(`/api/maintenance/${wo.body.log.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'Completed', cost: 18000 })
    });
    assert.equal(doneWo.status, 200);
    check = await request(`/api/assets/${target.id}`);
    assert.equal(check.body.asset.status, 'Active');

    // Inter-plant transfer
    const destPlantId = target.plant_id === 1 ? 2 : 1;
    const trf = await request('/api/transfers', {
      method: 'POST',
      body: JSON.stringify({
        asset_id: target.id,
        to_plant_id: destPlantId,
        to_department_id: 2,
        to_custodian: 'Suresh Kulkarni',
        reason: 'Line balancing test'
      })
    });
    assert.equal(trf.status, 201);
    const trfId = trf.body.transfer.id;

    await request(`/api/transfers/${trfId}`, { method: 'PATCH', body: JSON.stringify({ status: 'Approved' }) });
    await request(`/api/transfers/${trfId}`, { method: 'PATCH', body: JSON.stringify({ status: 'In Transit' }) });
    check = await request(`/api/assets/${target.id}`);
    assert.equal(check.body.asset.status, 'In Transit');

    await request(`/api/transfers/${trfId}`, { method: 'PATCH', body: JSON.stringify({ status: 'Received' }) });
    check = await request(`/api/assets/${target.id}`);
    assert.equal(check.body.asset.status, 'Active');
    assert.equal(check.body.asset.plant_id, destPlantId);
    assert.equal(check.body.asset.custodian_name, 'Suresh Kulkarni');
  });

  it('creates verification campaign, verifies items, disposes asset, and exports CSV', async () => {
    const camp = await request('/api/verifications', {
      method: 'POST',
      body: JSON.stringify({
        plant_id: 4,
        title: 'BLR Tool Room Verification',
        auditor_name: 'VIT Audit Team',
        due_date: '2027-01-10'
      })
    });
    assert.equal(camp.status, 201);
    assert.ok(camp.body.itemsCount >= 1);

    const verifs = await request('/api/verifications');
    const item = verifs.body.items.find(i => i.campaign_id === camp.body.campaign.id);
    assert.ok(item);

    const upd = await request(`/api/verifications/items/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ verification_status: 'Verified', physical_condition: 'Excellent' })
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.item.verification_status, 'Verified');

    // Dispose test asset
    const disp = await request(`/api/assets/${item.asset_id}/dispose`, {
      method: 'POST',
      body: JSON.stringify({
        disposal_type: 'Sale',
        sale_proceeds: 500000,
        approved_by: 'CFO'
      })
    });
    assert.equal(disp.status, 200);
    assert.equal(typeof disp.body.gain_or_loss, 'number');

    const csv = await request('/api/reports/export');
    assert.equal(csv.status, 200);
    assert.match(csv.body, /Asset Tag,Asset Name,Category/);
  });
});
