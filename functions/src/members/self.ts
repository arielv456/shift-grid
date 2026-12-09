// A member's own page (M06): their name and phone in this org, their notification choices, and leaving
// the org. The audit entry names the fields that changed, never the new name or phone.
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { name, notificationPrefs, parseMember, parseMemberPrivate } from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs } from '../lib/acting.ts';
import { finish, withMember, type Answer, type MemberContext } from '../lib/callable.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { renameInOpenPeriods } from './erase.ts';
import { phoneInput } from './manage.ts';
import { removeMembership, type RemovalAnswer } from './removal.ts';

export type UpdateMyProfileAnswer = Answer<object, 'NOT_FOUND'>;

const profileChange = z
  .object({
    displayName: name.optional(),
    phone: phoneInput.nullable().optional(),
    notificationPrefs: notificationPrefs.optional(),
  })
  .refine((change) => Object.values(change).some((value) => value !== undefined), {
    error: 'nothing to change',
  });
type ProfileChange = z.infer<typeof profileChange>;
type Prefs = z.infer<typeof notificationPrefs>;

/** Push for changes to one's own shift is always on; the admin group is only for admins. */
function keptPrefs(wanted: Prefs, isAdmin: boolean): Prefs {
  const { admin, myShifts, ...rest } = wanted;
  return {
    ...rest,
    ...(myShifts ? { myShifts: { ...myShifts, push: true } } : {}),
    ...(admin && isAdmin ? { admin } : {}),
  };
}

/** One change to the caller's own profile, in their transaction. */
type Profiling = {
  transaction: Transaction;
  context: MemberContext;
  input: ProfileChange;
  memberRef: DocumentReference;
  privateRef: DocumentReference;
};

type Change = Record<string, unknown>;

async function updateIn(profiling: Profiling): Promise<UpdateMyProfileAnswer> {
  const { transaction, context, input, memberRef, privateRef } = profiling;
  const [memberSnap, privateSnap] = await transaction.getAll(memberRef, privateRef);
  if (!memberSnap?.exists || !privateSnap?.exists) return { ok: false, code: 'NOT_FOUND' };
  const member = parseMember(memberSnap.data());
  parseMemberPrivate(privateSnap.data());
  const isNewName = input.displayName !== undefined && input.displayName !== member.displayName;
  const memberChange = isNewName ? { displayName: input.displayName } : {};
  const privateChange = privateChangeOf(input, context.role === 'admin');
  // The same values again: nothing to write and nothing to log.
  if (Object.keys({ ...memberChange, ...privateChange }).length > 0) {
    writeProfile(profiling, memberChange, privateChange);
  }
  return finish(transaction, context, { ok: true });
}

const privateChangeOf = (input: ProfileChange, isAdmin: boolean): Change => ({
  ...(input.phone === undefined ? {} : { phone: input.phone }),
  ...(input.notificationPrefs === undefined
    ? {}
    : { notificationPrefs: keptPrefs(input.notificationPrefs, isAdmin) }),
});

function writeProfile(profiling: Profiling, memberChange: Change, privateChange: Change): void {
  const { transaction, context } = profiling;
  const fields = [...Object.keys(memberChange), ...Object.keys(privateChange)];
  if (Object.keys(memberChange).length > 0) transaction.update(profiling.memberRef, memberChange);
  if (Object.keys(privateChange).length > 0)
    transaction.update(profiling.privateRef, privateChange);
  const memberIds = [context.memberId];
  auditAs(actingIn(transaction, context), {
    action: 'member.update',
    memberIds,
    params: { fields },
  });
}

export const updateMyProfile = withMember('member', {
  input: profileChange,
  rateLimit: GENERAL_LIMIT,
  handler: async (context, input): Promise<UpdateMyProfileAnswer> => {
    const { db } = context.deps;
    const memberRef = db.doc(`orgs/${context.orgId}/members/${context.memberId}`);
    const privateRef = db.doc(`orgs/${context.orgId}/memberPrivate/${context.memberId}`);
    const profiling = { context, input, memberRef, privateRef };
    const answer = await db.runTransaction((transaction) =>
      updateIn({ transaction, ...profiling }),
    );
    if (answer.ok && input.displayName !== undefined) {
      await renameInOpenPeriods(db, context.orgId, context.memberId, input.displayName);
    }
    return answer;
  },
});

export type LeaveOrgAnswer = RemovalAnswer;

/**
 * The member leaves the org themselves, as an admin's removal would: shifts ahead reopen and
 * the admins are told. The last admin can't. The input must say so, so an empty call never leaves.
 */
export const leaveOrg = withMember('member', {
  input: z.object({ isConfirmed: z.literal(true) }),
  rateLimit: GENERAL_LIMIT,
  handler: (context): Promise<LeaveOrgAnswer> =>
    removeMembership(context, context.memberId, { isFullDeletion: false, action: 'member.leave' }),
});
