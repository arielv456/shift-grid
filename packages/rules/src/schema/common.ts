// Building blocks shared by every document schema. Stored instants are Firestore Timestamps; the web
// and the Admin SDK have different Timestamp classes, so a schema accepts anything with `toMillis()` and
// hands the rest of the code a plain UTC-millisecond number.
import { z } from 'zod';

/** The current schema version of every document type. */
export const V = z.literal(1);

type TimestampLike = { toMillis: () => number };
const isTimestampLike = (value: unknown): value is TimestampLike =>
  typeof value === 'object' &&
  value !== null &&
  'toMillis' in value &&
  typeof value.toMillis === 'function';

/** A stored instant → UTC milliseconds. */
export const instant = z.union([
  z.number().int(),
  z.custom<TimestampLike>(isTimestampLike).transform((value) => value.toMillis()),
]);

/** A local date in the org's time zone, 'YYYY-MM-DD'. */
export const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** A local wall-clock time, 'HH:MM' (24h). */
export const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/** A day of the week, 0 = Sunday. */
export const dayOfWeekSchema = z.number().int().min(0).max(6);
/** A Firestore document ID as this app creates them. */
export const id = z.string().min(1).max(128);
/** A name typed by a person: trimmed, one line, never empty. */
export const name = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\n\r]*$/);

export const ROLES = ['admin', 'member'] as const;
export const role = z.enum(ROLES);
export type Role = z.infer<typeof role>;

export const MEMBER_STATUSES = ['pending', 'active', 'left'] as const;
export const memberStatusSchema = z.enum(MEMBER_STATUSES);
export type MemberStatusName = z.infer<typeof memberStatusSchema>;

const limit = z.object({
  min: z.number().int().min(0).nullable(),
  max: z.number().int().min(0).nullable(),
});
const selector = z.array(id).min(1);

/** A period's rule set: total, quotas, rest hours and no-consecutive rules. */
export const ruleSet = z.object({
  v: V,
  total: limit,
  quotas: z.array(
    z.object({ id, label: name, selector, min: limit.shape.min, max: limit.shape.max }),
  ),
  restHours: z.number().int().min(0).max(168),
  noConsecutive: z.array(z.object({ id, selector })),
});
