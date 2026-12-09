// Calendar files (RFC 5545) and the Google Calendar link. Times are written on the org's wall clock with
// its `TZID`, and the file carries a `VTIMEZONE` whose transitions come from the same time module the app uses,
// so a night shift across a DST change shows the hours it really has. Pure: the clock is a parameter.
import { offsetChangeAt, wallClock, type Instant } from './time/zone.ts';

export type CalendarEvent = {
  /** `{orgId}.{shiftId}.{assignmentId}`: permanent, so a feed never duplicates an event. */
  uid: string;
  startsAt: Instant;
  endsAt: Instant;
  title: string;
  location: string;
  /** The org's zone: a feed may hold shifts of orgs in different zones. */
  timeZone: string;
};

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** Step when looking for an offset change: shorter than any real gap between two of them. */
const SCAN_STEP = 6 * HOUR;
/** RFC 5545: lines are folded at 75 octets. */
const LINE_OCTETS = 75;

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');

/** `YYYYMMDDTHHMMSS` from the wall clock of `timeZone`. */
function localStamp(instant: Instant, timeZone: string): string {
  const { date, time } = wallClock(instant, timeZone);
  return `${date.replaceAll('-', '')}T${time.replace(':', '')}00`;
}

function utcStamp(instant: Instant): string {
  const d = new Date(instant);
  return (
    `${String(d.getUTCFullYear())}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

/** Minutes the zone's clocks are ahead of UTC at `instant`. */
function offsetMinutes(instant: Instant, timeZone: string): number {
  const { date, time } = wallClock(instant, timeZone);
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  const wall = Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1, hours ?? 0, minutes ?? 0);
  return Math.round((wall - Math.floor(instant / MINUTE) * MINUTE) / MINUTE);
}

const formatOffset = (minutes: number): string => {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`;
};

type Transition = { at: Instant; from: number; to: number };

/** Every change of the zone's offset in `[start, end)`, to the minute. */
export function offsetTransitions(start: Instant, end: Instant, timeZone: string): Transition[] {
  const found: Transition[] = [];
  let offset = offsetMinutes(start, timeZone);
  for (let next = start + SCAN_STEP; next < end + SCAN_STEP; next += SCAN_STEP) {
    const nextOffset = offsetMinutes(next, timeZone);
    if (nextOffset === offset) continue;
    const at = offsetChangeAt(next - SCAN_STEP, next, timeZone);
    found.push({ at, from: offset, to: nextOffset });
    offset = nextOffset;
  }
  return found;
}

const zoneComponent = (kind: string, at: string, from: number, to: number): string[] => [
  `BEGIN:${kind}`,
  `DTSTART:${at}`,
  `TZOFFSETFROM:${formatOffset(from)}`,
  `TZOFFSETTO:${formatOffset(to)}`,
  `END:${kind}`,
];

/** DTSTART is the wall-clock moment of the change, read in the offset before it (02:00 → 03:00 starts at 02:00). */
const transitionComponent = ({ at, from, to }: Transition): string[] =>
  zoneComponent(
    to > from ? 'DAYLIGHT' : 'STANDARD',
    utcStamp(at + from * MINUTE).slice(0, -1),
    from,
    to,
  );

/** `VTIMEZONE` lines covering `[start, end)`: one component per transition, or one fixed offset. */
function timeZoneLines(start: Instant, end: Instant, timeZone: string): string[] {
  const transitions = offsetTransitions(start, end, timeZone);
  const fixed = offsetMinutes(start, timeZone);
  const parts =
    transitions.length === 0
      ? zoneComponent('STANDARD', '19700101T000000', fixed, fixed)
      : transitions.flatMap(transitionComponent);
  return ['BEGIN:VTIMEZONE', `TZID:${timeZone}`, ...parts, 'END:VTIMEZONE'];
}

/** RFC 5545: backslash, semicolon, comma and line breaks are escaped in text. */
export function escapeText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Octets of one code point in UTF-8. */
function utf8Length(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  return code < 0x10000 ? 3 : 4;
}

/** RFC 5545: a line longer than 75 octets continues on lines that start with a space. */
export function foldLine(line: string): string {
  const parts: string[] = [];
  let current = '';
  for (const char of line) {
    if (octetLength(current + char) > lineLimit(parts.length)) {
      parts.push(current);
      current = '';
    }
    current += char;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** The first line has all 75 octets; a continuation line spends one on its leading space. */
const lineLimit = (index: number): number => (index === 0 ? LINE_OCTETS : LINE_OCTETS - 1);

/** Octets of a text in UTF-8, by code point (as RFC 5545 folds). */
function octetLength(text: string): number {
  let total = 0;
  for (const char of text) total += utf8Length(char);
  return total;
}

export type IcsInput = {
  events: readonly CalendarEvent[];
  /** The domain after `@` in every UID. */
  uidDomain: string;
  /** DTSTAMP: when the file was made. */
  now: Instant;
  /** Shown as the calendar's name by apps that read `X-WR-CALNAME`. */
  calendarName: string;
};

function eventLines(event: CalendarEvent, input: IcsInput): string[] {
  const { timeZone } = event;
  return [
    'BEGIN:VEVENT',
    `UID:${event.uid}@${input.uidDomain}`,
    `DTSTAMP:${utcStamp(input.now)}`,
    `DTSTART;TZID=${timeZone}:${localStamp(event.startsAt, timeZone)}`,
    `DTEND;TZID=${timeZone}:${localStamp(event.endsAt, timeZone)}`,
    `SUMMARY:${escapeText(event.title)}`,
    `LOCATION:${escapeText(event.location)}`,
    'END:VEVENT',
  ];
}

/** A year on each side covers the transitions any event can sit near. */
const ZONE_MARGIN = 366 * 24 * HOUR;

/** The `VTIMEZONE` blocks for every zone the events use, around all of them and `now`. */
function zoneBlocks({ events, now }: IcsInput): string[] {
  const from = Math.min(now, ...events.map((event) => event.startsAt)) - ZONE_MARGIN;
  const to = Math.max(now, ...events.map((event) => event.endsAt)) + ZONE_MARGIN;
  const zones = [...new Set(events.map((event) => event.timeZone))].sort();
  return zones.flatMap((zone) => timeZoneLines(from, to, zone));
}

export function buildIcs(input: IcsInput): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//shift-grid//calendar//HE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(input.calendarName)}`,
    ...zoneBlocks(input),
    ...input.events.flatMap((event) => eventLines(event, input)),
    'END:VCALENDAR',
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

/** The "Google Calendar" button: an event template link, times in UTC with the org's zone named. */
export function googleCalendarUrl(event: CalendarEvent): string {
  const params: [string, string][] = [
    ['action', 'TEMPLATE'],
    ['text', event.title],
    ['dates', `${utcStamp(event.startsAt)}/${utcStamp(event.endsAt)}`],
    ['location', event.location],
    ['ctz', event.timeZone],
  ];
  const query = params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  return `https://calendar.google.com/calendar/render?${query}`;
}
