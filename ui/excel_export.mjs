// Client-side Excel-compatible CSV export for charted work orders within the
// selected date window (from current date or custom start to SP Activity Date cutoff).
import {parseIsoDate} from './data_model.mjs';

function csvCell(value) {
  const s = String(value ?? '').replace(/\r?\n/gu, ' ');
  return /[",]/u.test(s) ? `"${s.replace(/"/gu, '""')}"` : s;
}

export function buildExcelCsv(projects, options = {}) {
  const startMs = parseIsoDate(options.startDate);
  const endMs = parseIsoDate(options.endDate);
  const headers = [
    'Store Number',
    'Store Name',
    'City',
    'State',
    'ACN',
    'Package Code',
    'Package Scope',
    'Ownership',
    'Case Number',
    'WO Number',
    'Native WO ID',
    'WO Type',
    'Thirsty Owner',
    'SP Agent Code',
    'Assigned SP',
    'FORM Q24',
    'SP Activity Date',
    'Confirmed Appt',
    'Status',
    'Problem Flag',
    'Next Action',
    'Source Notes',
  ];

  const rows = [headers.map(csvCell).join(',')];
  for (const project of projects) {
    for (const wo of project.workOrders) {
      if (options.strictCutoff && wo.spActivityDate) {
        const ms = parseIsoDate(wo.spActivityDate);
        if (startMs !== null && ms !== null && ms < startMs) continue;
        if (endMs !== null && ms !== null && ms > endMs) continue;
      }
      rows.push([
        wo.storeNumber,
        wo.storeName,
        wo.city,
        wo.state,
        wo.acn,
        wo.packageCode,
        wo.packageLabel,
        project.ownershipType || '',
        wo.caseNumber,
        wo.number,
        wo.id,
        wo.type,
        wo.owner,
        wo.agentCode,
        wo.assignedSpName,
        wo.formQ24 || '',
        wo.spActivityDate || '',
        wo.confirmedAppointment ? 'Yes' : 'No',
        wo.status,
        wo.badge,
        wo.nextAction,
        wo.notes,
      ].map(csvCell).join(','));
    }
  }
  return '\uFEFF' + rows.join('\r\n');
}

export function downloadExcelCsv(projects, options = {}) {
  const csv = buildExcelCsv(projects, options);
  const blob = new Blob([csv], {type: 'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const stamp = options.endDate || new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Arbys_Coordinator_Gantt_Cutoff_${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
