import { instantOf, memberStatus, type RuleSet, type ShiftDoc } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import type { Item } from '../data/useFirestore.ts';
import { reachOf } from './reach.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

const TZ = 'Asia/Jerusalem';
const NOW = instantOf('2030-01-01', '12:00', TZ);

function night(id: string, extra: Partial<ShiftDoc> = {}): Item<ShiftDoc> {
  const startsAt = instantOf('2030-01-07', '22:00', TZ);
  return {
    id,
    data: {
      startsAt,
      postId: 'post-patrol',
      headcount: 1,
      categoryIds: ['cat-night'],
      assignedMemberIds: [],
      ...extra,
    } as ShiftDoc,
  };
}

const RULES = {
  v: 1,
  total: { min: 1, max: 2 },
  quotas: [{ id: 'q-night', label: 'לילה', selector: ['cat-night'], min: 1, max: null }],
  restHours: 8,
  noConsecutive: [],
} as unknown as RuleSet;

function reach(shifts: Item<ShiftDoc>[], qualificationIds: string[] = ['q-drive']) {
  const data = {
    shifts,
    secret: { v: 1, orgId: 'org-1', qualificationIds, restrictionCategoryIds: [] },
    posts: [{ id: 'post-patrol', data: { name: 'סיור', requiredQualificationIds: ['q-drive'] } }],
  } as unknown as MemberPeriodData;
  const status = memberStatus(RULES, []);
  return reachOf({ data, effective: RULES, status, memberId: 'm-1', now: NOW });
}

describe('nothing left to take on the home', () => {
  it('still asks while a free shift can meet the minimums', () => {
    const result = reach([night('a')]);
    expect(result).toMatchObject({ stuck: [], isNothingLeft: false });
    expect(result.asked.missing.map((item) => item.ruleId)).toEqual(['total', 'q-night']);
  });

  it('asks for nothing once every place is taken', () => {
    const result = reach([night('a', { assignedMemberIds: ['m-other'] })]);
    expect(result).toMatchObject({ stuck: ['total', 'q-night'], isNothingLeft: true });
    expect(result.asked.missing).toEqual([]);
  });

  it('does not count a free shift of a post the member is not qualified for', () => {
    expect(reach([night('a')], []).isNothingLeft).toBe(true);
  });
});
