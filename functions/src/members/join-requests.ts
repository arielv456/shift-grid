// An admin approves or declines a join request. Approving makes the member active in all
// three membership documents at once; declining deletes the pending record —
// except for someone who was in the org before: their record goes back to `left`, because past shifts
// and the audit log point to it.
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { parseMember, type Role } from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs } from '../lib/acting.ts';
import { finish, withMember, type Answer, type MemberContext } from '../lib/callable.ts';
import { refreshOpenPeriods } from '../periods/refresh.ts';
import { deleteLink, setLink } from '../lib/membership.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';

export const memberIdInput = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

export type DecideJoinRequestAnswer = Answer<object, 'NOT_PENDING'>;

const decideInput = z.object({ memberId: memberIdInput, decision: z.enum(['approve', 'decline']) });

/** One decision, in the admin's transaction. */
type Deciding = {
  transaction: Transaction;
  context: MemberContext;
  input: z.infer<typeof decideInput>;
  memberRef: DocumentReference;
};

async function decideIn(deciding: Deciding): Promise<DecideJoinRequestAnswer> {
  const { transaction, context, input } = deciding;
  const snap = await transaction.get(deciding.memberRef);
  const member = snap.exists ? parseMember(snap.data()) : null;
  // Someone else may have decided a moment ago: say so, and write nothing.
  if (member?.status !== 'pending' || member.uid === null)
    return { ok: false, code: 'NOT_PENDING' };
  if (input.decision === 'approve') approve(deciding, member.uid, member.role);
  else if (member.leftAt !== null) backToLeft(deciding, member.uid);
  else deletePending(deciding, member.uid);
  auditAs(actingIn(transaction, context), {
    action: input.decision === 'approve' ? 'member.approve' : 'member.decline',
    memberIds: [input.memberId],
  });
  return finish(transaction, context, { ok: true });
}

function linkAs(
  deciding: Deciding,
  uid: string,
  place: { role: Role; status: 'active' | 'left' },
): void {
  const { transaction, context, input } = deciding;
  const link = { orgId: context.orgId, orgName: context.org.name, uid, memberId: input.memberId };
  setLink(transaction, context.deps.db, { ...link, ...place });
}

function approve(deciding: Deciding, uid: string, role: Role): void {
  const joinedAt = new Date(deciding.context.deps.now());
  deciding.transaction.update(deciding.memberRef, { status: 'active', joinedAt, leftAt: null });
  linkAs(deciding, uid, { role, status: 'active' });
}

/** Someone who was in the org before: past shifts and the audit log point to the record. */
function backToLeft(deciding: Deciding, uid: string): void {
  const { transaction, context, input } = deciding;
  transaction.update(deciding.memberRef, { status: 'left' });
  transaction.update(context.deps.db.doc(`orgs/${context.orgId}/memberPrivate/${input.memberId}`), {
    email: null,
  });
  linkAs(deciding, uid, { role: 'member', status: 'left' });
}

function deletePending({ transaction, context, input, memberRef }: Deciding, uid: string): void {
  const { db } = context.deps;
  transaction.delete(memberRef);
  transaction.delete(db.doc(`orgs/${context.orgId}/memberPrivate/${input.memberId}`));
  deleteLink(transaction, db, context.orgId, uid);
}

export const decideJoinRequest = withMember('admin', {
  input: decideInput,
  rateLimit: GENERAL_LIMIT,
  handler: async (context, input): Promise<DecideJoinRequestAnswer> => {
    const { db } = context.deps;
    const memberRef = db.doc(`orgs/${context.orgId}/members/${input.memberId}`);
    const answer = await db.runTransaction((transaction) =>
      decideIn({ transaction, context, input, memberRef }),
    );
    if (answer.ok) await refreshOpenPeriods(db, context.org, context.deps.now());
    return answer;
  },
});
