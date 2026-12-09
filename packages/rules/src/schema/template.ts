// The suggested template a new org starts from. Everything here is only a starting
// value the admins can change, except the self-cancel cutoff, which has no suggestion on purpose.
import type { RuleSet } from '../types.ts';
import type { OrgSettings } from './org.ts';

export const DEFAULT_TIMEZONE = 'Asia/Jerusalem';

/** Friday and Saturday as days of the week (0 = Sunday). */
const FRIDAY = 5;
const SATURDAY = 6;

export function suggestedSettings(): OrgSettings {
  return {
    shabbat: { enabled: true, startDow: FRIDAY, start: '14:00', endDow: SATURDAY, end: '20:00' },
    holiday: { enabled: true, eveStart: '14:00', end: '20:00' },
    swapApproval: 'auto',
    swapCutoffHours: 12,
    giveawayBelowMin: 'block',
    selfCancelCutoffHours: null,
    memberReminders: suggestedReminders(),
    adminEmptyAlertsHours: [48, 24],
    notifyQuiet: { from: '23:00', to: '07:00' },
  };
}

const suggestedReminders = (): OrgSettings['memberReminders'] => [
  { kind: 'eveningBefore', at: '20:00' },
  { kind: 'hoursBefore', hours: 2 },
];

/** The four categories of the template; the caller supplies their document IDs. */
export type TemplateCategoryIds = {
  day: string;
  evening: string;
  night: string;
  shabbatHoliday: string;
};

/** The template's categories in display order, as (key, kind) pairs; names come from the copy file. */
export const TEMPLATE_CATEGORIES = [
  { key: 'day', kind: 'time', system: null },
  { key: 'evening', kind: 'time', system: null },
  { key: 'night', kind: 'time', system: null },
  { key: 'shabbatHoliday', kind: 'calendar', system: 'shabbatHoliday' },
] as const;

/**
 * Example: exactly 2 shifts; at most one day shift; at least one evening or night; at most one
 * Shabbat/holiday; 8 hours of rest; never two nights in a row. `labels` are the quota names in the org's language.
 */
export function suggestedRules(ids: TemplateCategoryIds, labels: TemplateLabels): RuleSet {
  return {
    v: 1,
    total: { min: 2, max: 2 },
    quotas: [
      quota('q-day', labels.day, [ids.day], null, 1),
      quota('q-evening-night', labels.eveningOrNight, [ids.evening, ids.night], 1, null),
      quota('q-shabbat-holiday', labels.shabbatHoliday, [ids.shabbatHoliday], null, 1),
    ],
    restHours: 8,
    noConsecutive: [{ id: 'nc-night', selector: [ids.night] }],
  };
}

export type TemplateLabels = { day: string; eveningOrNight: string; shabbatHoliday: string };

type Quota = RuleSet['quotas'][number];

const quota = (
  id: string,
  label: string,
  selector: string[],
  min: number | null,
  max: number | null,
): Quota => ({ id, label, selector, min, max });
