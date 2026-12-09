import { instantOf, type Period, type ShiftDoc } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { errorText } from '../api/errors.ts';
import { reasonText } from './reasons.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

const TZ = 'Asia/Jerusalem';
/** Strips the Unicode isolates `t` puts around values, so the text can be compared. */
const plain = (text: string): string => text.replace(/[⁦-⁩]/g, '');

const evening: ShiftDoc = {
  v: 1,
  orgId: 'org-1',
  periodId: 'p-1',
  shiftTypeId: 'st-evening',
  postId: 'post-gate',
  timeCategoryId: 'cat-evening',
  date: '2030-01-07',
  startsAt: instantOf('2030-01-07', '14:00', TZ),
  endsAt: instantOf('2030-01-07', '22:00', TZ),
  startLocal: '14:00',
  endLocal: '22:00',
  headcount: 1,
  categoryIds: ['cat-evening'],
  assignments: [],
  assignedMemberIds: [],
  note: null,
};

const data = {
  periodId: 'p-1',
  period: {
    rules: {
      v: 1,
      total: { min: 2, max: 2 },
      quotas: [],
      restHours: 8,
      noConsecutive: [{ id: 'nc-1', selector: ['cat-night'] }],
    },
  } as unknown as Period,
  shifts: [{ id: 'shift-evening', data: evening }],
  state: null,
  held: [],
  override: null,
  secret: null,
  posts: [],
  categories: [
    { id: 'cat-night', data: { name: 'לילה' } },
    { id: 'cat-evening', data: { name: 'ערב' } },
  ],
  qualifications: [{ id: 'q-drive', data: { name: 'נהיגה' } }],
  adjacent: [],
} as unknown as MemberPeriodData;

describe('why a shift is blocked', () => {
  it('names the shift that is too close, by day and hours', () => {
    const text = reasonText(
      { code: 'REST', params: { restHours: 8, shiftId: 'shift-evening' } },
      data,
      TZ,
    );
    expect(plain(text.chip)).toBe('קרוב מדי למשמרת שלכם');
    expect(plain(text.text)).toContain('14:00–22:00');
    expect(plain(text.text)).toContain('7.1');
  });

  it('names the qualification and the categories of a no-consecutive rule', () => {
    expect(
      plain(
        reasonText({ code: 'NOT_QUALIFIED', params: { qualificationId: 'q-drive' } }, data, TZ)
          .text,
      ),
    ).toContain('נהיגה');
    const consecutive = reasonText(
      { code: 'CONSECUTIVE', ruleId: 'nc-1', params: { shiftId: 'shift-evening' } },
      data,
      TZ,
    );
    expect(plain(consecutive.title)).toContain('לילה');
  });

  it('says when a closed window opens, when that is known', () => {
    const at = instantOf('2030-01-02', '20:00', TZ);
    const text = reasonText({ code: 'PERIOD_CLOSED', params: { reason: 'closed', at } }, data, TZ);
    expect(plain(text.text)).toContain('20:00');
    expect(
      plain(reasonText({ code: 'PERIOD_CLOSED', params: { at: null } }, data, TZ).text),
    ).not.toContain('20:00');
  });

  it('gives an unknown code the general sentence, never the raw code', () => {
    const text = reasonText({ code: 'SOMETHING_NEW', params: {} }, data, TZ);
    expect(text.text).toBe(errorText('SOMETHING_NEW'));
    expect(text.chip).not.toContain('SOMETHING_NEW');
  });
});
