// The dispatcher's notices step across orgs: every active org in pages, one at a time. Its state lives
// in `platform/dispatcher` (never in an org or period document, which clients listen to):
// `remindersUntil`, the end of the time already searched for reminders, and `staffingHour`, the hour of
// the last under-staffed check.
import type { Firestore, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { parseOrg, type DispatcherState } from '@shift-grid/rules';
import { readDispatcherState, recordStep } from '../lib/dispatcher-state.ts';
import { errorKind } from '../lib/error-kind.ts';
import { eachPage } from '../lib/paging.ts';
import { noticeOrg, type NoticeOptions } from './notices.ts';

const ORG_PAGE = 200;
/** After an outage, reminders more than an hour late are dropped: by then they are noise. */
const MAX_CATCH_UP_MS = 60 * 60 * 1000;

const hourOf = (now: number): string => new Date(now).toISOString().slice(0, 13);

export async function runNotices(db: Firestore, now: number): Promise<number> {
  const state = await readDispatcherState(db);
  const hour = hourOf(now);
  const options = {
    checkStaffing: state.staffingHour !== hour,
    reminders: reminderWindow(state, now),
  };
  const written = await noticeAll(db, now, options);
  const staffing = options.checkStaffing ? { staffingHour: hour } : {};
  await recordStep(db, { remindersUntil: new Date(now), ...staffing });
  return written;
}

/** The time crossed since the last run; the first run only starts the clock: nothing is backfilled. */
function reminderWindow(state: DispatcherState, now: number): NoticeOptions['reminders'] {
  const cursor = state.remindersUntil ?? null;
  const from = cursor === null ? now : Math.max(cursor, now - MAX_CATCH_UP_MS);
  return from < now ? { from, to: now } : null;
}

/** Every active org, a page at a time. */
async function noticeAll(db: Firestore, now: number, options: NoticeOptions): Promise<number> {
  let written = 0;
  const query = db.collection('orgs').where('status', '==', 'active').orderBy('__name__');
  await eachPage(query, ORG_PAGE, async (docs) => {
    for (const doc of docs) written += await noticeOne(db, doc, now, options);
  });
  return written;
}

async function noticeOne(
  db: Firestore,
  doc: QueryDocumentSnapshot,
  now: number,
  options: NoticeOptions,
) {
  try {
    return await noticeOrg(db, parseOrg(doc.data()), now, options);
  } catch (error) {
    // One org that fails must not hold back the others. Its stage and staffing notices come on the
    // next run (they are kept by state); its reminders for this window are lost.
    logger.error('org notices failed', { orgId: doc.id, error: errorKind(error) });
    return 0;
  }
}
