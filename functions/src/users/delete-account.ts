// "delete my account": the user leaves every org with a full deletion in each (the name becomes "former
// member" in every shift), then `users/{uid}` with its subcollections, the calendar tokens and the Auth
// record go. The last admin of an org can't, as with leaving. Backups keep the data for their
// retention; the profile says so before the user confirms.
import type { Firestore } from 'firebase-admin/firestore';
import { parseMember, parseMembership, parseOrg, type Membership } from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs, type Acting } from '../lib/acting.ts';
import { withUser, type Answer, type MemberContext, type UserContext } from '../lib/callable.ts';
import { deleteLink, setLink } from '../lib/membership.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { isLastAdmin, removeMembership } from '../members/removal.ts';

/** A user belongs to a handful of orgs and holds one calendar link; these bound the reads. */
const MAX_MEMBERSHIPS = 50;
const MAX_CAL_TOKENS = 20;

export type DeleteMyAccountAnswer = Answer<object, 'LAST_ADMIN'>;

type Link = { orgId: string; membership: Membership };
type Place = { context: MemberContext; membership: Membership };
type Withdrawn = 'deleted' | 'left';

export const deleteMyAccount = withUser({
  // The input must say so, so an empty call never deletes.
  input: z.object({ isConfirmed: z.literal(true) }),
  rateLimit: GENERAL_LIMIT,
  handler: (base) => deleteAccount(base),
});

async function deleteAccount(base: UserContext): Promise<DeleteMyAccountAnswer> {
  const { db } = base.deps;
  const userRef = db.doc(`users/${base.caller.uid}`);
  const memberships = await userRef.collection('memberships').limit(MAX_MEMBERSHIPS).get();
  const links = memberships.docs.map((doc) => ({
    orgId: doc.id,
    membership: parseMembership(doc.data()),
  }));
  if (!(await leaveEveryOrg(base, links))) return { ok: false, code: 'LAST_ADMIN' };
  await deleteCalendarTokens(base);
  await db.recursiveDelete(userRef);
  await base.deps.deleteAuthUser(base.caller.uid);
  return { ok: true };
}

/** The member context of the user in one org, for the removal shared with admins and leaving. */
async function contextIn(base: UserContext, link: Link): Promise<MemberContext | null> {
  const { db } = base.deps;
  const orgSnap = await db.doc(`orgs/${link.orgId}`).get();
  if (!orgSnap.exists) return null;
  return {
    ...base,
    orgId: link.orgId,
    org: parseOrg(orgSnap.data()),
    memberId: link.membership.memberId,
    role: link.membership.role,
    requestRef: db.collection(`orgs/${link.orgId}/requests`).doc(),
  };
}

const memberRefs = ({ deps, orgId, memberId }: MemberContext) => ({
  memberRef: deps.db.doc(`orgs/${orgId}/members/${memberId}`),
  privateRef: deps.db.doc(`orgs/${orgId}/memberPrivate/${memberId}`),
});

/**
 * A join request still waiting: a first request is deleted as declining would; someone who had left before
 * goes back to `left`, so the full deletion below renames them like any former member.
 */
const withdrawRequest = (context: MemberContext): Promise<Withdrawn> =>
  context.deps.db.runTransaction((transaction) => withdrawIn(actingIn(transaction, context)));

async function withdrawIn(acting: Acting): Promise<Withdrawn> {
  const { transaction, context } = acting;
  const snap = await transaction.get(memberRefs(context).memberRef);
  if (!snap.exists) {
    deleteLink(transaction, context.deps.db, context.orgId, context.caller.uid);
    return 'deleted';
  }
  const member = parseMember(snap.data());
  // Decided a moment ago: the removal below handles it as it now is.
  if (member.status !== 'pending') return 'left';
  return member.leftAt === null ? deleteRequest(acting) : backToLeft(acting);
}

function deleteRequest(acting: Acting): Withdrawn {
  const { transaction, context } = acting;
  const { memberRef, privateRef } = memberRefs(context);
  transaction.delete(memberRef);
  transaction.delete(privateRef);
  deleteLink(transaction, context.deps.db, context.orgId, context.caller.uid);
  auditAs(acting, { action: 'member.fullDelete', memberIds: [context.memberId] });
  return 'deleted';
}

function backToLeft({ transaction, context }: Acting): Withdrawn {
  const { orgId, memberId, org, caller } = context;
  const { memberRef, privateRef } = memberRefs(context);
  transaction.update(memberRef, { status: 'left' });
  transaction.update(privateRef, { email: null });
  const link = { orgId, orgName: org.name, uid: caller.uid, memberId };
  setLink(transaction, context.deps.db, { ...link, role: 'member', status: 'left' });
  return 'left';
}

async function leaveEveryOrg(base: UserContext, links: Link[]): Promise<boolean> {
  const places = await placesOf(base, links);
  // Every org is checked before any is left, so a refusal changes nothing.
  if (await isLastAdminAnywhere(base.deps.db, places)) return false;
  for (const place of places) await leaveOne(place);
  return true;
}

async function placesOf(base: UserContext, links: Link[]): Promise<Place[]> {
  const places: Place[] = [];
  for (const link of links) {
    const context = await contextIn(base, link);
    if (context) places.push({ context, membership: link.membership });
  }
  return places;
}

async function isLastAdminAnywhere(db: Firestore, places: Place[]): Promise<boolean> {
  for (const { context, membership } of places) {
    if (membership.status !== 'active' || membership.role !== 'admin') continue;
    const { orgId, memberId } = context;
    const isLast = await db.runTransaction((transaction) =>
      isLastAdmin(transaction, db, orgId, memberId),
    );
    if (isLast) return true;
  }
  return false;
}

async function leaveOne({ context, membership }: Place): Promise<void> {
  if (membership.status === 'pending' && (await withdrawRequest(context)) === 'deleted') return;
  const answer = await removeMembership(context, context.memberId, {
    isFullDeletion: true,
    action: 'member.fullDelete',
    isStrict: true,
  });
  // A refusal here leaves the user and their sign-in in place, so asking again finishes the job.
  if (!answer.ok) throw new Error(`deleteMyAccount: removal refused (${answer.code})`);
}

/** The calendar link's token documents: the current one and any a failed replacement left behind. */
async function deleteCalendarTokens(base: UserContext): Promise<void> {
  const { db } = base.deps;
  const tokens = await db
    .collection('calTokens')
    .where('uid', '==', base.caller.uid)
    .limit(MAX_CAL_TOKENS)
    .get();
  const batch = db.batch();
  for (const token of tokens.docs) batch.delete(token.ref);
  await batch.commit();
}
