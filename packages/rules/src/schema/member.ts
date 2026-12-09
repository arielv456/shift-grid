// Members, and the documents that belong to a user rather than to an org.
import { z } from 'zod';
import { id, instant, localDate, memberStatusSchema, name, role, V } from './common.ts';

const member = z.object({
  v: V,
  orgId: id,
  /** `null` = a no-login member the admins manage. */
  uid: z.string().min(1).nullable(),
  displayName: name,
  role,
  status: memberStatusSchema,
  joinedAt: instant,
  leftAt: instant.nullable(),
  archived: z.boolean(),
});
export type MemberDoc = z.infer<typeof member>;
export const parseMember = (data: unknown): MemberDoc => member.parse(data);

/** Preference groups. */
export const NOTIFICATION_GROUPS = ['turns', 'myShifts', 'swaps', 'admin'] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];
const channelPrefs = z.object({ push: z.boolean(), email: z.boolean() });
/** The member's choices per group; a group not listed gets every channel. */
export const notificationPrefs = z.partialRecord(z.enum(NOTIFICATION_GROUPS), channelPrefs);

/** A phone as people type it: digits with an optional leading plus, spaces and dashes removed on save. */
export const phone = z.string().regex(/^\+?\d{7,15}$/);

const memberPrivate = z.object({
  v: V,
  orgId: id,
  email: z.string().nullable(),
  phone: phone.nullable(),
  qualificationIds: z.array(id),
  restrictionCategoryIds: z.array(id),
  notificationPrefs,
});
export type MemberPrivate = z.infer<typeof memberPrivate>;
export const parseMemberPrivate = (data: unknown): MemberPrivate => memberPrivate.parse(data);

const memberAdminNote = z.object({
  v: V,
  orgId: id,
  note: z.string().max(2000),
  updatedBy: z.string().min(1),
  updatedAt: instant,
});
export type MemberAdminNote = z.infer<typeof memberAdminNote>;
export const parseMemberAdminNote = (data: unknown): MemberAdminNote => memberAdminNote.parse(data);

const user = z.object({
  v: V,
  displayName: z.string(),
  email: z.string(),
  photoURL: z.string().nullable(),
  createdAt: instant,
  lastOrgId: id.nullable(),
  /** The UTC date the user last opened the app: only the date, for counting active users. */
  lastActiveDate: localDate.nullable().default(null),
  theme: z.enum(['system', 'light', 'dark']),
  locale: z.literal('he'),
});
export type UserDoc = z.infer<typeof user>;
export const parseUser = (data: unknown): UserDoc => user.parse(data);

/** `users/{uid}/memberships/{orgId}`: "my orgs" without a cross-org query; written together with `access`. */
const membership = z.object({
  v: V,
  memberId: id,
  role,
  status: memberStatusSchema,
  orgName: name,
});
export type Membership = z.infer<typeof membership>;
export const parseMembership = (data: unknown): Membership => membership.parse(data);

/** `users/{uid}/calendarFeed/current`: the live calendar token's hash; the token is never stored. */
const calendarFeed = z.object({
  v: V,
  tokenHash: z.string().regex(/^[0-9a-f]{64}$/),
  createdAt: instant,
});
export type CalendarFeed = z.infer<typeof calendarFeed>;
export const parseCalendarFeed = (data: unknown): CalendarFeed => calendarFeed.parse(data);

/** `calTokens/{tokenHash}`: the public feed's lookup from a token's hash to its user. */
const calToken = z.object({ v: V, uid: id, createdAt: instant });
export type CalToken = z.infer<typeof calToken>;
export const parseCalToken = (data: unknown): CalToken => calToken.parse(data);

export const DEVICE_PLATFORMS = ['ios', 'android', 'desktop'] as const;

/** `users/{uid}/devices/{deviceId}`: where a push goes, the Firebase installation. */
const device = z.object({
  v: V,
  installationId: z.string().regex(/^[A-Za-z0-9_:-]{8,256}$/),
  platform: z.enum(DEVICE_PLATFORMS),
  createdAt: instant,
  lastSeenAt: instant,
});
export type DeviceDoc = z.infer<typeof device>;
export const parseDevice = (data: unknown): DeviceDoc => device.parse(data);
