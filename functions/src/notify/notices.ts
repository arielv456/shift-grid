// The notices the dispatcher writes on its own, per org and per published period:
// - a stage opened and a stage closing soon, and the admins' reminder for an `auto` stage nobody ran
// kept by state (stage-notices.ts);
// - the admins' under-staffed alert, one digest per threshold for the whole org (staffing.ts);
// - the reminders before a shift, found by the time crossed since the last run (reminders.ts).
import type { Firestore, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { parsePeriod, type Org } from '@shift-grid/rules';
import type { OrgAt } from './notice-state.ts';
import { periodReminders, type Window } from './reminders.ts';
import { staffingNotices } from './staffing.ts';
import { stageNotices } from './stage-notices.ts';

/** Published periods with shifts still ahead; a draft tells nobody anything. */
const NOTICE_STATUSES = ['scheduled', 'active', 'closed'];
const MAX_PERIODS = 20;

export type NoticeOptions = {
  /** The under-staffed check reads every shift of the next two days, so it runs once an hour. */
  checkStaffing: boolean;
  /** The time crossed since the last run, or null on the very first run. */
  reminders: Window | null;
};

/** Every notice due now in one active org. Takes `now` from its caller, so tests own the clock. */
export async function noticeOrg(
  db: Firestore,
  org: Org,
  now: number,
  options: NoticeOptions,
): Promise<number> {
  const periods = await publishedPeriods(db, org.orgId);
  const at = { db, org, now };
  let written = 0;
  for (const doc of periods) written += await periodNotices(at, doc, options);
  const refs = periods.map((doc) => doc.ref);
  if (options.checkStaffing) written += await staffingNotices(at, refs);
  return written;
}

async function publishedPeriods(db: Firestore, orgId: string): Promise<QueryDocumentSnapshot[]> {
  const snap = await db
    .collection(`orgs/${orgId}/periods`)
    .where('status', 'in', NOTICE_STATUSES)
    .limit(MAX_PERIODS)
    .get();
  return snap.docs;
}

async function periodNotices(
  at: OrgAt,
  doc: QueryDocumentSnapshot,
  options: NoticeOptions,
): Promise<number> {
  const stages = await stageNotices({ ...at, periodRef: doc.ref, period: parsePeriod(doc.data()) });
  const window = options.reminders;
  return stages + (window === null ? 0 : await periodReminders(at, doc.ref, window));
}
