// Stored documents as the check reads them. The server and the browser both build check input from
// a shift document and a member's private document, so the mapping lives here once.
import type { MemberPrivate } from './schema/member.ts';
import type { Member, Shift } from './types.ts';

/** The fields of a stored shift the check reads. */
export type StoredShift = Omit<Shift, 'id' | 'requiredQualificationIds'>;

/** A stored shift as the check reads it, with its post's required qualifications. */
export function engineShift(id: string, shift: StoredShift, required: string[]): Shift {
  const { startsAt, endsAt, date, categoryIds, headcount, assignedMemberIds } = shift;
  return {
    id,
    startsAt,
    endsAt,
    date,
    categoryIds,
    headcount,
    assignedMemberIds,
    requiredQualificationIds: required,
  };
}

type Secret = Pick<MemberPrivate, 'qualificationIds' | 'restrictionCategoryIds'>;

/** A member as the check reads them; no private document means no qualifications and no restrictions. */
export function engineMember(id: string, secret: Secret | null | undefined): Member {
  return {
    id,
    qualificationIds: secret?.qualificationIds ?? [],
    restrictedCategoryIds: secret?.restrictionCategoryIds ?? [],
  };
}
