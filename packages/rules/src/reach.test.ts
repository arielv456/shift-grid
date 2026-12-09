import { describe, expect, it } from 'vitest';
import { TEMPLATE, TZ } from './fixtures.ts';
import { memberStatus } from './limits.ts';
import { outOfReach, type ReachInput, type ReachShift } from './reach.ts';
import { instantOf } from './time/zone.ts';

const NOW = instantOf('2026-12-07', '09:00', TZ);
const LATER = instantOf('2026-12-08', '06:00', TZ);
const EARLIER = instantOf('2026-12-07', '06:00', TZ);

const shift = (kind: string, extra: Partial<ReachShift> = {}): ReachShift => ({
  startsAt: LATER,
  categoryIds: [kind],
  assignedMemberIds: [],
  headcount: 1,
  ...extra,
});
const full = (kind: string): ReachShift => shift(kind, { assignedMemberIds: ['m-other'] });

/** The template: 2 shifts in all, at least one evening or night. The member holds nothing yet. */
function reach(shifts: ReachShift[], extra: Partial<ReachInput> = {}): string[] {
  return outOfReach({
    effective: TEMPLATE,
    status: memberStatus(TEMPLATE, []),
    shifts,
    memberId: 'm-1',
    restrictedCategoryIds: [],
    now: NOW,
    ...extra,
  });
}

describe('outOfReach', () => {
  it('is empty while a free shift can meet every missing minimum', () => {
    expect(reach([shift('day'), shift('night')])).toEqual([]);
  });

  it('lists the total and the quota when every place is taken', () => {
    expect(reach([full('day'), full('night')])).toEqual(['total', 'q-evening-night']);
  });

  it('lists only the quota when day places are free but no evening or night is', () => {
    expect(reach([shift('day'), full('night')])).toEqual(['q-evening-night']);
  });

  it('counts a shift with a place left even when someone else holds one', () => {
    const shared = shift('night', { headcount: 2, assignedMemberIds: ['m-other'] });
    expect(reach([shared])).toEqual([]);
  });

  it('does not count a shift that has started', () => {
    expect(reach([shift('night', { startsAt: EARLIER })])).toEqual(['total', 'q-evening-night']);
  });

  it('does not count a shift the member already holds', () => {
    const mine = shift('night', { headcount: 2, assignedMemberIds: ['m-1'] });
    expect(reach([mine])).toEqual(['total', 'q-evening-night']);
  });

  it('does not count a shift in a category the member is restricted from', () => {
    const shifts = [shift('day'), shift('night')];
    expect(reach(shifts, { restrictedCategoryIds: ['night'] })).toEqual(['q-evening-night']);
  });

  it('is empty for a member with nothing missing', () => {
    const status = memberStatus(TEMPLATE, [{ categoryIds: ['day'] }, { categoryIds: ['night'] }]);
    expect(reach([], { status })).toEqual([]);
  });
});
