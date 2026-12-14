// Main controller for the redesigned Arby's Coordinator Operations Command Center.
// Mounts cleanly from decrypted snapshotData (live or synthetic preview), providing:
// - Date-range presets & custom window picker
// - Clickable Problem Triage KPI strip (Overdue, Blocked, Unconfirmed, Needs Date)
// - Native labeled Gantt timeline (zero cryptic dots)
// - Right-hand Slide-Over Detail + Universal 1-Click Copy & Open Outlook Email Drawer
// - Date-cutoff Excel CSV export
import {
  buildOpsModel,
  filterOpsModel,
  buildActionDigestText,
  addDaysIso,
  formatDisplayDate,
} from './data_model.mjs';
import {renderKpiStrip, renderGanttBoard} from './gantt_renderer.mjs';
import {
  buildUniversalWorkOrderEmail,
  buildOutlookComposeUrl,
  copyEmailToClipboard,
} from './email_drawer.mjs';
import {downloadExcelCsv} from './excel_export.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/gu, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[ch]);

const PREFS_KEY = 'arbys_ops_gantt_prefs_v2';

function loadPrefs() {
  try {
    const raw = globalThis.localStorage?.getItem(PREFS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function savePrefs(state) {
  try {
    globalThis.localStorage?.setItem(PREFS_KEY, JSON.stringify({
      owner: state.owner,
      source: state.source,
      installType: state.installType,
      llc: state.llc,
      sortBy: state.sortBy,
      compactMode: state.compactMode,
      zoom: state.zoom,
    }));
  } catch {
    // Ignore storage errors in private browsing or test environments
  }
}

export function mountOpsCommandCenter(htmlOrSnapshot, options = {}) {
  const model = buildOpsModel(htmlOrSnapshot, options.todayIso);
  const $ = id => document.getElementById(id);

  const shell = $('opsShell');
  const freshness = $('opsFreshness');
  const searchInput = $('opsSearch');
  const ownerSelect = $('opsOwner');
  const sourceSelect = $('opsSource');
  const installTypeSelect = $('opsInstallType');
  const llcSelect = $('opsLlc');
  const sortSelect = $('opsSort');
  const compactToggle = $('opsCompactToggle');
  const copyDigestBtn = $('opsCopyDigest');
  const startInput = $('opsStartDate');
  const endInput = $('opsEndDate');
  const zoomSelect = $('opsZoom');
  const kpiStrip = $('opsKpiStrip');
  const board = $('opsBoard');
  const exportBtn = $('opsExportExcel');
  const manualEmailBtn = $('opsManualEmail');
  const thirstyReportLink = $('opsThirstyReport');
  const classicToggle = $('opsToggleClassic');
  const drawer = $('opsDrawer');
  const drawerTitle = $('drawerTitle');
  const drawerSubtitle = $('drawerSubtitle');
  const drawerClose = $('drawerClose');
  const drawerTabDetail = $('drawerTabDetail');
  const drawerTabEmail = $('drawerTabEmail');
  const drawerTabCustomer = $('drawerTabCustomer');
  const drawerBody = $('drawerBody');

  const saved = loadPrefs();

  // Default window: -14 days to +30 days around today/asOfDate
  const state = {
    search: '',
    owner: model.owners.includes(saved.owner) ? saved.owner : '',
    source: ['form', 'thirsty_direct', 'give_back'].includes(saved.source) ? saved.source : '',
    installType: model.installTypes.includes(saved.installType) ? saved.installType : '',
    llc: model.llcGroups.includes(saved.llc) ? saved.llc : '',
    sortBy: ['urgency', 'date', 'store'].includes(saved.sortBy) ? saved.sortBy : 'urgency',
    compactMode: Boolean(saved.compactMode),
    expandedStoreKeys: new Set(),
    problem: 'all',
    preset: 'window_45',
    startDate: addDaysIso(model.todayIso, -14),
    endDate: addDaysIso(model.todayIso, 30),
    zoom: saved.zoom === 'week' ? 'week' : 'day',
    selectedWoId: null,
    drawerMode: 'detail', // 'detail' | 'email' | 'manual'
    templateKind: 'auto', // 'auto' | 'parts' | 'followup'
  };

  // Populate freshness pill & direct Thirsty Report button
  if (freshness) {
    freshness.textContent = `Last Refresh — Thirsty WOs: ${model.sources.thirstyWoAsOf} · FORM: ${model.sources.formSnapshotAsOf}`;
  }
  if (thirstyReportLink && model.thirstyReportUrl) {
    thirstyReportLink.href = model.thirstyReportUrl;
    thirstyReportLink.hidden = false;
  }

  // Populate Thirsty Owner, Install Type, and LLC dropdowns + restore saved preferences
  if (ownerSelect) {
    ownerSelect.innerHTML = '<option value="">All Thirsty Owners</option>' +
      model.owners.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join('');
    ownerSelect.value = state.owner;
  }
  if (sourceSelect) sourceSelect.value = state.source;
  if (installTypeSelect) {
    installTypeSelect.innerHTML = '<option value="">All Install Types</option>' +
      model.installTypes.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
    installTypeSelect.value = state.installType;
  }
  if (llcSelect) {
    llcSelect.innerHTML = '<option value="">All LLCs</option>' +
      model.llcGroups.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join('');
    llcSelect.value = state.llc;
  }
  if (sortSelect) sortSelect.value = state.sortBy;
  if (zoomSelect) zoomSelect.value = state.zoom;
  if (compactToggle) {
    compactToggle.classList.toggle('active', state.compactMode);
    compactToggle.setAttribute('aria-pressed', String(state.compactMode));
  }

  if (startInput) startInput.value = state.startDate;
  if (endInput) endInput.value = state.endDate;

  function applyPreset(presetKey) {
    state.preset = presetKey;
    if (presetKey === 'this_week') {
      state.startDate = addDaysIso(model.todayIso, -2);
      state.endDate = addDaysIso(model.todayIso, 7);
    } else if (presetKey === 'next_14') {
      state.startDate = model.todayIso;
      state.endDate = addDaysIso(model.todayIso, 14);
    } else if (presetKey === 'next_30') {
      state.startDate = model.todayIso;
      state.endDate = addDaysIso(model.todayIso, 30);
    } else {
      state.startDate = addDaysIso(model.todayIso, -14);
      state.endDate = addDaysIso(model.todayIso, 30);
    }
    if (startInput) startInput.value = state.startDate;
    if (endInput) endInput.value = state.endDate;
    document.querySelectorAll('.preset-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.preset === presetKey);
    });
    render();
  }

  function findWo(id) {
    return model.allWorkOrders.find(w => w.id === id) ?? null;
  }

  function renderDrawer() {
    if (!drawer || !drawerBody) return;
    if (state.drawerMode === 'manual') {
      drawer.hidden = false;
      drawerTitle.textContent = 'Manual Work Order Email';
      drawerSubtitle.textContent = 'Enter any WO # and SP Agent Code (To stays blank for manual entries)';
      drawerTabDetail.hidden = true;
      if (drawerTabCustomer) drawerTabCustomer.hidden = true;
      drawerTabEmail.classList.add('active');
      renderManualEmailForm();
      return;
    }

    const wo = findWo(state.selectedWoId);
    if (!wo) {
      drawer.hidden = true;
      return;
    }

    drawer.hidden = false;
    drawerTabDetail.hidden = false;
    if (drawerTabCustomer) drawerTabCustomer.hidden = false;
    drawerTitle.textContent = `${wo.type} — WO #${wo.number}`;
    drawerSubtitle.textContent = `${wo.storeName} · ${wo.city ? `${wo.city}, ${wo.state}` : 'Address Unverified'}`;
    drawerTabDetail.classList.toggle('active', state.drawerMode === 'detail');
    drawerTabEmail.classList.toggle('active', state.drawerMode === 'email');
    drawerTabCustomer?.classList.toggle('active', state.drawerMode === 'customer');

    if (state.drawerMode === 'detail') {
      drawerBody.innerHTML = `
        <div class="action-callout">
          <strong>${esc(wo.badge)} — Next Action: ${esc(wo.nextAction)}</strong>
          <p>${esc(wo.reason)}</p>
        </div>
        <div class="drawer-section" style="display:flex;gap:8px;flex-wrap:wrap">
          ${wo.thirstyUrl ? `<a class="btn-primary" href="${esc(wo.thirstyUrl)}" target="_blank" rel="noopener noreferrer">Open in Thirsty ↗</a>` : ''}
          <button type="button" class="btn-secondary" id="drawerJumpEmail">Draft Email for this WO →</button>
        </div>
        <div class="drawer-section">
          <h3>Schedule Signals</h3>
          <div class="fact-grid">
            <div class="fact-box"><span>FORM Q24 (Requested)</span><strong>${esc(wo.formQ24 ? formatDisplayDate(wo.formQ24) : 'Not set')}</strong></div>
            <div class="fact-box"><span>SP Activity Date</span><strong>${esc(wo.spActivityDate ? formatDisplayDate(wo.spActivityDate) : 'Not scheduled')}</strong></div>
            <div class="fact-box"><span>Customer Confirmed</span><strong>${wo.confirmedAppointment ? 'Yes ✓' : 'No (Unconfirmed)'}</strong></div>
            <div class="fact-box"><span>Thirsty Status</span><strong>${esc(wo.status)}</strong></div>
          </div>
        </div>
        <div class="drawer-section">
          <h3>Assignment & Identity</h3>
          <div class="fact-grid">
            <div class="fact-box"><span>Thirsty Owner</span><strong>${esc(wo.owner)}</strong></div>
            <div class="fact-box"><span>Assigned SP</span><strong>${esc(wo.assignedSpName || wo.agentCode || 'Unassigned')}</strong></div>
            <div class="fact-box"><span>Store # / ACN</span><strong>${esc(wo.storeNumber)} / ${esc(wo.acn || 'Missing')}</strong></div>
            <div class="fact-box"><span>Package Scope</span><strong>${esc(wo.packageCode ? `${wo.packageCode} · ${wo.packageLabel}` : (wo.installType || 'Standard'))}</strong></div>
            <div class="fact-box"><span>Intake Source</span><strong>${wo.intakeSource === 'thirsty_direct' ? 'Standard Inbound (Thirsty)' : 'FORM.com Request'}</strong></div>
          </div>
        </div>
        ${Array.isArray(wo.milestones) && wo.milestones.length ? `
        <div class="drawer-section">
          <h3>Thirsty Milestones (${wo.milestones.filter(m => m.completed).length}/${wo.milestones.length} Complete)</h3>
          <ul class="milestone-checklist">
            ${wo.milestones.map(m => `
              <li class="${m.completed ? 'ms-done' : 'ms-open'}">
                <span class="ms-icon">${m.completed ? '✓' : '○'}</span>
                <span class="ms-name">${esc(m.name)}</span>
                ${m.dueDate ? `<span class="ms-due">${esc(formatDisplayDate(m.dueDate))}</span>` : ''}
              </li>
            `).join('')}
          </ul>
        </div>` : ''}
        <div class="drawer-section">
          <h3>Recommended Provider Contacts</h3>
          <div class="fact-box">
            <span>${esc(wo.recipients.source)}</span>
            <strong>${wo.recipients.to.length ? esc(wo.recipients.to.join('; ')) : 'Blank (verify in Outlook)'}</strong>
          </div>
        </div>
        ${wo.notes ? `<div class="drawer-section"><h3>Source Notes</h3><div class="fact-box"><strong>${esc(wo.notes)}</strong></div></div>` : ''}
      `;
      drawerBody.querySelector('#drawerJumpEmail')?.addEventListener('click', () => {
        state.drawerMode = 'email';
        renderDrawer();
      });
    } else if (state.drawerMode === 'email') {
      renderWorkOrderEmailForm(wo);
    } else {
      renderCustomerTrackerTab(wo);
    }
  }

  async function renderCustomerTrackerTab(wo) {
    let tracker = wo.customerTracker ?? {eligible: false, heldReason: 'No released customer tracker binding.'};
    if ((!tracker.eligible || !tracker.trackerUrl) && typeof options.resolveCustomerBinding === 'function' && wo.caseKey) {
      drawerBody.innerHTML = `<p style="color:var(--text-muted);font-size:13px">Unlocking verified customer tracker binding for <strong>${esc(wo.storeName)}</strong>…</p>`;
      try {
        tracker = await options.resolveCustomerBinding(wo.caseKey);
      } catch (err) {
        tracker = {
          eligible: false,
          heldReason: err?.message || 'No released customer tracker binding for this project yet.',
        };
      }
      if (state.selectedWoId !== wo.id || state.drawerMode !== 'customer') return;
    }
    if (!tracker.eligible || !tracker.trackerUrl) {
      drawerBody.innerHTML = `
        <div class="action-callout" style="border-left-color:var(--blocked-bd);background:var(--blocked-glass)">
          <strong style="color:var(--blocked-fg)">Customer Tracker — Held</strong>
          <p>${esc(tracker.heldReason || 'This project has no released customer tracker binding yet. Internal notes and unverified links are never exposed.')}</p>
        </div>
        <div class="drawer-section">
          <h3>Store Scope</h3>
          <div class="fact-grid">
            <div class="fact-box"><span>Store</span><strong>${esc(wo.storeName)}</strong></div>
            <div class="fact-box"><span>FORM Case Key</span><strong>${esc(wo.caseKey || 'Unlinked')}</strong></div>
          </div>
        </div>
      `;
      return;
    }

    const firstName = tracker.contactName ? tracker.contactName.split(' ')[0] : 'there';
    const subject = tracker.subject || `Coca-Cola Equipment Update — ${wo.storeName}`;
    const bodyPlain = tracker.bodyPlain || [
      `Hi ${firstName},`,
      '',
      `Here is your private project status link for ${wo.storeName}. This link is designed to help provide you with updates as workorders are entered into the system. Keep it handy if you have questions along the way.`,
      '',
      tracker.trackerUrl,
      '',
      'Please note that additional work orders may exist for this location. Reply directly if you have any questions.',
      '',
      'Best,',
    ].join('\n');
    const bodyHtml = tracker.bodyHtml || [
      `<p>Hi ${esc(firstName)},</p>`,
      `<p>Here is your private project status link for <strong>${esc(wo.storeName)}</strong>. This link is designed to help provide you with updates as workorders are entered into the system. Keep it handy if you have questions along the way.</p>`,
      `<p><a href="${esc(tracker.trackerUrl)}">View Your Arby's Equipment Milestone Tracker ↗</a></p>`,
      '<p>Please note that additional work orders may exist for this location. Reply directly if you have any questions.</p>',
      '<p>Best,</p>',
    ].join('\n');

    drawerBody.innerHTML = `
      <div class="email-form">
        <div class="drawer-section">
          <h3>Unique Customer Tracker URL</h3>
          <input id="custTrackerUrl" type="text" readonly value="${esc(tracker.trackerUrl)}">
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
            <button type="button" class="btn-secondary" id="custCopyLink">Copy Tracker Link</button>
            <a class="btn-secondary" href="${esc(tracker.trackerUrl)}" target="_blank" rel="noopener noreferrer">Open Tracker ↗</a>
          </div>
          <p class="copy-feedback" id="custLinkStatus" role="status" aria-live="polite"></p>
        </div>
        <label>Customer Primary Contact (To)
          <input id="custToInput" type="text" value="${esc(tracker.contactEmail || '')}" placeholder="Verify FORM Primary Contact">
        </label>
        <p class="recipient-hint">Scoped strictly to this store project. Internal notes, pricing, provider contacts, and Thirsty links are excluded.</p>
        <label>Subject
          <input id="custSubjectInput" type="text" value="${esc(subject)}">
        </label>
        <div class="drawer-section">
          <h3>Customer Email Preview</h3>
          <div class="email-preview-box">${bodyHtml}</div>
        </div>
        <button type="button" class="btn-primary" id="custCopyOpen">Copy Customer Draft &amp; Open Outlook ↗</button>
        <p class="copy-feedback" id="custDraftStatus" role="status" aria-live="polite"></p>
      </div>
    `;

    drawerBody.querySelector('#custCopyLink')?.addEventListener('click', async () => {
      const el = drawerBody.querySelector('#custLinkStatus');
      try {
        await navigator.clipboard.writeText(tracker.trackerUrl);
        el.textContent = 'Unique customer tracker link copied!';
      } catch {
        drawerBody.querySelector('#custTrackerUrl')?.select();
        el.textContent = 'Link selected — press Ctrl+C to copy.';
      }
    });

    drawerBody.querySelector('#custCopyOpen')?.addEventListener('click', async () => {
      const el = drawerBody.querySelector('#custDraftStatus');
      try {
        await copyEmailToClipboard({html: bodyHtml, plainText: bodyPlain, linkCount: 1});
        const url = buildOutlookComposeUrl(
          drawerBody.querySelector('#custToInput')?.value ?? '',
          drawerBody.querySelector('#custSubjectInput')?.value ?? subject
        );
        window.open(url, '_blank', 'noopener,noreferrer');
        el.textContent = 'Copied customer draft & opened Outlook. Press Ctrl+V in body and verify before sending.';
      } catch (err) {
        el.textContent = err?.message || 'Could not open Outlook; verify recipient email.';
      }
    });
  }

  function renderWorkOrderEmailForm(wo) {
    const kind = state.templateKind === 'auto'
      ? (wo.type.toLowerCase() === 'installation' ? 'parts' : 'followup')
      : state.templateKind;
    const prepared = buildUniversalWorkOrderEmail(wo, {
      asOfDate: model.asOfDate,
      sourceMode: 'charted',
      templateKind: kind,
    });

    drawerBody.innerHTML = `
      <div class="email-form">
        <label>Email Template
          <select id="emailTemplateSelect">
            <option value="parts" ${kind === 'parts' ? 'selected' : ''}>Provider Parts Email (6 clickable myCoke links)</option>
            <option value="followup" ${kind === 'followup' ? 'selected' : ''}>Work Order Scheduling / Status Follow-Up</option>
          </select>
        </label>
        <label>To (Install Manager + Planner — CC stays blank)
          <input id="emailToInput" type="text" value="${esc(prepared.to.join('; '))}" placeholder="Enter provider emails in Outlook if blank">
        </label>
        <p class="recipient-hint">${esc(prepared.recipientNote)}</p>
        <label>Subject
          <input id="emailSubjectInput" type="text" value="${esc(prepared.subject)}">
        </label>
        <div class="drawer-section">
          <h3>Message Preview ${prepared.linkCount === 6 ? '(6 Clickable myCoke Links ✓)' : ''}</h3>
          <div class="email-preview-box">${prepared.html}</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn-primary" id="emailCopyAndOpen">Copy Body &amp; Open Outlook ↗</button>
          <button type="button" class="btn-secondary" id="emailCopyOnly">Copy Body Only</button>
        </div>
        <p class="copy-feedback" id="emailCopyStatus" role="status" aria-live="polite"></p>
        <details style="margin-top:12px">
          <summary style="cursor:pointer;font-size:12px;font-weight:600;color:var(--text-muted)">Plain-text fallback (Ctrl+C)</summary>
          <textarea id="emailPlainFallback" rows="8" readonly>${esc(prepared.plainText)}</textarea>
        </details>
      </div>
    `;

    drawerBody.querySelector('#emailTemplateSelect')?.addEventListener('change', (e) => {
      state.templateKind = e.target.value;
      renderDrawer();
    });

    const statusEl = drawerBody.querySelector('#emailCopyStatus');
    const getTo = () => drawerBody.querySelector('#emailToInput')?.value ?? '';
    const getSubject = () => drawerBody.querySelector('#emailSubjectInput')?.value ?? prepared.subject;

    drawerBody.querySelector('#emailCopyOnly')?.addEventListener('click', async () => {
      try {
        const mode = await copyEmailToClipboard(prepared);
        statusEl.textContent = mode === 'html+plain'
          ? 'Copied rich message (with clickable links)! Paste into Outlook.'
          : 'Copied plain text message! Paste into Outlook.';
      } catch {
        statusEl.textContent = 'Clipboard blocked — open Plain-text fallback below and press Ctrl+C.';
      }
    });

    drawerBody.querySelector('#emailCopyAndOpen')?.addEventListener('click', async () => {
      try {
        const mode = await copyEmailToClipboard(prepared);
        const url = buildOutlookComposeUrl(getTo(), getSubject());
        window.open(url, '_blank', 'noopener,noreferrer');
        statusEl.textContent = mode === 'html+plain'
          ? 'Copied rich message & opened Outlook (To + Subject prefilled). Press Ctrl+V in body and verify before sending.'
          : 'Copied plain text & opened Outlook. Press Ctrl+V in body and verify before sending.';
      } catch (err) {
        statusEl.textContent = err?.message || 'Check recipient formatting or copy from the plain-text fallback below.';
      }
    });
  }

  function renderManualEmailForm() {
    drawerBody.innerHTML = `
      <div class="email-form">
        <label>Work Order Number (5–12 digits)
          <input id="manualWoNum" type="text" placeholder="e.g. 9100999" value="9100999">
        </label>
        <label>SP Agent Code
          <input id="manualAgent" type="text" placeholder="e.g. Z99 or F32" value="Z99">
        </label>
        <label>Template
          <select id="manualTplKind">
            <option value="parts">Provider Parts Email (6 clickable myCoke links)</option>
            <option value="followup">General Work Order Follow-Up</option>
          </select>
        </label>
        <p class="recipient-hint">Manual entries keep To blank so you confirm recipients directly in Outlook.</p>
        <div id="manualPreviewWrap"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
          <button type="button" class="btn-primary" id="manualCopyOpen">Copy Body &amp; Open Outlook ↗</button>
        </div>
        <p class="copy-feedback" id="manualStatus" role="status" aria-live="polite"></p>
      </div>
    `;

    let currentPrepared = null;
    const refreshManual = () => {
      const woNum = drawerBody.querySelector('#manualWoNum')?.value.trim() ?? '';
      const agent = drawerBody.querySelector('#manualAgent')?.value.trim() ?? '';
      const kind = drawerBody.querySelector('#manualTplKind')?.value ?? 'parts';
      const wrap = drawerBody.querySelector('#manualPreviewWrap');
      try {
        currentPrepared = buildUniversalWorkOrderEmail(
          {number: woNum, agentCode: agent, type: kind === 'parts' ? 'Installation' : 'Work Order'},
          {asOfDate: model.asOfDate, sourceMode: 'manual', templateKind: kind}
        );
        wrap.innerHTML = `<div class="email-preview-box">${currentPrepared.html}</div>`;
      } catch (err) {
        currentPrepared = null;
        wrap.innerHTML = `<p class="recipient-hint" style="color:var(--overdue-fg)">${esc(err.message)}</p>`;
      }
    };

    ['#manualWoNum', '#manualAgent', '#manualTplKind'].forEach(sel => {
      drawerBody.querySelector(sel)?.addEventListener('input', refreshManual);
      drawerBody.querySelector(sel)?.addEventListener('change', refreshManual);
    });
    refreshManual();

    drawerBody.querySelector('#manualCopyOpen')?.addEventListener('click', async () => {
      const statusEl = drawerBody.querySelector('#manualStatus');
      if (!currentPrepared) {
        statusEl.textContent = 'Enter a valid 5–12 digit WO # and SP agent code first.';
        return;
      }
      try {
        await copyEmailToClipboard(currentPrepared);
        const url = buildOutlookComposeUrl('', currentPrepared.subject);
        window.open(url, '_blank', 'noopener,noreferrer');
        statusEl.textContent = 'Copied full message & opened Outlook (blank To). Paste with Ctrl+V and add verified recipients.';
      } catch {
        statusEl.textContent = 'Clipboard blocked — copy the preview text manually.';
      }
    });
  }

  function render() {
    const {projects, kpis} = filterOpsModel(model, state);
    if (kpiStrip) {
      renderKpiStrip(kpiStrip, kpis, state.problem, (problemKey) => {
        state.problem = problemKey;
        render();
      });
    }
    if (board) {
      renderGanttBoard(board, {
        projects,
        startDate: state.startDate,
        endDate: state.endDate,
        zoom: state.zoom,
        todayIso: model.todayIso,
        selectedWoId: state.selectedWoId,
        compactMode: state.compactMode,
        expandedStoreKeys: state.expandedStoreKeys,
      }, {
        onSelectWo: (woId) => {
          state.selectedWoId = woId;
          state.drawerMode = 'detail';
          state.templateKind = 'auto';
          render();
          renderDrawer();
        },
        onToggleStore: (storeKey) => {
          if (state.expandedStoreKeys.has(storeKey)) {
            state.expandedStoreKeys.delete(storeKey);
          } else {
            state.expandedStoreKeys.add(storeKey);
          }
          render();
        },
      });
    }
  }

  // Event listeners
  searchInput?.addEventListener('input', (e) => { state.search = e.target.value; render(); });
  ownerSelect?.addEventListener('change', (e) => { state.owner = e.target.value; savePrefs(state); render(); });
  sourceSelect?.addEventListener('change', (e) => { state.source = e.target.value; savePrefs(state); render(); });
  installTypeSelect?.addEventListener('change', (e) => { state.installType = e.target.value; savePrefs(state); render(); });
  llcSelect?.addEventListener('change', (e) => { state.llc = e.target.value; savePrefs(state); render(); });
  sortSelect?.addEventListener('change', (e) => { state.sortBy = e.target.value; savePrefs(state); render(); });
  compactToggle?.addEventListener('click', () => {
    state.compactMode = !state.compactMode;
    state.expandedStoreKeys.clear();
    compactToggle.classList.toggle('active', state.compactMode);
    compactToggle.setAttribute('aria-pressed', String(state.compactMode));
    savePrefs(state);
    render();
  });
  copyDigestBtn?.addEventListener('click', async () => {
    const {projects} = filterOpsModel(model, state);
    const text = buildActionDigestText(projects, {
      todayIso: model.todayIso,
      owner: state.owner,
      source: state.source,
      problem: state.problem,
    });
    const orig = copyDigestBtn.textContent;
    try {
      await navigator.clipboard.writeText(text);
      copyDigestBtn.textContent = 'Copied Digest ✓';
    } catch {
      copyDigestBtn.textContent = 'Copy Failed';
    }
    setTimeout(() => { copyDigestBtn.textContent = orig; }, 2200);
  });
  startInput?.addEventListener('change', (e) => {
    state.startDate = e.target.value;
    state.preset = 'custom';
    document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
    render();
  });
  endInput?.addEventListener('change', (e) => {
    state.endDate = e.target.value;
    state.preset = 'custom';
    document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
    render();
  });
  zoomSelect?.addEventListener('change', (e) => { state.zoom = e.target.value; savePrefs(state); render(); });
  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  });
  exportBtn?.addEventListener('click', () => {
    const {projects} = filterOpsModel(model, state);
    downloadExcelCsv(projects, {
      startDate: state.startDate,
      endDate: state.endDate,
      strictCutoff: false,
    });
  });
  manualEmailBtn?.addEventListener('click', () => {
    state.drawerMode = 'manual';
    renderDrawer();
  });
  drawerClose?.addEventListener('click', () => {
    state.selectedWoId = null;
    state.drawerMode = 'detail';
    drawer.hidden = true;
    render();
  });
  drawerTabDetail?.addEventListener('click', () => {
    state.drawerMode = 'detail';
    renderDrawer();
  });
  drawerTabEmail?.addEventListener('click', () => {
    state.drawerMode = 'email';
    renderDrawer();
  });
  drawerTabCustomer?.addEventListener('click', () => {
    state.drawerMode = 'customer';
    renderDrawer();
  });
  classicToggle?.addEventListener('click', () => {
    if (options.onToggleClassic) options.onToggleClassic();
  });

  if (shell) shell.hidden = false;
  render();
  return {model, state, render};
}
