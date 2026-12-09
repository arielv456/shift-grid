// A stage opened and a stage closing soon, and the admins' reminder for an `auto` stage nobody ran
// kept by state, so a stage that was already due when its period was published, or while the
// dispatcher was down, is still announced.
import {
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Transaction,
} from 'firebase-admin/firestore';
import {
  autoRemindersDue,
  stageNoticesDue,
  wallClock,
  type AutoReminder,
  type NoticesDoc,
  type Org,
  type Period,
  type Stage,
} from '@shift-grid/rules';
import { addOutbox, type OutboxInput } from '../lib/outbox.ts';
import { adminMemberIds, activeMemberIds } from '../periods/core.ts';
import { owingWithRoom } from '../periods/remind.ts';
import type { PeriodAt } from '../periods/store.ts';
import { noticesOf, readNotices } from './notice-state.ts';

/** Who each stage notice goes to, read before the transaction that writes it. */
async function audiences(at: PeriodAt) {
  const { db, org } = at;
  const members = await activeMemberIds(db, org.orgId);
  // "Closing soon" goes to who still owes and has something left to pick.
  const owing = await owingWithRoom(at, members);
  const admins = await adminMemberIds(db, org.orgId);
  return { members, owing, admins };
}

type People = Awaited<ReturnType<typeof audiences>>;
type Due = { opened: Stage[]; closing: Stage[]; auto: AutoReminder[] };

/** When the period's latest auto-assign draft was run, or null when none was. */
async function lastRunAt(periodRef: DocumentReference): Promise<number | null> {
  const snap = await periodRef.collection('drafts').orderBy('createdAt', 'desc').limit(1).get();
  const createdAt: unknown = snap.docs[0]?.get('createdAt');
  return createdAt instanceof Timestamp ? createdAt.toMillis() : null;
}

function noticesDue(period: Period, notices: NoticesDoc, ranAt: number | null, now: number): Due {
  return {
    ...stageNoticesDue(period.stages, notices, now),
    auto: autoRemindersDue(period.stages, notices.autoReminders, ranAt, now),
  };
}

const dueIn = (at: PeriodAt, snap: DocumentSnapshot, ranAt: number | null): Due =>
  noticesDue(at.period, readNotices(at.org, snap), ranAt, at.now);

const isEmpty = (due: Due): boolean =>
  due.opened.length + due.closing.length + due.auto.length === 0;

/** The outbox entries for the stages that are due: who hears of each. */
function inputsFor(org: Org, periodId: string, due: Due, people: People): OutboxInput[] {
  const stageParams = (stage: Stage): NonNullable<OutboxInput['params']> => {
    const end = wallClock(stage.endsAt, org.timezone);
    return { periodId, stageId: stage.id, date: end.date, time: end.time };
  };
  const notices = (template: OutboxInput['template'], stages: Stage[], recipients: string[]) =>
    stages.map((stage) => ({ template, params: stageParams(stage), recipients }));
  const autoStages = due.auto.map(({ stage }) => stage);
  return [
    ...notices('period.stageOpened', due.opened, people.members),
    ...notices('period.stageClosing', due.closing, people.owing),
    ...notices('admin.autoNotRun', autoStages, people.admins),
  ];
}

/** Stage notices for one period; returns how many outbox entries were written. */
export async function stageNotices(at: PeriodAt): Promise<number> {
  const noticesRef = noticesOf(at.periodRef);
  // A first look outside the transaction, so a period with nothing due costs one read; the drafts are
  // read only when an auto reminder could be due.
  const early = dueIn(at, await noticesRef.get(), null);
  if (isEmpty(early)) return 0;
  const ranAt = early.auto.length > 0 ? await lastRunAt(at.periodRef) : null;
  // A stage whose draft was run before its reminder went out is never marked, so check again here
  // rather than read every member on every tick (read budget).
  if (isEmpty(dueIn(at, await noticesRef.get(), ranAt))) return 0;
  const people = await audiences(at);
  return at.db.runTransaction((transaction) =>
    writeStageNotices(transaction, at, { ranAt, people }),
  );
}

async function writeStageNotices(
  transaction: Transaction,
  at: PeriodAt,
  { ranAt, people }: { ranAt: number | null; people: People },
): Promise<number> {
  const noticesRef = noticesOf(at.periodRef);
  const notices = readNotices(at.org, await transaction.get(noticesRef));
  const due = noticesDue(at.period, notices, ranAt, at.now);
  const { db, org, now } = at;
  const inputs = inputsFor(org, at.periodRef.id, due, people);
  const written = inputs.flatMap((input) => addOutbox(transaction, db, org.orgId, now, input));
  transaction.set(noticesRef, announced(notices, due));
  return written.length;
}

/** The record with the stages just announced marked, so they are never announced again. */
const announced = (notices: NoticesDoc, due: Due): NoticesDoc => ({
  ...notices,
  openedStageIds: [...notices.openedStageIds, ...due.opened.map((stage) => stage.id)],
  closingStageIds: [...notices.closingStageIds, ...due.closing.map((stage) => stage.id)],
  autoReminders: [...notices.autoReminders, ...due.auto.map((item) => item.key)],
});
