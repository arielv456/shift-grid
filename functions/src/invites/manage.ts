// An admin creates the org's join link or a personal invite for a no-login member, and
// revokes either. The token is in the answer once and nowhere else.
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { parseInvite, parseMember } from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs } from '../lib/acting.ts';
import { finish, withMember, type Answer, type MemberContext } from '../lib/callable.ts';
import { GENERAL_LIMIT, INVITE_LIMIT } from '../lib/rate-limit.ts';
import { memberIdInput } from '../members/join-requests.ts';
import {
  createInvite,
  DEFAULT_INVITE_DAYS,
  emailInput,
  MAX_INVITE_DAYS,
  type NewInvite,
} from './store.ts';

const MAX_USES = 10_000;
const days = z.number().int().min(1).max(MAX_INVITE_DAYS).default(DEFAULT_INVITE_DAYS);

const inviteInput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('org'),
    days,
    maxUses: z.number().int().min(1).max(MAX_USES).nullable().default(null),
  }),
  z.object({ kind: z.literal('member'), memberId: memberIdInput, email: emailInput }),
]);

export type CreateInviteAnswer = Answer<
  { inviteId: string; token: string },
  'NOT_FOUND' | 'ALREADY_LINKED'
>;

type InviteInput = z.infer<typeof inviteInput>;
type Ids = { memberId: string };

async function inviteIn(transaction: Transaction, context: MemberContext, input: InviteInput) {
  const refused = input.kind === 'member' ? await memberRefusal(transaction, context, input) : null;
  if (refused) return refused;
  const acting = actingIn(transaction, context);
  const newInvite = newInviteOf(context, input, acting.now);
  const invite = createInvite(transaction, context.deps.db, newInvite);
  auditAs(acting, {
    action: 'invite.create',
    memberIds: input.kind === 'member' ? [input.memberId] : [],
    params: { inviteId: invite.inviteId, kind: input.kind },
  });
  // The stored answer of a repeated request must not hold the token: a repeat gets the ID only.
  finish(transaction, context, { ok: true, inviteId: invite.inviteId, token: '' });
  return { ok: true as const, ...invite };
}

/** A personal invite is for an active member with no account yet. */
async function memberRefusal(transaction: Transaction, context: MemberContext, { memberId }: Ids) {
  const path = `orgs/${context.orgId}/members/${memberId}`;
  const snap = await transaction.get(context.deps.db.doc(path));
  const member = snap.exists ? parseMember(snap.data()) : null;
  if (member?.status !== 'active') return { ok: false as const, code: 'NOT_FOUND' as const };
  return member.uid === null ? null : { ok: false as const, code: 'ALREADY_LINKED' as const };
}

function newInviteOf(context: MemberContext, input: InviteInput, now: number): NewInvite {
  const { orgId, caller } = context;
  const base = { orgId, kind: input.kind, role: 'member' as const, createdBy: caller.uid, now };
  return input.kind === 'member'
    ? {
        ...base,
        memberId: input.memberId,
        email: input.email,
        days: DEFAULT_INVITE_DAYS,
        maxUses: 1,
      }
    : { ...base, memberId: null, email: null, days: input.days, maxUses: input.maxUses };
}

export const createOrgInvite = withMember('admin', {
  input: inviteInput,
  rateLimit: INVITE_LIMIT,
  handler: (context, input): Promise<CreateInviteAnswer> =>
    context.deps.db.runTransaction((transaction) => inviteIn(transaction, context, input)),
});

export type RevokeInviteAnswer = Answer<object, 'NOT_FOUND'>;

async function revokeIn(
  transaction: Transaction,
  context: MemberContext,
  ref: DocumentReference,
): Promise<RevokeInviteAnswer> {
  const snap = await transaction.get(ref);
  if (!snap.exists) return { ok: false, code: 'NOT_FOUND' };
  const invite = parseInvite(snap.data());
  if (invite.active) {
    transaction.update(ref, { active: false });
    const params = { inviteId: ref.id, kind: invite.kind };
    auditAs(actingIn(transaction, context), { action: 'invite.revoke', params });
  }
  return finish(transaction, context, { ok: true });
}

export const revokeInvite = withMember('admin', {
  input: z.object({ inviteId: memberIdInput }),
  rateLimit: GENERAL_LIMIT,
  handler: (context, input): Promise<RevokeInviteAnswer> => {
    const ref = context.deps.db.doc(`orgs/${context.orgId}/invites/${input.inviteId}`);
    return context.deps.db.runTransaction((transaction) => revokeIn(transaction, context, ref));
  },
});
