// A member leaving an org, whether an admin removes them or they leave themselves: the record
// becomes `left`, contact details, notification settings and invites go, and the name stays in past shifts.
// A full deletion replaces the name as well. The steps after the removal live here too, so both ways out
// of an org do the same thing.
import type {
  DocumentReference,
  Firestore,
  QuerySnapshot,
  Transaction,
} from 'firebase-admin/firestore';
import { parseInvite, parseMember, type AuditAction } from '@shift-grid/rules';
import { logger } from 'firebase-functions';
import he from '../i18n/he.json';
import { actingIn, auditAs } from '../lib/acting.ts';
import { finish, type Answer, type Failure, type MemberContext } from '../lib/callable.ts';
import { errorKind } from '../lib/error-kind.ts';
import { setLink } from '../lib/membership.ts';
import { refreshOpenPeriods } from '../periods/refresh.ts';
import { forgetMemberPhone } from '../swaps/contacts.ts';
import { settleMemberSwaps } from '../swaps/settle.ts';
import { deleteMemberPreferences, replaceAssignmentNames } from './erase.ts';
import { removeFutureAssignments } from './leave.ts';

/** A member's invites are few; this bounds the read. */
const MAX_INVITES = 50;

export type RemovalAnswer = Answer<object, 'NOT_FOUND' | 'LAST_ADMIN'>;

export type Removal = {
  isFullDeletion: boolean;
  /**
   * Deleting the account: a failed step throws once every step has run, so the user and their sign-in
   * stay and asking again finishes the job. Otherwise a failure is only logged.
   */
  isStrict?: boolean;
  action: Extract<AuditAction, 'member.remove' | 'member.fullDelete' | 'member.leave'>;
};

const NOT_FOUND = { ok: false, code: 'NOT_FOUND' } as const;

/** Whether `memberId` is the org's only active admin (an org always keeps one). */
export async function isLastAdmin(
  transaction: Transaction,
  db: Firestore,
  orgId: string,
  memberId: string,
): Promise<boolean> {
  const admins = await transaction.get(
    db
      .collection(`orgs/${orgId}/members`)
      .where('status', '==', 'active')
      .where('role', '==', 'admin')
      .limit(2),
  );
  return admins.size === 1 && admins.docs[0]?.id === memberId;
}

/** One removal, in the caller's transaction. */
type Leaving = {
  transaction: Transaction;
  context: MemberContext;
  memberId: string;
  removal: Removal;
  memberRef: DocumentReference;
};

type StoredMember = ReturnType<typeof parseMember>;

/** What the removal read: the member and their invites. */
type Read = { member: StoredMember; invites: QuerySnapshot };

/** The removal itself, in one transaction with the request record. */
function markLeft(
  context: MemberContext,
  memberId: string,
  removal: Removal,
): Promise<RemovalAnswer> {
  const memberRef = context.deps.db.doc(`orgs/${context.orgId}/members/${memberId}`);
  return context.deps.db.runTransaction((transaction) =>
    leaveIn({ transaction, context, memberId, removal, memberRef }),
  );
}

async function leaveIn(leaving: Leaving): Promise<RemovalAnswer> {
  const read = await readLeaving(leaving);
  if ('ok' in read) return read;
  const { transaction, context, memberId } = leaving;
  writeLeft(leaving, read.member);
  dropInvites(transaction, context.deps.db, read.invites);
  if (read.member.uid !== null) linkLeft(leaving, read.member.uid);
  auditAs(actingIn(transaction, context), {
    action: leaving.removal.action,
    memberIds: [memberId],
  });
  return finish(transaction, context, { ok: true });
}

/** The member, who must be in the org and not its last admin, and their invites. */
async function readLeaving(leaving: Leaving): Promise<Read | Failure<'NOT_FOUND' | 'LAST_ADMIN'>> {
  const { transaction, context, memberId } = leaving;
  const { db } = context.deps;
  const snap = await transaction.get(leaving.memberRef);
  if (!snap.exists) return NOT_FOUND;
  const member = parseMember(snap.data());
  if (member.status === 'pending') return NOT_FOUND;
  if (member.role === 'admin' && (await isLastAdmin(transaction, db, context.orgId, memberId))) {
    return { ok: false, code: 'LAST_ADMIN' };
  }
  const query = db.collection(`orgs/${context.orgId}/invites`).where('memberId', '==', memberId);
  return { member, invites: await transaction.get(query.limit(MAX_INVITES)) };
}

function writeLeft(
  { transaction, context, memberId, removal, memberRef }: Leaving,
  member: StoredMember,
): void {
  const now = context.deps.now();
  transaction.update(memberRef, {
    status: 'left',
    role: 'member',
    leftAt: member.leftAt === null ? new Date(now) : new Date(member.leftAt),
    ...(removal.isFullDeletion ? { displayName: he.template.formerMember, archived: true } : {}),
  });
  const privateRef = context.deps.db.doc(`orgs/${context.orgId}/memberPrivate/${memberId}`);
  transaction.update(privateRef, { email: null, phone: null, notificationPrefs: {} });
}

function dropInvites(transaction: Transaction, db: Firestore, invites: QuerySnapshot): void {
  for (const invite of invites.docs) {
    transaction.delete(db.doc(`inviteTokens/${parseInvite(invite.data()).tokenHash}`));
    transaction.delete(invite.ref);
  }
}

function linkLeft({ transaction, context, memberId }: Leaving, uid: string): void {
  const link = { orgId: context.orgId, orgName: context.org.name, uid, memberId };
  setLink(transaction, context.deps.db, { ...link, role: 'member', status: 'left' });
}

/**
 * Removes `memberId` from the org and then clears what they leave behind: shifts still ahead reopen and
 * the other admins hear of it, live swaps settle, the phone leaves swap contacts, preferences go, and a
 * full deletion renames the shifts that stay.
 */
export async function removeMembership(
  context: MemberContext,
  memberId: string,
  removal: Removal,
): Promise<RemovalAnswer> {
  const answer = await markLeft(context, memberId, removal);
  if (!answer.ok) return answer;
  // The removal is already recorded, so a retry gets its stored answer and would not sweep again: a failure
  // is logged with IDs and the feasibility refresh still runs. The nightly check catches shifts left ahead
  // But not names; live swaps are also settled by the dispatcher's sweep.
  const failed = await runSteps(context, memberId, stepsAfter(context, memberId, removal));
  await refreshOpenPeriods(context.deps.db, context.org, context.deps.now());
  if (removal.isStrict === true && failed.length > 0) {
    throw new Error(`removal steps failed: ${failed.join(',')}`);
  }
  return answer;
}

type Steps = Record<string, () => Promise<unknown>>;

function stepsAfter(context: MemberContext, memberId: string, removal: Removal): Steps {
  const { db, now } = context.deps;
  const { orgId } = context;
  const formerName = he.template.formerMember;
  return {
    shifts: () => removeFutureAssignments(context, memberId),
    swaps: () => settleMemberSwaps(db, orgId, memberId, now()),
    contacts: () => forgetMemberPhone(db, orgId, memberId),
    preferences: () => deleteMemberPreferences(db, orgId, memberId),
    // After `shifts`, so only the shifts that stay are renamed.
    ...(removal.isFullDeletion
      ? { names: () => replaceAssignmentNames(db, orgId, memberId, formerName) }
      : {}),
  };
}

/** Each step runs on its own, so one failing does not skip the next; returns the steps that failed. */
async function runSteps(context: MemberContext, memberId: string, steps: Steps): Promise<string[]> {
  const failed: string[] = [];
  for (const [step, run] of Object.entries(steps)) {
    try {
      await run();
    } catch (error) {
      failed.push(step);
      const ids = { orgId: context.orgId, memberId, step };
      logger.error('a step after a member left failed', { ...ids, error: errorKind(error) });
    }
  }
  return failed;
}
