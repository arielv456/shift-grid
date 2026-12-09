import { describe, expect, it } from 'vitest';
import {
  autoRemindersDue,
  reminderAtFor,
  reminderKey,
  reminderSearches,
  stageClosingAt,
  stageNoticesDue,
  understaffedDue,
} from './notices.ts';
import type { Stage } from './schema/period.ts';

const HOUR = 60 * 60 * 1000;
const ZONE = 'Asia/Jerusalem';
const T0 = Date.UTC(2030, 0, 10, 10);
const NONE = { openedStageIds: [], closingStageIds: [] };

const open = (id: string, startsAt: number, endsAt: number): Stage => ({
  v: 1,
  id,
  method: 'open',
  startsAt,
  endsAt,
  params: { perMemberCap: null },
});

const auto = (id: string, startsAt: number, endsAt: number): Stage => ({
  v: 1,
  id,
  method: 'auto',
  startsAt,
  endsAt,
  params: { scope: 'all' },
});

describe('autoRemindersDue', () => {
  const stage = auto('a1', T0, T0 + 10 * HOUR);
  const keys = (due: ReturnType<typeof autoRemindersDue>): string[] => due.map((item) => item.key);

  it('reminds at the start of an auto stage nobody ran, once', () => {
    expect(keys(autoRemindersDue([stage], [], null, T0))).toEqual(['a1:start']);
    expect(keys(autoRemindersDue([stage], ['a1:start'], null, T0 + HOUR))).toEqual([]);
  });

  it('reminds again 2 hours before the end', () => {
    expect(keys(autoRemindersDue([stage], ['a1:start'], null, T0 + 8 * HOUR))).toEqual(['a1:late']);
  });

  it('sends only the late reminder for a stage first seen in its last 2 hours', () => {
    expect(keys(autoRemindersDue([stage], [], null, T0 + 9 * HOUR))).toEqual(['a1:late']);
  });

  it('stays quiet once a draft was run since the stage started', () => {
    expect(autoRemindersDue([stage], [], T0 + HOUR, T0 + 8 * HOUR)).toEqual([]);
  });

  it('still reminds when the only draft was run before the stage started', () => {
    expect(keys(autoRemindersDue([stage], [], T0 - HOUR, T0))).toEqual(['a1:start']);
  });

  it('ignores other methods and stages not running', () => {
    expect(autoRemindersDue([open('o1', T0, T0 + 10 * HOUR)], [], null, T0)).toEqual([]);
    expect(autoRemindersDue([stage], [], null, T0 - 1)).toEqual([]);
    expect(autoRemindersDue([stage], [], null, T0 + 10 * HOUR)).toEqual([]);
  });
});

describe('stageClosingAt', () => {
  it('is 24 hours before the end of a long stage', () => {
    expect(stageClosingAt({ startsAt: T0, endsAt: T0 + 100 * HOUR })).toBe(T0 + 76 * HOUR);
  });

  it('is halfway through a stage shorter than two days', () => {
    expect(stageClosingAt({ startsAt: T0, endsAt: T0 + 10 * HOUR })).toBe(T0 + 5 * HOUR);
  });
});

describe('stageNoticesDue', () => {
  const stage = open('s1', T0, T0 + 100 * HOUR);

  it('announces a running stage once', () => {
    expect(stageNoticesDue([stage], NONE, T0).opened).toEqual([stage]);
    expect(stageNoticesDue([stage], { ...NONE, openedStageIds: ['s1'] }, T0).opened).toEqual([]);
  });

  it('still announces a stage that was already running when first seen', () => {
    expect(stageNoticesDue([stage], NONE, T0 + 50 * HOUR).opened).toEqual([stage]);
  });

  it('announces nothing before the start or after the end', () => {
    expect(stageNoticesDue([stage], NONE, T0 - 1).opened).toEqual([]);
    expect(stageNoticesDue([stage], NONE, T0 + 100 * HOUR).opened).toEqual([]);
  });

  it('says "closing soon" from the closing time until the end, once', () => {
    expect(stageNoticesDue([stage], NONE, T0 + 75 * HOUR).closing).toEqual([]);
    expect(stageNoticesDue([stage], NONE, T0 + 76 * HOUR).closing).toEqual([stage]);
    const told = { ...NONE, closingStageIds: ['s1'] };
    expect(stageNoticesDue([stage], told, T0 + 80 * HOUR).closing).toEqual([]);
  });

  it('announces neither for a manual or auto stage', () => {
    const manual: Stage = { ...stage, method: 'manual', params: {} };
    expect(stageNoticesDue([manual], NONE, T0 + 80 * HOUR)).toEqual({ opened: [], closing: [] });
  });
});

describe('understaffedDue', () => {
  const shift = (id: string, inHours: number, headcount = 2, assigned = 0) => ({
    id,
    startsAt: T0 + inHours * HOUR,
    headcount,
    assigned,
  });

  it('groups shifts by the smallest threshold they are within', () => {
    const result = understaffedDue([shift('a', 40), shift('b', 10, 3, 1)], [48, 24], [], T0);
    expect(result.groups).toEqual([
      { hours: 48, shiftIds: ['a'], missing: 2 },
      { hours: 24, shiftIds: ['b'], missing: 2 },
    ]);
    expect(result.markers.sort()).toEqual(['a:48', 'b:24', 'b:48']);
  });

  it('alerts again when a shift crosses the next threshold, and never twice for one', () => {
    expect(understaffedDue([shift('a', 20)], [48, 24], ['a:48'], T0).groups).toEqual([
      { hours: 24, shiftIds: ['a'], missing: 2 },
    ]);
    expect(understaffedDue([shift('a', 20)], [48, 24], ['a:48', 'a:24'], T0).groups).toEqual([]);
  });

  it('ignores full shifts, started shifts and shifts beyond every threshold', () => {
    const shifts = [shift('full', 5, 2, 2), shift('started', -1), shift('far', 60)];
    expect(understaffedDue(shifts, [48, 24], [], T0)).toEqual({ groups: [], markers: [] });
  });
});

describe('reminderSearches', () => {
  it('looks for shifts starting the lead time after the window', () => {
    const [search] = reminderSearches([{ kind: 'hoursBefore', hours: 2 }], T0, T0 + HOUR, ZONE);
    expect(search).toEqual({
      key: 'h2',
      kind: 'startsAt',
      after: T0 + 2 * HOUR,
      upTo: T0 + 3 * HOUR,
      hours: 2,
    });
  });

  it('looks for the next day when the evening reminder time falls in the window', () => {
    // 20:00 in Jerusalem in January is 18:00 UTC.
    const from = Date.UTC(2030, 0, 10, 17, 55);
    const rule = { kind: 'eveningBefore', at: '20:00' } as const;
    expect(reminderSearches([rule], from, from + 10 * 60 * 1000, ZONE)).toEqual([
      { key: 'e2000', kind: 'date', dates: ['2030-01-11'], at: '20:00' },
    ]);
    expect(reminderSearches([rule], from + HOUR, from + 2 * HOUR, ZONE)[0]).toMatchObject({
      dates: [],
    });
  });

  it('gives when each shift reminder is due', () => {
    const shift = { date: '2030-01-11', startsAt: Date.UTC(2030, 0, 11, 20) };
    const [hours, evening] = reminderSearches(
      [
        { kind: 'hoursBefore', hours: 2 },
        { kind: 'eveningBefore', at: '20:00' },
      ],
      T0,
      T0,
      ZONE,
    );
    if (hours === undefined || evening === undefined) throw new Error('missing search');
    expect(reminderAtFor(hours, shift, ZONE)).toBe(Date.UTC(2030, 0, 11, 18));
    expect(reminderAtFor(evening, shift, ZONE)).toBe(Date.UTC(2030, 0, 10, 18));
    expect(reminderKey({ kind: 'eveningBefore', at: '19:30' })).toBe('e1930');
  });
});
