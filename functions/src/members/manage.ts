// An admin's work on the member list: add a no-login member, edit a member, remove one.
// The audit entry of an edit names the fields that changed and the role, never a name, a phone or a
// memberPrivate value such as restrictions.
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import { name, parseMember, phone, role, type Role } from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs } from '../lib/acting.ts';
import { finish, withMember, type Answer, type MemberContext } from '../lib/callable.ts';
import { createMember, setLink, type NewMember } from '../lib/membership.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { refreshOpenPeriods } from '../periods/refresh.ts';
import { renameInOpenPeriods } from './erase.ts';
import { memberIdInput } from './join-requests.ts';
import { isLastAdmin, removeMembership, type RemovalAnswer } from './removal.ts';

const MAX_IDS = 50;
const ids = z.array(memberIdInput).max(MAX_IDS);
/** A phone as typed: spaces, dashes and brackets are dropped before it is checked. */
export const phoneInput = z.preprocess(
  (value) => (typeof value === 'string' ? value.replace(/[\s()-]/g, '') : value),
  phone,
);

export type AddMemberAnswer = Answer<{ memberId: string }>;

const addInput = z.object({ displayName: name, phone: phoneInput.nullable().default(null) });

/** One no-login member being added, in the admin's transaction. */
type Adding = {
  transaction: Transaction;
  context: MemberContext;
  input: z.infer<typeof addInput>;
  memberRef: DocumentReference;
};

function addIn({ transaction, context, input, memberRef }: Adding): AddMemberAnswer {
  const { db } = context.deps;
  createMember(transaction, db, memberRef.id, newMemberOf(context, input.displayName));
  if (input.phone !== null) {
    const privateRef = db.doc(`orgs/${context.orgId}/memberPrivate/${memberRef.id}`);
    transaction.update(privateRef, { phone: input.phone });
  }
  auditAs(actingIn(transaction, context), { action: 'member.add', memberIds: [memberRef.id] });
  return finish(transaction, context, { ok: true, memberId: memberRef.id });
}

const newMemberOf = (context: MemberContext, displayName: string): NewMember => ({
  orgId: context.orgId,
  uid: null,
  displayName,
  role: 'member',
  status: 'active',
  email: null,
  now: context.deps.now(),
});

/** A no-login member: a record the admins manage and assign; it can be linked to an account later. */
export const addMember = withMember('admin', {
  input: addInput,
  rateLimit: GENERAL_LIMIT,
  handler: async (context, input): Promise<AddMemberAnswer> => {
    const { db } = context.deps;
    const memberRef = db.collection(`orgs/${context.orgId}/members`).doc();
    const answer = await db.runTransaction((transaction) =>
      Promise.resolve(addIn({ transaction, context, input, memberRef })),
    );
    await refreshOpenPeriods(db, context.org, context.deps.now());
    return answer;
  },
});

/** Which of the IDs are not live documents of the collection. */
async function unknownIds(
  transaction: Transaction,
  db: Firestore,
  collection: string,
  wanted: string[],
): Promise<string[]> {
  if (wanted.length === 0) return [];
  const snaps = await transaction.getAll(...wanted.map((id) => db.doc(`${collection}/${id}`)));
  return wanted.filter((_, index) => {
    const snap = snaps[index];
    return !snap?.exists || snap.get('archivedAt') !== null;
  });
}

export type UpdateMemberAnswer = Answer<
  object,
  'NOT_FOUND' | 'LAST_ADMIN' | 'UNKNOWN_ID' | 'NO_ACCOUNT'
>;
type Reply = UpdateMemberAnswer;

const updateInput = z.object({
  memberId: memberIdInput,
  displayName: name.optional(),
  role: role.optional(),
  phone: phoneInput.nullable().optional(),
  qualificationIds: ids.optional(),
  restrictionCategoryIds: ids.optional(),
});
type UpdateInput = z.infer<typeof updateInput>;

/** One admin's edit of a member, in their transaction. */
type Updating = {
  transaction: Transaction;
  context: MemberContext;
  input: UpdateInput;
  memberRef: DocumentReference;
  privateRef: DocumentReference;
};

type StoredMember = ReturnType<typeof parseMember>;
type Change = Record<string, unknown>;
type Refusing = Promise<Reply | null>;

async function updateIn(updating: Updating): Promise<Reply> {
  const [memberSnap, privateSnap] = await updating.transaction.getAll(
    updating.memberRef,
    updating.privateRef,
  );
  if (!memberSnap?.exists || !privateSnap?.exists) return { ok: false, code: 'NOT_FOUND' };
  const member = parseMember(memberSnap.data());
  if (member.status === 'left') return { ok: false, code: 'NOT_FOUND' };
  const newRole = updating.input.role ?? member.role;
  const refused = (await roleRefusal(updating, member, newRole)) ?? (await idRefusal(updating));
  if (refused) return refused;
  writeUpdate(updating, member, newRole);
  return finish(updating.transaction, updating.context, { ok: true });
}

async function roleRefusal(updating: Updating, member: StoredMember, newRole: Role): Refusing {
  const { transaction, context, input } = updating;
  // An admin must be able to sign in: a no-login member as the "last admin" would leave an org
  // nobody can manage.
  if (newRole === 'admin' && member.uid === null) return { ok: false, code: 'NO_ACCOUNT' };
  const isDemotion = member.role === 'admin' && newRole === 'member';
  if (
    isDemotion &&
    (await isLastAdmin(transaction, context.deps.db, context.orgId, input.memberId))
  ) {
    return { ok: false, code: 'LAST_ADMIN' };
  }
  return null;
}

/** Qualifications and categories must exist and not be archived. */
async function idRefusal({ transaction, context, input }: Updating): Promise<Reply | null> {
  const { db } = context.deps;
  const base = `orgs/${context.orgId}`;
  const unknown = [
    ...(await unknownIds(transaction, db, `${base}/qualifications`, input.qualificationIds ?? [])),
    ...(await unknownIds(
      transaction,
      db,
      `${base}/categories`,
      input.restrictionCategoryIds ?? [],
    )),
  ];
  return unknown.length > 0 ? { ok: false, code: 'UNKNOWN_ID' } : null;
}

function writeUpdate(updating: Updating, member: StoredMember, newRole: Role): void {
  const { transaction } = updating;
  const [memberChange, privateChange] = changesOf(updating.input);
  if (Object.keys(memberChange).length > 0) transaction.update(updating.memberRef, memberChange);
  if (Object.keys(privateChange).length > 0) transaction.update(updating.privateRef, privateChange);
  if (member.uid !== null && newRole !== member.role) relink(updating, member, member.uid, newRole);
  const fields = [...Object.keys(memberChange), ...Object.keys(privateChange)];
  auditUpdate(updating, member.role, newRole, fields);
}

function changesOf(input: UpdateInput): [Change, Change] {
  const memberChange = {
    ...(input.displayName === undefined ? {} : { displayName: input.displayName }),
    ...(input.role === undefined ? {} : { role: input.role }),
  };
  const privateChange = {
    ...(input.phone === undefined ? {} : { phone: input.phone }),
    ...(input.qualificationIds ? { qualificationIds: input.qualificationIds } : {}),
    ...(input.restrictionCategoryIds
      ? { restrictionCategoryIds: input.restrictionCategoryIds }
      : {}),
  };
  return [memberChange, privateChange];
}

function relink(
  { transaction, context, input }: Updating,
  member: StoredMember,
  uid: string,
  newRole: Role,
): void {
  const link = { orgId: context.orgId, orgName: context.org.name, uid, memberId: input.memberId };
  setLink(transaction, context.deps.db, { ...link, role: newRole, status: member.status });
}

function auditUpdate(updating: Updating, oldRole: Role, newRole: Role, fields: string[]): void {
  auditAs(actingIn(updating.transaction, updating.context), {
    action: newRole === oldRole ? 'member.update' : 'member.setRole',
    memberIds: [updating.input.memberId],
    // Only the names of the changed fields; the audit outlives the member, and before/after never
    // hold memberPrivate fields such as restrictions and qualifications.
    params: { fields },
    before: { role: oldRole },
    after: { role: newRole },
  });
}

export const updateMember = withMember('admin', {
  input: updateInput,
  rateLimit: GENERAL_LIMIT,
  handler: async (context, input): Promise<UpdateMemberAnswer> => {
    const { db } = context.deps;
    const memberRef = db.doc(`orgs/${context.orgId}/members/${input.memberId}`);
    const privateRef = db.doc(`orgs/${context.orgId}/memberPrivate/${input.memberId}`);
    const updating = { context, input, memberRef, privateRef };
    const answer = await db.runTransaction((transaction) => updateIn({ transaction, ...updating }));
    if (answer.ok && input.displayName !== undefined) {
      await renameInOpenPeriods(db, context.orgId, input.memberId, input.displayName);
    }
    if (answer.ok) await refreshOpenPeriods(db, context.org, context.deps.now());
    return answer;
  },
});

export type RemoveMemberAnswer = RemovalAnswer;

/** Removes a member. `remove`: the member leaves, the name stays in past shifts; `fullDeletion`: it is replaced. */
export const removeMember = withMember('admin', {
  input: z.object({ memberId: memberIdInput, mode: z.enum(['remove', 'fullDeletion']) }),
  rateLimit: GENERAL_LIMIT,
  handler: (context, input): Promise<RemoveMemberAnswer> =>
    removeMembership(context, input.memberId, {
      isFullDeletion: input.mode === 'fullDeletion',
      action: input.mode === 'fullDeletion' ? 'member.fullDelete' : 'member.remove',
    }),
});
