// Publishing a draft — by an admin's call and by a recurring period that publishes on its own.
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import { parsePeriod, type Org, type Period, type PeriodStatus } from '@shift-grid/rules';
import { addAudit } from '../lib/audit.ts';
import { addOutbox } from '../lib/outbox.ts';
import { statusFields } from './core.ts';
import { checkFeasibility, type FeasibilityResult } from './feasibility.ts';
import type { PeriodAt, PeriodRefAt } from './store.ts';

export type PublishCode = 'NOT_FOUND' | 'NOT_DRAFT' | 'NO_STAGES' | 'NOT_FEASIBLE' | 'CHANGED';
export type PublishResult = { ok: true } | { ok: false; code: PublishCode };
type Actor = { uid: string; memberId: string | null };
type Recorder = (transaction: Transaction, result: PublishResult) => void;
type Checked =
  { ok: true; at: PeriodAt; check: FeasibilityResult } | { ok: false; code: PublishCode };
/** A draft that passed the check: as it was read, what the check found, who publishes it. */
type Publishing = { at: PeriodAt; check: FeasibilityResult; actor: Actor; record: Recorder };

/**
 * Publishes a draft: refused while feasibility has an error or the draft has no stage.
 * The check runs on what is stored; if an admin edits the draft meanwhile, the answer is `CHANGED` and
 * nothing is published. Each assigned member gets one "your shifts" notice, and the org's time
 * zone is fixed from now on. `record` runs inside the transaction with the answer.
 */
export async function publishDraft(
  db: Firestore,
  org: Org,
  periodRef: DocumentReference,
  now: number,
  actor: Actor,
  record: Recorder = () => undefined,
): Promise<PublishResult> {
  const checked = await checkDraft({ db, org, periodRef, now });
  if (!checked.ok) return checked;
  const publishing = { at: checked.at, check: checked.check, actor, record };
  return db.runTransaction((transaction) => publishIn(transaction, publishing));
}

async function checkDraft(at: PeriodRefAt): Promise<Checked> {
  const snap = await at.periodRef.get();
  if (!snap.exists) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(snap.data());
  if (period.status !== 'draft') return { ok: false, code: 'NOT_DRAFT' };
  if (period.stages.length === 0) return { ok: false, code: 'NO_STAGES' };
  const check = await checkFeasibility({ ...at, period }, true);
  if (!check.ok) return { ok: false, code: 'NOT_FEASIBLE' };
  return { ok: true, at: { ...at, period }, check };
}

async function publishIn(transaction: Transaction, publishing: Publishing): Promise<PublishResult> {
  const snap = await transaction.get(publishing.at.periodRef);
  if (!snap.exists) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(snap.data());
  if (period.status !== 'draft') return { ok: false, code: 'NOT_DRAFT' };
  const isChanged = period.configVersion !== publishing.at.period.configVersion;
  if (isChanged) return { ok: false, code: 'CHANGED' };
  const { status } = writePublished(transaction, publishing, period);
  tellAssigned(transaction, publishing);
  auditPublish(transaction, publishing, status);
  const result: PublishResult = { ok: true };
  publishing.record(transaction, result);
  return result;
}

function writePublished(transaction: Transaction, { at, check }: Publishing, period: Period) {
  const { db, org, periodRef, now } = at;
  const fields = statusFields(period, org.timezone, now);
  const published = { publishedAt: new Date(now), feasibilityOk: true, places: check.places };
  transaction.update(periodRef, { ...fields, ...published });
  if (!org.timezoneLocked) {
    transaction.update(db.doc(`orgs/${org.orgId}`), { timezoneLocked: true });
  }
  return fields;
}

/** One "your shifts" notice to each member assigned in the draft. */
function tellAssigned(transaction: Transaction, { at, check }: Publishing): void {
  const { db, org, periodRef, now } = at;
  addOutbox(transaction, db, org.orgId, now, {
    template: 'period.yourShifts',
    params: { periodId: periodRef.id },
    recipients: check.assignedMemberIds,
  });
}

function auditPublish(
  transaction: Transaction,
  publishing: Publishing,
  status: PeriodStatus,
): void {
  const { db, org, periodRef, now } = publishing.at;
  addAudit(transaction, db, org.orgId, now, {
    action: 'period.publish',
    actorUid: publishing.actor.uid,
    actorMemberId: publishing.actor.memberId,
    periodId: periodRef.id,
    before: { status: 'draft' },
    after: { status },
  });
}
