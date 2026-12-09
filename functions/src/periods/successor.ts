// The next period of a recurring one: made by the dispatcher as a draft with the same rules and the
// stages moved along, filled with its shifts, and published on its own when the period asks for it.
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import {
  formatDateRange,
  nextPeriodOf,
  parsePeriod,
  type Org,
  type Period,
  type Recurrence,
  type Stage,
} from '@shift-grid/rules';
import { addAudit } from '../lib/audit.ts';
import { addOutbox } from '../lib/outbox.ts';
import {
  adminMemberIds,
  createDraft,
  isSuccessorDue,
  neighbours,
  SYSTEM,
  type Neighbours,
  type NewPeriod,
} from './core.ts';
import { publishDraft } from './publish.ts';
import { addMissingShifts } from './store.ts';
import { refreshDerived } from './violations.ts';

/** A recurring period publishes itself only when no stage starts within the hour. */
const AUTO_PUBLISH_MARGIN_MS = 60 * 60 * 1000;

type Ref = DocumentReference;
/** One successor being made: of which period, at what instant, and who hears of it. */
type Recurring = {
  db: Firestore;
  org: Org;
  periodRef: Ref;
  now: number;
  admins: string[];
  successorRef: Ref;
};
type DuePeriod = Period & { recurrence: Recurrence };
type Next = { startDate: string; endDate: string; stages: Stage[] };
type Created = { range: Next; autoPublish: boolean };

/** Makes the successor of a recurring period as a draft. Returns its reference, or null when it exists. */
export async function createSuccessor(
  db: Firestore,
  org: Org,
  periodRef: Ref,
  now: number,
): Promise<Ref | null> {
  const admins = await adminMemberIds(db, org.orgId);
  const successorRef = db.collection(`orgs/${org.orgId}/periods`).doc();
  const recurring = { db, org, periodRef, now, admins, successorRef };
  const created = await db.runTransaction((transaction) => recurIn(transaction, recurring));
  if (created === null) return null;
  await fillSuccessor(recurring, created);
  return successorRef;
}

async function recurIn(transaction: Transaction, recurring: Recurring): Promise<Created | null> {
  const period = await duePeriod(transaction, recurring);
  if (period === null) return null;
  const { db, org } = recurring;
  const next = nextPeriodOf(period, org.timezone);
  const around = await neighbours(transaction, db.doc(`orgs/${org.orgId}`), next);
  // The dates are taken by a period someone made by hand: nothing to create, now or later, and the
  // admins are told why no period came.
  if (around.hasOverlap) {
    skipRecurrence(transaction, recurring, next);
    return null;
  }
  makeSuccessor(transaction, recurring, { period, next, around });
  return { range: next, autoPublish: period.recurrence.autoPublish };
}

async function duePeriod(
  transaction: Transaction,
  recurring: Recurring,
): Promise<DuePeriod | null> {
  const { org, periodRef, now } = recurring;
  const snap = await transaction.get(periodRef);
  if (!snap.exists) return null;
  const period = parsePeriod(snap.data());
  const { recurrence } = period;
  const isDue = recurrence !== null && isSuccessorDue(period, org.timezone, now);
  return isDue ? { ...period, recurrence } : null;
}

function skipRecurrence(transaction: Transaction, recurring: Recurring, next: Next): void {
  const { db, org, periodRef, now, admins } = recurring;
  transaction.update(periodRef, { recurredAt: new Date(now) });
  addOutbox(transaction, db, org.orgId, now, {
    template: 'period.recurrenceSkipped',
    params: { periodId: periodRef.id, startDate: next.startDate, endDate: next.endDate },
    recipients: admins,
  });
}

type Made = { period: DuePeriod; next: Next; around: Neighbours };

function makeSuccessor(transaction: Transaction, recurring: Recurring, made: Made): void {
  const { db, org, periodRef, now, admins, successorRef } = recurring;
  createDraft(transaction, successorRef, successorDraft(recurring, made), made.around);
  transaction.update(periodRef, { recurredAt: new Date(now) });
  // The admins hear of every successor; a failed auto-publish adds its own notice below.
  addOutbox(transaction, db, org.orgId, now, {
    template: 'period.recurringDraft',
    params: { periodId: successorRef.id },
    recipients: admins,
  });
  auditRecur(transaction, recurring, made.next);
}

const successorDraft = ({ org, now }: Recurring, { period, next }: Made): NewPeriod => ({
  orgId: org.orgId,
  // Named by its dates.
  name: formatDateRange(next.startDate, next.endDate),
  startDate: next.startDate,
  endDate: next.endDate,
  createdBy: SYSTEM,
  now,
  rules: period.rules,
  stages: next.stages,
  recurrence: period.recurrence,
});

function auditRecur(transaction: Transaction, recurring: Recurring, next: Next): void {
  const { db, org, periodRef, now, successorRef } = recurring;
  addAudit(transaction, db, org.orgId, now, {
    action: 'period.recur',
    actorUid: SYSTEM,
    actorMemberId: null,
    periodId: successorRef.id,
    params: { fromPeriodId: periodRef.id, startDate: next.startDate, endDate: next.endDate },
  });
}

async function fillSuccessor(recurring: Recurring, created: Created): Promise<void> {
  const { db, org, successorRef, now } = recurring;
  await addMissingShifts(successorRef, org, created.range);
  await refreshDerived(db, org, successorRef, now);
  if (created.autoPublish) await autoPublish(recurring, created.range);
}

async function autoPublish(recurring: Recurring, range: Next): Promise<void> {
  const { db, org, successorRef, now } = recurring;
  const isEarlyEnough = range.stages.every(
    (stage) => stage.startsAt > now + AUTO_PUBLISH_MARGIN_MS,
  );
  const system = { uid: SYSTEM, memberId: null };
  const published = isEarlyEnough ? await publishDraft(db, org, successorRef, now, system) : null;
  if (published?.ok === true) {
    await refreshDerived(db, org, successorRef, now);
  } else {
    // It stays a draft and the admins are told.
    await tellPublishFailed(recurring);
  }
}

async function tellPublishFailed({ db, org, successorRef, now, admins }: Recurring): Promise<void> {
  const batch = db.batch();
  addOutbox(batch, db, org.orgId, now, {
    template: 'period.autoPublishFailed',
    params: { periodId: successorRef.id },
    recipients: admins,
  });
  await batch.commit();
}
