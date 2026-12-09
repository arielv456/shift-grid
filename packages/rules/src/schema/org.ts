// The organization document and the access index, the catalogue, invites and holidays.
import { z } from 'zod';
import {
  dayOfWeekSchema,
  id,
  instant,
  localDate,
  localTime,
  memberStatusSchema,
  name,
  role,
  ruleSet,
  V,
} from './common.ts';

const hours = z
  .number()
  .int()
  .min(0)
  .max(24 * 60);

export const orgSettings = z.object({
  shabbat: z.object({
    enabled: z.boolean(),
    startDow: dayOfWeekSchema,
    start: localTime,
    endDow: dayOfWeekSchema,
    end: localTime,
  }),
  holiday: z.object({ enabled: z.boolean(), eveStart: localTime, end: localTime }),
  swapApproval: z.enum(['auto', 'admin']),
  swapCutoffHours: hours,
  giveawayBelowMin: z.enum(['block', 'allow', 'admin']),
  /** `null` = not set yet: publishing is blocked. */
  selfCancelCutoffHours: hours.nullable(),
  memberReminders: z
    .array(
      z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('eveningBefore'), at: localTime }),
        z.object({ kind: z.literal('hoursBefore'), hours: hours.min(1) }),
      ]),
    )
    .max(4),
  adminEmptyAlertsHours: z.array(hours.min(1)).max(4),
  notifyQuiet: z.object({ from: localTime, to: localTime }).nullable(),
});
export type OrgSettings = z.infer<typeof orgSettings>;

export const orgTerms = z.object({ member: name, memberPlural: name });

const org = z.object({
  v: V,
  orgId: id,
  name,
  timezone: z.string().min(1).max(64),
  timezoneLocked: z.boolean(),
  status: z.enum(['active', 'disabled']),
  createdAt: instant,
  terms: orgTerms,
  settings: orgSettings,
  defaultRules: ruleSet,
});
export type Org = z.infer<typeof org>;
export const parseOrg = (data: unknown): Org => org.parse(data);

const access = z.object({ v: V, orgId: id, memberId: id, role, status: memberStatusSchema });
export type Access = z.infer<typeof access>;
export const parseAccess = (data: unknown): Access => access.parse(data);

const archivedAt = instant.nullable();

const category = z.object({
  v: V,
  orgId: id,
  name,
  kind: z.enum(['time', 'calendar']),
  order: z.number().int().min(0),
  system: z.literal('shabbatHoliday').nullable(),
  archivedAt,
});
export type Category = z.infer<typeof category>;
export const parseCategory = (data: unknown): Category => category.parse(data);

const qualification = z.object({ v: V, orgId: id, name, archivedAt });
export type Qualification = z.infer<typeof qualification>;
export const parseQualification = (data: unknown): Qualification => qualification.parse(data);

const post = z.object({
  v: V,
  orgId: id,
  name,
  requiredQualificationIds: z.array(id),
  archivedAt,
});
export type Post = z.infer<typeof post>;
export const parsePost = (data: unknown): Post => post.parse(data);

const shiftType = z.object({
  v: V,
  orgId: id,
  name,
  postId: id,
  startLocal: localTime,
  endLocal: localTime,
  timeCategoryId: id,
  daysOfWeek: z.array(dayOfWeekSchema).min(1).max(7),
  headcount: z.number().int().min(1).max(99),
  archivedAt,
});
export type ShiftType = z.infer<typeof shiftType>;
export const parseShiftType = (data: unknown): ShiftType => shiftType.parse(data);

const holiday = z.object({
  v: V,
  orgId: id,
  date: localDate,
  name,
  kind: z.enum(['erev', 'chag']),
  source: z.enum(['auto', 'manual']),
  enabled: z.boolean(),
});
export type Holiday = z.infer<typeof holiday>;
export const parseHoliday = (data: unknown): Holiday => holiday.parse(data);

export const INVITE_KINDS = ['org', 'member', 'firstAdmin'] as const;
const invite = z.object({
  v: V,
  orgId: id,
  tokenHash: z.string().min(1),
  kind: z.enum(INVITE_KINDS),
  memberId: id.nullable(),
  /** Only personal and first-admin invites carry the invitee's email. */
  email: z.string().nullable(),
  role,
  createdBy: z.string().min(1),
  createdAt: instant,
  expiresAt: instant,
  maxUses: z.number().int().min(1).nullable(),
  uses: z.number().int().min(0),
  active: z.boolean(),
});
export type Invite = z.infer<typeof invite>;
export const parseInvite = (data: unknown): Invite => invite.parse(data);

/** Why an invite can't be used right now, or null when it can. */
export function inviteProblem(
  value: Pick<Invite, 'active' | 'expiresAt' | 'maxUses' | 'uses'>,
  now: number,
): 'revoked' | 'expired' | 'full' | null {
  if (!value.active) return 'revoked';
  if (value.expiresAt <= now) return 'expired';
  if (value.maxUses !== null && value.uses >= value.maxUses) return 'full';
  return null;
}
