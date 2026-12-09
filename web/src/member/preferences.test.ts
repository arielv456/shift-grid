import {
  effectiveRules,
  instantOf,
  type Period,
  type Preference,
  type PreferencesDoc,
  type RuleSet,
  type ShiftDoc,
} from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import type { Item } from '../data/useFirestore.ts';
import he from '../i18n/he.json';
import { flattenMessages } from '../i18n/flatten.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import {
  answerMark,
  cannotShortfall,
  groupByDay,
  isSaving,
  markableShifts,
  markedCount,
  shownMark,
  storedMark,
  tapMark,
} from './preferences.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

const TZ = 'Asia/Jerusalem';
const NOW = instantOf('2030-01-01', '12:00', TZ);
const ME = 'm-1';

function shift(
  id: string,
  date: string,
  start: string,
  extra: Partial<ShiftDoc> = {},
): Item<ShiftDoc> {
  return {
    id,
    data: {
      v: 1,
      orgId: 'org-1',
      periodId: 'p-1',
      shiftTypeId: null,
      postId: 'post-gate',
      timeCategoryId: 'cat-day',
      date,
      startsAt: instantOf(date, start, TZ),
      endsAt: instantOf(date, start, TZ) + 8 * 3_600_000,
      startLocal: start,
      endLocal: start,
      headcount: 1,
      categoryIds: ['cat-day'],
      assignments: [],
      assignedMemberIds: [],
      note: null,
      ...extra,
    },
  };
}

const night = (id: string, date: string, extra: Partial<ShiftDoc> = {}): Item<ShiftDoc> =>
  shift(id, date, '22:00', { timeCategoryId: 'cat-night', categoryIds: ['cat-night'], ...extra });

function rules(total: RuleSet['total'], nightMin: number | null = null): RuleSet {
  return {
    v: 1,
    total,
    quotas:
      nightMin === null
        ? []
        : [{ id: 'q-night', label: 'לילה', selector: ['cat-night'], min: nightMin, max: null }],
    restHours: 8,
    noConsecutive: [],
  } as unknown as RuleSet;
}

function memberData(shifts: Item<ShiftDoc>[], qualificationIds: string[] = []): MemberPeriodData {
  return {
    periodId: 'p-1',
    period: {} as Period,
    shifts,
    state: null,
    held: [],
    override: null,
    secret: { v: 1, orgId: 'org-1', qualificationIds, restrictionCategoryIds: [] },
    posts: [
      { id: 'post-gate', data: { name: 'שער', requiredQualificationIds: [] } },
      { id: 'post-patrol', data: { name: 'סיור', requiredQualificationIds: ['q-drive'] } },
    ],
    categories: [],
    qualifications: [],
    adjacent: [],
    round: null,
  } as unknown as MemberPeriodData;
}

const doc = (byShift: Record<string, Preference>, updatedAt = 100): PreferencesDoc => ({
  v: 1,
  orgId: 'org-1',
  byShift,
  updatedAt,
});

const marks =
  (byShift: Record<string, Preference>) =>
  (shiftId: string): Preference =>
    byShift[shiftId] ?? 'can';

describe('which shifts the member marks', () => {
  it('hides shifts of a post that needs a qualification the member lacks', () => {
    const shifts = [
      shift('gate', '2030-01-07', '06:00'),
      shift('patrol', '2030-01-07', '14:00', { postId: 'post-patrol' }),
    ];
    expect(markableShifts(memberData(shifts)).map((item) => item.id)).toEqual(['gate']);
    expect(markableShifts(memberData(shifts, ['q-drive'])).map((item) => item.id)).toEqual([
      'gate',
      'patrol',
    ]);
  });

  it('keeps a shift whose post is unknown, since nothing is required of it', () => {
    const shifts = [shift('orphan', '2030-01-07', '06:00', { postId: 'post-gone' })];
    expect(markableShifts(memberData(shifts))).toHaveLength(1);
  });

  it('orders by start time and groups by day', () => {
    const shifts = [
      night('mon-night', '2030-01-07'),
      shift('tue-day', '2030-01-08', '06:00'),
      shift('mon-day', '2030-01-07', '06:00'),
    ];
    const groups = groupByDay(markableShifts(memberData(shifts)));
    expect(groups.map((group) => [group.date, group.items.map((item) => item.id)])).toEqual([
      ['2030-01-07', ['mon-day', 'mon-night']],
      ['2030-01-08', ['tue-day']],
    ]);
  });
});

describe('the marks and the counter', () => {
  it('reads a missing document or key as "can"', () => {
    expect(storedMark(null, 's-1')).toBe('can');
    expect(storedMark(doc({ 's-2': 'prefer' }), 's-1')).toBe('can');
    expect(storedMark(doc({ 's-1': 'cannot' }), 's-1')).toBe('cannot');
  });

  it('never reads an inherited property as a mark', () => {
    expect(storedMark(doc({}), 'constructor')).toBe('can');
  });

  it('counts only shifts marked something other than "can", even when "can" is stored', () => {
    const items = [shift('a', '2030-01-07', '06:00'), shift('b', '2030-01-07', '14:00')];
    const stored = doc({ a: 'prefer', b: 'can', gone: 'cannot' });
    expect(markedCount(items, (id) => storedMark(stored, id))).toBe(1);
  });
});

describe('the "too few left" warning', () => {
  const week = [
    night('n1', '2030-01-07'),
    night('n2', '2030-01-08'),
    shift('d1', '2030-01-07', '06:00'),
    shift('d2', '2030-01-08', '06:00'),
  ];
  const input = (
    total: RuleSet['total'],
    nightMin: number | null,
    byShift: Record<string, Preference>,
    items = week,
  ) => ({
    effective: effectiveRules(rules(total, nightMin), null),
    items,
    markOf: marks(byShift),
    memberId: ME,
    restrictedCategoryIds: [],
    now: NOW,
  });

  it('warns when "cannot" leaves fewer shifts of a quota than its minimum', () => {
    expect(cannotShortfall(input({ min: 2, max: 2 }, 1, { n1: 'cannot', n2: 'cannot' }))).toEqual({
      ruleId: 'q-night',
    });
  });

  it('does not warn while enough shifts are left', () => {
    expect(cannotShortfall(input({ min: 2, max: 2 }, 1, { n1: 'cannot' }))).toBeNull();
  });

  it('warns on the total when "cannot" leaves fewer shifts than the total minimum', () => {
    const byShift: Record<string, Preference> = { n1: 'cannot', n2: 'cannot', d1: 'cannot' };
    expect(cannotShortfall(input({ min: 2, max: 2 }, null, byShift))).toEqual({ ruleId: 'total' });
  });

  it('does not blame "cannot" for a shortage the shifts had anyway', () => {
    const items = [night('n1', '2030-01-07')];
    expect(cannotShortfall(input({ min: 3, max: 3 }, null, {}, items))).toBeNull();
    expect(cannotShortfall(input({ min: 3, max: 3 }, null, { other: 'cannot' }, items))).toBeNull();
  });

  it('ignores "prefer" marks', () => {
    const byShift: Record<string, Preference> = { n1: 'prefer', n2: 'prefer', d1: 'prefer' };
    expect(cannotShortfall(input({ min: 4, max: 4 }, 2, byShift))).toBeNull();
  });

  it('does not count full, started or restricted shifts as left', () => {
    const items = [
      night('full', '2030-01-07', { assignedMemberIds: ['m-2'] }),
      night('past', '2029-12-31'),
      night('mine', '2030-01-08', { assignedMemberIds: [ME] }),
      night('free', '2030-01-09'),
    ];
    // Without the mark two are left (mine, free); with it only one.
    expect(cannotShortfall(input({ min: null, max: null }, 2, { free: 'cannot' }, items))).toEqual({
      ruleId: 'q-night',
    });
    const restricted = {
      ...input({ min: 1, max: 1 }, null, { d1: 'cannot' }, [shift('d1', '2030-01-07', '06:00')]),
      restrictedCategoryIds: ['cat-day'],
    };
    expect(cannotShortfall(restricted)).toBeNull();
  });
});

describe('saving a mark (auto-save)', () => {
  it('shows the tapped mark at once and sends it', () => {
    const step = tapMark({}, 's-1', 'prefer', null);
    expect(step.send).toBe('prefer');
    expect(shownMark(step.pending, null, 's-1')).toBe('prefer');
    expect(isSaving(step.pending)).toBe(true);
  });

  it('goes back to the stored mark when the server refuses', () => {
    const stored = doc({ 's-1': 'can' });
    const tapped = tapMark({}, 's-1', 'cannot', stored.updatedAt);
    const answered = answerMark(tapped.pending, 's-1', false);
    expect(answered.failed).toBe(true);
    expect(answered.send).toBeNull();
    expect(shownMark(answered.pending, stored, 's-1')).toBe('can');
    expect(isSaving(answered.pending)).toBe(false);
  });

  it('keeps the saved mark until the listener catches up, then follows the stored document', () => {
    const before = doc({}, 100);
    const tapped = tapMark({}, 's-1', 'prefer', before.updatedAt);
    const saved = answerMark(tapped.pending, 's-1', true);
    expect(saved.failed).toBe(false);
    expect(isSaving(saved.pending)).toBe(false);
    expect(shownMark(saved.pending, before, 's-1')).toBe('prefer');
    // A newer document is the server's word, also when it was changed on another device since.
    expect(shownMark(saved.pending, doc({ 's-1': 'prefer' }, 200), 's-1')).toBe('prefer');
    expect(shownMark(saved.pending, doc({ 's-1': 'cannot' }, 300), 's-1')).toBe('cannot');
  });

  it('holds a tap while the shift is saving and sends it after the answer', () => {
    const first = tapMark({}, 's-1', 'prefer', null);
    const second = tapMark(first.pending, 's-1', 'cannot', null);
    expect(second.send).toBeNull();
    expect(shownMark(second.pending, null, 's-1')).toBe('cannot');
    const answered = answerMark(second.pending, 's-1', true);
    expect(answered.send).toBe('cannot');
    expect(isSaving(answered.pending)).toBe(true);
    const done = answerMark(answered.pending, 's-1', true);
    expect(done.send).toBeNull();
    expect(isSaving(done.pending)).toBe(false);
  });

  it('sends nothing more when the held tap came back to the mark already sent', () => {
    const first = tapMark({}, 's-1', 'prefer', null);
    const back = tapMark(
      tapMark(first.pending, 's-1', 'cannot', null).pending,
      's-1',
      'prefer',
      null,
    );
    expect(answerMark(back.pending, 's-1', true).send).toBeNull();
  });

  it('saves different shifts independently', () => {
    const a = tapMark({}, 'a', 'prefer', null);
    const b = tapMark(a.pending, 'b', 'cannot', null);
    expect(b.send).toBe('cannot');
    const failedA = answerMark(b.pending, 'a', false);
    expect(shownMark(failedA.pending, null, 'a')).toBe('can');
    expect(shownMark(failedA.pending, null, 'b')).toBe('cannot');
  });

  it('starts a new save once the previous one is done', () => {
    const saved = answerMark(tapMark({}, 's-1', 'prefer', 100).pending, 's-1', true);
    const again = tapMark(saved.pending, 's-1', 'can', 200);
    expect(again.send).toBe('can');
  });
});

describe('the copy of the preferences screen and its home card', () => {
  it('formats every message with the values the screens pass', () => {
    const keys = Object.keys({
      ...flattenMessages({ preferences: he.preferences }),
      ...flattenMessages({ home: { preferences: he.home.preferences } }),
    }) as MessageKey[];
    const broken = [0, 1, 5].flatMap((count) => {
      const values = {
        marked: count,
        total: count,
        day: 'יום חמישי 3.12',
        time: '20:00',
        label: 'לילה',
        period: 'שבוע 6–12 בדצמבר',
        shift: 'יום שני 7.1 לילה',
        reason: 'נסו שוב.',
      };
      // A missing ICU argument throws inside `t`; a leftover brace or `#` means a broken pattern.
      return keys.filter((key) => /[{}#]/.test(t(key, values)));
    });
    expect(keys.length).toBeGreaterThan(10);
    expect(broken).toEqual([]);
  });
});
