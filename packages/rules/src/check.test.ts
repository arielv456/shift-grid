import { describe, expect, it } from 'vitest';
import { checkAssignment, type Picking } from './check.ts';
import {
  checkCode as code,
  checkInput as input,
  held,
  LOOSE,
  MEMBER,
  shiftOn,
  TEMPLATE,
  TZ,
} from './fixtures.ts';
import { instantOf } from './time/zone.ts';

describe('checkAssignment — one case per code', () => {
  it('allows a free shift inside an open window', () => {
    expect(checkAssignment(input({}))).toEqual({ ok: true, warnings: [] });
  });

  it('1 PERIOD_CLOSED when no stage lets members pick, with when the next one opens', () => {
    const at = instantOf('2026-12-07', '08:00', TZ);
    const result = checkAssignment(input({ picking: { open: false, reason: 'closed', at } }));
    expect(result).toEqual({ ok: false, code: 'PERIOD_CLOSED', params: { reason: 'closed', at } });
  });

  it('1 PERIOD_CLOSED when it is not the member turn', () => {
    const picking: Picking = { open: false, reason: 'notYourTurn', at: null };
    expect(checkAssignment(input({ picking }))).toMatchObject({
      code: 'PERIOD_CLOSED',
      params: { reason: 'notYourTurn' },
    });
  });

  it('2 SHIFT_STARTED for a shift starting exactly now, allowed one minute earlier', () => {
    const shift = shiftOn('2026-12-08', 'day');
    expect(code({ shift, now: shift.startsAt })).toBe('SHIFT_STARTED');
    expect(code({ shift, now: shift.startsAt - 60_000 })).toBe('ok');
  });

  it('3 ALREADY_MINE when the member is already on the shift', () => {
    const shift = shiftOn('2026-12-08', 'day', { headcount: 2, assignedMemberIds: [MEMBER.id] });
    expect(code({ shift })).toBe('ALREADY_MINE');
  });

  it('4 FULL when assignments equal the headcount', () => {
    const shift = shiftOn('2026-12-08', 'day', { headcount: 2, assignedMemberIds: ['a', 'b'] });
    expect(code({ shift })).toBe('FULL');
    expect(code({ shift: { ...shift, headcount: 3 } })).toBe('ok');
  });

  it('5 NOT_QUALIFIED names the missing qualification; all are required', () => {
    const shift = shiftOn('2026-12-08', 'day', { requiredQualificationIds: ['driver', 'medic'] });
    const member = { ...MEMBER, qualificationIds: ['driver'] };
    expect(checkAssignment(input({ shift, member }))).toMatchObject({
      code: 'NOT_QUALIFIED',
      params: { qualificationId: 'medic' },
    });
    expect(code({ shift, member: { ...MEMBER, qualificationIds: ['medic', 'driver'] } })).toBe(
      'ok',
    );
  });

  it('6 RESTRICTED when the shift has a category the member is exempt from', () => {
    const member = { ...MEMBER, restrictedCategoryIds: ['night'] };
    expect(checkAssignment(input({ shift: shiftOn('2026-12-08', 'night'), member }))).toMatchObject(
      { code: 'RESTRICTED', params: { categoryId: 'night' } },
    );
    expect(code({ shift: shiftOn('2026-12-08', 'day'), member })).toBe('ok');
  });

  it('7 STAGE_CAP counts only current picks from this stage', () => {
    const picking: Picking = { open: true, stageId: 'stage-2', cap: 1 };
    const fromEarlier = held(shiftOn('2026-12-07', 'day'), 'stage-1');
    const fromThis = held(shiftOn('2026-12-10', 'day'), 'stage-2');
    expect(code({ picking, held: [fromEarlier] })).toBe('ok');
    expect(checkAssignment(input({ picking, held: [fromEarlier, fromThis] }))).toMatchObject({
      code: 'STAGE_CAP',
      params: { cap: 1 },
    });
  });

  it('7 STAGE_CAP names the round when the cap is a round cap ("Up to {n} this round")', () => {
    const picking: Picking = { open: true, stageId: 'stage-2', cap: 1, round: 1 };
    const fromThis = held(shiftOn('2026-12-10', 'day'), 'stage-2');
    expect(checkAssignment(input({ picking, held: [fromThis] }))).toMatchObject({
      code: 'STAGE_CAP',
      params: { cap: 1, round: 1 },
    });
  });

  it('8 TOTAL_MAX when one more would exceed the effective total', () => {
    const rules = { ...LOOSE, total: { min: null, max: 1 } };
    const one = held(shiftOn('2026-12-10', 'day'));
    expect(code({ rules })).toBe('ok');
    expect(code({ rules, held: [one] })).toBe('TOTAL_MAX');
    expect(code({ rules, held: [one], override: { total: { min: null, max: 2 } } })).toBe('ok');
  });

  it('9 QUOTA_MAX names the quota', () => {
    const one = held(shiftOn('2026-12-10', 'day'));
    const result = checkAssignment(input({ rules: TEMPLATE, held: [one] }));
    expect(result).toMatchObject({
      code: 'QUOTA_MAX',
      ruleId: 'q-day',
      params: { max: 1, label: 'day' },
    });
  });

  it('10 RESERVE keeps room for an unmet minimum (the template example)', () => {
    const rules = {
      ...TEMPLATE,
      quotas: TEMPLATE.quotas.map((q) => (q.id === 'q-day' ? { ...q, max: 2 } : q)),
    };
    const one = held(shiftOn('2026-12-10', 'day'));
    expect(checkAssignment(input({ rules, held: [one] }))).toMatchObject({
      code: 'RESERVE',
      ruleId: 'q-evening-night',
    });
  });

  it('11 OVERLAP with a shift at the same time', () => {
    const shift = shiftOn('2026-12-08', 'day');
    const same = held(shiftOn('2026-12-08', 'day'));
    expect(checkAssignment(input({ shift, held: [same] }))).toMatchObject({
      code: 'OVERLAP',
      params: { shiftId: same.id },
    });
  });

  it('12 REST when the gap is under restHours; a gap of exactly restHours is allowed', () => {
    const night = held(shiftOn('2026-12-07', 'night')); // ends 06:00 on the 8th
    const afternoon = shiftOn('2026-12-08', 'evening'); // starts 14:00: exactly 8 hours later
    const morning = shiftOn('2026-12-08', 'day'); // starts 06:00: no gap
    expect(code({ shift: afternoon, held: [night] })).toBe('ok');
    expect(code({ shift: morning, held: [night] })).toBe('REST');
    expect(code({ shift: afternoon, held: [night], rules: { ...LOOSE, restHours: 9 } })).toBe(
      'REST',
    );
  });

  it('12 REST also looks at the shift that comes after the new one', () => {
    const laterDay = held(shiftOn('2026-12-09', 'day')); // starts 06:00 on the 9th
    const night = shiftOn('2026-12-08', 'night'); // ends 06:00 on the 9th
    expect(code({ shift: night, held: [laterDay] })).toBe('REST');
  });

  it('13 CONSECUTIVE for two nights in a row, in either direction; a night two days apart is fine', () => {
    const rules = { ...LOOSE, restHours: 0 };
    const night = shiftOn('2026-12-08', 'night');
    expect(
      checkAssignment(input({ rules, shift: night, held: [held(shiftOn('2026-12-07', 'night'))] })),
    ).toMatchObject({ code: 'CONSECUTIVE', ruleId: 'nc-night' });
    expect(code({ rules, shift: night, held: [held(shiftOn('2026-12-09', 'night'))] })).toBe(
      'CONSECUTIVE',
    );
    expect(code({ rules, shift: night, held: [held(shiftOn('2026-12-10', 'night'))] })).toBe('ok');
    expect(code({ rules, shift: night, held: [held(shiftOn('2026-12-09', 'evening'))] })).toBe(
      'ok',
    );
  });
});

describe('checkAssignment — order, adjacent periods, other orgs', () => {
  it('returns the first failure in check order when several rules fail', () => {
    const shift = shiftOn('2026-12-08', 'night', { requiredQualificationIds: ['driver'] });
    const member = { ...MEMBER, restrictedCategoryIds: ['night'] };
    const sameTime = held(shiftOn('2026-12-08', 'night'));
    expect(code({ shift, member, held: [sameTime] })).toBe('NOT_QUALIFIED');
    expect(
      code({ shift: { ...shift, requiredQualificationIds: [] }, member, held: [sameTime] }),
    ).toBe('RESTRICTED');
    expect(
      code({
        shift,
        member,
        held: [sameTime],
        picking: { open: false, reason: 'closed', at: null },
      }),
    ).toBe('PERIOD_CLOSED');
  });

  it('counts shifts in the previous and next period for overlap, rest and consecutive', () => {
    const lastNightOfPrevious = shiftOn('2026-12-05', 'night'); // ends 06:00 on the 6th
    const firstDay = shiftOn('2026-12-06', 'day', { id: 'first-day' });
    const firstNight = shiftOn('2026-12-06', 'night');
    const now = instantOf('2026-12-04', '09:00', TZ);
    expect(code({ shift: firstDay, adjacent: [lastNightOfPrevious], now })).toBe('REST');
    expect(
      code({
        shift: firstNight,
        adjacent: [lastNightOfPrevious],
        now,
        rules: { ...LOOSE, restHours: 0 },
      }),
    ).toBe('CONSECUTIVE');
    expect(code({ shift: lastNightOfPrevious, adjacent: [lastNightOfPrevious], now })).toBe(
      'OVERLAP',
    );
  });

  it('does not count adjacent-period shifts toward totals or quotas', () => {
    const rules = { ...LOOSE, total: { min: null, max: 1 } };
    const elsewhere = shiftOn('2026-11-29', 'day');
    expect(code({ rules, adjacent: [elsewhere] })).toBe('ok');
  });

  it('only warns about an overlap with a shift in another org', () => {
    const shift = shiftOn('2026-12-08', 'day');
    const result = checkAssignment(
      input({ shift, otherOrgs: [{ startsAt: shift.startsAt, endsAt: shift.endsAt }] }),
    );
    expect(result).toEqual({ ok: true, warnings: [{ code: 'OTHER_ORG_OVERLAP', params: {} }] });
  });
});
