import { describe, expect, it } from 'vitest';
import { calendarShiftName, memberShiftEvents } from './calendar-events.ts';

const hours = { startLocal: '22:00', endLocal: '06:00' };
const assignment = (id: string, memberId: string) => ({
  id,
  memberId,
  displayName: 'Someone',
  source: 'pick' as const,
  stageId: null,
  round: null,
  at: 0,
  by: 'uid',
});

describe('calendarShiftName', () => {
  it('prefers the shift type name, then the time category, then the hours', () => {
    expect(calendarShiftName(hours, { typeName: 'Night', categoryName: 'Late' })).toBe('Night');
    expect(calendarShiftName(hours, { typeName: null, categoryName: 'Late' })).toBe('Late');
    expect(calendarShiftName(hours, { typeName: null, categoryName: null })).toBe('22:00–06:00');
  });
});

describe('memberShiftEvents', () => {
  const shift = {
    startsAt: 1000,
    endsAt: 2000,
    assignments: [assignment('a1', 'm1'), assignment('a2', 'm2')],
  };
  const input = {
    orgId: 'org1',
    shiftId: 'type_2030-12-10',
    shift,
    title: 'Hill: Night · Gate',
    location: 'Gate',
    timeZone: 'Asia/Jerusalem',
  };

  it('gives one event for the member own assignment, with the permanent UID', () => {
    expect(memberShiftEvents({ ...input, memberId: 'm1' })).toEqual([
      {
        uid: 'org1.type_2030-12-10.a1',
        startsAt: 1000,
        endsAt: 2000,
        title: 'Hill: Night · Gate',
        location: 'Gate',
        timeZone: 'Asia/Jerusalem',
      },
    ]);
  });

  it('gives nothing for a member not on the shift', () => {
    expect(memberShiftEvents({ ...input, memberId: 'm3' })).toEqual([]);
  });
});
