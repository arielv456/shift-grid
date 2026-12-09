// The reminders before a shift: found by the time crossed since the last run, written once per shift
// and rule under a fixed ID, and only to members assigned before the reminder time.
import type {
  DocumentReference,
  QueryDocumentSnapshot,
  QuerySnapshot,
} from 'firebase-admin/firestore';
import {
  parseShift,
  reminderAtFor,
  reminderSearches,
  type ReminderSearch,
} from '@shift-grid/rules';
import { addOutboxOnce } from '../lib/outbox.ts';
import { MAX_SHIFTS, type OrgAt } from './notice-state.ts';

type StoredShift = ReturnType<typeof parseShift>;

/** The time crossed since the last run. */
export type Window = { from: number; to: number };

async function shiftsFor(
  periodRef: DocumentReference,
  search: ReminderSearch,
): Promise<QuerySnapshot | null> {
  const shifts = periodRef.collection('shifts');
  if (search.kind === 'startsAt') {
    return shifts
      .where('startsAt', '>', new Date(search.after))
      .where('startsAt', '<=', new Date(search.upTo))
      .limit(MAX_SHIFTS)
      .get();
  }
  if (search.dates.length === 0) return null;
  return shifts.where('date', 'in', search.dates).limit(MAX_SHIFTS).get();
}

/** One reminder rule's search in one period. */
type Reminding = OrgAt & { periodRef: DocumentReference; window: Window; search: ReminderSearch };

/** The reminders before the period's shifts whose reminder time fell in the window. */
export async function periodReminders(
  at: OrgAt,
  periodRef: DocumentReference,
  window: Window,
): Promise<number> {
  const { memberReminders } = at.org.settings;
  const searches = reminderSearches(memberReminders, window.from, window.to, at.org.timezone);
  let written = 0;
  for (const search of searches) {
    const snap = await shiftsFor(periodRef, search);
    const reminding = { ...at, periodRef, window, search };
    for (const doc of snap?.docs ?? []) written += await remindShift(reminding, doc);
  }
  return written;
}

async function remindShift(reminding: Reminding, doc: QueryDocumentSnapshot): Promise<number> {
  const { db, org, periodRef, window, search } = reminding;
  const shift = parseShift(doc.data());
  const remindAt = reminderAtFor(search, shift, org.timezone);
  if (shift.startsAt <= window.to) return 0;
  const recipients = assignedBy(shift, remindAt);
  if (recipients.length === 0) return 0;
  const { postId, date, startLocal, endLocal } = shift;
  const params = { periodId: periodRef.id, shiftId: doc.id, postId, date, startLocal, endLocal };
  const key = `rem-${periodRef.id}-${doc.id}-${search.key}`;
  const input = { template: 'shift.reminder' as const, params, recipients };
  return addOutboxOnce(db, org.orgId, key, window.to, input);
}

/** Only members already assigned when the reminder time came are reminded. */
const assignedBy = (shift: StoredShift, remindAt: number): string[] =>
  shift.assignments
    .filter((assignment) => assignment.at <= remindAt)
    .map((assignment) => assignment.memberId);
