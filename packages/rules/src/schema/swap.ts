// Swaps: `orgs/{orgId}/swaps/{swapId}` and its `private/contacts`. The swap document holds IDs only;
// the phones live in their own document, readable by the parties and admins and never wider.
import { z } from 'zod';
import { id, instant, V } from './common.ts';
import { phone } from './member.ts';

export const SWAP_TYPES = ['exchange', 'giveaway'] as const;
export const SWAP_STATUSES = [
  'open',
  'pendingAdmin',
  'done',
  'declined',
  'cancelled',
  'expired',
] as const;
export type SwapStatus = (typeof SWAP_STATUSES)[number];
/** A swap still waiting for someone: the other side, a taker or an admin. */
export const LIVE_SWAP_STATUSES: readonly SwapStatus[] = ['open', 'pendingAdmin'];

/** Why a swap was cancelled, or that an admin declined it (`declined` + `adminDeclined`); the screen turns it into words. */
export const SWAP_CANCEL_REASONS = [
  'byMember', // the one who offered withdrew it
  'otherSwapDone', // another swap of the same assignment completed
  'shiftChanged', // the shift was cancelled, removed or reassigned
  'memberLeft', // a party left the org
  'adminDeclined', // an admin turned down a swap waiting for approval
] as const;

const side = z.object({ memberId: id, shiftId: id, assignmentId: id });

const swap = z
  .object({
    v: V,
    orgId: id,
    periodId: id,
    type: z.enum(SWAP_TYPES),
    from: side,
    /** An exchange always names the other side and their shift; a giveaway, the taker's new assignment. */
    to: side.nullable(),
    takenBy: id.nullable(),
    /** Derived: every assignment the swap involves, so the others of one assignment are found. */
    assignmentIds: z.array(id).min(1).max(2),
    status: z.enum(SWAP_STATUSES),
    createdAt: instant,
    decidedAt: instant.nullable(),
    decidedBy: id.nullable(),
    expiresAt: instant,
    cancelReason: z.enum(SWAP_CANCEL_REASONS).nullable(),
  })
  .refine((doc) => doc.type === 'giveaway' || doc.to !== null, {
    error: 'an exchange names the other side',
  });
export type SwapDoc = z.infer<typeof swap>;
export const parseSwap = (data: unknown): SwapDoc => swap.parse(data);

/** `swaps/{s}/private/contacts`: each side's phone, if they entered one. */
const swapContacts = z.object({
  v: V,
  from: phone.nullable(),
  to: phone.nullable(),
});
export type SwapContacts = z.infer<typeof swapContacts>;
export const parseSwapContacts = (data: unknown): SwapContacts => swapContacts.parse(data);
