// A shift as calendar events, shared by the feed (server) and the per-shift file (web), so the two never
// name a shift differently or give it a different UID: a member who downloads one shift and also subscribes
// sees it once. The title is copy, so each side formats it from its own translation file.
import type { CalendarEvent } from './ics.ts';
import type { ShiftDoc } from './schema/period.ts';
import { formatTimeRange } from './time/format.ts';

export type ShiftNames = { typeName: string | null; categoryName: string | null };

/** The shift's name in a calendar: its type's, else its time category's, else its hours (a one-off shift). */
export function calendarShiftName(
  shift: Pick<ShiftDoc, 'startLocal' | 'endLocal'>,
  names: ShiftNames,
): string {
  return names.typeName ?? names.categoryName ?? formatTimeRange(shift.startLocal, shift.endLocal);
}

export type MemberShiftEventsInput = {
  orgId: string;
  shiftId: string;
  shift: Pick<ShiftDoc, 'startsAt' | 'endsAt' | 'assignments'>;
  memberId: string;
  title: string;
  location: string;
  timeZone: string;
};

/** One event per assignment of the member on the shift, with the permanent UID `{orgId}.{shiftId}.{assignmentId}`. */
export function memberShiftEvents(input: MemberShiftEventsInput): CalendarEvent[] {
  const { orgId, shiftId, shift, memberId, title, location, timeZone } = input;
  return shift.assignments
    .filter((assignment) => assignment.memberId === memberId)
    .map((assignment) => ({
      uid: `${orgId}.${shiftId}.${assignment.id}`,
      startsAt: shift.startsAt,
      endsAt: shift.endsAt,
      title,
      location,
      timeZone,
    }));
}
