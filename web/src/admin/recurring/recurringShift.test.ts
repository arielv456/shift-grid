import type { Category, Post } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import type { Item } from '../../data/useFirestore.ts';
import {
  daysText,
  draftShiftCount,
  isComplete,
  nameOf,
  newDraft,
  suggestedCategory,
  timeCategoriesOf,
} from './recurringShift.ts';

const category = (id: string, name: string, order: number, kind: Category['kind'] = 'time') => ({
  id,
  data: { v: 1, orgId: 'o', name, kind, order, system: null, archivedAt: null } as Category,
});
const template: Item<Category>[] = [
  category('night', 'לילה', 2),
  category('calendar', 'שבת/חג', 3, 'calendar'),
  category('day', 'יום', 0),
  category('evening', 'ערב', 1),
];
const post: Item<Post> = {
  id: 'gate',
  data: { v: 1, orgId: 'o', name: 'שער', requiredQualificationIds: [], archivedAt: null },
};

describe('a recurring shift', () => {
  const kinds = timeCategoriesOf(template);

  it('lists only time kinds, in their order', () => {
    expect(kinds.map((item) => item.id)).toEqual(['day', 'evening', 'night']);
  });

  it('guesses the kind from the start hour for the three template kinds', () => {
    expect(suggestedCategory('06:00', kinds)).toBe('day');
    expect(suggestedCategory('14:00', kinds)).toBe('evening');
    expect(suggestedCategory('22:00', kinds)).toBe('night');
    expect(suggestedCategory('02:00', kinds)).toBe('night');
  });

  it('falls back to the first kind when the org has other kinds', () => {
    expect(suggestedCategory('22:00', kinds.slice(0, 2))).toBe('day');
  });

  it('is named after its kind until a name is typed', () => {
    const draft = newDraft(kinds, [post], { startLocal: '22:00', endLocal: '06:00' });
    expect(draft).toMatchObject({ timeCategoryId: 'night', postId: 'gate', headcount: 1 });
    expect(nameOf(draft, kinds)).toBe('לילה');
    expect(nameOf({ ...draft, typedName: ' שער לילה ' }, kinds)).toBe('שער לילה');
  });

  it('waits for a name, a day and hours of some length', () => {
    const draft = newDraft(kinds, [], { startLocal: '22:00', endLocal: '06:00' });
    expect(draft.postId).toBe('');
    expect(isComplete(draft, 'לילה')).toBe(true);
    expect(isComplete(draft, '')).toBe(false);
    expect(isComplete({ ...draft, daysOfWeek: [] }, 'לילה')).toBe(false);
    expect(isComplete({ ...draft, endLocal: '22:00' }, 'לילה')).toBe(false);
  });

  it('names every day or the chosen weekdays', () => {
    expect(daysText([0, 1, 2, 3, 4, 5, 6])).toBe('כל הימים');
    expect(daysText([6, 0])).toBe('א׳, ש׳');
  });

  it('counts the shifts unsaved recurring shifts give a period, one per matching day', () => {
    const everyDay = { daysOfWeek: [0, 1, 2, 3, 4, 5, 6] };
    const weekend = { daysOfWeek: [5, 6] };
    // 2026-12-06 is a Sunday: the week has every day once.
    expect(draftShiftCount([everyDay, weekend], '2026-12-06', '2026-12-12')).toBe(9);
    expect(draftShiftCount([weekend], '2026-12-06', '2026-12-10')).toBe(0);
  });

  it('counts nothing for dates that are not a range', () => {
    const everyDay = { daysOfWeek: [0, 1, 2, 3, 4, 5, 6] };
    expect(draftShiftCount([everyDay], '2026-12-12', '2026-12-06')).toBe(0);
    expect(draftShiftCount([everyDay], '', '2026-12-06')).toBe(0);
  });
});
