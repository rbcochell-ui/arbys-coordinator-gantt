// Universal Copy-to-Outlook Email Drawer for ANY Work Order (plus Manual entry).
// Preserves the exact Provider Parts template (with all 6 clickable myCoke links)
// and Customer Milestone Update wording, while pre-filling verified Install Manager
// + Planner emails into To (leaving CC blank, and leaving To blank when unmatched).
import {PICOS_PARTS} from '../actions/parts.mjs';
import {
  buildProviderPartsTemplate,
  providerPartsClipboardPayload,
  providerOutlookHeader,
} from '../actions/provider_anytime_template.mjs';
import {writeClipboardPayload} from '../actions/clipboard_writer.mjs';
import {normalizeAgentCode} from './data_model.mjs';

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/gu, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[ch]);

/**
 * Builds an editable email template for ANY work order (Survey, Line Run,
 * Installation, Fire Up, Water Filter, etc.) or Manual WO entry.
 * Installation WOs automatically use the exact reviewed 6-link PICOS parts template.
 */
export function buildUniversalWorkOrderEmail(wo, options = {}) {
  const asOfDate = options.asOfDate || '2026-12-09';
  const sourceMode = options.sourceMode === 'manual' ? 'manual' : 'charted';
  const woNumber = String(wo?.number ?? '').trim();
  const agentCode = normalizeAgentCode(wo?.agentCode || wo?.assignedSpAgentCode || '');
  const woType = String(wo?.type || 'Installation').trim();
  const usePartsTemplate = options.templateKind === 'parts' ||
    (options.templateKind !== 'followup' && woType.toLowerCase() === 'installation');

  // Verified contacts from linkage/Excel directory (both in To, CC blank).
  // Manual or unresolved entries get blank To.
  const toList = sourceMode === 'charted' && Array.isArray(wo?.recipients?.to)
    ? wo.recipients.to
    : [];

  if (usePartsTemplate && /^[0-9]{5,12}$/u.test(woNumber) && /^[A-Z][A-Z0-9]{0,9}$/u.test(agentCode)) {
    const template = buildProviderPartsTemplate({
      workOrderNumber: woNumber,
      agentCode,
      asOfDate,
      sourceMode,
      suggestedRecipients: toList,
    });
    const payload = providerPartsClipboardPayload(template);
    return {
      templateKind: 'parts',
      to: template.to,
      cc: [],
      subject: template.subject,
      plainText: payload.plainText,
      html: payload.html,
      linkCount: payload.linkCount,
      recipientNote: sourceMode === 'manual'
        ? 'Manual entry — enter provider contacts in Outlook.'
        : (wo?.recipients?.source || 'Verify contacts before sending.'),
    };
  }

  // General work-order follow-up / scheduling template for Survey, Line Run, Fire Up, Water Filter, etc.
  const storeLabel = wo?.storeNumber && wo.storeNumber !== 'Unknown'
    ? `Arby's #${wo.storeNumber}${wo.city ? ` (${wo.city}, ${wo.state})` : ''}`
    : (wo?.storeName || "Arby's location");
  const subject = `Arby's WO ${woNumber || '[WO #]'} | ${woType} follow-up — ${storeLabel}`;
  const spLine = wo?.spActivityDate
    ? `Current SP Activity Date in Thirsty: ${wo.spActivityDate} (${wo.confirmedAppointment ? 'confirmed' : 'unconfirmed'}).`
    : 'No SP Activity Date is currently posted in Thirsty.';
  const q24Line = wo?.formQ24 ? `Customer requested date (FORM Q24): ${wo.formQ24}.` : '';
  const bodyLines = [
    'Hello,',
    '',
    `Following up on ${storeLabel} — ${woType} work order ${woNumber || '[WO #]'}${agentCode ? ` (SP agent ${agentCode})` : ''}.`,
    [spLine, q24Line].filter(Boolean).join(' '),
    '',
    wo?.nextAction && wo.nextAction !== 'No action needed'
      ? `Requested action: ${wo.nextAction}.`
      : 'Please confirm current status, scheduled date, and customer confirmation.',
    '',
    'Please reply with an updated status/confirmed date and update the work order in Thirsty.',
    '',
    'Thank you,',
  ];
  const plainText = bodyLines.join('\n');
  const html = bodyLines.map(line => line ? `<p>${escapeHtml(line)}</p>` : '').join('\n');

  return {
    templateKind: 'followup',
    to: toList,
    cc: [],
    subject,
    plainText,
    html,
    linkCount: 0,
    recipientNote: sourceMode === 'manual'
      ? 'Manual entry — enter provider contacts in Outlook.'
      : (wo?.recipients?.source || 'Verify contacts before sending.'),
  };
}

/**
 * Builds the Outlook Web compose URL with To and Subject only (never body),
 * accepting blank To for manual/unmatched entries.
 */
export function buildOutlookComposeUrl(toString, subject) {
  return providerOutlookHeader(toString, subject).url;
}

/**
 * Copies the prepared rich HTML + plain text to clipboard, falling back cleanly
 * if clipboard permissions are blocked in an embedded Teams tab.
 */
export async function copyEmailToClipboard(prepared, nav = globalThis.navigator) {
  const payload = {
    html: prepared.html,
    plainText: prepared.plainText,
    linkCount: prepared.linkCount ?? 0,
  };
  return writeClipboardPayload(
    payload,
    nav?.clipboard,
    globalThis.ClipboardItem,
    globalThis.Blob,
  );
}

export {PICOS_PARTS};
