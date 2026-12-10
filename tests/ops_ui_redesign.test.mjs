import assert from 'node:assert/strict';
import test from 'node:test';
import {buildSyntheticSnapshot} from '../scripts/build_synthetic_preview.mjs';
import {buildOpsModel, filterOpsModel, normalizeAgentCode} from '../ui/data_model.mjs';
import {buildUniversalWorkOrderEmail, buildOutlookComposeUrl} from '../ui/email_drawer.mjs';
import {buildExcelCsv} from '../ui/excel_export.mjs';
import {PICOS_PARTS} from '../actions/parts.mjs';

const snapshot = buildSyntheticSnapshot('2026-12-09');
const model = buildOpsModel(snapshot, '2026-12-09');

test('SP agent code normalization extracts trimmed uppercase leading token', () => {
  assert.equal(normalizeAgentCode('  f32_Example Provider '), 'F32');
  assert.equal(normalizeAgentCode('Z99 - Example Beverage'), 'Z99');
  assert.equal(normalizeAgentCode(''), '');
});

test('ops model classifies overdue, blocked, unconfirmed, needs_scheduling, and complete', () => {
  const {kpis} = filterOpsModel(model, {});
  assert.ok(kpis.overdue >= 1, 'should detect overdue WO');
  assert.ok(kpis.blocked >= 2, 'should detect hold and missing store/ACN');
  assert.ok(kpis.unconfirmed >= 1, 'should detect unconfirmed upcoming appt');
  assert.ok(kpis.needs_scheduling >= 1, 'should detect missing SP Activity Date');
  assert.ok(kpis.complete >= 1, 'should detect completed WOs');
});

test('Thirsty Owner filter retains sibling WOs under matching stores', () => {
  // Store 8802 has Maya Lin (Survey, Fire Up) AND Jordan Vance (Installation)
  const {projects} = filterOpsModel(model, {owner: 'Jordan Vance'});
  const store8802 = projects.find(p => p.storeNumber === '8802');
  assert.ok(store8802, 'Store 8802 should appear for Jordan Vance');
  assert.equal(store8802.workOrders.length, 3, 'All 3 sibling WOs must remain visible');
  const highlighted = store8802.workOrders.filter(w => w.highlightedForOwner);
  assert.equal(highlighted.length, 1);
  assert.equal(highlighted[0].type, 'Installation');
});

test('date-range filter restricts stores to selected window', () => {
  const {projects} = filterOpsModel(model, {
    startDate: '2026-12-12',
    endDate: '2026-12-16',
  });
  // Store 8802 (Install +4d = 2026-12-13) is inside; Store 8807 (-11d = 2026-11-28) is outside
  assert.ok(projects.some(p => p.storeNumber === '8802'));
  assert.equal(projects.some(p => p.storeNumber === '8807'), false);
});

test('universal email drawer works for Installation (6 myCoke links), non-Install WOs, and Manual', () => {
  const installWo = model.allWorkOrders.find(w => w.number === '9100103');
  const installEmail = buildUniversalWorkOrderEmail(installWo, {asOfDate: '2026-12-09'});
  assert.equal(installEmail.templateKind, 'parts');
  assert.equal(installEmail.linkCount, 6);
  assert.deepEqual(installEmail.to, ['install.manager@example.test', 'planner@example.test']);
  assert.deepEqual(installEmail.cc, []);
  for (const part of PICOS_PARTS) {
    assert.ok(installEmail.html.includes(`href="${part.url}"`));
    assert.ok(installEmail.plainText.includes(part.url));
  }

  // Non-installation WO (Survey) also gets an instant ready-to-copy email
  const surveyWo = model.allWorkOrders.find(w => w.number === '9100501');
  const surveyEmail = buildUniversalWorkOrderEmail(surveyWo, {asOfDate: '2026-12-09'});
  assert.equal(surveyEmail.templateKind, 'followup');
  assert.deepEqual(surveyEmail.to, ['co.install@example.test', 'co.planner@example.test']);
  assert.match(surveyEmail.plainText, /9100501/);

  // Manual entry keeps To blank and Outlook URL omits to param
  const manualEmail = buildUniversalWorkOrderEmail(
    {number: '9998888', agentCode: 'Z99', type: 'Installation'},
    {asOfDate: '2026-12-09', sourceMode: 'manual'}
  );
  assert.deepEqual(manualEmail.to, []);
  const manualUrl = new URL(buildOutlookComposeUrl('', manualEmail.subject));
  assert.equal(manualUrl.searchParams.has('to'), false);
  assert.equal(manualUrl.searchParams.has('body'), false);
});

test('Excel CSV export outputs UTF-8 BOM and expected columns', () => {
  const csv = buildExcelCsv(model.projects, {startDate: '2026-12-01', endDate: '2026-12-31'});
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /Store Number,Store Name,City,State,ACN/);
  assert.match(csv, /9100103/);
});

test('Thirsty URL uses runtime-extracted Lightning origin from decrypted chart HTML', () => {
  const html = `<!doctype html><html><body><a href="https://example-org.lightning.force.com/lightning/r/WorkOrder/0WO123/view">x</a><script type="application/json" id="snapshotData">${JSON.stringify(snapshot)}</script></body></html>`;
  const m = buildOpsModel(html, '2026-12-09');
  const wo = m.allWorkOrders.find(w => w.number === '9100103');
  assert.equal(wo.thirstyUrl, `https://example-org.lightning.force.com/lightning/r/WorkOrder/${wo.id}/view`);
});

test('Install Type and LLC dropdown filters isolate matching stores cleanly', () => {
  assert.ok(model.installTypes.includes('Water Filter (3M IC 46364)'));
  assert.ok(model.installTypes.includes('692 · Single Drive-Thru Dispenser'));
  assert.ok(model.llcGroups.includes('Corporate (SYBRA)'));
  assert.ok(model.llcGroups.includes('Flynn Franchise'));

  const onlyFilters = filterOpsModel(model, {installType: 'Water Filter (3M IC 46364)'});
  assert.equal(onlyFilters.projects.length, 1);
  assert.equal(onlyFilters.projects[0].storeNumber, '0412');

  const onlySybra = filterOpsModel(model, {llc: 'Corporate (SYBRA)'});
  assert.equal(onlySybra.projects.length, 1);
  assert.equal(onlySybra.projects[0].storeNumber, '0412');
});
