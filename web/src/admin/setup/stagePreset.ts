// The simplest way for members to get shifts: one open window, first come first served, from now until
// the evening before the period starts. Offered with one tap where a period has no stage yet and
// in the first-period guide; worked out at the moment it is chosen, so it never starts in the past.
import { addDays, instantOf, type Stage } from '@shift-grid/rules';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** The window closes the evening before the first day, so the board is settled before it starts. */
const CLOSES_AT = '20:00';
/** A window shorter than this would be gone before the members see it. */
const SHORTEST_MS = 12 * HOUR_MS;

type PeriodDates = { startDate: string; endDate: string };
type Start = Pick<PeriodDates, 'startDate'>;
type ManualStage = Extract<Stage, { method: 'manual' }>;
type OpenStage = Extract<Stage, { method: 'open' }>;

/** The admins assign everyone from the same start until the period's last day ends. */
export function manualStagePreset(period: PeriodDates, now: number, timeZone: string): ManualStage {
  const open = openStagePreset(period, now, timeZone);
  return {
    v: 1,
    id: open.id,
    method: 'manual',
    startsAt: open.startsAt,
    endsAt: Math.max(open.endsAt, instantOf(addDays(period.endDate, 1), '00:00', timeZone)),
    params: {},
  };
}

export function openStagePreset(period: Start, now: number, timeZone: string): OpenStage {
  const startsAt = Math.ceil(now / HOUR_MS) * HOUR_MS;
  const eve = instantOf(addDays(period.startDate, -1), CLOSES_AT, timeZone);
  return {
    v: 1,
    id: `s-${crypto.randomUUID().slice(0, 8)}`,
    method: 'open',
    startsAt,
    endsAt: eve - startsAt >= SHORTEST_MS ? eve : startsAt + DAY_MS,
    params: { perMemberCap: null },
  };
}
