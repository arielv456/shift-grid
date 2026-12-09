// The dispatcher's own record, `platform/dispatcher`: when each of its hourly, nightly and monthly steps
// last ran. Never an org or period document, which clients listen to.
import type { Firestore } from 'firebase-admin/firestore';
import {
  EMPTY_DISPATCHER_STATE,
  parseDispatcherState,
  type DispatcherState,
  type WallClock,
} from '@shift-grid/rules';

const DISPATCHER_STATE = 'platform/dispatcher';
/** The nightly steps run at the first tick from this UTC hour, about 03:00–04:00 in Israel. */
const NIGHT_HOUR_UTC = 1;

/** The record, or the state before the dispatcher has ever run. */
export async function readDispatcherState(db: Firestore): Promise<DispatcherState> {
  const snap = await db.doc(DISPATCHER_STATE).get();
  return snap.exists ? parseDispatcherState(snap.data()) : EMPTY_DISPATCHER_STATE;
}

/** Records what a step did; the other steps' fields stay as they are. */
export async function recordStep(
  db: Firestore,
  fields: Record<string, string | Date>,
): Promise<void> {
  await db.doc(DISPATCHER_STATE).set({ v: 1, ...fields }, { merge: true });
}

/** True from the night hour on (UTC) when the step has not run yet on that UTC date. */
export async function isNightlyDue(
  db: Firestore,
  clock: WallClock,
  step: 'integrityDate' | 'statsDate',
): Promise<boolean> {
  if (Number(clock.time.slice(0, 2)) < NIGHT_HOUR_UTC) return false;
  return (await readDispatcherState(db))[step] !== clock.date;
}
