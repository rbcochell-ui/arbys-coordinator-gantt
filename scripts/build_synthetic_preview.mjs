// Generates a disposable, synthetic encrypted preview for local development.
// Uses ONLY invented stores, fictitious addresses, example.test contacts, and
// an ephemeral 32-byte AES-GCM key. Never touches production data/ assets.
import {mkdirSync, writeFileSync} from 'node:fs';
import {webcrypto as crypto} from 'node:crypto';
import {ENVELOPE_SCHEMA, PLAIN_SCHEMA, AAD} from '../crypto.mjs';

const b64url = bytes => Buffer.from(bytes).toString('base64')
  .replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '');

function shiftDays(baseIso, deltaDays) {
  const d = new Date(`${baseIso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function buildSyntheticSnapshot(todayIso = '2026-12-09') {
  const mkId = (suffix) => `0WO000000000${String(suffix).padStart(6, '0')}`;
  const mkContact = (mgr, pln, extra = {}) => ({
    state: 'two_source_file_candidate',
    installManagerEmail: mgr,
    plannerEmail: pln,
    ...extra,
  });

  const projects = [
    {
      caseKey: 'F:9001:1001',
      formStore: '8801',
      storeName: "Arby's #8801 — Brookside",
      city: 'Columbus',
      state: 'OH',
      marketId: 'OH-CENTRAL',
      packageCode: '678',
      packageLabel: 'Full Conversion',
      formQ24: shiftDays(todayIso, -4),
      ownershipType: 'Corporate (RTM)',
      customerTracker: {
        eligible: true,
        contactName: 'Alex Morgan (Store Ops)',
        contactEmail: 'alex.morgan@example.test',
        trackerUrl: 'https://rbcochell-ui.github.io/arbys-customer-status-preview/?p=p_8801synthetic00000000000000000001#k=EXAMPLE_SYNTHETIC_KEY_DO_NOT_USE_IN_PROD_8801',
        lastVerifiedAt: `${todayIso} 06:30 ET`,
      },
      cases: [{
        caseNumber: '22901001',
        workOrders: [
          {
            id: mkId(101), number: '9100101', type: 'Survey', status: 'Completed',
            woStore: '8801', acn: '90010011', owner: 'Jordan Vance',
            assignedSpAgentCode: 'Z99', assignedSpName: 'Z99_Example Beverage Service',
            spActivityDate: shiftDays(todayIso, -18), confirmedAppointment: true,
            nativeFields: {'Work Order ID': mkId(101).slice(0, 15), 'Store Number': '8801', ACN: '90010011', 'Assigned SP - Name': 'Z99_Example Beverage Service', Hold: false},
            providerContactCandidate: mkContact('install.manager@example.test', 'planner@example.test'),
            notes: 'Survey photos verified; backroom clearance OK.',
          },
          {
            id: mkId(102), number: '9100102', type: 'Line Run', status: 'Completed',
            woStore: '8801', acn: '90010011', owner: 'Jordan Vance',
            assignedSpAgentCode: 'Z99', assignedSpName: 'Z99_Example Beverage Service',
            spActivityDate: shiftDays(todayIso, -9), confirmedAppointment: true,
            nativeFields: {'Work Order ID': mkId(102).slice(0, 15), 'Store Number': '8801', ACN: '90010011', 'Assigned SP - Name': 'Z99_Example Beverage Service', Hold: false},
            providerContactCandidate: mkContact('install.manager@example.test', 'planner@example.test'),
            notes: 'Chase and lines pulled.',
          },
          {
            id: mkId(103), number: '9100103', type: 'Installation', status: 'Pending Readiness',
            woStore: '8801', acn: '90010011', owner: 'Jordan Vance',
            assignedSpAgentCode: 'Z99', assignedSpName: 'Z99_Example Beverage Service',
            spActivityDate: shiftDays(todayIso, -3), confirmedAppointment: false,
            nativeFields: {'Work Order ID': mkId(103).slice(0, 15), 'Store Number': '8801', ACN: '90010011', 'Assigned SP - Name': 'Z99_Example Beverage Service', Hold: false},
            providerContactCandidate: mkContact('install.manager@example.test', 'planner@example.test'),
            notes: 'Past SP Activity Date — confirm parts shipment and reschedule.',
          },
        ],
      }],
    },
    {
      caseKey: 'F:9001:1002',
      formStore: '8802',
      storeName: "Arby's #8802 — Pine Ridge",
      city: 'Tampa',
      state: 'FL',
      marketId: 'FL-WEST',
      packageCode: '897',
      packageLabel: 'Drive Thru + Back Room',
      formQ24: shiftDays(todayIso, 6),
      ownershipType: 'Flynn Franchise',
      cases: [{
        caseNumber: '22901002',
        workOrders: [
          {
            id: mkId(201), number: '9100201', type: 'Survey', status: 'Completed',
            woStore: '8802', acn: '90010022', owner: 'Maya Lin',
            assignedSpAgentCode: 'F32', assignedSpName: 'F32_Coastal Dispense Co',
            spActivityDate: shiftDays(todayIso, -10), confirmedAppointment: true,
            nativeFields: {'Work Order ID': mkId(201).slice(0, 15), 'Store Number': '8802', ACN: '90010022', 'Assigned SP - Name': 'F32_Coastal Dispense Co', Hold: false},
            providerContactCandidate: mkContact('fl.install@example.test', 'fl.planner@example.test'),
            notes: 'Survey complete.',
          },
          {
            id: mkId(202), number: '9100202', type: 'Installation', status: 'Pending Scheduled Date',
            woStore: '8802', acn: '90010022', owner: 'Jordan Vance',
            assignedSpAgentCode: 'F32', assignedSpName: 'F32_Coastal Dispense Co',
            spActivityDate: shiftDays(todayIso, 4), confirmedAppointment: false,
            nativeFields: {'Work Order ID': mkId(202).slice(0, 15), 'Store Number': '8802', ACN: '90010022', 'Assigned SP - Name': 'F32_Coastal Dispense Co', Hold: false},
            providerContactCandidate: mkContact('fl.install@example.test', 'fl.planner@example.test'),
            notes: 'Provider date set; awaiting store manager confirmation call.',
          },
          {
            id: mkId(203), number: '9100203', type: 'Fire Up', status: 'Scheduled',
            woStore: '8802', acn: '90010022', owner: 'Maya Lin',
            assignedSpAgentCode: 'F32', assignedSpName: 'F32_Coastal Dispense Co',
            spActivityDate: shiftDays(todayIso, 5), confirmedAppointment: false,
            nativeFields: {'Work Order ID': mkId(203).slice(0, 15), 'Store Number': '8802', ACN: '90010022', 'Assigned SP - Name': 'F32_Coastal Dispense Co', Hold: false},
            providerContactCandidate: mkContact('fl.install@example.test', 'fl.planner@example.test'),
            notes: 'Follows installation by 1 day.',
          },
        ],
      }],
    },
    {
      caseKey: 'F:9001:1003',
      formStore: '8803',
      storeName: "Arby's #8803 — Cedar Park",
      city: 'Austin',
      state: 'TX',
      marketId: 'TX-CENTRAL',
      packageCode: '690',
      packageLabel: 'Lobby + Back Room',
      formQ24: shiftDays(todayIso, 11),
      ownershipType: 'Franchise (No PO Req)',
      customerTracker: {
        eligible: true,
        contactName: 'Taylor Reed (Franchise Ops)',
        contactEmail: 'taylor.reed@example.test',
        trackerUrl: 'https://rbcochell-ui.github.io/arbys-customer-status-preview/?p=p_8803synthetic00000000000000000003#k=EXAMPLE_SYNTHETIC_KEY_DO_NOT_USE_IN_PROD_8803',
        lastVerifiedAt: `${todayIso} 06:30 ET`,
      },
      cases: [{
        caseNumber: '22901003',
        workOrders: [
          {
            id: mkId(301), number: '9100301', type: 'Installation', status: 'Confirmed',
            woStore: '8803', acn: '90010033', owner: 'Devon Brooks',
            assignedSpAgentCode: 'C38', assignedSpName: 'C38_LoneStar Fountain',
            spActivityDate: shiftDays(todayIso, 9), confirmedAppointment: true,
            nativeFields: {'Work Order ID': mkId(301).slice(0, 15), 'Store Number': '8803', ACN: '90010033', 'Assigned SP - Name': 'C38_LoneStar Fountain', Hold: false},
            providerContactCandidate: mkContact('tx.install@example.test', 'tx.planner@example.test'),
            notes: 'Parts delivered on site. Customer confirmed 6 AM access.',
          },
        ],
      }],
    },
    {
      caseKey: 'F:9001:1004',
      formStore: '0412',
      storeName: "Arby's #0412 — Oakridge",
      city: 'Omaha',
      state: 'NE',
      marketId: 'MW-PLAINS',
      packageCode: 'FILTER',
      packageLabel: '3M Water Filter (IC 46364)',
      formQ24: shiftDays(todayIso, 3),
      ownershipType: 'Corporate (SYBRA)',
      cases: [{
        caseNumber: '22901004',
        workOrders: [
          {
            id: mkId(401), number: '9100401', type: 'Water Filter', status: 'On Hold',
            woStore: '0412', acn: '90010044', owner: 'Maya Lin',
            assignedSpAgentCode: 'S30', assignedSpName: 'S30_Heartland Service',
            spActivityDate: shiftDays(todayIso, 2), confirmedAppointment: false,
            nativeFields: {'Work Order ID': mkId(401).slice(0, 15), 'Store Number': '0412', ACN: '90010044', 'Assigned SP - Name': 'S30_Heartland Service', Hold: true},
            providerContactCandidate: null,
            notes: 'Capital cost waiver flagged (filter install only). Unmatched SP contact — enter manually.',
          },
        ],
      }],
    },
    {
      caseKey: 'F:9001:1005',
      formStore: '8805',
      storeName: "Arby's #8805 — Riverbend",
      city: 'Denver',
      state: 'CO',
      marketId: 'CO-FRONT',
      packageCode: '692',
      packageLabel: 'Single Drive-Thru Dispenser',
      formQ24: shiftDays(todayIso, 14),
      ownershipType: 'Franchise (No PO Req)',
      cases: [{
        caseNumber: '22901005',
        workOrders: [
          {
            id: mkId(501), number: '9100501', type: 'Survey', status: 'Pending Scheduled Date',
            woStore: '8805', acn: '90010055', owner: 'Devon Brooks',
            assignedSpAgentCode: 'K79', assignedSpName: 'K79_Mountain Tech',
            spActivityDate: null, confirmedAppointment: false,
            nativeFields: {'Work Order ID': mkId(501).slice(0, 15), 'Store Number': '8805', ACN: '90010055', 'Assigned SP - Name': 'K79_Mountain Tech', Hold: false},
            providerContactCandidate: mkContact('co.install@example.test', 'co.planner@example.test'),
            notes: 'FORM Q24 received; provider has not posted an SP Activity Date yet.',
          },
        ],
      }],
    },
    {
      caseKey: 'F:9001:1006',
      formStore: '',
      storeName: 'Unknown Store — 4100 Example Pkwy',
      city: 'Charlotte',
      state: 'NC',
      marketId: 'NC-PIEDMONT',
      packageCode: '678',
      packageLabel: 'Full Conversion (New Store)',
      formQ24: shiftDays(todayIso, 21),
      ownershipType: 'Corporate (RTM)',
      cases: [{
        caseNumber: '22901006',
        workOrders: [
          {
            id: mkId(601), number: '9100601', type: 'Survey', status: 'Pending ACN Setup',
            woStore: '', acn: '', owner: 'Jordan Vance',
            assignedSpAgentCode: 'Z99', assignedSpName: 'Z99_Example Beverage Service',
            spActivityDate: shiftDays(todayIso, 16), confirmedAppointment: false,
            nativeFields: {'Work Order ID': mkId(601).slice(0, 15), 'Store Number': '', ACN: '', 'Assigned SP - Name': 'Z99_Example Beverage Service', Hold: false},
            providerContactCandidate: null,
            notes: 'Missing store number & ACN — verify address before linking.',
          },
        ],
      }],
    },
    {
      caseKey: 'F:9001:1007',
      formStore: '8807',
      storeName: "Arby's #8807 — Maplewood",
      city: 'Atlanta',
      state: 'GA',
      marketId: 'GA-METRO',
      packageCode: '694',
      packageLabel: 'Single Lobby Dispenser',
      formQ24: shiftDays(todayIso, -12),
      ownershipType: 'Corporate (RTM)',
      cases: [{
        caseNumber: '22901007',
        workOrders: [
          {
            id: mkId(701), number: '9100701', type: 'Installation', status: 'Completed',
            woStore: '8807', acn: '90010077', owner: 'Maya Lin',
            assignedSpAgentCode: 'F32', assignedSpName: 'F32_Coastal Dispense Co',
            spActivityDate: shiftDays(todayIso, -11), confirmedAppointment: true,
            nativeFields: {'Work Order ID': mkId(701).slice(0, 15), 'Store Number': '8807', ACN: '90010077', 'Assigned SP - Name': 'F32_Coastal Dispense Co', Hold: false},
            providerContactCandidate: mkContact('fl.install@example.test', 'fl.planner@example.test'),
            notes: 'Installed and closed out cleanly.',
          },
        ],
      }],
    },
  ];

  const providerDirectory = {
    Z99: {
      agentCode: 'Z99', providerName: 'Example Beverage Service', providerState: 'FL',
      installManagerEmail: 'install.manager@example.test', plannerEmail: 'planner@example.test',
    },
    F32: {
      agentCode: 'F32', providerName: 'Coastal Dispense Co', providerState: 'FL',
      installManagerEmail: 'fl.install@example.test', plannerEmail: 'fl.planner@example.test',
    },
    C38: {
      agentCode: 'C38', providerName: 'LoneStar Fountain', providerState: 'TX',
      installManagerEmail: 'tx.install@example.test', plannerEmail: 'tx.planner@example.test',
    },
    K79: {
      agentCode: 'K79', providerName: 'Mountain Tech', providerState: 'CO',
      installManagerEmail: 'co.install@example.test', plannerEmail: 'co.planner@example.test',
    },
  };

  return {
    schema: 'arbys-local-exact-form-project-preview/v16',
    asOfDate: todayIso,
    sources: {
      thirstyWoAsOf: `${todayIso} 06:30 ET (Synthetic Preview)`,
      formSnapshotAsOf: `${shiftDays(todayIso, -1)} 18:00 ET`,
      contactDirectoryAsOf: `${todayIso} (Sanitized example.test)`,
    },
    providerDirectory,
    projects,
  };
}

export async function createEncryptedPreview(outDir = new URL('../.dev-preview/', import.meta.url)) {
  const snapshot = buildSyntheticSnapshot();
  const html = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Synthetic Arby\'s Preview</title></head><body>',
    `<script type="application/json" id="snapshotData">${JSON.stringify(snapshot)}</script>`,
    '<main><p>Synthetic chart payload ready.</p></main>',
    '</body></html>',
  ].join('\n');

  const keyBytes = crypto.getRandomValues(new Uint8Array(32));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const shaBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html)));
  const sha256 = Array.from(shaBytes, b => b.toString(16).padStart(2, '0')).join('');
  const plain = JSON.stringify({schema: PLAIN_SCHEMA, sha256, html});
  const aesKey = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({
    name: 'AES-GCM',
    iv: nonce,
    additionalData: new TextEncoder().encode(AAD),
    tagLength: 128,
  }, aesKey, new TextEncoder().encode(plain)));

  const envelope = {
    schema: ENVELOPE_SCHEMA,
    nonce: b64url(nonce),
    ciphertext: b64url(cipher),
  };

  mkdirSync(outDir, {recursive: true});
  const outFile = new URL('preview.enc.json', outDir);
  writeFileSync(outFile, JSON.stringify(envelope, null, 2));
  const keyFragment = b64url(keyBytes);
  return {outFile, keyFragment, snapshot};
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/gu, '/'))) {
  const {keyFragment} = await createEncryptedPreview();
  console.log('Synthetic preview created at gantt/.dev-preview/preview.enc.json');
  console.log(`Preview URL: http://127.0.0.1:8822/?preview=1#k=${keyFragment}`);
}
