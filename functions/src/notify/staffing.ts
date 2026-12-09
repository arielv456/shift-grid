// The admins' under-staffed alert: one digest per threshold for the whole org, whichever periods
// its shifts are in, kept by state in each period's notices record so a shift is announced once.
import type {
  DocumentReference,
  QueryDocumentSnapshot,
  Transaction,
} from 'firebase-admin/firestore';
import {
  parseShift,
  understaffedDue,
  type NoticesDoc,
  type Org,
  type StaffingShift,
  type UnderstaffedGroup,
} from '@shift-grid/rules';
import { addOutbox, type OutboxInput } from '../lib/outbox.ts';
import { adminMemberIds } from '../periods/core.ts';
import { MAX_SHIFTS, noticesOf, readAllNotices, type OrgAt } from './notice-state.ts';

const HOUR_MS = 60 * 60 * 1000;

type StaffingPeriod = { noticesRef: DocumentReference; shifts: StaffingShift[] };

/** Shifts still ahead that start within the largest alert threshold. */
async function upcomingShifts(
  periodRef: DocumentReference,
  org: Org,
  now: number,
): Promise<StaffingShift[]> {
  const furthest = Math.max(0, ...org.settings.adminEmptyAlertsHours);
  if (furthest === 0) return [];
  const snap = await periodRef
    .collection('shifts')
    .where('startsAt', '>', new Date(now))
    .where('startsAt', '<=', new Date(now + furthest * HOUR_MS))
    .limit(MAX_SHIFTS)
    .get();
  return snap.docs.map(staffingShiftOf);
}

function staffingShiftOf(doc: QueryDocumentSnapshot): StaffingShift {
  const shift = parseShift(doc.data());
  const { headcount, startsAt } = shift;
  return { id: doc.id, startsAt, headcount, assigned: shift.assignments.length };
}

/** Each period's new markers, and its groups merged into one per threshold across the periods. */
function staffingDue(
  periods: readonly StaffingPeriod[],
  notices: readonly NoticesDoc[],
  thresholds: readonly number[],
  now: number,
): { markers: string[][]; groups: UnderstaffedGroup[] } {
  const byHours = new Map<number, UnderstaffedGroup>();
  const markers = periods.map((period, index) => {
    const due = understaffedDue(period.shifts, thresholds, notices[index]?.understaffed ?? [], now);
    for (const group of due.groups) mergeGroup(byHours, group);
    return due.markers;
  });
  return { markers, groups: [...byHours.values()] };
}

function mergeGroup(byHours: Map<number, UnderstaffedGroup>, group: UnderstaffedGroup): void {
  const merged = byHours.get(group.hours) ?? { hours: group.hours, shiftIds: [], missing: 0 };
  merged.shiftIds.push(...group.shiftIds);
  merged.missing += group.missing;
  byHours.set(group.hours, merged);
}

/** The periods with shifts inside the alert window, and who is told. */
type Staffing = OrgAt & { periods: StaffingPeriod[]; admins: string[] };

/**
 * One under-staffed digest per admin per threshold per run, for all the org's periods (two
 * periods meet inside the alert window at their boundary). Returns how many outbox entries were written.
 */
export async function staffingNotices(
  at: OrgAt,
  periodRefs: readonly DocumentReference[],
): Promise<number> {
  const periods = await withUpcoming(at, periodRefs);
  if (periods.length === 0) return 0;
  const refs = periods.map((period) => period.noticesRef);
  const notices = await readAllNotices(at, refs);
  const early = staffingDue(periods, notices, at.org.settings.adminEmptyAlertsHours, at.now);
  if (early.groups.length === 0) return 0;
  const staffing = { ...at, periods, admins: await adminMemberIds(at.db, at.org.orgId) };
  return at.db.runTransaction((transaction) => writeStaffing(transaction, staffing));
}

/** The periods that have shifts inside the alert window. */
async function withUpcoming(
  at: OrgAt,
  periodRefs: readonly DocumentReference[],
): Promise<StaffingPeriod[]> {
  const found = await Promise.all(
    periodRefs.map(async (ref) => ({
      noticesRef: noticesOf(ref),
      shifts: await upcomingShifts(ref, at.org, at.now),
    })),
  );
  return found.filter((period) => period.shifts.length > 0);
}

async function writeStaffing(transaction: Transaction, staffing: Staffing): Promise<number> {
  const { db, org, now, periods, admins } = staffing;
  const refs = periods.map((period) => period.noticesRef);
  const notices = await readAllNotices(staffing, refs, transaction);
  const due = staffingDue(periods, notices, org.settings.adminEmptyAlertsHours, now);
  periods.forEach((period, index) => {
    markAlerted(transaction, period.noticesRef, notices[index], due.markers[index] ?? []);
  });
  const inputs = due.groups.map((group) => understaffedNotice(group, admins));
  return inputs.flatMap((input) => addOutbox(transaction, db, org.orgId, now, input)).length;
}

function understaffedNotice(group: UnderstaffedGroup, recipients: string[]): OutboxInput {
  const { hours: withinHours, shiftIds, missing } = group;
  const params = { withinHours, shifts: shiftIds.length, missing };
  return { template: 'admin.understaffed', params, recipients };
}

function markAlerted(
  transaction: Transaction,
  ref: DocumentReference,
  current: NoticesDoc | undefined,
  markers: string[],
): void {
  if (current === undefined || markers.length === 0) return;
  transaction.set(ref, { ...current, understaffed: [...current.understaffed, ...markers] });
}
