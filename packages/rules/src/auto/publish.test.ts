import { describe, expect, it } from 'vitest';
import { MEMBER, TEMPLATE, TZ, shiftOn } from '../fixtures.ts';
import { instantOf } from '../time/zone.ts';
import type { Shift, ShiftTime } from '../types.ts';
import type { AutoInput } from './candidates.ts';
import { draftToPublish, validateDraft, type PublishInput } from './publish.ts';

const NOW = instantOf('2031-02-01', '12:00', TZ);
const time = ({ id, startsAt, endsAt, date, categoryIds }: Shift): ShiftTime => ({
  id,
  startsAt,
  endsAt,
  date,
  categoryIds,
});

const input = (drafted: Shift[], extra: Partial<PublishInput> = {}): PublishInput => ({
  rules: TEMPLATE,
  override: null,
  member: MEMBER,
  held: [],
  drafted,
  adjacent: [],
  now: NOW,
  ...extra,
});

const ids = (shifts: Shift[]): string[] => shifts.map((shift) => shift.id);

describe('draftToPublish', () => {
  it('keeps a drafted set that fits as a whole', () => {
    const day = shiftOn('2031-02-02', 'day', { id: 'a-day' });
    const night = shiftOn('2031-02-03', 'night', { id: 'b-night' });
    expect(draftToPublish(input([night, day]))).toEqual({ kept: [day, night], skipped: [] });
  });

  it('skips a place that started, that the member already holds, or that filled up meanwhile', () => {
    const started = shiftOn('2031-02-01', 'day', { id: 'a' });
    const mine = shiftOn('2031-02-02', 'evening', { id: 'b', assignedMemberIds: [MEMBER.id] });
    const full = shiftOn('2031-02-03', 'evening', { id: 'c', assignedMemberIds: ['m-other'] });
    expect(draftToPublish(input([started, mine, full])).skipped).toEqual([
      { shiftId: 'a', code: 'SHIFT_STARTED' },
      { shiftId: 'b', code: 'ALREADY_MINE' },
      { shiftId: 'c', code: 'FULL' },
    ]);
  });

  it('pins a maximum on the drafted place when the member picked one meanwhile', () => {
    const picked = shiftOn('2031-02-05', 'evening', { id: 'p' });
    const day = shiftOn('2031-02-02', 'day', { id: 'a-day' });
    const night = shiftOn('2031-02-03', 'night', { id: 'b-night' });
    const result = draftToPublish(input([day, night], { held: [time(picked)] }));
    expect(ids(result.kept)).toEqual(['a-day']);
    expect(result.skipped).toEqual([{ shiftId: 'b-night', code: 'TOTAL_MAX' }]);
  });

  it('skips a drafted place too close to a shift held now or in the next period', () => {
    const night = shiftOn('2031-02-02', 'night', { id: 'n' });
    const morning = shiftOn('2031-02-03', 'day', { id: 'm' });
    expect(draftToPublish(input([morning], { held: [time(night)] })).skipped).toEqual([
      { shiftId: 'm', code: 'REST' },
    ]);
    const nextNight = shiftOn('2031-02-09', 'night', { id: 'next' });
    const lastNight = shiftOn('2031-02-08', 'night', { id: 'last' });
    expect(draftToPublish(input([lastNight], { adjacent: [time(nextNight)] })).skipped).toEqual([
      { shiftId: 'last', code: 'CONSECUTIVE', ruleId: 'nc-night' },
    ]);
  });

  it('skips a place the member is no longer qualified for, and keeps the rest', () => {
    const post = shiftOn('2031-02-02', 'evening', { id: 'a', requiredQualificationIds: ['q-1'] });
    const plain = shiftOn('2031-02-04', 'evening', { id: 'b' });
    expect(draftToPublish(input([post, plain]))).toEqual({
      kept: [plain],
      skipped: [{ shiftId: 'a', code: 'NOT_QUALIFIED' }],
    });
  });

  it('never reports what the member already holds, even when it breaks a rule now', () => {
    const one = shiftOn('2031-02-02', 'evening', { id: 'h1' });
    const two = shiftOn('2031-02-02', 'evening', { id: 'h2' });
    const drafted = shiftOn('2031-02-05', 'day', { id: 'd' });
    const held = [time(one), time(two)];
    const open = { ...TEMPLATE, total: { min: null, max: 3 } };
    expect(draftToPublish(input([drafted], { held, rules: open }))).toEqual({
      kept: [drafted],
      skipped: [],
    });
  });
});

describe('validateDraft', () => {
  const world = (shifts: Shift[]): AutoInput => ({
    rules: TEMPLATE,
    scope: 'all',
    shifts,
    members: [{ ...MEMBER, override: null, held: [], adjacent: [] }],
    preferences: {},
    now: NOW,
  });

  it('sends a drafted place that breaks a rule back to the empty places, naming the rule', () => {
    const first = shiftOn('2031-02-02', 'day', { id: 'a-day' });
    const clash = shiftOn('2031-02-02', 'day', { id: 'b-day' });
    const draft = {
      isOptimal: true,
      assignments: [
        { shiftId: 'a-day', memberId: MEMBER.id },
        { shiftId: 'b-day', memberId: MEMBER.id },
      ],
      unassigned: [],
      incomplete: [],
    };
    const checked = validateDraft(world([first, clash]), draft);
    expect(checked.assignments).toEqual([{ shiftId: 'a-day', memberId: MEMBER.id }]);
    expect(checked.unassigned).toEqual([
      // The template allows one day shift (q-day), and checks the quota before the overlap.
      { shiftId: 'b-day', places: 1, reasons: [{ code: 'QUOTA_MAX', count: 1 }] },
    ]);
  });

  it('returns a valid draft as it is', () => {
    const day = shiftOn('2031-02-02', 'day', { id: 'a-day' });
    const draft = {
      isOptimal: true,
      assignments: [{ shiftId: 'a-day', memberId: MEMBER.id }],
      unassigned: [],
      incomplete: [],
    };
    expect(validateDraft(world([day]), draft)).toBe(draft);
  });
});
