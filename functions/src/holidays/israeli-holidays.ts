// The Yom Tov days of the Israeli calendar and their eves, for one civil year.
// The only module that imports @hebcal (GPL, server only); it hands out plain data.
import { flags, HebrewCalendar } from '@hebcal/core';
import { addDays } from '@shift-grid/rules';

export type HolidayDay = {
  /** Civil date, 'YYYY-MM-DD'. */
  date: string;
  /** Hebrew name without vowel points, as the calendar library gives it. */
  name: string;
  kind: 'erev' | 'chag';
};

const two = (value: number): string => String(value).padStart(2, '0');

/**
 * Every Yom Tov in `year` (Rosh Hashana ×2, Yom Kippur, Sukkot I, Shemini Atzeret, Pesach I and VII,
 * Shavuot) plus the eve of each. A day that is both a holiday and the eve of the next is listed as the holiday.
 */
export function israeliHolidays(year: number): HolidayDay[] {
  const days = new Map<string, HolidayDay>();
  for (const event of chagEvents(year)) {
    const date = dateOf(event);
    const name = event.render('he-x-NoNikud');
    days.set(date, { date, name, kind: 'chag' });
    const eve = addDays(date, -1);
    if (!days.has(eve)) days.set(eve, { date: eve, name, kind: 'erev' });
  }
  return [...days.values()]
    .filter((day) => day.date.startsWith(`${String(year)}-`))
    .sort((a, b) => a.date.localeCompare(b.date));
}

type HolidayEvent = ReturnType<typeof HebrewCalendar.calendar>[number];

const chagEvents = (year: number): HolidayEvent[] =>
  HebrewCalendar.calendar({ year, isHebrewYear: false, il: true, mask: flags.CHAG }).filter(
    (event) => event.hasFlag('CHAG'),
  );

/** The library hands out a local-midnight date object; only its calendar fields are read. */
function dateOf(event: HolidayEvent): string {
  const greg = event.getDate().greg();
  return `${String(greg.getFullYear())}-${two(greg.getMonth() + 1)}-${two(greg.getDate())}`;
}
