// A new period's dates and name: week, month or any range, suggested to start after the last
// period, and a name that follows the dates until one is typed. Shared by the new-period sheet and the
// first-period guide.
import { addDays, dayOfWeek, formatDateRange, isCalendarDate, wallClock } from '@shift-grid/rules';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { Choice, FieldRow, TextField } from '../../components/Field.tsx';
import { t } from '../../i18n/index.ts';

export type Length = 'week' | 'month' | 'range';
const WEEK_DAYS = 7;
const SUNDAY = 0;
const NAME_MAX = 80;

/** The day before the same day of the next month, so "a month" from the 1st ends on the last day. */
function monthEnd(start: string): string {
  const [year = 0, month = 1, day = 1] = start.split('-').map(Number);
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  const pad = (value: number): string => String(value).padStart(2, '0');
  let last = day;
  while (last > 1 && !isCalendarDate(`${String(next.year)}-${pad(next.month)}-${pad(last)}`)) {
    last -= 1;
  }
  return addDays(`${String(next.year)}-${pad(next.month)}-${pad(last)}`, -1);
}

const endFor = (length: Length, start: string, end: string): string =>
  length === 'week' ? addDays(start, WEEK_DAYS - 1) : length === 'month' ? monthEnd(start) : end;

function suggestedName(length: Length, start: string, end: string): string {
  if (!isCalendarDate(start) || !isCalendarDate(end) || end < start) return '';
  const range = formatDateRange(start, end);
  // `t` wraps values in Unicode isolates for display; a stored name must not keep them.
  return length === 'week' ? t('periods.create.weekName', { range }).replace(/[⁨⁩]/g, '') : range;
}

/** The week after the last period; with no periods, the week from next Sunday. */
function firstStart(endDates: string[], timeZone: string): string {
  const lastEnd = [...endDates].sort().at(-1);
  if (lastEnd !== undefined) return addDays(lastEnd, 1);
  const today = wallClock(Date.now(), timeZone).date;
  return addDays(today, (WEEK_DAYS + SUNDAY - dayOfWeek(today)) % WEEK_DAYS || WEEK_DAYS);
}

/** What the dates fields hold, to carry them from one step of the guide to another. */
export type DatesValue = {
  length: Length;
  startDate: string;
  endDate: string;
  typedName: string | null;
};

/** The typed name, or the one that follows the dates. */
export const periodNameOf = (value: DatesValue): string =>
  value.typedName ?? suggestedName(value.length, value.startDate, value.endDate);

export type PeriodDates = {
  value: DatesValue;
  length: Length;
  startDate: string;
  endDate: string;
  name: string;
  setLength: (length: Length) => void;
  setStartDate: (date: string) => void;
  setEndDate: (date: string) => void;
  setTypedName: (name: string) => void;
};

function firstValue(endDates: string[], timeZone: string): DatesValue {
  const startDate = firstStart(endDates, timeZone);
  const endDate = addDays(startDate, WEEK_DAYS - 1);
  return { length: 'week', startDate, endDate, typedName: null };
}

/** A new length or start moves the end with it; a typed end makes the length "any range". */
const withLength = (value: DatesValue, length: Length): DatesValue => ({
  ...value,
  length,
  ...(isCalendarDate(value.startDate)
    ? { endDate: endFor(length, value.startDate, value.endDate) }
    : {}),
});
const withStart = (value: DatesValue, startDate: string): DatesValue => ({
  ...value,
  startDate,
  ...(isCalendarDate(startDate) ? { endDate: endFor(value.length, startDate, value.endDate) } : {}),
});
const withEnd = (value: DatesValue, endDate: string): DatesValue => ({
  ...value,
  endDate,
  length: 'range',
});
const withName = (value: DatesValue, typedName: string): DatesValue => ({ ...value, typedName });

function settersOf(setValue: Dispatch<SetStateAction<DatesValue>>) {
  const change =
    <A,>(next: (value: DatesValue, part: A) => DatesValue) =>
    (part: A): void => {
      setValue((current) => next(current, part));
    };
  return {
    setLength: change(withLength),
    setStartDate: change(withStart),
    setEndDate: change(withEnd),
    setTypedName: change(withName),
  };
}

export function usePeriodDates(
  endDates: string[],
  timeZone: string,
  initial: DatesValue | null = null,
): PeriodDates {
  const [value, setValue] = useState(() => initial ?? firstValue(endDates, timeZone));
  return { value, ...value, name: periodNameOf(value), ...settersOf(setValue) };
}

const lengthOptions = (): { value: Length; label: string }[] => [
  { value: 'week', label: t('periods.create.week') },
  { value: 'month', label: t('periods.create.month') },
  { value: 'range', label: t('periods.create.range') },
];

type DateProps = { label: string; value: string; min?: string; onChange: (value: string) => void };

function DateField(props: DateProps) {
  return <TextField type="date" {...props} />;
}

function DateFields({ dates }: { dates: PeriodDates }) {
  const { startDate, endDate } = dates;
  return (
    <FieldRow>
      <DateField label={t('periods.create.from')} value={startDate} onChange={dates.setStartDate} />
      <DateField
        label={t('periods.create.to')}
        value={endDate}
        min={startDate}
        onChange={dates.setEndDate}
      />
    </FieldRow>
  );
}

function NameField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  return (
    <TextField
      label={t('periods.create.name')}
      value={value}
      maxLength={NAME_MAX}
      onChange={onChange}
    />
  );
}

export function PeriodDatesFields({ dates }: { dates: PeriodDates }): React.JSX.Element {
  return (
    <>
      <Choice
        label={t('periods.create.length')}
        isEven
        value={dates.length}
        options={lengthOptions()}
        onChange={dates.setLength}
      />
      <DateFields dates={dates} />
      <NameField value={dates.name} onChange={dates.setTypedName} />
    </>
  );
}
