// Holidays and Shabbat (design: A05-Settings, state "holidays and Shabbat"): the two windows
// that give a shift the Shabbat/holiday category (HolidayWindows), and the holiday calendar the
// server fills for this year and the next. Switching a holiday off or adding a date is kept by the yearly
// fill.
import { formatDate, type Holiday } from '@shift-grid/rules';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction } from '../../api/useAction.ts';
import { useRequested } from '../../api/awaitUpdate.ts';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { CheckField, TextField } from '../../components/Field.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useFields } from '../../components/useFields.ts';
import { saveLabel } from '../../components/SaveButton.tsx';
import { useOpen } from '../../components/useOpen.ts';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import { AddButton, ItemName } from './catalogue.tsx';
import { HolidayWindows } from './HolidayWindows.tsx';

type HolidayAnswer = Answer<object, 'NAME_REQUIRED'>;
type Holidays = Item<Holiday>[];
type OnError = (code: string) => void;

const YEAR_LENGTH = 4;

type SheetProps = {
  /** The live holidays list: the sheet closes once it shows the new date. */
  list: unknown;
  onClose: () => void;
  onSaved: () => void;
};

type NewDate = { date: string; name: string };

const saveDate = (fields: NewDate, orgId: string) => () =>
  call<HolidayAnswer>('saveHoliday', { ...fields, enabled: true, kind: 'chag' }, { orgId });

function useAddDate({ list, onClose, onSaved }: SheetProps) {
  const { orgId } = useOrg();
  const { fields, field } = useFields<NewDate>(() => ({ date: '', name: '' }));
  const action = useAction([list]);
  const add = (): void => {
    action.run(saveDate(fields, orgId), () => {
      onSaved();
      onClose();
    });
  };
  return { field, action, add };
}

type AddDate = ReturnType<typeof useAddDate>;

const addSheet = ({ action, add }: AddDate, onClose: () => void) => ({
  onClose,
  title: t('settings.holidays.addTitle'),
  text: t('settings.holidays.addText'),
  primary: { label: saveLabel(action.isBusy), busy: action.isBusy, onClick: add },
  secondary: { label: t('action.back'), onClick: onClose },
});

const addErrors = () => ({
  INVALID_INPUT: t('settings.holidays.addInvalid'),
  NAME_REQUIRED: t('settings.holidays.addInvalid'),
});

function AddDateSheet(props: SheetProps): React.JSX.Element {
  const adding = useAddDate(props);
  return (
    <Sheet opened {...addSheet(adding, props.onClose)}>
      <TextField label={t('settings.holidays.date')} type="date" {...adding.field('date')} />
      <ItemName {...adding.field('name')} />
      <ErrorLine code={adding.action.errorCode} texts={addErrors()} />
    </Sheet>
  );
}

// The calendar gives the eve its holiday's name; the row says which of the two days it is.
const rowName = (holiday: Holiday): string =>
  holiday.kind === 'erev' && holiday.source === 'auto'
    ? t('settings.holidays.eveName', { name: holiday.name })
    : holiday.name;

// The section shows the refusal under the list, so the row hands it up.
const switchHoliday = (date: string, enabled: boolean, orgId: string, onError: OnError) => () =>
  call<HolidayAnswer>('saveHoliday', { date, enabled }, { orgId }).then((answer) => {
    if (!answer.ok) onError(answer.code);
    return answer;
  });

function useSwitch(holiday: Holiday, onError: OnError) {
  const { orgId } = useOrg();
  const action = useAction([holiday]);
  const requested = useRequested<boolean>(action.isBusy);
  const change = (enabled: boolean): void => {
    requested.request(enabled);
    action.run(switchHoliday(holiday.date, enabled, orgId, onError));
  };
  return { action, requested, change };
}

function RowText({ name, date, isManual }: { name: string; date: string; isManual: boolean }) {
  return (
    <span className={styles.rowName}>
      <strong>{name}</strong>
      <span className={styles.rowMeta}>
        {isManual ? t('settings.holidays.manual', { date }) : date}
      </span>
    </span>
  );
}

type RowProps = { holiday: Holiday; onError: OnError };
type SwitchProps = RowProps & { name: string; date: string };

function ActiveSwitch({ holiday, onError, name, date }: SwitchProps) {
  const { action, requested, change } = useSwitch(holiday, onError);
  return (
    <CheckField
      label={t('settings.holidays.activeShort')}
      describe={t('settings.holidays.active', { name, date })}
      checked={requested.show(holiday.enabled)}
      disabled={action.isBusy}
      onChange={change}
    />
  );
}

function HolidayRow(props: RowProps): React.JSX.Element {
  const { holiday } = props;
  const date = formatDate(holiday.date, { withYear: true });
  const name = rowName(holiday);
  return (
    <li className={styles.rowItem}>
      <RowText name={name} date={date} isManual={holiday.source === 'manual'} />
      <ActiveSwitch {...props} name={name} date={date} />
    </li>
  );
}

function NoHolidays({ onAdd }: { onAdd: () => void }) {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('settings.holidays.listTitle')}</h2>
      <p className={styles.muted}>{t('settings.holidays.empty')}</p>
      <AddButton label={t('settings.holidays.add')} onClick={onAdd} />
    </Card>
  );
}

function YearHead({ year, onAdd }: { year: string; onAdd: (() => void) | null }) {
  return (
    <div className={styles.between}>
      <h2 className={styles.cardTitle}>{t('settings.holidays.yearTitle', { year })}</h2>
      {onAdd && (
        <Button variant="compact" onClick={onAdd}>
          <Plus size={SIZE.iconSmall} aria-hidden="true" />
          <span>{t('settings.holidays.add')}</span>
        </Button>
      )}
    </div>
  );
}

type YearProps = {
  year: string;
  holidays: Holidays;
  /** Only the first year has "add" and the explanation. */
  onAdd: (() => void) | null;
  onError: OnError;
};

function YearCard({ year, holidays, onAdd, onError }: YearProps) {
  return (
    <Card>
      <YearHead year={year} onAdd={onAdd} />
      {onAdd && <p className={styles.muted}>{t('settings.holidays.listText')}</p>}
      <ul className={styles.rows}>
        {holidays.map((item) => (
          <HolidayRow key={item.id} holiday={item.data} onError={onError} />
        ))}
      </ul>
    </Card>
  );
}

type ListProps = { holidays: Holidays; onAdd: () => void; onError: OnError };

function HolidayYears({ holidays, onAdd, onError }: ListProps) {
  const sorted = [...holidays].sort((a, b) => a.data.date.localeCompare(b.data.date));
  const years = [...new Set(sorted.map((item) => item.data.date.slice(0, YEAR_LENGTH)))];
  if (years.length === 0) return <NoHolidays onAdd={onAdd} />;
  return years.map((year, index) => (
    <YearCard
      key={year}
      year={year}
      holidays={sorted.filter((item) => item.data.date.startsWith(year))}
      onAdd={index === 0 ? onAdd : null}
      onError={onError}
    />
  ));
}

type SectionProps = { holidays: Holidays; onSaved: () => void };

export function HolidaysSection({ holidays, onSaved }: SectionProps): React.JSX.Element {
  const adding = useOpen();
  const [errorCode, setErrorCode] = useState<string | null>(null);
  return (
    <>
      <HolidayWindows onSaved={onSaved} />
      <ErrorLine code={errorCode} />
      <HolidayYears holidays={holidays} onAdd={adding.open} onError={setErrorCode} />
      {adding.isOpen && <AddDateSheet list={holidays} onClose={adding.close} onSaved={onSaved} />}
    </>
  );
}
