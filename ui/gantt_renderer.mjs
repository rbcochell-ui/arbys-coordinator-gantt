// Native, high-contrast Operations Gantt Renderer.
// Renders labeled visit bars (zero cryptic dots), distinct FORM Q24 vs SP Activity Date
// vs Confirmed Appointment markers, date-range scaling, Today indicator, and Problem KPIs.
import {parseIsoDate, addDaysIso, formatDisplayDate} from './data_model.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/gu, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[ch]);

const DAY_MS = 86_400_000;

export function buildDateAxis(startIso, endIso, zoom = 'day') {
  const startMs = parseIsoDate(startIso);
  const endMs = parseIsoDate(endIso);
  if (startMs === null || endMs === null || endMs <= startMs) {
    return {startMs: 0, endMs: DAY_MS, totalDays: 1, ticks: []};
  }
  const totalDays = Math.max(1, Math.round((endMs - startMs) / DAY_MS));
  const step = zoom === 'week' || totalDays > 45 ? 7 : (totalDays > 21 ? 3 : 1);
  const ticks = [];
  for (let d = 0; d <= totalDays; d += step) {
    const iso = addDaysIso(startIso, d);
    const dt = new Date(`${iso}T12:00:00Z`);
    const label = dt.toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'});
    const dow = dt.toLocaleDateString('en-US', {weekday: 'short', timeZone: 'UTC'});
    ticks.push({
      iso,
      pct: (d / totalDays) * 100,
      label: step === 1 ? `${dow} ${label}` : label,
      isWeekend: dt.getUTCDay() === 0 || dt.getUTCDay() === 6,
    });
  }
  return {startMs, endMs, totalDays, ticks};
}

function datePct(iso, axis) {
  const ms = parseIsoDate(iso);
  if (ms === null) return null;
  const pct = ((ms - axis.startMs) / (axis.endMs - axis.startMs)) * 100;
  return Math.max(-2, Math.min(102, pct));
}

function problemClass(problemKey) {
  switch (problemKey) {
    case 'overdue': return 'pill-overdue';
    case 'blocked': return 'pill-blocked';
    case 'unconfirmed': return 'pill-unconfirmed';
    case 'needs_scheduling': return 'pill-needs-date';
    case 'complete': return 'pill-complete';
    default: return 'pill-ontrack';
  }
}

export function renderKpiStrip(container, kpis, activeProblem, onSelectProblem) {
  const cards = [
    {key: 'all', label: 'All Work Orders', count: kpis.all, tone: 'kpi-all'},
    {key: 'action_queue', label: 'My Action Queue', count: kpis.action_queue ?? 0, tone: 'kpi-action'},
    {key: 'overdue', label: 'Overdue', count: kpis.overdue, tone: 'kpi-overdue'},
    {key: 'blocked', label: 'Blocked / Give Back', count: kpis.blocked, tone: 'kpi-blocked'},
    {key: 'unconfirmed', label: 'Unconfirmed / AC', count: kpis.unconfirmed, tone: 'kpi-unconfirmed'},
    {key: 'needs_scheduling', label: 'Needs Date', count: kpis.needs_scheduling, tone: 'kpi-needs'},
    {key: 'on_track', label: 'On Track', count: kpis.on_track, tone: 'kpi-ontrack'},
    {key: 'complete', label: 'Complete', count: kpis.complete, tone: 'kpi-complete'},
  ];

  container.innerHTML = cards.map(c => `
    <button type="button"
      class="kpi-card ${c.tone} ${activeProblem === c.key ? 'active' : ''}"
      data-problem="${c.key}"
      aria-pressed="${activeProblem === c.key}">
      <span class="kpi-count">${c.count}</span>
      <span class="kpi-label">${esc(c.label)}</span>
    </button>
  `).join('');

  container.querySelectorAll('.kpi-card').forEach(btn => {
    btn.addEventListener('click', () => onSelectProblem(btn.dataset.problem));
  });
}

export function renderGanttBoard(container, state, callbacks) {
  const {
    projects, startDate, endDate, zoom, todayIso, selectedWoId,
    compactMode = false, expandedStoreKeys = new Set(),
  } = state;
  const axis = buildDateAxis(startDate, endDate, zoom);
  const todayPct = datePct(todayIso, axis);
  const showToday = todayPct !== null && todayPct >= 0 && todayPct <= 100;

  if (!projects.length) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>No stores match your current filters</h3>
        <p>Try widening the date range, clearing the search box, or switching the filter back to <strong>All Work Orders</strong> / <strong>All Sources</strong>.</p>
      </div>
    `;
    return;
  }

  const axisHeaderHtml = `
    <div class="gantt-header">
      <div class="gantt-col-store">Store / Scope / Finish Line</div>
      <div class="gantt-col-track">
        <div class="axis-ticks">
          ${axis.ticks.map(t => `
            <div class="axis-tick ${t.isWeekend ? 'weekend' : ''}" style="left:${t.pct.toFixed(2)}%">
              <span>${esc(t.label)}</span>
            </div>
          `).join('')}
        </div>
        ${showToday ? `<div class="today-badge ${todayPct < 8 ? 'align-left' : (todayPct > 92 ? 'align-right' : '')}" style="left:${todayPct.toFixed(2)}%">Today (${esc(todayIso.slice(5))})</div>` : ''}
      </div>
    </div>
  `;

  const rowsHtml = projects.map(project => {
    const storeKey = project.caseKey || project.storeNumber;
    const isCollapsed = compactMode && !expandedStoreKeys.has(storeKey);
    const primary = project.primaryProblem;
    const primaryBadge = primary
      ? `<span class="status-tag ${problemClass(primary.problemKey)}">${esc(primary.badge)}</span>`
      : '';
    const sourceChip = project.intakeSource === 'thirsty_direct'
      ? '<span class="source-chip source-inbound" title="Standard inbound Thirsty project (no FORM.com submission)">Inbound</span>'
      : '';
    const extraBadges = (project.exceptionBadges ?? [])
      .filter(b => !primary || b.label !== primary.badge)
      .slice(0, 2)
      .map(b => `<span class="status-tag ${b.tone}">${esc(b.label)}</span>`)
      .join('');
    const nextAction = primary && primary.problemKey !== 'complete'
      ? `<div class="next-action-line">Next: ${esc(primary.nextAction)}</div>`
      : '';

    const q24Pct = project.formQ24 ? datePct(project.formQ24, axis) : null;
    const showQ24 = q24Pct !== null && q24Pct >= -1 && q24Pct <= 101 &&
      !(project.anchorType === 'customer_deadline' && project.anchorDate === project.formQ24);

    // Finish-line anchor (Fire Up for installs; Customer Deadline or SP Install Date for non-Fire-Up)
    const anchorPct = project.anchorDate ? datePct(project.anchorDate, axis) : null;
    const showAnchor = anchorPct !== null && anchorPct >= -1 && anchorPct <= 101;
    const anchorClass = project.slipsPastFireUp
      ? 'finish-flag finish-slip'
      : (project.anchorType === 'fire_up' ? 'finish-flag finish-fireup' : 'finish-flag finish-deadline');

    // Phase-connector rail spanning earliest phase to finish line
    const railStartPct = project.spanStartDate ? datePct(project.spanStartDate, axis) : null;
    const railEndPct = project.spanEndDate ? datePct(project.spanEndDate, axis) : null;
    let spanRailHtml = '';
    if (railStartPct !== null && railEndPct !== null && railEndPct >= 0 && railStartPct <= 100) {
      const leftClamped = Math.max(0, Math.min(100, railStartPct));
      const rightClamped = Math.max(leftClamped, Math.min(100, railEndPct));
      const widthPct = Math.max(1.2, rightClamped - leftClamped);
      const railTone = project.slipsPastFireUp
        ? 'rail-slip'
        : (primary ? `rail-${primary.problemKey}` : 'rail-ontrack');
      spanRailHtml = `<div class="span-rail ${railTone}" style="left:${leftClamped.toFixed(2)}%;width:${widthPct.toFixed(2)}%" title="Project timeline span: ${esc(formatDisplayDate(project.spanStartDate))} → ${esc(formatDisplayDate(project.spanEndDate))}"></div>`;
    }

    // Compact summary phase dots along the rail when collapsed
    const compactDotsHtml = isCollapsed
      ? project.workOrders.map(wo => {
        const spPct = wo.spActivityDate ? datePct(wo.spActivityDate, axis) : null;
        if (spPct === null || spPct < 0 || spPct > 100) return '';
        return `<button type="button" class="compact-dot ${problemClass(wo.problemKey)}" style="left:${spPct.toFixed(2)}%" data-wo-id="${esc(wo.id)}" title="${esc(`${wo.type} (#${wo.number}) · ${formatDisplayDate(wo.spActivityDate)} · ${wo.badge}`)}"></button>`;
      }).join('')
      : '';

    const woLanes = isCollapsed ? '' : project.workOrders.map(wo => {
      const spPct = wo.spActivityDate ? datePct(wo.spActivityDate, axis) : null;
      const inBounds = spPct !== null && spPct >= -1 && spPct <= 101;
      const isSelected = wo.id === selectedWoId;
      const ownerHighlight = wo.highlightedForOwner ? 'owner-match' : '';
      const confirmIcon = wo.confirmedAppointment ? '✓ ' : '';
      const shortDate = wo.spActivityDate ? wo.spActivityDate.slice(5) : 'No Date';

      const pillHtml = inBounds
        ? `<button type="button"
             class="wo-pill ${problemClass(wo.problemKey)} ${isSelected ? 'selected' : ''} ${ownerHighlight}"
             style="left:${Math.min(84, Math.max(0, spPct)).toFixed(2)}%"
             data-wo-id="${esc(wo.id)}"
             title="${esc(`${wo.type} | WO ${wo.number} | ${wo.status} | SP Date: ${formatDisplayDate(wo.spActivityDate)} | Owner: ${wo.owner} | ${wo.reason}`)}">
             <span class="pill-type">${confirmIcon}${esc(wo.type)}</span>
             <span class="pill-meta">${esc(shortDate)} · ${esc(wo.badge)}</span>
           </button>`
        : `<button type="button"
             class="wo-pill wo-pill-unplaced ${problemClass(wo.problemKey)} ${isSelected ? 'selected' : ''} ${ownerHighlight}"
             data-wo-id="${esc(wo.id)}"
             title="${esc(`${wo.type} | WO ${wo.number} | ${wo.reason}`)}">
             <span class="pill-type">${esc(wo.type)} (WO ${esc(wo.number)})</span>
             <span class="pill-meta">${esc(wo.spActivityDate ? `Outside window: ${formatDisplayDate(wo.spActivityDate)}` : 'No SP Date')} · ${esc(wo.badge)}</span>
           </button>`;

      return `
        <div class="wo-lane">
          <div class="wo-lane-label">
            <button type="button" class="wo-link-btn" data-wo-id="${esc(wo.id)}">
              <strong>${esc(wo.type)}</strong>
              <span class="wo-num">#${esc(wo.number)}</span>
              <span class="wo-owner">${esc(wo.owner)}</span>
              ${wo.agentCode ? `<span class="wo-agent">${esc(wo.agentCode)}</span>` : ''}
            </button>
          </div>
          <div class="wo-lane-track">
            ${showToday ? `<div class="today-line" style="left:${todayPct.toFixed(2)}%"></div>` : ''}
            ${showAnchor ? `<div class="finish-line-guide ${project.slipsPastFireUp ? 'guide-slip' : ''}" style="left:${anchorPct.toFixed(2)}%"></div>` : ''}
            ${pillHtml}
          </div>
        </div>
      `;
    }).join('');

    return `
      <article class="store-card ${primary ? `store-${primary.problemKey}` : ''} ${isCollapsed ? 'is-compact' : ''}">
        <div class="store-row-header">
          <div class="gantt-col-store store-meta">
            <div class="store-title-row">
              ${compactMode ? `<button type="button" class="store-expand-btn" data-toggle-store="${esc(storeKey)}" aria-expanded="${!isCollapsed}" title="${isCollapsed ? 'Expand work orders' : 'Collapse work orders'}">${isCollapsed ? '▸' : '▾'}</button>` : ''}
              <strong>${esc(project.storeName)}</strong>
              ${sourceChip}
              ${project.installType ? `<span class="pkg-chip" title="${esc(project.installType)}">${esc(project.installType)}</span>` : ''}
              ${primaryBadge}
              ${extraBadges}
            </div>
            <div class="store-sub-row">
              <span>${esc([project.city, project.state].filter(Boolean).join(', ') || 'Address Unverified')}</span>
              ${project.ownershipType ? `<span>· ${esc(project.ownershipType)}</span>` : ''}
              ${project.anchorDate ? `<span>· ${esc(project.anchorLabel)}: <strong>${esc(formatDisplayDate(project.anchorDate))}</strong></span>` : ''}
              ${project.formQ24 && project.formQ24 !== project.anchorDate ? `<span>· FORM Q24: <strong>${esc(formatDisplayDate(project.formQ24))}</strong></span>` : ''}
              ${isCollapsed ? `<span>· ${project.workOrders.length} WO${project.workOrders.length === 1 ? '' : 's'}</span>` : ''}
            </div>
            ${nextAction}
          </div>
          <div class="gantt-col-track store-summary-track">
            ${showToday ? `<div class="today-line" style="left:${todayPct.toFixed(2)}%"></div>` : ''}
            ${spanRailHtml}
            ${compactDotsHtml}
            ${showQ24 ? `<div class="q24-marker" style="left:${Math.min(92, Math.max(8, q24Pct)).toFixed(2)}%" title="Customer Requested Date (FORM Q24): ${esc(formatDisplayDate(project.formQ24))}">◆ Q24 (${esc(project.formQ24.slice(5))})</div>` : ''}
            ${showAnchor ? `<div class="${anchorClass}" style="left:${Math.min(92, Math.max(8, anchorPct)).toFixed(2)}%" title="${esc(`${project.anchorLabel} Finish Line: ${formatDisplayDate(project.anchorDate)}`)}">${project.anchorType === 'fire_up' ? '🏁 ' : '◆ '}${esc(project.anchorLabel)} (${esc(project.anchorDate.slice(5))})</div>` : ''}
          </div>
        </div>
        ${woLanes ? `<div class="store-wo-lanes">${woLanes}</div>` : ''}
      </article>
    `;
  }).join('');

  container.innerHTML = `${axisHeaderHtml}<div class="gantt-rows">${rowsHtml}</div>`;

  container.querySelectorAll('[data-wo-id]').forEach(el => {
    el.addEventListener('click', () => callbacks.onSelectWo(el.dataset.woId));
  });
  container.querySelectorAll('[data-toggle-store]').forEach(el => {
    el.addEventListener('click', () => callbacks.onToggleStore?.(el.dataset.toggleStore));
  });
}
