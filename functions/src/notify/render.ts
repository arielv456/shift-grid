// The text of a notification, rendered when it is sent: the outbox holds a template key and IDs,
// and the names come from the documents as they are now. A push may show on a lock screen, so it never
// carries a member's name (only the email to admins about a member who left does).
import {
  formatDateRange,
  formatDayDate,
  formatTimeRange,
  type OutboxEntry,
} from '@shift-grid/rules';
import { format, type MessageValues } from '../i18n/messages.ts';

/** What the templates may show, looked up when sending. */
export type RenderContext = {
  orgName: string;
  periodName: string | null;
  postName: string | null;
  /** The member a `member.left` entry is about; used in email only. */
  memberName: string | null;
  /** Where the notification leads: the site plus the screen it is about. */
  link: string;
};

export type PushText = { title: string; body: string; link: string };
export type EmailText = { subject: string; text: string; html: string };

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');
const asNumber = (value: unknown): number => (typeof value === 'number' ? value : 0);

/** Values every channel may show: the org, the period, and the shift's day, hours and post. */
function sharedValues(entry: OutboxEntry, context: RenderContext): MessageValues {
  const { params } = entry;
  // Numbers (counts, hours) go to the copy as they are, under their own names.
  const numbers = Object.entries(params).filter(
    (pair): pair is [string, number] => typeof pair[1] === 'number',
  );
  return {
    ...Object.fromEntries(numbers),
    org: context.orgName,
    period: context.periodName ?? '',
    post: context.postName ?? '',
    count: asNumber(params.removedShifts),
    time: asText(params.time),
    ...whenValues(params),
  };
}

/** The shift's day and hours, and the period's range, as each is shown; absent when not given. */
function whenValues(params: OutboxEntry['params']): MessageValues {
  const values: MessageValues = {};
  const date = asText(params.date);
  if (date !== '') values.day = formatDayDate(date);
  const startLocal = asText(params.startLocal);
  if (startLocal !== '') values.hours = formatTimeRange(startLocal, asText(params.endLocal));
  const start = asText(params.startDate);
  const end = asText(params.endDate);
  if (start !== '' && end !== '') values.range = formatDateRange(start, end);
  return values;
}

export function renderPush(entry: OutboxEntry, context: RenderContext): PushText {
  const values = sharedValues(entry, context);
  const key = `notify.${entry.template}.push`;
  return {
    title: format(`${key}.title`, values),
    body: format(`${key}.body`, values),
    link: context.link,
  };
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${String(char.charCodeAt(0))};`);
}

/** Hebrew, right to left, a plain-text body plus a link to the site. */
export function renderEmail(entry: OutboxEntry, context: RenderContext): EmailText {
  const values = { ...sharedValues(entry, context), name: context.memberName ?? '' };
  const key = `notify.${entry.template}.email`;
  const subject = format(`${key}.subject`, values);
  const body = format(`${key}.body`, values);
  const link = format('notify.link');
  const footer = format('notify.footer');
  const text = `${body}\n\n${link}: ${context.link}\n\n${footer}\n`;
  return { subject, text, html: emailHtml(body, { text: link, href: context.link }, footer) };
}

function emailHtml(body: string, link: { text: string; href: string }, footer: string): string {
  return [
    '<!doctype html><html lang="he" dir="rtl"><body dir="rtl" style="text-align:start">',
    `<p>${escapeHtml(body)}</p>`,
    `<p><a href="${escapeHtml(link.href)}">${escapeHtml(link.text)}</a></p>`,
    `<p style="color:#6b6b6b;font-size:13px">${escapeHtml(footer)}</p>`,
    '</body></html>',
  ].join('');
}
