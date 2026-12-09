import { describe, expect, it } from 'vitest';
import { engineMember, engineShift } from './engine-input.ts';

describe('engineShift', () => {
  it('keeps what the check reads and adds the post qualifications', () => {
    const stored = {
      startsAt: 1,
      endsAt: 2,
      date: '2026-12-06',
      categoryIds: ['night'],
      headcount: 2,
      assignedMemberIds: ['m-1'],
      postId: 'gate',
      note: 'not read by the check',
    };
    expect(engineShift('s-1', stored, ['medic'])).toEqual({
      id: 's-1',
      startsAt: 1,
      endsAt: 2,
      date: '2026-12-06',
      categoryIds: ['night'],
      headcount: 2,
      assignedMemberIds: ['m-1'],
      requiredQualificationIds: ['medic'],
    });
  });
});

describe('engineMember', () => {
  it('reads qualifications and restrictions from the private document', () => {
    const secret = { qualificationIds: ['medic'], restrictionCategoryIds: ['night'] };
    expect(engineMember('m-1', secret)).toEqual({
      id: 'm-1',
      qualificationIds: ['medic'],
      restrictedCategoryIds: ['night'],
    });
  });

  it('treats a member with no private document as unqualified and unrestricted', () => {
    expect(engineMember('m-2', null)).toEqual({
      id: 'm-2',
      qualificationIds: [],
      restrictedCategoryIds: [],
    });
  });
});
