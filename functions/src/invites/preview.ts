// What the join page shows after sign-in: which org, and whether the link can still be used. Only the
// org's ID and name are returned, and only to someone holding a valid token.
import type { DocumentSnapshot } from 'firebase-admin/firestore';
import { inviteProblem, parseAccess, parseInvite, parseOrg, type Invite } from '@shift-grid/rules';
import { withUser, type Answer } from '../lib/callable.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { findInvite, PROBLEM_CODES, tokenInput, type InviteCode } from './lookup.ts';

export type PreviewInviteAnswer = Answer<
  {
    orgId: string;
    orgName: string;
    kind: Invite['kind'];
    /** The caller's place in the org already, if any. */
    membership: 'pending' | 'active' | 'left' | null;
  },
  InviteCode
>;
type Reply = PreviewInviteAnswer;

const NOT_FOUND = { ok: false, code: 'INVITE_NOT_FOUND' } as const;

/** The preview from the org, the invite and the caller's access, as read now. */
function previewOf(snaps: (DocumentSnapshot | undefined)[], now: number): Reply {
  const [orgSnap, inviteSnap, accessSnap] = snaps;
  if (!orgSnap?.exists || !inviteSnap?.exists) return NOT_FOUND;
  const org = parseOrg(orgSnap.data());
  if (org.status !== 'active') return NOT_FOUND;
  const invite = parseInvite(inviteSnap.data());
  const membership = accessSnap?.exists ? parseAccess(accessSnap.data()).status : null;
  const problem = inviteProblem(invite, now);
  // Someone already in the org is told so, whatever state the link is in.
  if (problem && membership !== 'active' && membership !== 'pending') {
    return { ok: false, code: PROBLEM_CODES[problem] };
  }
  return { ok: true, orgId: org.orgId, orgName: org.name, kind: invite.kind, membership };
}

export const previewInvite = withUser({
  input: tokenInput,
  rateLimit: GENERAL_LIMIT,
  handler: async ({ caller, deps }, input): Promise<PreviewInviteAnswer> => {
    const found = await findInvite(deps.db, input.token);
    if (!found) return NOT_FOUND;
    const accessRef = found.orgRef.collection('access').doc(caller.uid);
    const snaps = await deps.db.getAll(found.orgRef, found.inviteRef, accessRef);
    return previewOf(snaps, deps.now());
  },
});
