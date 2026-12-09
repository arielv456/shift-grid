import { describe, expect, it } from 'vitest';
import { rankCandidates, type Candidate } from './candidates.ts';
import { MEMBER, TEMPLATE, held, shiftOn } from './fixtures.ts';
import { instantOf } from './time/zone.ts';

const NOW = instantOf('2026-12-01', '12:00', 'Asia/Jerusalem');

function candidate(id: string, extra: Partial<Candidate> = {}): Candidate {
  return {
    member: { ...MEMBER, id },
    override: null,
    held: [],
    adjacent: [],
    ...extra,
  };
}

describe('rankCandidates', () => {
  it('puts the member missing the most first and keeps the given order on a tie', () => {
    const night = shiftOn('2026-12-10', 'night');
    const day = shiftOn('2026-12-06', 'day');
    const ranking = rankCandidates({
      rules: TEMPLATE,
      shift: night,
      candidates: [
        candidate('one-day', { held: [held(day)] }),
        candidate('none-a'),
        candidate('none-b'),
      ],
      now: NOW,
    });
    expect(ranking.eligible.map((item) => item.memberId)).toEqual(['none-a', 'none-b', 'one-day']);
    expect(ranking.eligible[2]?.missing).toEqual([
      { ruleId: 'total', deficit: 1 },
      { ruleId: 'q-evening-night', deficit: 1 },
    ]);
    expect(ranking.notEligible).toEqual([]);
  });

  it('marks a member over a quota cap as not eligible, that rule first', () => {
    const night = shiftOn('2026-12-10', 'night');
    const day = shiftOn('2026-12-10', 'day');
    const helps = candidate('helps', { held: [held(shiftOn('2026-12-06', 'day'))] });
    const ranking = rankCandidates({
      rules: { ...TEMPLATE, total: { min: 1, max: 2 } },
      shift: day,
      candidates: [candidate('no-quota', { held: [held(night)] }), helps],
      now: NOW,
    });
    // `no-quota` has met everything; `helps` already holds the one day shift allowed.
    expect(ranking.eligible.map((item) => item.memberId)).toEqual(['no-quota']);
    expect(ranking.notEligible.map((item) => item.warnings[0]?.code)).toEqual(['QUOTA_MAX']);
  });

  it('sorts by the quota tie-break when the total deficit is equal', () => {
    const evening = shiftOn('2026-12-10', 'evening');
    const ranking = rankCandidates({
      rules: { ...TEMPLATE, total: { min: 1, max: 3 } },
      shift: evening,
      candidates: [
        candidate('met', { held: [held(shiftOn('2026-12-06', 'night'))] }),
        candidate('lacks', { held: [held(shiftOn('2026-12-06', 'day'))] }),
      ],
      now: NOW,
    });
    expect(ranking.eligible.map((item) => item.memberId)).toEqual(['lacks', 'met']);
  });

  it('ranks by the quota shifts still missing when there is no total minimum', () => {
    const night = shiftOn('2026-12-10', 'night');
    const quotas = TEMPLATE.quotas.map((quota) =>
      quota.id === 'q-evening-night' ? { ...quota, min: 2, max: 3 } : quota,
    );
    const ranking = rankCandidates({
      rules: { ...TEMPLATE, total: { min: null, max: 4 }, quotas },
      shift: night,
      candidates: [
        candidate('misses-one', { held: [held(shiftOn('2026-12-06', 'evening'))] }),
        candidate('misses-two'),
      ],
      now: NOW,
    });
    expect(ranking.eligible.map((item) => item.memberId)).toEqual(['misses-two', 'misses-one']);
  });

  it('lists a member the shift bends a rule for with every warning, the first in check order', () => {
    const night = shiftOn('2026-12-10', 'night', { requiredQualificationIds: ['driver'] });
    const ranking = rankCandidates({
      rules: TEMPLATE,
      shift: night,
      candidates: [
        candidate('exempt', {
          member: { id: 'exempt', qualificationIds: [], restrictedCategoryIds: ['night'] },
        }),
        candidate('driver', {
          member: { id: 'driver', qualificationIds: ['driver'], restrictedCategoryIds: [] },
        }),
      ],
      now: NOW,
    });
    expect(ranking.eligible.map((item) => item.memberId)).toEqual(['driver']);
    expect(ranking.notEligible).toHaveLength(1);
    expect(ranking.notEligible[0]?.warnings.map((item) => item.code)).toEqual([
      'NOT_QUALIFIED',
      'RESTRICTED',
    ]);
  });

  it('counts a shift in the next period for rest', () => {
    const night = shiftOn('2026-12-12', 'night');
    const next = shiftOn('2026-12-13', 'day');
    const ranking = rankCandidates({
      rules: TEMPLATE,
      shift: night,
      candidates: [candidate('tired', { adjacent: [held(next)] })],
      now: NOW,
    });
    expect(ranking.notEligible[0]?.warnings.map((item) => item.code)).toEqual(['REST']);
  });

  it('leaves out members already on the shift, and everyone when it is full', () => {
    const day = shiftOn('2026-12-10', 'day', { headcount: 2, assignedMemberIds: ['on'] });
    const open = rankCandidates({
      rules: TEMPLATE,
      shift: day,
      candidates: [candidate('on'), candidate('free')],
      now: NOW,
    });
    expect(open.eligible.map((item) => item.memberId)).toEqual(['free']);
    const full = rankCandidates({
      rules: TEMPLATE,
      shift: { ...day, assignedMemberIds: ['on', 'other'] },
      candidates: [candidate('free')],
      now: NOW,
    });
    expect(full).toEqual({ eligible: [], notEligible: [] });
  });
});
