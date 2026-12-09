import { instantOf, type ShiftDoc } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { fullLine, shiftText } from './shiftText.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

const TZ = 'Asia/Jerusalem';
/** Strips the Unicode isolates `t` puts around values, so the text can be compared. */
const plain = (text: string): string => text.replace(/[⁦-⁩]/g, '');

const shift = (
  id: string,
  postId: string,
  categoryIds: string[],
): { id: string; data: ShiftDoc } => ({
  id,
  data: {
    v: 1,
    orgId: 'org-1',
    periodId: 'p-1',
    shiftTypeId: null,
    postId,
    timeCategoryId: 'cat-night',
    date: '2030-01-05',
    startsAt: instantOf('2030-01-05', '22:00', TZ),
    endsAt: instantOf('2030-01-06', '06:00', TZ),
    startLocal: '22:00',
    endLocal: '06:00',
    headcount: 1,
    categoryIds,
    assignments: [],
    assignedMemberIds: [],
    note: null,
  },
});

const world = (shifts: { id: string; data: ShiftDoc }[]): MemberPeriodData =>
  ({
    shifts,
    posts: [
      { id: 'post-gate', data: { name: 'שער' } },
      { id: 'post-hill', data: { name: 'גבעה' } },
    ],
    categories: [
      { id: 'cat-night', data: { name: 'לילה' } },
      { id: 'cat-shabbat', data: { name: 'שבת' } },
    ],
  }) as unknown as MemberPeriodData;

describe('how a shift reads', () => {
  it('names the post when the period has shifts at more than one post', () => {
    const night = shift('s-1', 'post-gate', ['cat-night', 'cat-shabbat']);
    const data = world([night, shift('s-2', 'post-hill', ['cat-night'])]);
    expect(plain(shiftText(night.data, data).detail)).toBe('עמדה: שער, שבת');
  });

  it('leaves the post out when every shift is at the same post', () => {
    const night = shift('s-1', 'post-gate', ['cat-night', 'cat-shabbat']);
    const plainNight = shift('s-2', 'post-gate', ['cat-night']);
    const data = world([night, plainNight]);
    expect(plain(shiftText(night.data, data).detail)).toBe('שבת');
    expect(shiftText(plainNight.data, data).detail).toBe('');
    expect(plain(fullLine(plainNight.data, data))).not.toMatch(/,\s*$/);
  });
});
