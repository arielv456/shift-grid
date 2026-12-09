// checkAssignment for admins and the auto-assign draft, and across DST nights.
import { describe, expect, it } from 'vitest';
import { checkAssignment, type CheckInput, type Picking } from './check.ts';
import {
  checkCode as code,
  checkInput as input,
  held,
  LOOSE,
  MEMBER,
  shiftOn,
  TEMPLATE,
} from './fixtures.ts';
import type { RuleSet } from './types.ts';

describe('checkAssignment — admin and draft actors', () => {
  it('lets an admin assign outside the window, after the start and over the stage cap', () => {
    const shift = shiftOn('2026-12-05', 'day');
    const picking: Picking = { open: false, reason: 'closed', at: null };
    expect(checkAssignment(input({ actor: 'admin', shift, picking }))).toEqual({
      ok: true,
      warnings: [],
    });
  });

  it('still blocks an admin on ALREADY_MINE and FULL', () => {
    const full = shiftOn('2026-12-08', 'day', { assignedMemberIds: ['x'] });
    expect(code({ actor: 'admin', shift: full })).toBe('FULL');
    expect(code({ actor: 'admin', shift: { ...full, assignedMemberIds: [MEMBER.id] } })).toBe(
      'ALREADY_MINE',
    );
  });

  it('turns every other broken rule into a warning for an admin, all of them listed', () => {
    const shift = shiftOn('2026-12-08', 'night', { requiredQualificationIds: ['driver'] });
    const member = { ...MEMBER, restrictedCategoryIds: ['night'] };
    const result = checkAssignment(
      input({
        actor: 'admin',
        rules: { ...TEMPLATE, total: { min: null, max: 1 } },
        shift,
        member,
        held: [held(shiftOn('2026-12-07', 'night'))],
      }),
    );
    expect(result.ok).toBe(true);
    expect(result.ok && result.warnings.map((w) => w.code)).toEqual([
      'NOT_QUALIFIED',
      'RESTRICTED',
      'TOTAL_MAX',
      'CONSECUTIVE',
    ]);
  });

  it('warns an admin about a quota maximum together with the room it takes from a minimum', () => {
    const result = checkAssignment(
      input({ actor: 'admin', rules: TEMPLATE, held: [held(shiftOn('2026-12-10', 'day'))] }),
    );
    expect(result.ok && result.warnings.map((w) => `${w.code}:${w.ruleId ?? ''}`)).toEqual([
      'QUOTA_MAX:q-day',
      'RESERVE:q-evening-night',
    ]);
  });

  it('warns an admin about an overlap and about a too-short rest with another shift', () => {
    const shift = shiftOn('2026-12-08', 'day');
    const sameTime = held(shiftOn('2026-12-08', 'day'));
    const nightBefore = held(shiftOn('2026-12-07', 'night'));
    const result = checkAssignment(input({ actor: 'admin', shift, held: [sameTime, nightBefore] }));
    expect(result).toEqual({
      ok: true,
      warnings: [
        { code: 'OVERLAP', params: { shiftId: sameTime.id } },
        { code: 'REST', params: { restHours: 8, shiftId: nightBefore.id } },
      ],
    });
  });

  it('gives an admin one warning per quota and per no-consecutive rule the assignment bends', () => {
    const rules: RuleSet = {
      ...TEMPLATE,
      total: { min: null, max: null },
      restHours: 0,
      noConsecutive: [
        { id: 'nc-night', selector: ['night'] },
        { id: 'nc-shabbat', selector: ['shabbat'] },
      ],
      quotas: [
        { id: 'q-night', label: 'night', selector: ['night'], min: null, max: 1 },
        { id: 'q-shabbat', label: 'Shabbat/holiday', selector: ['shabbat'], min: null, max: 1 },
      ],
    };
    const both = { categoryIds: ['night', 'shabbat'] };
    const result = checkAssignment(
      input({
        actor: 'admin',
        rules,
        shift: shiftOn('2026-12-08', 'night', both),
        held: [held(shiftOn('2026-12-07', 'night', both))],
      }),
    );
    expect(result.ok && result.warnings.map((w) => `${w.code}:${w.ruleId ?? ''}`)).toEqual([
      'QUOTA_MAX:q-night',
      'QUOTA_MAX:q-shabbat',
      'CONSECUTIVE:nc-night',
      'CONSECUTIVE:nc-shabbat',
    ]);
  });

  it('tells only a member about a shift in another org, not an admin or a draft', () => {
    const shift = shiftOn('2026-12-08', 'day');
    const otherOrgs = [{ startsAt: shift.startsAt, endsAt: shift.endsAt }];
    for (const actor of ['admin', 'draft'] as const) {
      expect(checkAssignment(input({ actor, shift, otherOrgs }))).toEqual({
        ok: true,
        warnings: [],
      });
    }
  });

  it('lets an admin go over the stage cap while the window is open, without a warning', () => {
    const picking: Picking = { open: true, stageId: 'stage-2', cap: 1 };
    const fromThis = held(shiftOn('2026-12-10', 'day'), 'stage-2');
    expect(code({ picking, held: [fromThis] })).toBe('STAGE_CAP');
    expect(checkAssignment(input({ actor: 'admin', picking, held: [fromThis] }))).toEqual({
      ok: true,
      warnings: [],
    });
  });

  it('keeps qualification, exemption and every time rule hard for a draft', () => {
    const draft = (overrides: Partial<CheckInput>): string =>
      code({ actor: 'draft', ...overrides });
    const night = shiftOn('2026-12-08', 'night');
    const day = shiftOn('2026-12-08', 'day');
    expect(draft({ shift: { ...day, requiredQualificationIds: ['driver'] } })).toBe(
      'NOT_QUALIFIED',
    );
    expect(draft({ shift: night, member: { ...MEMBER, restrictedCategoryIds: ['night'] } })).toBe(
      'RESTRICTED',
    );
    expect(draft({ shift: day, held: [held(shiftOn('2026-12-08', 'day'))] })).toBe('OVERLAP');
    expect(draft({ shift: day, held: [held(shiftOn('2026-12-07', 'night'))] })).toBe('REST');
    expect(
      draft({
        shift: night,
        held: [held(shiftOn('2026-12-07', 'night'))],
        rules: { ...LOOSE, restHours: 0 },
      }),
    ).toBe('CONSECUTIVE');
  });

  it('allows back-to-back shifts when no rest is required: touching is not overlapping', () => {
    const night = held(shiftOn('2026-12-07', 'night')); // ends 06:00 on the 8th
    const morning = shiftOn('2026-12-08', 'day'); // starts 06:00
    expect(code({ shift: morning, held: [night], rules: { ...LOOSE, restHours: 0 } })).toBe('ok');
  });

  it('skips the window, the stage cap and RESERVE for a draft but keeps the hard rules', () => {
    const rules = {
      ...TEMPLATE,
      quotas: TEMPLATE.quotas.map((q) => (q.id === 'q-day' ? { ...q, max: 2 } : q)),
    };
    const one = held(shiftOn('2026-12-10', 'day'));
    const closed: Picking = { open: false, reason: 'closed', at: null };
    expect(code({ actor: 'draft', rules, held: [one], picking: closed })).toBe('ok');
    expect(code({ actor: 'draft', rules: TEMPLATE, held: [one], picking: closed })).toBe(
      'QUOTA_MAX',
    );
    const started = shiftOn('2026-12-01', 'day');
    expect(code({ actor: 'draft', shift: started, picking: closed })).toBe('ok');
  });
});

describe('checkAssignment — DST nights', () => {
  it.each([
    ['2026-03-26', 7], // clocks go forward during this night: one hour shorter
    ['2026-10-24', 9], // clocks go back: one hour longer
    ['2027-03-25', 7],
    ['2027-10-30', 9],
    ['2026-12-08', 8],
  ])(
    'a 22:00–06:00 shift on %s lasts %i hours and rest is counted in real hours',
    (date, hours) => {
      const night = shiftOn(date, 'night');
      expect((night.endsAt - night.startsAt) / 3_600_000).toBe(hours);
      // The next shift starts at 14:00 local, 8 wall-clock hours after 06:00 on any of these days.
      const nextDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(
        Date.parse(`${date}T00:00:00Z`) + 86_400_000,
      );
      const afternoon = shiftOn(nextDate, 'evening');
      expect((afternoon.startsAt - night.endsAt) / 3_600_000).toBe(8);
      expect(
        code({ shift: afternoon, held: [held(night)], now: night.startsAt - 86_400_000 }),
      ).toBe('ok');
    },
  );
});
