// The documents only functions read and write: the dispatcher's own state and the daily email counter.
import { z } from 'zod';
import { instant, localDate, V } from './common.ts';

/**
 * `platform/dispatcher`: each dispatcher step merges in its own fields, so every field may be
 * missing until that step first runs.
 */
const dispatcherState = z.object({
  v: V,
  holidaysMonth: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  remindersUntil: instant.optional(),
  staffingHour: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}$/)
    .optional(),
  /** The UTC date of the last nightly integrity check. */
  integrityDate: localDate.optional(),
  /** The UTC date of the last usage snapshot. */
  statsDate: localDate.optional(),
});
export type DispatcherState = z.infer<typeof dispatcherState>;
export const parseDispatcherState = (data: unknown): DispatcherState => dispatcherState.parse(data);
/** The state before the dispatcher has ever run. */
export const EMPTY_DISPATCHER_STATE: DispatcherState = { v: 1 };

/** `platform/counters/emailDaily/{YYYY-MM-DD}`: emails sent on that UTC day. */
const emailDaily = z.object({ v: V, sent: z.number().int().min(0) });
export type EmailDaily = z.infer<typeof emailDaily>;
export const parseEmailDaily = (data: unknown): EmailDaily => emailDaily.parse(data);

const count = z.number().int().min(0);

/** One org's numbers in a usage snapshot: counts and a date only, never a name or an ID of a person. */
const orgUsage = z.object({
  status: z.enum(['active', 'disabled']),
  members: count,
  admins: count,
  noLogin: count,
  active7: count,
  pendingJoins: count,
  /** The active period's places and the places taken; `null` when no period is active. */
  activePeriod: z.object({ places: count, taken: count }).nullable(),
  swapsThisMonth: count,
  lastAdminActionDate: localDate.nullable(),
});
export type OrgUsage = z.infer<typeof orgUsage>;

/**
 * `platform/stats/daily/{YYYY-MM-DD}`: the super-admin's nightly usage snapshot.
 * Numbers and dates only; orgs are keyed by org ID, whose name the screen takes from the live org list.
 */
const usageDaily = z.object({
  v: V,
  date: localDate,
  computedAt: instant,
  totals: z.object({
    orgsActive: count,
    orgsDisabled: count,
    orgsWaitingForAdmin: count,
    membersWithAccount: count,
    membersNoLogin: count,
    activeDay: count,
    active7: count,
    active30: count,
  }),
  orgs: z.record(z.string(), orgUsage),
  /** Across every org, the 30 days before the snapshot. */
  engagement: z.object({
    invitesSent: count,
    invitesUsed: count,
    firstPickMedianMinutes: count.nullable(),
    quotaMet: count,
    quotaMembers: count,
    swapsRequested: count,
    swapsDone: count,
    selfCancels: count,
    periodsPublished: count,
    periodsWithAuto: count,
  }),
  operations: z.object({
    failedNotifications7: count,
    /** `null` when the integrity check did not run that night. */
    integrityMismatches: count.nullable(),
  }),
});
export type UsageDaily = z.infer<typeof usageDaily>;
export const parseUsageDaily = (data: unknown): UsageDaily => usageDaily.parse(data);
