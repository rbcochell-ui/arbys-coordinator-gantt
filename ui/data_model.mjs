// Normalizes decrypted snapshotData into an actionable Coordinator Operations model.
// Computes plain-English problem flags, next actions, date-range filtering, and
// Thirsty Owner filtering (always retaining sibling visits under matching stores).

const SNAPSHOT_RE =
  /<script type="application\/json" id="snapshotData">([\s\S]*?)<\/script>/gu;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/u;

export const PACKAGE_LABELS = Object.freeze({
  '897': 'Drive Thru + Back Room',
  '678': 'Full Conversion',
  '690': 'Lobby + Back Room',
  '692': 'Single Drive-Thru Dispenser',
  '694': 'Single Lobby Dispenser',
  '675': 'No Equipment',
  'FILTER': 'Water Filter (3M IC 46364)',
});

export function formatInstallType(packageCode, packageLabel, branch = '', workOrders = []) {
  const code = String(packageCode ?? '').trim().toUpperCase();
  const label = String(packageLabel ?? '').trim();
  const hasFilter = code === 'FILTER' ||
    label.toLowerCase().includes('filter') ||
    workOrders.some(w => String(w?.type ?? '').toLowerCase().includes('filter'));
  if (hasFilter) return 'Water Filter (3M IC 46364)';
  if (code && (label || PACKAGE_LABELS[code])) {
    return `${code} · ${label || PACKAGE_LABELS[code]}`;
  }
  if (label) return label;
  if (String(branch).toLowerCase() === 'new_store') {
    return '678 · Full Conversion (New Store)';
  }
  return 'Existing Store Refresh';
}

export function normalizeLlcLabel(rawProject) {
  const raw = String(
    rawProject?.llcGroup || rawProject?.ownershipType || rawProject?.franchisee || ''
  ).trim();
  return raw || 'Unclassified LLC';
}

export function isActiveProgramDate(iso) {
  return typeof iso === 'string' && ISO_DATE_RE.test(iso) && iso >= '2026-01-01' && iso <= '2027-12-31';
}

export function parseIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

export function formatDisplayDate(iso) {
  if (typeof iso !== 'string' || !ISO_DATE_RE.test(iso)) return iso || '';
  const [yyyy, mm, dd] = iso.split('-');
  return `${mm}-${dd}-${yyyy}`;
}

export function addDaysIso(baseIso, deltaDays) {
  const ms = parseIsoDate(baseIso);
  if (ms === null) return null;
  const d = new Date(ms);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function normalizeAgentCode(raw) {
  if (typeof raw !== 'string') return '';
  const token = raw.trim().split(/[-_\s]/u)[0]?.trim().toUpperCase() ?? '';
  return /^[A-Z][A-Z0-9]{0,9}$/u.test(token) ? token : '';
}

export function extractSnapshot(htmlOrObj) {
  if (htmlOrObj && typeof htmlOrObj === 'object' && Array.isArray(htmlOrObj.projects)) {
    return htmlOrObj;
  }
  if (typeof htmlOrObj !== 'string') {
    throw new Error('Snapshot source unavailable');
  }
  const matches = [...htmlOrObj.matchAll(SNAPSHOT_RE)];
  if (matches.length !== 1) throw new Error('Snapshot JSON not found in chart');
  const parsed = JSON.parse(matches[0][1]);
  if (!parsed || !Array.isArray(parsed.projects)) {
    throw new Error('Invalid snapshot structure');
  }
  return parsed;
}

export function isCompletedStatus(status, wo = null, todayIso = null) {
  if (wo?.effectiveCompleted === true || wo?.allMilestonesComplete === true) return true;
  const actualMs = parseIsoDate(wo?.actualCompletionDate || wo?.nativeFields?.['Actual Activity Completion']);
  const todayMs = parseIsoDate(todayIso);
  if (actualMs !== null && todayMs !== null && actualMs <= todayMs) return true;
  const s = String(status ?? '').toLowerCase();
  if (s.includes('closeout')) return false;
  return s.includes('complete') || s.includes('closed') || s.includes('cancel');
}

export function isHoldFlag(wo) {
  const h = wo?.nativeFields?.Hold;
  const s = String(wo?.status ?? '').toLowerCase();
  return h === true || h === 1 || h === '1' || s.includes('hold');
}

export function isGiveBackFlag(wo) {
  const s = `${wo?.status ?? ''} ${wo?.nativeFields?.['SP Status'] ?? ''}`.toLowerCase();
  return s.includes('give back');
}

/**
 * Classifies a work order into a single primary operational problem state
 * and a crisp, plain-English next action so coordinators never decode dots.
 */
export function classifyWorkOrder(wo, project, todayIso) {
  const todayMs = parseIsoDate(todayIso);
  const spMs = parseIsoDate(wo.spActivityDate);
  const complete = isCompletedStatus(wo.status, wo, todayIso);
  const onHold = isHoldFlag(wo);
  const giveBack = isGiveBackFlag(wo);
  const missingIdentity = !project.formStore && !wo.woStore && !wo.acn;

  if (complete) {
    return {
      problemKey: 'complete',
      severity: 5,
      badge: 'Complete',
      nextAction: 'No action needed',
      reason: `Status: ${wo.status}`,
      isGiveBack: false,
    };
  }
  if (giveBack) {
    return {
      problemKey: 'blocked',
      severity: 0,
      badge: 'Give Back',
      nextAction: 'Reassign service provider in Thirsty',
      reason: `Provider requested Give Back (${wo.status}). Reassign SP and lock new date.`,
      isGiveBack: true,
    };
  }
  const statusLow = String(wo.status ?? '').toLowerCase();
  if (wo.pendingAcCloseout || statusLow.includes('closeout')) {
    return {
      problemKey: 'unconfirmed',
      severity: 2,
      badge: 'Pending AC Closeout',
      nextAction: 'Call store to verify work & complete AC Closeout in Thirsty',
      reason: `Field work completed (${wo.spActivityDate ? formatDisplayDate(wo.spActivityDate) : 'date logged'}); awaiting AC store verification call.`,
      isGiveBack: false,
    };
  }
  if (missingIdentity) {
    return {
      problemKey: 'blocked',
      severity: 1,
      badge: 'Missing Store / ACN',
      nextAction: 'Verify store address & set up ACN',
      reason: 'Store number and ACN are missing (imported as Unknown).',
      isGiveBack: false,
    };
  }
  if (onHold) {
    return {
      problemKey: 'blocked',
      severity: 1,
      badge: 'On Hold',
      nextAction: 'Clear hold / verify capital waiver in Thirsty',
      reason: wo.notes || 'Work order is flagged On Hold.',
      isGiveBack: false,
    };
  }
  if (spMs !== null && todayMs !== null && spMs < todayMs) {
    const daysLate = Math.round((todayMs - spMs) / 86_400_000);
    return {
      problemKey: 'overdue',
      severity: 0,
      badge: `Overdue ${daysLate}d`,
      nextAction: wo.type === 'Installation'
        ? 'Confirm parts & reschedule in Thirsty'
        : 'Follow up with provider & update SP date',
      reason: `SP Activity Date (${formatDisplayDate(wo.spActivityDate)}) is ${daysLate} day(s) past due.`,
      isGiveBack: false,
    };
  }
  if (spMs === null) {
    return {
      problemKey: 'needs_scheduling',
      severity: 2,
      badge: 'Needs Date',
      nextAction: 'Request SP Activity Date from provider',
      reason: project.formQ24
        ? `FORM Q24 requested ${formatDisplayDate(project.formQ24)}; no SP Activity Date set.`
        : 'No SP Activity Date posted in Thirsty yet.',
      isGiveBack: false,
    };
  }
  if (!wo.confirmedAppointment) {
    const daysOut = todayMs !== null ? Math.round((spMs - todayMs) / 86_400_000) : null;
    if (daysOut !== null && daysOut <= 14) {
      return {
        problemKey: 'unconfirmed',
        severity: 2,
        badge: 'Unconfirmed Appt',
        nextAction: wo.type === 'Installation'
          ? 'Email provider parts & confirm appointment with store'
          : 'Confirm appointment with provider & store',
        reason: `Scheduled in ${daysOut} day(s) (${formatDisplayDate(wo.spActivityDate)}) without customer confirmation.`,
        isGiveBack: false,
      };
    }
  }
  return {
    problemKey: 'on_track',
    severity: 4,
    badge: wo.confirmedAppointment ? 'Confirmed' : 'Scheduled',
    nextAction: wo.confirmedAppointment ? 'Monitor execution' : 'Confirm ahead of window',
    reason: wo.confirmedAppointment
      ? `Confirmed appointment on ${formatDisplayDate(wo.spActivityDate)}.`
      : `Scheduled for ${formatDisplayDate(wo.spActivityDate)}.`,
    isGiveBack: false,
  };
}

export function resolveRecipients(wo, project, providerDirectory = {}) {
  const agentCode = normalizeAgentCode(
    wo.assignedSpAgentCode || wo.nativeFields?.['Assigned SP - Name'] || ''
  );
  // First check verified store+ACN linkage candidate embedded on the WO
  const cand = wo.providerContactCandidate;
  if (cand?.state === 'two_source_file_candidate' &&
      cand.installManagerEmail && cand.plannerEmail) {
    const storeLinked = Boolean(project.formStore) && wo.woStore === project.formStore;
    const addressLinked = cand.matchMethod === 'exact_address_acn_agent' &&
      cand.storeNumberStillMissing === true && Boolean(wo.acn);
    if (storeLinked || addressLinked) {
      const unique = [...new Set([
        cand.installManagerEmail.trim().toLowerCase(),
        cand.plannerEmail.trim().toLowerCase(),
      ])];
      return {
        to: unique,
        cc: [],
        source: 'Verified linkage (Install Manager + Planner)',
        verified: true,
      };
    }
  }
  // Secondary check: directory lookup only when Store # + ACN are present
  const dirEntry = agentCode ? providerDirectory[agentCode] : null;
  if (dirEntry && project.formStore && wo.acn &&
      dirEntry.installManagerEmail && dirEntry.plannerEmail) {
    const unique = [...new Set([
      dirEntry.installManagerEmail.trim().toLowerCase(),
      dirEntry.plannerEmail.trim().toLowerCase(),
    ])];
    return {
      to: unique,
      cc: [],
      source: `Excel SP Directory (${agentCode} — ${dirEntry.providerName || 'Provider'})`,
      verified: true,
    };
  }
  return {
    to: [],
    cc: [],
    source: agentCode
      ? `No verified store/ACN match for ${agentCode} — enter To manually in Outlook`
      : 'No SP agent code — enter To manually in Outlook',
    verified: false,
  };
}

export function extractThirstyOrigin(htmlOrObj) {
  if (typeof htmlOrObj === 'string') {
    const lightning = htmlOrObj.match(/https:\/\/[a-z0-9-]+\.lightning\.force\.com/iu);
    if (lightning) return lightning[0];
    const mySf = htmlOrObj.match(/https:\/\/([a-z0-9-]+)\.my\.salesforce\.com/iu);
    if (mySf) return `https://${mySf[1]}.lightning.force.com`;
  }
  if (htmlOrObj && typeof htmlOrObj === 'object' && typeof htmlOrObj.thirstyBaseUrl === 'string') {
    return htmlOrObj.thirstyBaseUrl.replace(/\/+$/u, '');
  }
  return '';
}

export function buildOpsModel(htmlOrObj, todayOverride = null) {
  const snapshot = extractSnapshot(htmlOrObj);
  const thirstyOrigin = extractThirstyOrigin(htmlOrObj) || extractThirstyOrigin(snapshot);
  const todayIso = parseIsoDate(todayOverride) ? todayOverride
    : (parseIsoDate(snapshot.asOfDate) ? snapshot.asOfDate : new Date().toISOString().slice(0, 10));
  const providerDirectory = snapshot.providerDirectory ?? {};
  const owners = new Set();
  const installTypes = new Set();
  const llcGroups = new Set();
  const projects = [];
  const allWorkOrders = [];

  for (const rawProject of snapshot.projects) {
    const rawWos = (rawProject.cases ?? []).flatMap(c => c?.workOrders ?? []);
    const installType = formatInstallType(
      rawProject.packageCode, rawProject.packageLabel, rawProject.branch, rawWos
    );
    const llcGroup = normalizeLlcLabel(rawProject);
    const rawFormQ24 = parseIsoDate(rawProject.formQ24)
      ? rawProject.formQ24
      : (parseIsoDate(rawProject.requestedDate) ? rawProject.requestedDate : null);
    const formQ24 = isActiveProgramDate(rawFormQ24) ? rawFormQ24 : null;
    installTypes.add(installType);
    llcGroups.add(llcGroup);

    const workOrders = [];
    for (const oneCase of (rawProject.cases ?? [])) {
      for (const wo of (oneCase.workOrders ?? [])) {
        const agentCode = normalizeAgentCode(
          wo.assignedSpAgentCode || wo.nativeFields?.['Assigned SP - Name'] || ''
        );
        const owner = String(wo.owner || wo.nativeFields?.['Owner: Full Name'] || wo.nativeFields?.['Thirsty Owner'] || 'Unassigned').trim();
        if (owner) owners.add(owner);
        const projForClassify = {...rawProject, formQ24};
        const classification = classifyWorkOrder(wo, projForClassify, todayIso);
        const recipients = resolveRecipients(wo, rawProject, providerDirectory);
        const normalizedWo = {
          id: wo.id,
          shortId: typeof wo.id === 'string' ? wo.id.slice(0, 15) : '',
          number: String(wo.number ?? ''),
          caseNumber: String(oneCase.caseNumber ?? ''),
          caseKey: rawProject.caseKey ?? '',
          storeNumber: rawProject.formStore || wo.woStore || 'Unknown',
          storeName: rawProject.storeName || (rawProject.formStore ? `Arby's #${rawProject.formStore}` : 'Unknown Store'),
          city: rawProject.city || '',
          state: rawProject.state || '',
          acn: wo.acn || wo.nativeFields?.ACN || '',
          packageCode: rawProject.packageCode || '',
          packageLabel: rawProject.packageLabel || PACKAGE_LABELS[rawProject.packageCode] || '',
          installType,
          llcGroup,
          type: wo.type || 'Work Order',
          status: wo.status || 'Unknown',
          owner,
          agentCode,
          assignedSpName: wo.assignedSpName || wo.nativeFields?.['Assigned SP - Name'] || agentCode,
          formQ24,
          spActivityDate: parseIsoDate(wo.spActivityDate) ? wo.spActivityDate : null,
          confirmedAppointment: Boolean(wo.confirmedAppointment),
          onHold: isHoldFlag(wo),
          intakeSource: rawProject.intakeSource || (String(rawProject.caseKey || '').startsWith('THIRSTY:') ? 'thirsty_direct' : 'form'),
          milestones: Array.isArray(wo.milestones) ? wo.milestones : [],
          pendingAcCloseout: Boolean(wo.pendingAcCloseout),
          notes: wo.notes || wo.openMilestones || '',
          thirstyUrl: wo.thirstyUrl || wo.url || wo.recordUrl ||
            (wo.id && thirstyOrigin ? `${thirstyOrigin}/lightning/r/WorkOrder/${wo.id}/view` : ''),
          customerTracker: rawProject.customerTracker ?? {
            eligible: false,
            heldReason: 'No released customer tracker binding for this project yet.',
          },
          recipients,
          ...classification,
        };
        workOrders.push(normalizedWo);
        allWorkOrders.push(normalizedWo);
      }
    }

    // RED FLAG: FORM submission with UPCOMING requested date (>= today) and ZERO Thirsty Work Orders.
    // Past 0-WO FORM submissions (e.g. May/Sept relics) are historical/done and stay out of the active Gantt.
    const todayMs = parseIsoDate(todayIso);
    const q24Ms = parseIsoDate(formQ24);
    const isUpcomingOrRecentForm = q24Ms !== null && todayMs !== null && q24Ms >= todayMs;
    if (workOrders.length === 0 && isUpcomingOrRecentForm) {
      const syntheticId = `FORM_NO_WO_${rawProject.caseKey || rawProject.formStore || projects.length}`;
      const owner = 'Unassigned (Needs WO)';
      owners.add(owner);
      const alertWo = {
        id: syntheticId,
        shortId: syntheticId,
        number: 'NO WO YET',
        caseNumber: '',
        caseKey: rawProject.caseKey ?? '',
        storeNumber: rawProject.formStore || 'Unknown',
        storeName: rawProject.storeName || (rawProject.formStore ? `Arby's #${rawProject.formStore}` : 'Unknown Store'),
        city: rawProject.city || '',
        state: rawProject.state || '',
        acn: rawProject.acn || '',
        packageCode: rawProject.packageCode || '',
        packageLabel: rawProject.packageLabel || PACKAGE_LABELS[rawProject.packageCode] || '',
        installType,
        llcGroup,
        type: 'FORM Request (No WO)',
        status: 'No Work Order Created',
        owner,
        agentCode: '',
        assignedSpName: 'Unassigned',
        formQ24,
        spActivityDate: null,
        confirmedAppointment: false,
        onHold: false,
        intakeSource: 'form',
        milestones: [],
        pendingAcCloseout: false,
        isGiveBack: false,
        notes: rawProject.formNotes || `FORM submitted ${rawProject.formSubmittedAt || ''}. Requested service date: ${formQ24 || 'TBD'}.`,
        thirstyUrl: '',
        customerTracker: rawProject.customerTracker ?? {
          eligible: false,
          heldReason: 'FORM request received — create Thirsty Case & Work Orders first.',
        },
        recipients: {to: [], cc: [], source: 'No WO/SP assigned yet — create Work Order in Thirsty', verified: false},
        problemKey: 'overdue',
        severity: 0,
        badge: 'Needs WO Setup',
        nextAction: `Create Thirsty Case & Work Orders (FORM requested ${formQ24 ? formatDisplayDate(formQ24) : 'TBD'})`,
        reason: `FORM.com request submitted ${rawProject.formSubmittedAt ? formatDisplayDate(rawProject.formSubmittedAt) : 'recently'} with requested date ${formQ24 ? formatDisplayDate(formQ24) : 'TBD'}, but zero Thirsty work orders exist yet.`,
      };
      workOrders.push(alertWo);
      allWorkOrders.push(alertWo);
    }
    workOrders.sort((a, b) => (a.spActivityDate || '9999-99-99').localeCompare(b.spActivityDate || '9999-99-99'));
    const intakeSource = rawProject.intakeSource ||
      (String(rawProject.caseKey || '').startsWith('THIRSTY:') ? 'thirsty_direct' : 'form');
    const worstSeverity = workOrders.length
      ? Math.min(...workOrders.map(w => w.severity))
      : 5;
    const primaryProblem = workOrders.find(w => w.severity === worstSeverity) ?? null;

    // Finish-line anchor:
    // - Install-type projects with a Fire Up line everything up to Fire Up.
    // - Non-Fire-Up jobs (water filters, disconnects, standalone) end at Customer Deadline (FORM Q24) or SP Install Date.
    const fireUpWos = workOrders.filter(w => String(w.type || '').toLowerCase().includes('fire'));
    const datedFireUp = fireUpWos.filter(w => w.spActivityDate).sort((a, b) => b.spActivityDate.localeCompare(a.spActivityDate))[0] ?? null;
    const datedWos = workOrders.filter(w => w.spActivityDate).sort((a, b) => a.spActivityDate.localeCompare(b.spActivityDate));
    const latestSpDate = datedWos.length ? datedWos[datedWos.length - 1].spActivityDate : null;

    let anchorType = 'none';
    let anchorLabel = '';
    let anchorDate = null;
    if (datedFireUp) {
      anchorType = 'fire_up';
      anchorLabel = 'Fire Up';
      anchorDate = datedFireUp.spActivityDate;
    } else if (formQ24) {
      anchorType = 'customer_deadline';
      anchorLabel = 'Customer Deadline';
      anchorDate = formQ24;
    } else if (latestSpDate) {
      anchorType = 'sp_install';
      anchorLabel = 'SP Install Date';
      anchorDate = latestSpDate;
    }

    // Detect if any upstream install phase slips past the Fire Up finish line
    const slipsPastFireUp = Boolean(
      anchorType === 'fire_up' && anchorDate &&
      workOrders.some(w =>
        !String(w.type || '').toLowerCase().includes('fire') &&
        w.problemKey !== 'complete' &&
        w.spActivityDate &&
        w.spActivityDate > anchorDate
      )
    );

    const allDates = [...datedWos.map(w => w.spActivityDate), anchorDate, formQ24].filter(Boolean).sort();
    const spanStartDate = allDates.length ? allDates[0] : null;
    const spanEndDate = allDates.length ? allDates[allDates.length - 1] : null;
    const openDates = workOrders.filter(w => w.problemKey !== 'complete' && w.spActivityDate).map(w => w.spActivityDate).sort();
    const nextTargetDate = anchorDate || openDates[0] || formQ24 || '9999-99-99';

    // Exception-only field readiness badges (zero PO/billing clutter)
    const hasGiveBack = workOrders.some(w => w.isGiveBack);
    const hasPendingAc = workOrders.some(w => w.badge === 'Pending AC Closeout');
    const needsSpConfirm = workOrders.some(w =>
      w.problemKey !== 'complete' &&
      Array.isArray(w.milestones) &&
      w.milestones.some(m => !m.completed && String(m.name || '').toLowerCase().includes('sp confirm'))
    );
    const exceptionBadges = [];
    if (hasGiveBack) exceptionBadges.push({label: 'Give Back', tone: 'pill-blocked'});
    if (slipsPastFireUp) exceptionBadges.push({label: 'Slips Past Fire Up', tone: 'pill-overdue'});
    if (hasPendingAc) exceptionBadges.push({label: 'Pending AC Closeout', tone: 'pill-unconfirmed'});
    if (needsSpConfirm && !hasGiveBack) exceptionBadges.push({label: 'Needs SP Confirm', tone: 'pill-needs-date'});

    projects.push({
      caseKey: rawProject.caseKey || '',
      intakeSource,
      storeNumber: rawProject.formStore || 'Unknown',
      storeName: rawProject.storeName || (rawProject.formStore ? `Arby's #${rawProject.formStore}` : 'Unknown Store'),
      city: rawProject.city || '',
      state: rawProject.state || '',
      marketId: rawProject.marketId || '',
      ownershipType: llcGroup,
      llcGroup,
      packageCode: rawProject.packageCode || '',
      packageLabel: rawProject.packageLabel || PACKAGE_LABELS[rawProject.packageCode] || '',
      installType,
      formQ24,
      anchorType,
      anchorLabel,
      anchorDate,
      slipsPastFireUp,
      spanStartDate,
      spanEndDate,
      nextTargetDate,
      hasGiveBack,
      exceptionBadges,
      customerTracker: rawProject.customerTracker ?? {
        eligible: false,
        heldReason: 'No released customer tracker binding for this project yet.',
      },
      worstSeverity,
      primaryProblem,
      workOrders,
    });
  }

  projects.sort((a, b) => a.worstSeverity - b.worstSeverity || a.nextTargetDate.localeCompare(b.nextTargetDate) || a.storeNumber.localeCompare(b.storeNumber));

  return {
    asOfDate: snapshot.asOfDate || todayIso,
    todayIso,
    thirstyOrigin,
    thirstyReportUrl: thirstyOrigin ? `${thirstyOrigin}/lightning/r/Report/00OTN00000QmGoH2AV/view` : '',
    sources: snapshot.sources ?? {
      thirstyWoAsOf: snapshot.asOfDate || todayIso,
      formSnapshotAsOf: snapshot.asOfDate || todayIso,
      contactDirectoryAsOf: 'Embedded snapshot',
    },
    owners: [...owners].sort(),
    installTypes: [...installTypes].sort(),
    llcGroups: [...llcGroups].sort(),
    providerDirectory,
    projects,
    allWorkOrders,
  };
}

export function isActionQueueProblem(problemKey) {
  return problemKey === 'overdue' || problemKey === 'blocked' || problemKey === 'unconfirmed';
}

function compareStoreNumbers(a, b) {
  const na = Number.parseInt(String(a || '').replace(/\D+/gu, ''), 10);
  const nb = Number.parseInt(String(b || '').replace(/\D+/gu, ''), 10);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return String(a || '').localeCompare(String(b || ''));
}

/**
 * Filters projects by search, Thirsty Owner (keeping sibling WOs under matching
 * stores), intake source, install type, LLC, problem state, date range window, and sort order.
 */
export function filterOpsModel(model, filters = {}) {
  const query = String(filters.search ?? '').trim().toLowerCase();
  const owner = String(filters.owner ?? '').trim();
  const source = String(filters.source ?? '').trim(); // '' | 'form' | 'thirsty_direct' | 'give_back'
  const installType = String(filters.installType ?? '').trim();
  const llc = String(filters.llc ?? '').trim();
  const problem = String(filters.problem ?? 'all').trim();
  const sortBy = String(filters.sortBy ?? 'urgency').trim(); // 'urgency' | 'date' | 'store'
  const startMs = parseIsoDate(filters.startDate);
  const endMs = parseIsoDate(filters.endDate);

  const inRange = (iso) => {
    const ms = parseIsoDate(iso);
    if (ms === null) return false;
    if (startMs !== null && ms < startMs) return false;
    if (endMs !== null && ms > endMs) return false;
    return true;
  };

  const matchesSource = (project) => {
    if (!source) return true;
    if (source === 'form') return project.intakeSource === 'form';
    if (source === 'thirsty_direct') return project.intakeSource === 'thirsty_direct';
    if (source === 'give_back') return Boolean(project.hasGiveBack);
    return true;
  };

  const filteredProjects = [];
  for (const project of model.projects) {
    // Owner filter: match store if ANY WO belongs to selected owner,
    // retaining all sibling WOs under that store and marking matches.
    const ownerMatchesStore = !owner || project.workOrders.some(w => w.owner === owner);
    if (!ownerMatchesStore) continue;

    // Intake Source, Install Type & LLC filters
    if (!matchesSource(project)) continue;
    if (installType && project.installType !== installType) continue;
    if (llc && project.llcGroup !== llc) continue;

    // Search filter across store, city, ACN, WO #, agent code, package, LLC
    if (query) {
      const hay = [
        project.storeNumber, project.storeName, project.city, project.state,
        project.packageCode, project.packageLabel, project.installType, project.llcGroup,
        project.intakeSource === 'thirsty_direct' ? 'standard inbound thirsty' : 'form.com',
        ...project.workOrders.flatMap(w => [w.number, w.acn, w.agentCode, w.owner, w.type, w.status, w.badge]),
      ].join(' ').toLowerCase();
      if (!hay.includes(query)) continue;
    }

    // Problem filter (supports 'action_queue' = Overdue + Blocked/Give Back + Unconfirmed)
    if (problem === 'action_queue') {
      const hasAction = project.workOrders.some(w => isActionQueueProblem(w.problemKey) || w.isGiveBack);
      if (!hasAction) continue;
    } else if (problem !== 'all') {
      const hasProblem = project.workOrders.some(w => w.problemKey === problem);
      if (!hasProblem) continue;
    }

    // Date-range filter: always keep red-flag "Needs WO Setup" & "Give Back" items visible
    if (startMs !== null || endMs !== null) {
      const anyInWindow = inRange(project.formQ24) ||
        inRange(project.anchorDate) ||
        project.workOrders.some(w => inRange(w.spActivityDate));
      const hasNeedsWoSetup = project.workOrders.some(w => w.badge === 'Needs WO Setup');
      const hasGiveBack = Boolean(project.hasGiveBack);
      const hasUrgentUndated = project.workOrders.some(w =>
        !w.spActivityDate && (w.problemKey === 'needs_scheduling' || w.problemKey === 'blocked')
      );
      if (!anyInWindow && !hasNeedsWoSetup && !hasGiveBack && !(problem !== 'all' && hasUrgentUndated)) continue;
    }

    filteredProjects.push({
      ...project,
      workOrders: project.workOrders.map(w => ({
        ...w,
        highlightedForOwner: Boolean(owner) && w.owner === owner,
      })),
    });
  }

  // Sort projects according to user selection
  if (sortBy === 'date') {
    filteredProjects.sort((a, b) =>
      (a.nextTargetDate || '9999-99-99').localeCompare(b.nextTargetDate || '9999-99-99') ||
      a.worstSeverity - b.worstSeverity ||
      compareStoreNumbers(a.storeNumber, b.storeNumber)
    );
  } else if (sortBy === 'store') {
    filteredProjects.sort((a, b) => compareStoreNumbers(a.storeNumber, b.storeNumber));
  } else {
    filteredProjects.sort((a, b) =>
      a.worstSeverity - b.worstSeverity ||
      (a.nextTargetDate || '9999-99-99').localeCompare(b.nextTargetDate || '9999-99-99') ||
      compareStoreNumbers(a.storeNumber, b.storeNumber)
    );
  }

  // Compute KPI counts across the filtered scope (owner + source + installType + llc + search)
  const kpiScope = model.allWorkOrders.filter(w => {
    if (owner && w.owner !== owner) return false;
    if (source === 'form' && w.intakeSource !== 'form') return false;
    if (source === 'thirsty_direct' && w.intakeSource !== 'thirsty_direct') return false;
    if (source === 'give_back' && !w.isGiveBack) return false;
    if (installType && w.installType !== installType) return false;
    if (llc && w.llcGroup !== llc) return false;
    if (query) {
      const hay = `${w.storeNumber} ${w.storeName} ${w.number} ${w.acn} ${w.agentCode} ${w.owner} ${w.installType} ${w.llcGroup} ${w.status} ${w.badge}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  const kpis = {
    all: kpiScope.length,
    action_queue: kpiScope.filter(w => isActionQueueProblem(w.problemKey) || w.isGiveBack).length,
    overdue: kpiScope.filter(w => w.problemKey === 'overdue').length,
    blocked: kpiScope.filter(w => w.problemKey === 'blocked').length,
    unconfirmed: kpiScope.filter(w => w.problemKey === 'unconfirmed').length,
    needs_scheduling: kpiScope.filter(w => w.problemKey === 'needs_scheduling').length,
    on_track: kpiScope.filter(w => w.problemKey === 'on_track').length,
    complete: kpiScope.filter(w => w.problemKey === 'complete').length,
    give_back: kpiScope.filter(w => w.isGiveBack).length,
  };

  return {projects: filteredProjects, kpis};
}

/**
 * Builds a concise, paste-ready Teams / email morning action digest from the active filtered queue.
 */
export function buildActionDigestText(projects, meta = {}) {
  const headerDate = meta.todayIso ? formatDisplayDate(meta.todayIso) : 'Today';
  const scopeBits = [
    meta.owner ? `Owner: ${meta.owner}` : 'All Owners',
    meta.source === 'form' ? 'FORM.com Requests' : (meta.source === 'thirsty_direct' ? 'Standard Inbound' : (meta.source === 'give_back' ? 'Give Backs' : 'All Sources')),
    meta.problem && meta.problem !== 'all' ? `Queue: ${meta.problem === 'action_queue' ? 'My Action Queue' : meta.problem}` : null,
  ].filter(Boolean).join(' · ');

  const lines = [
    `Arby's Equipment Action Digest (${headerDate})`,
    `Scope: ${scopeBits} (${projects.length} store${projects.length === 1 ? '' : 's'})`,
    '',
  ];
  if (!projects.length) {
    lines.push('No stores require action in this view.');
    return lines.join('\n');
  }
  for (const p of projects) {
    const loc = [p.city, p.state].filter(Boolean).join(', ') || 'Location TBD';
    const srcTag = p.intakeSource === 'thirsty_direct' ? 'Standard Inbound' : 'FORM.com';
    const finishStr = p.anchorDate ? `${p.anchorLabel}: ${formatDisplayDate(p.anchorDate)}` : 'No Target Date';
    const primary = p.primaryProblem;
    const statusStr = primary ? primary.badge : 'On Track';
    const nextStr = primary && primary.problemKey !== 'complete' ? primary.nextAction : 'Complete';
    lines.push(`• ${p.storeName} (${loc}) [${srcTag}] — ${statusStr} | ${finishStr} | Next: ${nextStr}`);
  }
  return lines.join('\n');
}
