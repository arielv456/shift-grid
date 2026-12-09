import { describe, expect, it } from 'vitest';
import { israeliHolidays } from './israeli-holidays.ts';

describe('israeliHolidays', () => {
  it('lists the eight Yom Tov days of the Israeli calendar for 2027', () => {
    const chag = israeliHolidays(2027)
      .filter((day) => day.kind === 'chag')
      .map((day) => day.date);
    expect(chag).toEqual([
      '2027-04-22', // Pesach I
      '2027-04-28', // Pesach VII
      '2027-06-11', // Shavuot
      '2027-10-02', // Rosh Hashana I
      '2027-10-03', // Rosh Hashana II
      '2027-10-11', // Yom Kippur
      '2027-10-16', // Sukkot I
      '2027-10-23', // Shemini Atzeret
    ]);
  });

  it('adds the eve of each holiday, and keeps Rosh Hashana II a holiday rather than an eve', () => {
    const days = israeliHolidays(2027);
    const eves = days.filter((day) => day.kind === 'erev').map((day) => day.date);
    expect(eves).toEqual([
      '2027-04-21',
      '2027-04-27',
      '2027-06-10',
      '2027-10-01',
      '2027-10-10',
      '2027-10-15',
      '2027-10-22',
    ]);
    expect(days.find((day) => day.date === '2027-10-03')?.kind).toBe('chag');
  });

  it('gives Hebrew names without vowel points and only dates of the year asked for', () => {
    const days = israeliHolidays(2026);
    expect(days.every((day) => day.date.startsWith('2026-'))).toBe(true);
    expect(days.filter((day) => !/[א-ת]/.test(day.name))).toEqual([]);
    expect(days.filter((day) => /[֑-ׇ]/.test(day.name))).toEqual([]);
  });
});
