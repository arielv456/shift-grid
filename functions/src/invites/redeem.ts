// Using an invite link. Any signed-in user may try a token; what they get depends on it:
// - an org link → a `pending` member the admins approve or decline;
// - a personal or first-admin invite → linked at once when Google's verified email matches the invite,
//   otherwise an ordinary join request.
import type {
  DocumentReference,
  DocumentSnapshot,
  Firestore,
  Transaction,
} from 'firebase-admin/firestore';
import {
  inviteProblem,
  parseAccess,
  parseInvite,
  parseMember,
  parseOrg,
  type Access,
  type Invite,
  type Org,
  type Role,
} from '@shift-grid/rules';
import he from '../i18n/he.json';
import { addAudit } from '../lib/audit.ts';
import { withUser, type Answer, type Caller } from '../lib/callable.ts';
import { isContentionError } from '../lib/contention.ts';
import { createMember, setLink } from '../lib/membership.ts';
import { addOutbox } from '../lib/outbox.ts';
import { GENERAL_LIMIT, joinLimit, takeFromRateLimit } from '../lib/rate-limit.ts';
import { adminMemberIds } from '../periods/core.ts';
import { refreshOpenPeriods } from '../periods/refresh.ts';
import { findInvite, PROBLEM_CODES, tokenInput, type Found, type InviteCode } from './lookup.ts';

/** At most 20 join requests per org per hour. */
const ORG_JOIN_LIMIT = 20;
const HOUR_MS = 60 * 60 * 1000;

export type RedeemInviteAnswer = Answer<
  { orgId: string; status: 'pending' | 'active' },
  InviteCode | 'JOIN_LIMIT' | 'ALREADY_LINKED' | 'ALREADY_MEMBER' | 'BUSY'
>;
type Reply = RedeemInviteAnswer;

const NOT_FOUND = { ok: false, code: 'INVITE_NOT_FOUND' } as const;
const JOIN_LIMIT = { ok: false, code: 'JOIN_LIMIT' } as const;

/**
 * Every join through one org link counts its use on the same invite document, so people who open a shared
 * link together contend for it (found in a load run). Firestore's own retries usually
 * settle it; when they give up, the answer is BUSY and the client repeats the call. Nothing was
 * written then, and a repeat after a lost answer finds the caller already pending.
 */
export async function joinInTransaction(
  db: Firestore,
  update: (transaction: Transaction) => Promise<RedeemInviteAnswer>,
): Promise<RedeemInviteAnswer> {
  try {
    return await db.runTransaction(update);
  } catch (error) {
    if (isContentionError(error)) return { ok: false, code: 'BUSY' };
    throw error;
  }
}

/**
 * The name for the member document. When Google gave none it is a neutral placeholder the admins can
 * change — never a part of the email, which only admins may see.
 */
function nameOf(caller: Caller): string {
  return (caller.displayName ?? '').trim().slice(0, 80) || he.template.newMember;
}

/** A personal or first-admin invite used by the person it was made for. */
function isForCaller(invite: Invite, caller: Caller): boolean {
  return invite.kind !== 'org' && invite.email !== null && caller.verifiedEmail === invite.email;
}

/** One use of a token: who uses it, the invite it found, and who hears of a join request. */
type Redeeming = Found & {
  db: Firestore;
  caller: Caller;
  now: number;
  accessRef: DocumentReference;
  admins: string[];
};

/**
 * Decided before the transaction: the limits are counters of their own, and a refused request must not
 * hold locks on the org's documents. Only a use that makes a join request is counted.
 */
async function joinLimits(redeeming: Redeeming): Promise<{ admins: string[] } | Reply> {
  if (!(await makesRequest(redeeming))) return { admins: [] };
  const { db, caller, orgRef, now } = redeeming;
  if (!(await takeFromRateLimit(db, caller.uid, joinLimit(orgRef.id), now))) return JOIN_LIMIT;
  if (await isOrgOverJoinLimit(orgRef, now)) return JOIN_LIMIT;
  // The admins hear of a join request; read here, since a query can't be part of the transaction's
  // locks and the list only decides who is told.
  return { admins: await adminMemberIds(db, orgRef.id) };
}

/**
 * Someone already in the org, a dead link (it gets its own answer later) and an invite used by its
 * invitee make no join request.
 */
async function makesRequest({
  db,
  caller,
  accessRef,
  inviteRef,
  now,
}: Redeeming): Promise<boolean> {
  const [access, early] = await db.getAll(accessRef, inviteRef);
  const current = access?.exists ? parseAccess(access.data()).status : null;
  const invite = early?.exists ? parseInvite(early.data()) : null;
  if (current === 'active' || current === 'pending' || invite === null) return false;
  return inviteProblem(invite, now) === null && !isForCaller(invite, caller);
}

async function isOrgOverJoinLimit(orgRef: DocumentReference, now: number): Promise<boolean> {
  const recent = await orgRef
    .collection('members')
    .where('status', '==', 'pending')
    .where('joinedAt', '>=', new Date(now - HOUR_MS))
    .count()
    .get();
  return recent.data().count >= ORG_JOIN_LIMIT;
}

/** What the transaction read: the org, the invite and the caller's earlier place in the org. */
type Read = { org: Org; invite: Invite; earlier: Access | null };

async function redeemIn(transaction: Transaction, redeeming: Redeeming): Promise<Reply> {
  const { orgRef, inviteRef, accessRef, now } = redeeming;
  const [orgSnap, inviteSnap, accessSnap] = await transaction.getAll(orgRef, inviteRef, accessRef);
  if (!orgSnap?.exists || !inviteSnap?.exists) return NOT_FOUND;
  const org = parseOrg(orgSnap.data());
  if (org.status !== 'active') return NOT_FOUND;
  const read = { org, invite: parseInvite(inviteSnap.data()), earlier: accessOf(accessSnap) };
  const answer = alreadyIn(redeeming, read);
  if (answer) return answer;
  const problem = inviteProblem(read.invite, now);
  return problem ? { ok: false, code: PROBLEM_CODES[problem] } : join(transaction, redeeming, read);
}

const accessOf = (snap: DocumentSnapshot | undefined): Access | null =>
  snap?.exists === true ? parseAccess(snap.data()) : null;

/** The answer for someone already active or pending in the org; null for anyone else. */
function alreadyIn(redeeming: Redeeming, { invite, earlier }: Read): Reply | null {
  if (earlier?.status !== 'active' && earlier?.status !== 'pending') return null;
  // A personal invite for someone who is already in the org is refused, with the reason —
  // unless this is the repeat of the call that linked them (a lost answer).
  if (invite.kind === 'member' && earlier.memberId !== invite.memberId) {
    return { ok: false, code: 'ALREADY_MEMBER' };
  }
  return { ok: true, orgId: redeeming.orgRef.id, status: earlier.status };
}

/** How the caller joins: linked at once or pending, as which member, with which role. */
type Joining = Read & {
  isEmailMatch: boolean;
  status: 'active' | 'pending';
  linkTo: string | null;
  memberRef: DocumentReference;
  role: Role;
};

function joiningOf(redeeming: Redeeming, read: Read): Joining {
  const { invite, earlier } = read;
  const isEmailMatch = isForCaller(invite, redeeming.caller);
  // A personal invite for an existing no-login member links that member; everything else is a new
  // member — or, for someone who left, the same member as before.
  const linkTo = isEmailMatch && invite.kind === 'member' ? invite.memberId : null;
  const members = redeeming.orgRef.collection('members');
  const memberRef = members.doc(linkTo ?? earlier?.memberId ?? members.doc().id);
  const status = isEmailMatch ? 'active' : 'pending';
  const role = isEmailMatch ? invite.role : 'member';
  return { ...read, isEmailMatch, status, linkTo, memberRef, role };
}

async function join(transaction: Transaction, redeeming: Redeeming, read: Read): Promise<Reply> {
  const joining = joiningOf(redeeming, read);
  const memberSnap = await transaction.get(joining.memberRef);
  const placed = memberSnap.exists
    ? rejoin(transaction, redeeming, joining, memberSnap)
    : addMember(transaction, redeeming, joining);
  if (!placed.ok) return placed;
  linkAndSpend(transaction, redeeming, joining, placed.role);
  tellAndAudit(transaction, redeeming, joining, placed.role);
  return { ok: true, orgId: redeeming.orgRef.id, status: joining.status };
}

type Placed = { ok: true; role: Role } | { ok: false; code: 'ALREADY_LINKED' | 'INVITE_NOT_FOUND' };

/** An existing member record: linked, returning, or a placeholder after a full deletion. */
function rejoin(transaction: Transaction, r: Redeeming, joining: Joining, snap: Snap): Placed {
  const member = parseMember(snap.data());
  const { linkTo, memberRef } = joining;
  if (linkTo && member.uid !== null) return { ok: false, code: 'ALREADY_LINKED' };
  const role = linkTo ? member.role : joining.role;
  transaction.update(memberRef, rejoinFields(r, joining.status, role, member.archived));
  const privateRef = r.orgRef.collection('memberPrivate').doc(memberRef.id);
  transaction.update(privateRef, { email: r.caller.verifiedEmail });
  return { ok: true, role };
}

type Snap = DocumentSnapshot;

function rejoinFields(r: Redeeming, status: Joining['status'], role: Role, isArchived: boolean) {
  return {
    uid: r.caller.uid,
    status,
    role,
    joinedAt: new Date(r.now),
    // A returning member's request keeps `leftAt` until it is approved: declining it puts the
    // record back to `left` instead of deleting the member past shifts point to.
    ...(status === 'active' ? { leftAt: null } : {}),
    // After a full deletion the record is a nameless placeholder: coming back gives it a name again.
    ...(isArchived ? { archived: false, displayName: nameOf(r.caller) } : {}),
  };
}

function addMember(transaction: Transaction, r: Redeeming, joining: Joining): Placed {
  if (joining.linkTo) return { ok: false, code: 'INVITE_NOT_FOUND' };
  createMember(transaction, r.db, joining.memberRef.id, {
    orgId: r.orgRef.id,
    uid: r.caller.uid,
    displayName: nameOf(r.caller),
    role: joining.role,
    status: joining.status,
    email: r.caller.verifiedEmail,
    now: r.now,
  });
  return { ok: true, role: joining.role };
}

/** The caller's access and membership; the invite's use counted. */
function linkAndSpend(transaction: Transaction, r: Redeeming, joining: Joining, role: Role): void {
  const { org, invite, memberRef, status } = joining;
  const link = { orgId: r.orgRef.id, orgName: org.name, uid: r.caller.uid, memberId: memberRef.id };
  setLink(transaction, r.db, { ...link, role, status });
  // A personal invite is spent by anyone who uses it, matched or not: it was for one person.
  // Once spent, the address it carried has no use left and is dropped.
  transaction.update(r.inviteRef, {
    uses: invite.uses + 1,
    ...(invite.kind === 'org' ? {} : { email: null }),
  });
}

function tellAndAudit(transaction: Transaction, r: Redeeming, joining: Joining, role: Role): void {
  const { memberRef, invite } = joining;
  if (joining.status === 'pending') tellAdmins(transaction, r, memberRef.id);
  addAudit(transaction, r.db, r.orgRef.id, r.now, {
    action: joining.isEmailMatch ? 'member.link' : 'member.requestJoin',
    actorUid: r.caller.uid,
    actorMemberId: memberRef.id,
    memberIds: [memberRef.id],
    params: { inviteId: r.inviteRef.id, kind: invite.kind, role },
  });
}

/** No name in the notice: it may show on a lock screen; the members screen has it. */
function tellAdmins(transaction: Transaction, r: Redeeming, memberId: string): void {
  addOutbox(transaction, r.db, r.orgRef.id, r.now, {
    template: 'member.joinRequest',
    params: { memberId },
    recipients: r.admins,
  });
}

export const redeemInvite = withUser({
  input: tokenInput,
  rateLimit: GENERAL_LIMIT,
  handler: async ({ caller, deps }, input): Promise<RedeemInviteAnswer> => {
    const found = await findInvite(deps.db, input.token);
    if (!found) return NOT_FOUND;
    const accessRef = found.orgRef.collection('access').doc(caller.uid);
    const base = { ...found, db: deps.db, caller, now: deps.now(), accessRef, admins: [] };
    const limits = await joinLimits(base);
    if ('ok' in limits) return limits;
    const redeeming = { ...base, admins: limits.admins };
    const answer = await joinInTransaction(deps.db, (transaction) =>
      redeemIn(transaction, redeeming),
    );
    if (answer.ok && answer.status === 'active')
      await refreshOpenPeriods(deps.db, found.orgRef.id, base.now);
    return answer;
  },
});
