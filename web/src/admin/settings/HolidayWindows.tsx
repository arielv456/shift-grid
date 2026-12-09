// The two windows that give a shift the Shabbat/holiday category (design:
// A05-Settings, state "holidays and Shabbat"), saved together.
import type { OrgSettings } from '@shift-grid/rules';
import { call } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { CheckField, FieldRow, SelectField, TextField } from '../../components/Field.tsx';
import { useFields } from '../../components/useFields.ts';
import { t, type MessageKey } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from '../../org/org.module.css';
import type { UpdateOrgAnswer } from './GeneralSection.tsx';

const DAY_NAMES: readonly MessageKey[] = [
  'days.long.0',
  'days.long.1',
  'days.long.2',
  'days.long.3',
  'days.long.4',
  'days.long.5',
  'days.long.6',
];
const DAY_OPTIONS = DAY_NAMES.map((key, day) => ({ value: String(day), label: t(key) }));

function useWindows(onSaved: () => void) {
  const { orgId, org } = useOrg();
  const shabbat = useFields(() => org.settings.shabbat);
  const holiday = useFields(() => org.settings.holiday);
  const action = useAction([org]);
  const save = (): void => {
    const settings: OrgSettings = {
      ...org.settings,
      shabbat: shabbat.fields,
      holiday: holiday.fields,
    };
    action.run(() => call<UpdateOrgAnswer>('updateOrg', { settings }, { orgId }), onSaved);
  };
  return { shabbat: shabbat.field, holiday: holiday.field, action, save };
}

type Windows = ReturnType<typeof useWindows>;
type Binding<T> = { value: T; onChange: (value: T) => void };

function TimeField(props: Binding<string> & { label: string }) {
  return <TextField type="time" {...props} />;
}

function DayField({ label, value, onChange }: Binding<number> & { label: string }) {
  const choose = (day: string): void => {
    onChange(Number(day));
  };
  return (
    <SelectField label={label} value={String(value)} options={DAY_OPTIONS} onChange={choose} />
  );
}

type DayTimeProps = { label: string; day: Binding<number>; time: Binding<string> };

function DayTime({ label, day, time }: DayTimeProps) {
  return (
    <FieldRow>
      <DayField label={label} {...day} />
      <TimeField label={t('settings.holidays.at')} {...time} />
    </FieldRow>
  );
}

function WindowOn({ value, onChange }: Binding<boolean>) {
  return <CheckField label={t('settings.holidays.windowOn')} checked={value} onChange={onChange} />;
}

function ShabbatCard({ field }: { field: Windows['shabbat'] }) {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('settings.holidays.shabbatTitle')}</h2>
      <p className={styles.muted}>{t('settings.holidays.shabbatText')}</p>
      <WindowOn {...field('enabled')} />
      <DayTime label={t('settings.holidays.from')} day={field('startDow')} time={field('start')} />
      <DayTime label={t('settings.holidays.until')} day={field('endDow')} time={field('end')} />
    </Card>
  );
}

const windowErrors = () => ({ INVALID_INPUT: t('settings.holidays.invalid') });

function SaveWindows({ action, save }: Pick<Windows, 'action' | 'save'>) {
  return (
    <>
      <ErrorLine code={action.errorCode} texts={windowErrors()} />
      <div className={styles.actions}>
        <Button busy={action.isBusy} onClick={save}>
          {action.isBusy ? t('state.saving') : t('settings.holidays.saveWindows')}
        </Button>
      </div>
    </>
  );
}

type HolidayProps = Pick<Windows, 'action' | 'save'> & { field: Windows['holiday'] };

function HolidayCard({ field, ...saving }: HolidayProps) {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('settings.holidays.holidayTitle')}</h2>
      <p className={styles.muted}>{t('settings.holidays.holidayText')}</p>
      <WindowOn {...field('enabled')} />
      <FieldRow>
        <TimeField label={t('settings.holidays.eveAt')} {...field('eveStart')} />
        <TimeField label={t('settings.holidays.endAt')} {...field('end')} />
      </FieldRow>
      <SaveWindows {...saving} />
    </Card>
  );
}

export function HolidayWindows({ onSaved }: { onSaved: () => void }): React.JSX.Element {
  const { shabbat, holiday, ...saving } = useWindows(onSaved);
  return (
    <>
      <ShabbatCard field={shabbat} />
      <HolidayCard field={holiday} {...saving} />
    </>
  );
}
