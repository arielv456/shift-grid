import { describe, expect, it } from 'vitest';
import { TZ } from '../fixtures.ts';
import { instantOf } from '../time/zone.ts';
import { isQuiet, pausedUntil, runningLeft, turnWindow } from './clock.ts';

const at = (date: string, time: string): number => instantOf(date, time, TZ);
const NIGHT = { from: '23:00', to: '07:00' };
const MINUTE = 60_000;

describe('quiet hours', () => {
  it('knows a night window that crosses midnight, start included and end excluded', () => {
    expect(isQuiet(at('2026-12-03', '22:59'), NIGHT, TZ)).toBe(false);
    expect(isQuiet(at('2026-12-03', '23:00'), NIGHT, TZ)).toBe(true);
    expect(isQuiet(at('2026-12-04', '03:00'), NIGHT, TZ)).toBe(true);
    expect(isQuiet(at('2026-12-04', '07:00'), NIGHT, TZ)).toBe(false);
  });

  it('knows a window inside one day', () => {
    const noon = { from: '13:00', to: '15:00' };
    expect(isQuiet(at('2026-12-03', '12:59'), noon, TZ)).toBe(false);
    expect(isQuiet(at('2026-12-03', '14:00'), noon, TZ)).toBe(true);
    expect(isQuiet(at('2026-12-03', '15:00'), noon, TZ)).toBe(false);
  });

  it('pauses nothing when none are set or when from equals to', () => {
    expect(isQuiet(at('2026-12-03', '23:30'), null, TZ)).toBe(false);
    expect(isQuiet(at('2026-12-03', '23:30'), { from: '23:00', to: '23:00' }, TZ)).toBe(false);
  });
});

describe('the turn clock', () => {
  it('runs a turn of 30 minutes from 22:50 until 07:20 (the worked example)', () => {
    const start = at('2026-12-03', '22:50');
    expect(turnWindow(start, 30, NIGHT, TZ)).toEqual({
      runsFrom: start,
      endsAt: at('2026-12-04', '07:20'),
    });
  });

  it('starts a turn that begins inside the quiet hours at their end', () => {
    expect(turnWindow(at('2026-12-04', '02:00'), 30, NIGHT, TZ)).toEqual({
      runsFrom: at('2026-12-04', '07:00'),
      endsAt: at('2026-12-04', '07:30'),
    });
  });

  it('ends a turn exactly at the start of the quiet hours when it fits', () => {
    expect(turnWindow(at('2026-12-03', '22:30'), 30, NIGHT, TZ).endsAt).toBe(
      at('2026-12-03', '23:00'),
    );
  });

  it('pauses over two nights for a turn longer than a day', () => {
    // 16 running hours a day: 22:00 → 23:00 (1h), 07:00 → 23:00 (16h), 07:00 → 14:00 (7h) = 24h.
    expect(turnWindow(at('2026-12-03', '22:00'), 24 * 60, NIGHT, TZ).endsAt).toBe(
      at('2026-12-05', '14:00'),
    );
  });

  it('counts plain minutes without quiet hours', () => {
    const start = at('2026-12-03', '23:30');
    expect(turnWindow(start, 45, null, TZ)).toEqual({
      runsFrom: start,
      endsAt: start + 45 * MINUTE,
    });
  });

  it('keeps wall-clock quiet hours on the night the clocks go back', () => {
    // 2026-10-25 02:00 → 01:00 in Israel: the night is 9 real hours long; the turn still gets 30 minutes.
    const window = turnWindow(at('2026-10-24', '22:50'), 30, NIGHT, TZ);
    expect(window.endsAt).toBe(at('2026-10-25', '07:20'));
    expect(window.endsAt - at('2026-10-24', '22:50')).toBe((8 * 60 + 30 + 60) * MINUTE);
  });

  it('keeps wall-clock quiet hours on the night the clocks go forward', () => {
    // 2026-03-27 02:00 → 03:00 in Israel: the night is 7 real hours long.
    const window = turnWindow(at('2026-03-26', '22:50'), 30, NIGHT, TZ);
    expect(window.endsAt).toBe(at('2026-03-27', '07:20'));
    expect(window.endsAt - at('2026-03-26', '22:50')).toBe((8 * 60 + 30 - 60) * MINUTE);
  });
});

describe('the turn clock shown to the member', () => {
  const ends = at('2026-12-05', '07:20');

  it('leaves the quiet hours out of the time left', () => {
    expect(runningLeft(at('2026-12-04', '22:50'), ends, NIGHT, TZ)).toBe(30 * MINUTE);
    expect(runningLeft(at('2026-12-05', '02:00'), ends, NIGHT, TZ)).toBe(20 * MINUTE);
    expect(runningLeft(at('2026-12-05', '07:10'), ends, NIGHT, TZ)).toBe(10 * MINUTE);
  });

  it('counts plain time with no quiet hours, and nothing once the turn is over', () => {
    expect(runningLeft(at('2026-12-05', '06:00'), ends, null, TZ)).toBe(80 * MINUTE);
    expect(runningLeft(ends, ends, NIGHT, TZ)).toBe(0);
  });

  it('counts the running stretches of a turn that spans two nights', () => {
    const long = at('2026-12-06', '07:30');
    // 23:00–07:00 twice: from 22:00 that leaves 1 h + 16 h + 30 min of running clock.
    expect(runningLeft(at('2026-12-04', '22:00'), long, NIGHT, TZ)).toBe((17 * 60 + 30) * MINUTE);
  });

  it('says until when the clock is paused, only inside the quiet hours', () => {
    expect(pausedUntil(at('2026-12-04', '23:30'), NIGHT, TZ)).toBe(at('2026-12-05', '07:00'));
    expect(pausedUntil(at('2026-12-05', '03:00'), NIGHT, TZ)).toBe(at('2026-12-05', '07:00'));
    expect(pausedUntil(at('2026-12-05', '12:00'), NIGHT, TZ)).toBeNull();
    expect(pausedUntil(at('2026-12-05', '03:00'), null, TZ)).toBeNull();
  });
});
