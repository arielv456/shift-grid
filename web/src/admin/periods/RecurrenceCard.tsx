// "After this period": whether the next period is made on its own, with the same shifts,
// stages and rules, and published when its check passes. In step 4 of the period editor, apart from how
// members get shifts, because it is about the next period. A toggle shows the value asked for while its
// change is on the way and is closed until the listener brings it.
import type { Period } from '@shift-grid/rules';
import { useState } from 'react';
import { useRequested } from '../../api/awaitUpdate.ts';
import { call } from '../../api/call.ts';
import { useAction } from '../../api/useAction.ts';
import { Card } from '../../components/Card.tsx';
import { CheckField, FieldRow, TextField } from '../../components/Field.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import shared from '../../org/org.module.css';
import type { OutcomeAnswer } from './decisions.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';

type Recurrence = NonNullable<Period['recurrence']>;
const DEFAULT_RECURRENCE_DAYS = 5;
/** `recurrence.createDaysBefore`: 1–60 days. */
const MIN_RECURRENCE_DAYS = 1;
const MAX_RECURRENCE_DAYS = 60;

const DEFAULT_RECURRENCE: Recurrence = {
  enabled: false,
  createDaysBefore: DEFAULT_RECURRENCE_DAYS,
  autoPublish: false,
};

type Props = { periodId: string; period: Period; onSaved: () => void };
type Send = (next: Recurrence, done?: () => void) => void;
type Sending = { recurrence: Recurrence; send: Send };

const daysErrorOf = (days: number): string | undefined =>
  Number.isInteger(days) && days >= MIN_RECURRENCE_DAYS && days <= MAX_RECURRENCE_DAYS
    ? undefined
    : t('periods.recurrence.daysRange', { min: MIN_RECURRENCE_DAYS, max: MAX_RECURRENCE_DAYS });

const recurrenceRequest = (periodId: string, recurrence: Recurrence, orgId: string) => () =>
  call<OutcomeAnswer>('updatePeriod', { periodId, recurrence }, { orgId });

function useRecurrence({ periodId, period, onSaved }: Props) {
  const { orgId } = useOrg();
  const action = useAction([period]);
  const requested = useRequested<Recurrence>(action.isBusy);
  const send: Send = (next, done) => {
    requested.request(next);
    action.run(recurrenceRequest(periodId, next, orgId), () => {
      done?.();
      onSaved();
    });
  };
  return { action, recurrence: requested.show(period.recurrence ?? DEFAULT_RECURRENCE), send };
}

function useDaysDraft({ recurrence, send }: Sending) {
  const [daysDraft, setDaysDraft] = useState<string | null>(null);
  const text = daysDraft ?? String(recurrence.createDaysBefore);
  const error = daysErrorOf(Number(text));
  const commit = (): void => {
    if (daysDraft === null || error) return;
    const createDaysBefore = Number(daysDraft);
    if (createDaysBefore === recurrence.createDaysBefore) return;
    send({ ...recurrence, createDaysBefore }, () => {
      setDaysDraft(null);
    });
  };
  return { value: text, error, onChange: setDaysDraft, onBlur: commit };
}

function DaysField(props: Sending) {
  const days = useDaysDraft(props);
  return (
    <FieldRow isCompact>
      <TextField
        label={t('periods.recurrence.days')}
        type="number"
        inputMode="numeric"
        min={MIN_RECURRENCE_DAYS}
        max={MAX_RECURRENCE_DAYS}
        {...days}
      />
    </FieldRow>
  );
}

const TOGGLES = {
  enabled: 'periods.recurrence.enabled',
  autoPublish: 'periods.recurrence.autoPublish',
} as const;

type ToggleProps = Sending & { field: keyof typeof TOGGLES; isClosed: boolean };

function Toggle({ field, recurrence, isClosed, send }: ToggleProps) {
  const change = (isOn: boolean): void => {
    send({ ...recurrence, [field]: isOn });
  };
  return (
    <CheckField
      label={t(TOGGLES[field])}
      checked={recurrence[field]}
      disabled={isClosed}
      onChange={change}
    />
  );
}

function Toggles({ isClosed, ...sending }: Sending & { isClosed: boolean }) {
  return (
    <>
      <Toggle field="enabled" isClosed={isClosed} {...sending} />
      <Toggle field="autoPublish" isClosed={isClosed || !sending.recurrence.enabled} {...sending} />
    </>
  );
}

function RecurrenceIntro({ days }: { days: number }) {
  return (
    <>
      <h2 className={shared.cardTitle}>{t('periods.recurrence.title')}</h2>
      <p className={shared.muted}>{t('periods.recurrence.text', { days })}</p>
    </>
  );
}

export function RecurrenceCard(props: Props): React.JSX.Element {
  const { action, ...sending } = useRecurrence(props);
  const { recurrence } = sending;
  const isLocked = props.period.status === 'archived';
  return (
    <Card>
      <RecurrenceIntro days={recurrence.createDaysBefore} />
      <Toggles isClosed={isLocked || action.isBusy} {...sending} />
      {recurrence.enabled && !isLocked && <DaysField {...sending} />}
      <ErrorLine code={action.errorCode} />
    </Card>
  );
}
