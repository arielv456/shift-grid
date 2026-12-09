// The org's catalogue: categories, qualifications, posts and shift types. Items are archived, never
// deleted, because closed periods and reports refer to them. Editing a shift type affects
// only shifts generated afterwards — nothing here touches existing shifts.
import type {
  DocumentReference,
  Firestore,
  QueryDocumentSnapshot,
  Transaction,
} from 'firebase-admin/firestore';
import {
  dayOfWeekSchema,
  localTime,
  name,
  parseOrg,
  parsePeriod,
  ruleCategoryIds,
} from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs, type Acting } from '../lib/acting.ts';
import { finish, withMember, type Answer, type MemberContext } from '../lib/callable.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { refreshOpenPeriods } from '../periods/refresh.ts';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const MAX_ORDER = 999;

/** What an admin may set per kind of item. `id` absent = a new item. */
const itemInput = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('categories'),
    id: id.optional(),
    // Only time categories are made by hand; the calendar category is the system's.
    data: z.object({ name, order: z.number().int().min(0).max(MAX_ORDER) }),
  }),
  z.object({ type: z.literal('qualifications'), id: id.optional(), data: z.object({ name }) }),
  z.object({
    type: z.literal('posts'),
    id: id.optional(),
    data: z.object({ name, requiredQualificationIds: z.array(id).max(20) }),
  }),
  z.object({
    type: z.literal('shiftTypes'),
    id: id.optional(),
    data: z.object({
      name,
      postId: id,
      startLocal: localTime,
      endLocal: localTime,
      timeCategoryId: id,
      daysOfWeek: z
        .array(dayOfWeekSchema)
        .min(1)
        .max(7)
        .refine((days) => new Set(days).size === days.length),
      headcount: z.number().int().min(1).max(99),
    }),
  }),
]);
type ItemInput = z.infer<typeof itemInput>;

/** The other catalogue documents an item points to; each must exist and not be archived. */
function references(input: ItemInput): string[] {
  if (input.type === 'posts') {
    return input.data.requiredQualificationIds.map((qId) => `qualifications/${qId}`);
  }
  if (input.type === 'shiftTypes') {
    return [`posts/${input.data.postId}`, `categories/${input.data.timeCategoryId}`];
  }
  return [];
}

async function hasMissingReference(
  transaction: Transaction,
  db: Firestore,
  orgId: string,
  input: ItemInput,
): Promise<boolean> {
  const paths = references(input);
  if (paths.length === 0) return false;
  const snaps = await transaction.getAll(...paths.map((path) => db.doc(`orgs/${orgId}/${path}`)));
  const isLive = snaps.every((snap) => snap.exists && snap.get('archivedAt') === null);
  // A shift type's category must be a time category.
  const isTimeCategory =
    input.type !== 'shiftTypes' || snaps.some((snap) => snap.get('kind') === 'time');
  return !isLive || !isTimeCategory;
}

export type SaveCatalogueItemAnswer = Answer<{ id: string }, 'NOT_FOUND' | 'UNKNOWN_ID'>;

type Ref = DocumentReference;
type SaveAnswer = SaveCatalogueItemAnswer;

export const saveCatalogueItem = withMember('admin', {
  input: itemInput,
  rateLimit: GENERAL_LIMIT,
  handler: (context, input) => saveItem(context, input),
});

async function saveItem(
  context: MemberContext,
  input: ItemInput,
): Promise<SaveCatalogueItemAnswer> {
  const { db } = context.deps;
  const collection = db.collection(`orgs/${context.orgId}/${input.type}`);
  const ref = input.id === undefined ? collection.doc() : collection.doc(input.id);
  const answer = await db.runTransaction((transaction) =>
    saveItemIn(actingIn(transaction, context), input, ref),
  );
  return refreshedAfter(context, answer);
}

/** A saved or archived item changes what the open periods' checks see. */
async function refreshedAfter<A extends Answer>(context: MemberContext, answer: A): Promise<A> {
  if (answer.ok) await refreshOpenPeriods(context.deps.db, context.org, context.deps.now());
  return answer;
}

async function saveItemIn(acting: Acting, input: ItemInput, ref: Ref): Promise<SaveAnswer> {
  const { transaction, context } = acting;
  if (await hasMissingReference(transaction, context.deps.db, context.orgId, input)) {
    return { ok: false, code: 'UNKNOWN_ID' };
  }
  const isNew = input.id === undefined;
  if (!(await writeItem(acting, input, ref))) return { ok: false, code: 'NOT_FOUND' };
  auditAs(acting, { action: 'catalogue.save', params: { type: input.type, id: ref.id, isNew } });
  return finish(transaction, context, { ok: true, id: ref.id });
}

/** Whether the item was written: an edited item must still exist. */
const writeItem = (acting: Acting, input: ItemInput, ref: Ref): Promise<boolean> =>
  input.id === undefined
    ? Promise.resolve(createItem(acting, input, ref))
    : updateItem(acting.transaction, input, ref);

function createItem({ transaction, context }: Acting, input: ItemInput, ref: Ref): true {
  const category = input.type === 'categories' ? { kind: 'time', system: null } : {};
  transaction.create(ref, {
    v: 1,
    orgId: context.orgId,
    ...input.data,
    ...category,
    archivedAt: null,
  });
  return true;
}

async function updateItem(transaction: Transaction, input: ItemInput, ref: Ref): Promise<boolean> {
  const snap = await transaction.get(ref);
  if (!snap.exists) return false;
  // The system's calendar category keeps its place; only its name can change.
  const isSystem = input.type === 'categories' && snap.get('system') !== null;
  transaction.update(ref, isSystem ? { name: input.data.name } : input.data);
  return true;
}

export type ArchiveCatalogueItemAnswer = Answer<object, 'NOT_FOUND' | 'SYSTEM_ITEM' | 'IN_USE'>;

const LIVE_PERIODS = ['draft', 'scheduled', 'active', 'closed'];
const MAX_USERS = 200;

const archiveInput = z.object({
  type: z.enum(['categories', 'qualifications', 'posts', 'shiftTypes']),
  id,
  archived: z.boolean(),
});
type ArchiveInput = z.infer<typeof archiveInput>;
type ArchiveAnswer = ArchiveCatalogueItemAnswer;
/** Where to look for the item being archived. */
type Lookup = { transaction: Transaction; db: Firestore; orgId: string; itemId: string };

export const archiveCatalogueItem = withMember('admin', {
  input: archiveInput,
  rateLimit: GENERAL_LIMIT,
  handler: (context, input) => archiveItem(context, input),
});

async function archiveItem(
  context: MemberContext,
  input: ArchiveInput,
): Promise<ArchiveCatalogueItemAnswer> {
  const { db } = context.deps;
  const ref = db.doc(`orgs/${context.orgId}/${input.type}/${input.id}`);
  const answer = await db.runTransaction((transaction) =>
    archiveIn(actingIn(transaction, context), input, ref),
  );
  return refreshedAfter(context, answer);
}

async function archiveIn(acting: Acting, input: ArchiveInput, ref: Ref): Promise<ArchiveAnswer> {
  const { transaction, context, now } = acting;
  const snap = await transaction.get(ref);
  if (!snap.exists) return { ok: false, code: 'NOT_FOUND' };
  // The Shabbat/holiday category is switched off in the settings, not archived.
  if (input.type === 'categories' && snap.get('system') !== null) {
    return { ok: false, code: 'SYSTEM_ITEM' };
  }
  const lookup = { transaction, db: context.deps.db, orgId: context.orgId, itemId: input.id };
  if (input.archived && (await isInUse(lookup, input.type))) return { ok: false, code: 'IN_USE' };
  transaction.update(ref, { archivedAt: input.archived ? new Date(now) : null });
  const params = { type: input.type, id: input.id, archived: input.archived };
  auditAs(acting, { action: 'catalogue.archive', params });
  return finish(transaction, context, { ok: true });
}

const isLive = (doc: { get: (field: string) => unknown }): boolean =>
  doc.get('archivedAt') === null;

/** Is the item named by a live shift type or post, the org's default rules, or a period that is not archived? */
async function isInUse(lookup: Lookup, type: ArchiveInput['type']): Promise<boolean> {
  if (type === 'shiftTypes') return false;
  if (type === 'qualifications') return isRequiredByPost(lookup);
  const field = type === 'posts' ? 'postId' : 'timeCategoryId';
  if ((await isOnShiftType(lookup, field)) || (await isOnLiveOneOff(lookup, field))) return true;
  return type === 'categories' && (await isInRules(lookup));
}

async function isRequiredByPost({ transaction, db, orgId, itemId }: Lookup): Promise<boolean> {
  const posts = db.collection(`orgs/${orgId}/posts`);
  const requiring = posts.where('requiredQualificationIds', 'array-contains', itemId);
  return (await transaction.get(requiring.limit(MAX_USERS))).docs.some(isLive);
}

async function isOnShiftType(
  { transaction, db, orgId, itemId }: Lookup,
  field: string,
): Promise<boolean> {
  const types = db.collection(`orgs/${orgId}/shiftTypes`).where(field, '==', itemId);
  return (await transaction.get(types.limit(MAX_USERS))).docs.some(isLive);
}

/** A one-off shift has no shift type to look at: its period decides. */
async function isOnLiveOneOff(lookup: Lookup, field: string): Promise<boolean> {
  const oneOffs = await oneOffsIn(lookup, field);
  const periodIds = [...new Set(oneOffs.map((doc) => String(doc.get('periodId'))))];
  if (periodIds.length === 0) return false;
  const periods = lookup.db.collection(`orgs/${lookup.orgId}/periods`);
  const holders = await lookup.transaction.getAll(
    ...periodIds.map((periodId) => periods.doc(periodId)),
  );
  return holders.some((doc) => LIVE_PERIODS.includes(String(doc.get('status'))));
}

async function oneOffsIn(lookup: Lookup, field: string): Promise<QueryDocumentSnapshot[]> {
  const { transaction, db, orgId, itemId } = lookup;
  const query = db
    .collectionGroup('shifts')
    .where('orgId', '==', orgId)
    .where('shiftTypeId', '==', null)
    .where(field, '==', itemId)
    .limit(MAX_USERS);
  const snap = await transaction.get(query);
  // Only shifts whose path is in this org count, whatever their stored orgId says.
  return snap.docs.filter((doc) => doc.ref.path.startsWith(`orgs/${orgId}/`));
}

/** A category named by the org's default rules or by the rules of a period that is not archived. */
async function isInRules({ transaction, db, orgId, itemId }: Lookup): Promise<boolean> {
  const org = db.doc(`orgs/${orgId}`);
  const live = org.collection('periods').where('status', 'in', LIVE_PERIODS).limit(MAX_USERS);
  const [orgSnap, periods] = await Promise.all([transaction.get(org), transaction.get(live)]);
  const ruleSets = [
    parseOrg(orgSnap.data()).defaultRules,
    ...periods.docs.map((doc) => parsePeriod(doc.data()).rules),
  ];
  return ruleSets.some((rules) => ruleCategoryIds(rules).includes(itemId));
}
