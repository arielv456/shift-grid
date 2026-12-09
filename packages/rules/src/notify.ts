// Delivery rules: who gets which channel, when quiet time holds a push back, how failures are retried,
// and which emails still go once the daily quota is reached. Pure: time and counts arrive as parameters.
import type { MemberPrivate } from './schema/member.ts';
import type { OutboxChannel, TemplateRule } from './schema/notify.ts';
import { addDays, instantOf, wallClock, type Instant, type LocalTime } from './time/zone.ts';

/** Retries after a failed send: 1, 5 and 30 minutes, then the entry is marked failed. */
export const RETRY_DELAYS_MS = [1, 5, 30].map((minutes) => minutes * 60 * 1000);
/** Above this many emails a day, only shift changes and admin alerts are emailed. */
export const EMAIL_DAILY_QUOTA = 400;

/** One recipient and channel of an outbox entry; the `done` list stores these. */
export const pairKey = (memberId: string, channel: string): string => `${memberId}:${channel}`;

/**
 * The member's choice for a group and channel. A group never set keeps the table's default, which is
 * on; push about the member's own shift can't be turned off.
 */
export function isChannelWanted(
  rule: TemplateRule,
  prefs: MemberPrivate['notificationPrefs'],
  channel: OutboxChannel,
): boolean {
  if (channel === 'push' && rule.isOwnShiftChange) return true;
  return prefs[rule.group]?.[channel] ?? true;
}

/** Whether an email may still go today: shift changes and admin alerts always do. */
export function isEmailWithinQuota(rule: TemplateRule, sentToday: number): boolean {
  return sentToday < EMAIL_DAILY_QUOTA || rule.isOwnShiftChange || rule.group === 'admin';
}

/**
 * Quiet time: when `now` falls inside the org's window, the instant it ends (the next `to` on the
 * org's wall clock); otherwise null. A window may cross midnight (23:00–07:00). Equal ends mean no window.
 */
export function quietTimeEnd(
  now: Instant,
  quiet: { from: LocalTime; to: LocalTime } | null,
  timeZone: string,
): Instant | null {
  if (quiet === null || quiet.from === quiet.to) return null;
  const { date, time } = wallClock(now, timeZone);
  const crossesMidnight = quiet.from > quiet.to;
  const isInside = crossesMidnight
    ? time >= quiet.from || time < quiet.to
    : time >= quiet.from && time < quiet.to;
  if (!isInside) return null;
  const endDate = time < quiet.to ? date : addDays(date, 1);
  return instantOf(endDate, quiet.to, timeZone);
}

/** The delay before the next try after `failures` failed tries, or null when the entry has failed for good. */
export function retryDelay(failures: number): number | null {
  return RETRY_DELAYS_MS[failures - 1] ?? null;
}
