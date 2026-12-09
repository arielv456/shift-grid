import { describe, expect, it } from 'vitest';
import {
  buildIcs,
  escapeText,
  foldLine,
  googleCalendarUrl,
  offsetTransitions,
  type CalendarEvent,
} from './ics.ts';
import { instantOf } from './time/zone.ts';

const ZONE = 'Asia/Jerusalem';
const NOW = Date.UTC(2030, 11, 1, 8);
const night = (date: string, nextDate: string): CalendarEvent => ({
  uid: `org1.shift-${date}.a1`,
  startsAt: instantOf(date, '22:00', ZONE),
  endsAt: instantOf(nextDate, '06:00', ZONE),
  title: 'Hill Watch: Night · Gate',
  location: 'Gate',
  timeZone: ZONE,
});
const build = (events: CalendarEvent[]): string =>
  buildIcs({ events, uidDomain: 'example.test', now: NOW, calendarName: 'Shifts' });
const unfolded = (ics: string): string[] => ics.replace(/\r\n /g, '').split('\r\n');
/** UTF-8 octets: each percent-escape stands for one. */
const octets = (line: string): number =>
  encodeURIComponent(line).replace(/%[0-9A-F]{2}/g, 'x').length;
const queryOf = (url: string): Map<string, string> =>
  new Map(
    (url.split('?')[1] ?? '').split('&').map((pair) => {
      const [key = '', value = ''] = pair.split('=');
      return [key, decodeURIComponent(value)];
    }),
  );

describe('buildIcs (RFC 5545)', () => {
  it('writes a calendar with CRLF lines and balanced components', () => {
    const ics = build([night('2030-12-10', '2030-12-11')]);
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.split('\r\n').every((line) => !line.includes('\n'))).toBe(true);
    for (const part of ['VCALENDAR', 'VTIMEZONE', 'VEVENT']) {
      const lines = unfolded(ics);
      expect(lines.filter((line) => line === `BEGIN:${part}`).length).toBe(
        lines.filter((line) => line === `END:${part}`).length,
      );
    }
    expect(unfolded(ics)).toContain('VERSION:2.0');
  });

  it('keeps a night shift on its two days, in the org time zone', () => {
    const lines = unfolded(build([night('2030-12-10', '2030-12-11')]));
    expect(lines).toContain(`DTSTART;TZID=${ZONE}:20301210T220000`);
    expect(lines).toContain(`DTEND;TZID=${ZONE}:20301211T060000`);
    expect(lines).toContain('UID:org1.shift-2030-12-10.a1@example.test');
    expect(lines).toContain('DTSTAMP:20301201T080000Z');
  });

  it('describes the zone DST changes so a night across one keeps its hours', () => {
    const lines = unfolded(build([night('2030-10-26', '2030-10-27')]));
    expect(lines).toContain(`DTEND;TZID=${ZONE}:20301027T060000`);
    const zone = lines.slice(lines.indexOf('BEGIN:VTIMEZONE'), lines.indexOf('END:VTIMEZONE'));
    expect(zone.join('\n')).toContain(
      'BEGIN:STANDARD\nDTSTART:20301027T020000\nTZOFFSETFROM:+0300\nTZOFFSETTO:+0200',
    );
    expect(zone.join('\n')).toContain(
      'BEGIN:DAYLIGHT\nDTSTART:20300329T020000\nTZOFFSETFROM:+0200\nTZOFFSETTO:+0300',
    );
  });

  it('describes each zone once when the shifts come from orgs in different zones', () => {
    const events = [
      night('2030-12-10', '2030-12-11'),
      { ...night('2030-12-12', '2030-12-13'), timeZone: 'UTC' },
    ];
    const lines = unfolded(build(events));
    expect(lines.filter((line) => line.startsWith('TZID:'))).toEqual([
      'TZID:Asia/Jerusalem',
      'TZID:UTC',
    ]);
    expect(lines).toContain('DTSTART;TZID=UTC:20301212T200000');
  });

  it('gives a zone without DST one fixed offset', () => {
    const lines = unfolded(build([{ ...night('2030-12-10', '2030-12-11'), timeZone: 'UTC' }]));
    expect(lines.join('\n')).toContain(
      'BEGIN:STANDARD\nDTSTART:19700101T000000\nTZOFFSETFROM:+0000\nTZOFFSETTO:+0000',
    );
  });

  it('writes a zone behind UTC with a minus sign, and half-hour offsets', () => {
    const lines = unfolded(
      build([{ ...night('2030-12-10', '2030-12-11'), timeZone: 'America/St_Johns' }]),
    ).join('\n');
    // Newfoundland: -03:30 in winter, -02:30 in summer.
    expect(lines).toContain('TZOFFSETFROM:-0230\nTZOFFSETTO:-0330');
    expect(lines).toContain('TZOFFSETFROM:-0330\nTZOFFSETTO:-0230');
  });

  it('writes an empty calendar when there is nothing to show', () => {
    const lines = unfolded(build([]));
    expect(
      lines.filter((line) => line.startsWith('BEGIN:V') && line !== 'BEGIN:VCALENDAR'),
    ).toEqual([]);
    expect(lines).toContain('END:VCALENDAR');
  });

  it('escapes text and folds long lines at 75 octets', () => {
    const event = { ...night('2030-12-10', '2030-12-11'), title: 'א'.repeat(60) + ', ;' };
    const ics = build([event]);
    expect(ics.split('\r\n').every((line) => octets(line) <= 75)).toBe(true);
    expect(unfolded(ics)).toContain(`SUMMARY:${'א'.repeat(60)}\\, \\;`);
  });
});

describe('escapeText and foldLine', () => {
  it('escapes backslashes, separators and line breaks', () => {
    expect(escapeText('a\\b;c,d\ne')).toBe('a\\\\b\\;c\\,d\\ne');
  });

  it('never splits a character of four UTF-8 octets across a fold', () => {
    // 73 octets, then a four-octet emoji that would cross the 75-octet limit.
    const folded = foldLine(`${'x'.repeat(73)}\u{1F6E1}\u{1F6E1}`);
    const parts = folded.split('\r\n ');
    expect(parts.every((part) => octets(part) <= 75)).toBe(true);
    expect(parts.join('')).toBe(`${'x'.repeat(73)}\u{1F6E1}\u{1F6E1}`);
    expect(parts.every((part) => !/[\uD800-\uDBFF]$/.test(part))).toBe(true);
  });

  it('leaves a short line alone and continues a long one with a space', () => {
    expect(foldLine('short')).toBe('short');
    const folded = foldLine('x'.repeat(100));
    expect(folded.split('\r\n ').map((part) => part.length)).toEqual([75, 25]);
  });
});

describe('offsetTransitions', () => {
  it('finds the two changes of a year in Jerusalem, to the minute', () => {
    const found = offsetTransitions(Date.UTC(2030, 0, 1), Date.UTC(2031, 0, 1), ZONE);
    expect(found).toEqual([
      { at: Date.UTC(2030, 2, 29, 0), from: 120, to: 180 },
      { at: Date.UTC(2030, 9, 26, 23), from: 180, to: 120 },
    ]);
  });
});

describe('googleCalendarUrl', () => {
  it('builds an event template with UTC times and the org zone', () => {
    const url = googleCalendarUrl(night('2030-12-10', '2030-12-11'));
    expect(url.split('?')[0]).toBe('https://calendar.google.com/calendar/render');
    const query = queryOf(url);
    expect(query.get('action')).toBe('TEMPLATE');
    expect(query.get('dates')).toBe('20301210T200000Z/20301211T040000Z');
    expect(query.get('text')).toBe('Hill Watch: Night · Gate');
    expect(query.get('ctz')).toBe(ZONE);
  });
});
