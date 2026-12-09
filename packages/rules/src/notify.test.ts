import { describe, expect, it } from 'vitest';
import {
  EMAIL_DAILY_QUOTA,
  isChannelWanted,
  isEmailWithinQuota,
  pairKey,
  quietTimeEnd,
  retryDelay,
} from './notify.ts';
import { TEMPLATE_RULES } from './schema/notify.ts';

const ZONE = 'Asia/Jerusalem';
const NIGHT = { from: '23:00', to: '07:00' };
const at = (iso: string): number => Date.parse(iso);

describe('isChannelWanted', () => {
  const ownShift = TEMPLATE_RULES['shift.assignedByAdmin'];
  const reminder = TEMPLATE_RULES['period.completeReminder'];

  it('sends every channel of a group the member never set', () => {
    expect(isChannelWanted(reminder, {}, 'push')).toBe(true);
    expect(isChannelWanted(reminder, {}, 'email')).toBe(true);
  });

  it('skips the email of a member who turned it off', () => {
    const prefs = { turns: { push: true, email: false } };
    expect(isChannelWanted(reminder, prefs, 'email')).toBe(false);
    expect(isChannelWanted(reminder, prefs, 'push')).toBe(true);
  });

  it('still pushes a change to the member own shift when push is off', () => {
    const prefs = { myShifts: { push: false, email: false } };
    expect(isChannelWanted(ownShift, prefs, 'push')).toBe(true);
    expect(isChannelWanted(ownShift, prefs, 'email')).toBe(false);
  });
});

describe('isEmailWithinQuota', () => {
  it('sends every email below the daily quota', () => {
    expect(isEmailWithinQuota(TEMPLATE_RULES['period.completeReminder'], 0)).toBe(true);
  });

  it('keeps only shift changes and admin alerts above it', () => {
    const full = EMAIL_DAILY_QUOTA;
    expect(isEmailWithinQuota(TEMPLATE_RULES['period.completeReminder'], full)).toBe(false);
    expect(isEmailWithinQuota(TEMPLATE_RULES['shift.deleted'], full)).toBe(true);
    expect(isEmailWithinQuota(TEMPLATE_RULES['member.left'], full)).toBe(true);
  });
});

describe('quietTimeEnd', () => {
  it('ends the next morning when the night window has just begun', () => {
    // 23:30 in Jerusalem in winter (UTC+2) → 07:00 the next day.
    expect(quietTimeEnd(at('2030-01-15T21:30:00Z'), NIGHT, ZONE)).toBe(at('2030-01-16T05:00:00Z'));
  });

  it('ends the same morning after midnight', () => {
    expect(quietTimeEnd(at('2030-01-16T01:00:00Z'), NIGHT, ZONE)).toBe(at('2030-01-16T05:00:00Z'));
  });

  it('returns null outside the window, at its end, and when there is no window', () => {
    expect(quietTimeEnd(at('2030-01-15T10:00:00Z'), NIGHT, ZONE)).toBeNull();
    expect(quietTimeEnd(at('2030-01-16T05:00:00Z'), NIGHT, ZONE)).toBeNull();
    expect(quietTimeEnd(at('2030-01-15T21:30:00Z'), null, ZONE)).toBeNull();
    const empty = { from: '07:00', to: '07:00' };
    expect(quietTimeEnd(at('2030-01-15T05:00:00Z'), empty, ZONE)).toBeNull();
  });

  it('handles a window inside one day', () => {
    const noon = { from: '13:00', to: '15:00' };
    expect(quietTimeEnd(at('2030-01-15T12:00:00Z'), noon, ZONE)).toBe(at('2030-01-15T13:00:00Z'));
    expect(quietTimeEnd(at('2030-01-15T13:30:00Z'), noon, ZONE)).toBeNull();
  });

  it('ends at the moment clocks jump when its end time does not exist', () => {
    // Clocks in Israel go from 02:00 to 03:00 on 29 March 2030; 02:30 never shows.
    const early = { from: '01:00', to: '02:30' };
    expect(quietTimeEnd(at('2030-03-28T23:30:00Z'), early, ZONE)).toBe(at('2030-03-29T00:00:00Z'));
  });
});

describe('retryDelay', () => {
  it('waits 1, 5 and 30 minutes, then gives up', () => {
    expect([1, 2, 3, 4].map(retryDelay)).toEqual([60_000, 300_000, 1_800_000, null]);
  });
});

describe('pairKey', () => {
  it('joins a member and a channel', () => {
    expect(pairKey('m1', 'push')).toBe('m1:push');
  });
});
