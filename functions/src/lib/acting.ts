// A member's callable writing inside its transaction, at one instant. The audit entry names who acted and
// the notices go out in the same write as the change, so each callable states only what it did.
import type { Transaction } from 'firebase-admin/firestore';
import { addAudit, type AuditInput } from './audit.ts';
import type { MemberContext } from './callable.ts';
import { addOutbox, type OutboxInput } from './outbox.ts';

/** A callable's transaction at the instant it acts. */
export type Acting = { transaction: Transaction; context: MemberContext; now: number };

/** The callable's transaction, acting now. */
export const actingIn = (transaction: Transaction, context: MemberContext): Acting => ({
  transaction,
  context,
  now: context.deps.now(),
});

/** An audit entry for what the caller did. */
export function auditAs(
  acting: Acting,
  entry: Omit<AuditInput, 'actorUid' | 'actorMemberId'>,
): void {
  const { transaction, context, now } = acting;
  addAudit(transaction, context.deps.db, context.orgId, now, {
    ...entry,
    actorUid: context.caller.uid,
    actorMemberId: context.memberId,
  });
}

/** Notices about the change, in the same write; nothing is written for no recipients. */
export function notify(acting: Acting, notice: OutboxInput): void {
  const { transaction, context, now } = acting;
  addOutbox(transaction, context.deps.db, context.orgId, now, notice);
}
