// "send a reminder": the admin picks members from "not completed yet" and they get a push and
// an email. Who is not complete is worked out here again (the list on screen may be old): active members
// whose state says so, or who have no state yet and owe something (they picked nothing). Anyone else
// in the request is skipped, so the reminder never reaches a member who already finished.
import type { DocumentReference, DocumentSnapshot } from 'firebase-admin/firestore';
import {
  effectiveRules,
  outOfReach,
  parseMember,
  parseMemberState,
  parsePeriod,
  parseShift,
  type Override,
  type Period,
  type ShiftDoc,
} from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs, notify, type Acting } from '../lib/acting.ts';
import {
  earlierAnswer,
  withMember,
  type Failure,
  type MemberContext,
  type Refusal,
} from '../lib/callable.ts';
import { recordedTransaction } from '../lib/contention.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { completion, readStates, type StateEntry } from './assignments.ts';
import { docId } from './core.ts';
import { MAX_SHIFTS, type PeriodAt } from './store.ts';

/** An org has at most a few hundred members; one request names each at most once. */
const MAX_RECIPIENTS = 500;

export type ReminderAnswer =
  | { ok: true; sent: number; skipped: number }
  | Failure<'NOT_FOUND' | 'NOT_PUBLISHED' | 'PERIOD_ENDED' | Refusal>;

const reminderInput = z.object({
  periodId: docId,
  memberIds: z.array(docId).min(1).max(MAX_RECIPIENTS),
});
type ReminderInput = z.infer<typeof reminderInput>;
type Owed = Omit<PeriodAt, 'now'>;

/**
 * Who of the named members still owes shifts and can be reached: active, not archived, signed in (a
 * no-login member gets nothing). Read without a transaction: a reminder changes no assignment,
 * so it must not lock the states members are picking with; a pick meanwhile only means one
 * reminder too many.
 */
export async function stillOwing(at: Owed, memberIds: string[]): Promise<string[]> {
  return (await owingOf(at, memberIds)).map((item) => item.memberId);
}

/**
 * The "closing soon" notice: still owing, and some open shift could still count towards what is
 * missing — a member nothing is left for is not asked. Coarse on purpose: restrictions and
 * qualifications are not read, so when unsure the member still hears, as before.
 */
export async function owingWithRoom(at: PeriodAt, memberIds: string[]): Promise<string[]> {
  const [owing, shifts] = await Promise.all([owingOf(at, memberIds), shiftsOf(at.periodRef)]);
  return owing.filter((item) => hasRoom(at, shifts, item)).map((item) => item.memberId);
}

type Missing = { ruleId: string; deficit: number }[];
type Owing = { memberId: string; missing: Missing; override: Override | null };

async function owingOf(at: Owed, memberIds: string[]): Promise<Owing[]> {
  if (memberIds.length === 0) return [];
  const { db, org, periodRef, period } = at;
  const memberRefs = memberIds.map((memberId) => db.doc(`orgs/${org.orgId}/members/${memberId}`));
  const [memberSnaps, states] = await Promise.all([
    db.getAll(...memberRefs),
    readStates(db, periodRef, memberIds),
  ]);
  return memberIds.flatMap((memberId, index) => {
    const entry = states.get(memberId);
    const missing = missingOf(memberSnaps[index], entry, period);
    return missing.length > 0 ? [{ memberId, missing, override: entry?.override ?? null }] : [];
  });
}

function missingOf(
  snap: DocumentSnapshot | undefined,
  entry: StateEntry | undefined,
  period: Period,
): Missing {
  if (snap?.exists !== true) return [];
  const member = parseMember(snap.data());
  if (member.status !== 'active' || member.archived || member.uid === null || !entry) return [];
  if (entry.state.exists) return parseMemberState(entry.state.data()).missing;
  return completion(period.rules, entry.override, []).missing;
}

async function shiftsOf(periodRef: DocumentReference): Promise<ShiftDoc[]> {
  const snap = await periodRef.collection('shifts').limit(MAX_SHIFTS).get();
  return snap.docs.map((doc) => parseShift(doc.data()));
}

function hasRoom({ period, now }: PeriodAt, shifts: ShiftDoc[], owing: Owing): boolean {
  const stuck = outOfReach({
    effective: effectiveRules(period.rules, owing.override),
    status: { missing: owing.missing },
    shifts,
    memberId: owing.memberId,
    restrictedCategoryIds: [],
    now,
  });
  return stuck.length < owing.missing.length;
}

export const sendReminder = withMember('admin', {
  input: reminderInput,
  rateLimit: GENERAL_LIMIT,
  handler: remind,
});

async function remind(context: MemberContext, input: ReminderInput): Promise<ReminderAnswer> {
  const opened = await openPeriod(context, input.periodId);
  if (!opened.isOpen) return opened.answer;
  const memberIds = [...new Set(input.memberIds)];
  const recipients = await stillOwing(opened.at, memberIds);
  const sending = {
    periodRef: opened.at.periodRef,
    recipients,
    skipped: memberIds.length - recipients.length,
  };
  // Only the request record, the outbox item and the audit entry are written, together (idempotent).
  return recordedTransaction<ReminderAnswer>(context, [], (transaction) =>
    sendIn(actingIn(transaction, context), sending),
  );
}

type Opened = { isOpen: true; at: Owed } | { isOpen: false; answer: ReminderAnswer };

/** The period, while members can still pick in it; or the earlier answer to the same request. */
async function openPeriod(context: MemberContext, periodId: string): Promise<Opened> {
  const { db } = context.deps;
  const periodRef = db.doc(`orgs/${context.orgId}/periods/${periodId}`);
  const [requestSnap, periodSnap] = await db.getAll(context.requestRef, periodRef);
  const earlier = earlierAnswer<ReminderAnswer>(requestSnap, context.caller.uid);
  if (earlier) return { isOpen: false, answer: earlier };
  if (!periodSnap?.exists) return { isOpen: false, answer: { ok: false, code: 'NOT_FOUND' } };
  const period = parsePeriod(periodSnap.data());
  const refusal = closedRefusal(period);
  if (refusal) return { isOpen: false, answer: refusal };
  return { isOpen: true, at: { db, org: context.org, periodRef, period } };
}

/** Members can't see a draft; after the last stage there is nothing left to pick. */
function closedRefusal(period: Period): Failure<'NOT_PUBLISHED' | 'PERIOD_ENDED'> | null {
  if (period.status === 'draft') return { ok: false, code: 'NOT_PUBLISHED' };
  const hasEnded = period.status === 'closed' || period.status === 'archived';
  return hasEnded ? { ok: false, code: 'PERIOD_ENDED' } : null;
}

type Sending = { periodRef: DocumentReference; recipients: string[]; skipped: number };

function sendIn(acting: Acting, { periodRef, recipients, skipped }: Sending): ReminderAnswer {
  const params = { periodId: periodRef.id };
  notify(acting, { template: 'period.completeReminder', params, recipients });
  if (recipients.length > 0) {
    auditAs(acting, { action: 'reminder.send', periodId: periodRef.id, memberIds: recipients });
  }
  return { ok: true, sent: recipients.length, skipped };
}
