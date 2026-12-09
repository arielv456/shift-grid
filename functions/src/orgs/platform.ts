// The super-admin's actions: create an org from the suggested template with an invite for its first
// admin, disable or enable an org, and list the orgs. The super-admin sees no org content: the list
// carries a name, a status and a member count, nothing else.
import { createHash } from 'node:crypto';
import type {
  DocumentReference,
  Firestore,
  QueryDocumentSnapshot,
  Transaction,
} from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import {
  DEFAULT_TIMEZONE,
  name,
  parseInvite,
  parseOrg,
  suggestedRules,
  suggestedSettings,
  TEMPLATE_CATEGORIES,
  wallClock,
} from '@shift-grid/rules';
import { z } from 'zod';
import { fillHolidays } from '../holidays/fill.ts';
import he from '../i18n/he.json';
import { createInvite, DEFAULT_INVITE_DAYS, emailInput } from '../invites/store.ts';
import { addAudit, type AuditInput } from '../lib/audit.ts';
import { errorKind } from '../lib/error-kind.ts';
import { withPlatformAdmin, type Answer, type PlatformAdminContext } from '../lib/callable.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';

const timezone = z
  .string()
  .refine((value) => Intl.supportedValuesOf('timeZone').includes(value))
  .default(DEFAULT_TIMEZONE);
const orgId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const MAX_EARLIER_INVITES = 50;

type Ref = DocumentReference;
/** The super-admin's transaction at the instant it acts; they are a member of no org. */
type Platform = { transaction: Transaction; db: Firestore; uid: string; now: number };

const platformAt = (transaction: Transaction, base: PlatformAdminContext): Platform => ({
  transaction,
  db: base.deps.db,
  uid: base.caller.uid,
  now: base.deps.now(),
});

/** An audit entry for what the super-admin did, in the org it was done to. */
function auditByPlatform(
  platform: Platform,
  inOrg: string,
  entry: Omit<AuditInput, 'actorUid' | 'actorMemberId'>,
): void {
  const { transaction, db, uid, now } = platform;
  addAudit(transaction, db, inOrg, now, { ...entry, actorUid: uid, actorMemberId: null });
}

/** The invite for an org's first admin: one use, to one address. */
const firstAdminInvite = (platform: Platform, forOrg: string, email: string) =>
  createInvite(platform.transaction, platform.db, {
    orgId: forOrg,
    kind: 'firstAdmin',
    memberId: null,
    email,
    role: 'admin',
    createdBy: platform.uid,
    now: platform.now,
    days: DEFAULT_INVITE_DAYS,
    maxUses: 1,
  });

/** The same request always names the same org, so a repeated call can't create a second one. */
function orgIdFor(uid: string, requestId: string): string {
  return createHash('sha256').update(`${uid}:${requestId}`).digest('base64url').slice(0, 20);
}

export type CreateOrgAnswer = Answer<{
  orgId: string;
  /** The first admin's invite token — given once; `null` when this is a repeat of an earlier call. */
  inviteToken: string | null;
}>;

const createInput = z.object({ name, timezone, firstAdminEmail: emailInput });
type CreateInput = z.infer<typeof createInput>;
type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];
/** The org being created: its ID, its document and its template categories' documents. */
type NewOrg = { id: string; orgRef: Ref; categoryRefs: Ref[]; input: CreateInput };

export const createOrg = withPlatformAdmin({
  input: createInput,
  rateLimit: GENERAL_LIMIT,
  handler: (base, input) => createOrgAs(base, input),
});

async function createOrgAs(
  { caller, deps, requestId }: PlatformAdminContext,
  input: CreateInput,
): Promise<CreateOrgAnswer> {
  const { db } = deps;
  const now = deps.now();
  const created = newOrgOf(db, orgIdFor(caller.uid, requestId), input);
  const inviteToken = await db.runTransaction((transaction) =>
    createIn({ transaction, db, uid: caller.uid, now }, created),
  );
  const year = Number(wallClock(now, input.timezone).date.slice(0, 4));
  await fillFirstHolidays(db, created.id, year);
  return { ok: true, orgId: created.id, inviteToken };
}

function newOrgOf(db: Firestore, id: string, input: CreateInput): NewOrg {
  const orgRef = db.doc(`orgs/${id}`);
  const categoryRefs = TEMPLATE_CATEGORIES.map(() => orgRef.collection('categories').doc());
  return { id, orgRef, categoryRefs, input };
}

async function createIn(platform: Platform, created: NewOrg): Promise<string | null> {
  if ((await platform.transaction.get(created.orgRef)).exists) return null;
  createOrgDoc(platform, created);
  createCategories(platform, created);
  const { id, input } = created;
  const invite = firstAdminInvite(platform, id, input.firstAdminEmail);
  const params = { timezone: input.timezone, inviteId: invite.inviteId };
  auditByPlatform(platform, id, { action: 'org.create', params });
  return invite.token;
}

function createOrgDoc({ transaction, now }: Platform, { id, orgRef, categoryRefs, input }: NewOrg) {
  transaction.create(orgRef, {
    v: 1,
    orgId: id,
    name: input.name,
    timezone: input.timezone,
    timezoneLocked: false,
    status: 'active',
    createdAt: new Date(now),
    terms: he.template.terms,
    settings: suggestedSettings(),
    defaultRules: suggestedRules(templateCategoryIds(categoryRefs), he.template.quota),
  });
}

/** The template's rules name its categories by the IDs they get in this org. */
function templateCategoryIds(categoryRefs: Ref[]): Parameters<typeof suggestedRules>[0] {
  const categoryId = (key: TemplateCategory['key']): string => {
    const index = TEMPLATE_CATEGORIES.findIndex((category) => category.key === key);
    return categoryRefs[index]?.id ?? key;
  };
  return {
    day: categoryId('day'),
    evening: categoryId('evening'),
    night: categoryId('night'),
    shabbatHoliday: categoryId('shabbatHoliday'),
  };
}

function createCategories({ transaction }: Platform, { id, categoryRefs }: NewOrg): void {
  TEMPLATE_CATEGORIES.forEach((category, order) => {
    const ref = categoryRefs[order];
    if (ref) transaction.create(ref, categoryDoc(id, category, order));
  });
}

const categoryDoc = (inOrg: string, category: TemplateCategory, order: number) => ({
  v: 1,
  orgId: inOrg,
  name: he.template.category[category.key],
  kind: category.kind,
  order,
  system: category.system,
  archivedAt: null,
});

/**
 * Outside the transaction on purpose: it is safe to repeat and adds only missing dates. A failure
 * here must not cost the answer, which carries the only copy of the invite token: the calendar is filled
 * again by the yearly run, and the admins can add dates by hand.
 */
async function fillFirstHolidays(db: Firestore, newOrgId: string, year: number): Promise<void> {
  try {
    await fillHolidays(db, newOrgId, year);
  } catch (error) {
    logger.error('holiday fill failed for a new org', { orgId: newOrgId, error: errorKind(error) });
  }
}

export type InviteFirstAdminAnswer = Answer<{ inviteToken: string }, 'NOT_FOUND' | 'HAS_ADMIN'>;

const reinviteInput = z.object({ orgId, firstAdminEmail: emailInput });
type ReinviteInput = z.infer<typeof reinviteInput>;

/**
 * A new invite for the first admin of an org that has none — the first one expired, went to the
 * wrong address or was used by another account. Earlier first-admin invites stop working.
 */
export const inviteFirstAdmin = withPlatformAdmin({
  input: reinviteInput,
  rateLimit: GENERAL_LIMIT,
  handler: (base, input) =>
    base.deps.db.runTransaction((transaction) => reinviteIn(platformAt(transaction, base), input)),
});

async function reinviteIn(
  platform: Platform,
  input: ReinviteInput,
): Promise<InviteFirstAdminAnswer> {
  const orgRef = platform.db.doc(`orgs/${input.orgId}`);
  if (!(await platform.transaction.get(orgRef)).exists) return { ok: false, code: 'NOT_FOUND' };
  if (await hasActiveAdmin(platform.transaction, orgRef)) return { ok: false, code: 'HAS_ADMIN' };
  await retireFirstAdminInvites(platform, orgRef);
  const invite = firstAdminInvite(platform, input.orgId, input.firstAdminEmail);
  const params = { inviteId: invite.inviteId };
  auditByPlatform(platform, input.orgId, { action: 'invite.firstAdmin', params });
  return { ok: true, inviteToken: invite.token };
}

async function hasActiveAdmin(transaction: Transaction, orgRef: Ref): Promise<boolean> {
  const admins = await transaction.get(
    orgRef
      .collection('members')
      .where('status', '==', 'active')
      .where('role', '==', 'admin')
      .limit(1),
  );
  return !admins.empty;
}

async function retireFirstAdminInvites({ transaction, db }: Platform, orgRef: Ref): Promise<void> {
  const earlier = await transaction.get(
    orgRef.collection('invites').where('kind', '==', 'firstAdmin').limit(MAX_EARLIER_INVITES),
  );
  for (const doc of earlier.docs) {
    transaction.delete(db.doc(`inviteTokens/${parseInvite(doc.data()).tokenHash}`));
    transaction.update(doc.ref, { active: false, email: null });
  }
}

export type SetOrgStatusAnswer = Answer<object, 'NOT_FOUND'>;

const statusInput = z.object({ orgId, status: z.enum(['active', 'disabled']) });
type StatusInput = z.infer<typeof statusInput>;

export const setOrgStatus = withPlatformAdmin({
  input: statusInput,
  rateLimit: GENERAL_LIMIT,
  handler: (base, input) =>
    base.deps.db.runTransaction((transaction) => setStatusIn(platformAt(transaction, base), input)),
});

async function setStatusIn(platform: Platform, input: StatusInput): Promise<SetOrgStatusAnswer> {
  const ref = platform.db.doc(`orgs/${input.orgId}`);
  const snap = await platform.transaction.get(ref);
  if (!snap.exists) return { ok: false, code: 'NOT_FOUND' };
  const before = parseOrg(snap.data()).status;
  if (before === input.status) return { ok: true };
  platform.transaction.update(ref, { status: input.status });
  const change = { before: { status: before }, after: { status: input.status } };
  auditByPlatform(platform, input.orgId, { action: 'org.setStatus', ...change });
  return { ok: true };
}

const MAX_ORGS_LISTED = 200;

type OrgSummary = {
  orgId: string;
  name: string;
  status: 'active' | 'disabled';
  activeMembers: number;
  /** Join requests waiting: live on the usage screen. */
  pendingJoins: number;
};
export type ListOrgsAnswer = Answer<{ orgs: OrgSummary[] }>;

export const listOrgs = withPlatformAdmin({
  input: z.object({}),
  rateLimit: GENERAL_LIMIT,
  handler: async ({ deps }): Promise<ListOrgsAnswer> => {
    const snap = await deps.db.collection('orgs').orderBy('name').limit(MAX_ORGS_LISTED).get();
    return { ok: true, orgs: await Promise.all(snap.docs.map(summaryOf)) };
  },
});

async function summaryOf(doc: QueryDocumentSnapshot): Promise<OrgSummary> {
  const org = parseOrg(doc.data());
  const members = doc.ref.collection('members');
  const [active, pending] = await Promise.all([
    members.where('status', '==', 'active').count().get(),
    members.where('status', '==', 'pending').count().get(),
  ]);
  return {
    orgId: doc.id,
    name: org.name,
    status: org.status,
    activeMembers: active.data().count,
    pendingJoins: pending.data().count,
  };
}
