// Swaps, cancelling and reminders (design: A05-Settings, state "swaps, cancelling and
// reminders"). The self-cancel cutoff has no suggested value on purpose: until an admin sets it,
// a notice says so and no period can be published.
import { orgSettings, type OrgSettings } from '@shift-grid/rules';
import { useState } from 'react';
import { call } from '../../api/call.ts';
import { useAction } from '../../api/useAction.ts';
import { Card } from '../../components/Card.tsx';
import { FieldRow, SelectField, TextField } from '../../components/Field.tsx';
import { SaveButton } from '../../components/SaveButton.tsx';
import { useFields, type Bind } from '../../components/useFields.ts';
import { InlineError, Notice } from '../../components/States.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from '../../org/org.module.css';
import type { UpdateOrgAnswer } from './GeneralSection.tsx';
import { ErrorLine } from '../../api/ErrorLine.tsx';

const APPROVAL_OPTIONS = [
  { value: 'auto', label: t('settings.swaps.approvalAuto') },
  { value: 'admin', label: t('settings.swaps.approvalAdmin') },
] as const;
const GIVEAWAY_OPTIONS = [
  { value: 'block', label: t('settings.swaps.giveawayBlock') },
  { value: 'allow', label: t('settings.swaps.giveawayAllow') },
  { value: 'admin', label: t('settings.swaps.giveawayAdmin') },
] as const;

type Reminders = OrgSettings['memberReminders'];
const eveningOf = (list: Reminders): string =>
  list.flatMap((item) => (item.kind === 'eveningBefore' ? [item.at] : []))[0] ?? '';
const hoursOf = (list: Reminders): string =>
  list.flatMap((item) => (item.kind === 'hoursBefore' ? [String(item.hours)] : []))[0] ?? '';

/** An empty field means "none"; anything else must be a whole number. */
const numberOrNull = (text: string): number | null => (text.trim() === '' ? null : Number(text));

type Form = {
  swapApproval: OrgSettings['swapApproval'];
  swapCutoff: string;
  giveaway: OrgSettings['giveawayBelowMin'];
  selfCancel: string;
  evening: string;
  hoursBefore: string;
  adminAlerts: string;
  quietFrom: string;
  quietTo: string;
};

const formOf = (current: OrgSettings): Form => ({
  swapApproval: current.swapApproval,
  swapCutoff: String(current.swapCutoffHours),
  giveaway: current.giveawayBelowMin,
  selfCancel: current.selfCancelCutoffHours === null ? '' : String(current.selfCancelCutoffHours),
  evening: eveningOf(current.memberReminders),
  hoursBefore: hoursOf(current.memberReminders),
  adminAlerts: current.adminEmptyAlertsHours.join(', '),
  quietFrom: current.notifyQuiet?.from ?? '',
  quietTo: current.notifyQuiet?.to ?? '',
});

function remindersOf({ evening, hoursBefore }: Form) {
  const hours = numberOrNull(hoursBefore);
  return [
    ...(evening === '' ? [] : [{ kind: 'eveningBefore', at: evening }]),
    ...(hours === null ? [] : [{ kind: 'hoursBefore', hours }]),
  ];
}

const alertHoursOf = (text: string): number[] =>
  text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map(Number);

const candidateOf = (current: OrgSettings, form: Form) => ({
  ...current,
  swapApproval: form.swapApproval,
  swapCutoffHours: Number(form.swapCutoff),
  giveawayBelowMin: form.giveaway,
  selfCancelCutoffHours: numberOrNull(form.selfCancel),
  memberReminders: remindersOf(form),
  adminEmptyAlertsHours: alertHoursOf(form.adminAlerts),
  notifyQuiet:
    form.quietFrom === '' || form.quietTo === ''
      ? null
      : { from: form.quietFrom, to: form.quietTo },
});

type Field = Bind<Form>;

function useSwapsForm() {
  const { org } = useOrg();
  return useFields(() => formOf(org.settings));
}

function useSaveSwaps(form: Form, onSaved: () => void) {
  const { orgId, org } = useOrg();
  const [isInvalid, setIsInvalid] = useState(false);
  const action = useAction([org]);
  const save = (): void => {
    // The same schema the server uses, so a wrong value is explained here instead of after a round trip.
    const settings = orgSettings.safeParse(candidateOf(org.settings, form));
    setIsInvalid(!settings.success);
    if (!settings.success) return;
    action.run(
      () => call<UpdateOrgAnswer>('updateOrg', { settings: settings.data }, { orgId }),
      onSaved,
    );
  };
  return { action, isInvalid, save };
}

type NumberProps = {
  label: string;
  hint?: string;
  min: number;
  value: string;
  onChange: (value: string) => void;
};

function NumberField(props: NumberProps) {
  return <TextField type="number" inputMode="numeric" {...props} />;
}

function TimeField(props: { label: string; value: string; onChange: (value: string) => void }) {
  return <TextField type="time" {...props} />;
}

const APPROVAL = { label: t('settings.swaps.approval'), options: APPROVAL_OPTIONS };
const GIVEAWAY = { label: t('settings.swaps.giveaway'), options: GIVEAWAY_OPTIONS };

function SwapsCard({ field }: { field: Field }) {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('settings.swaps.swapsTitle')}</h2>
      <SelectField {...APPROVAL} {...field('swapApproval')} />
      <NumberField label={t('settings.swaps.swapCutoff')} min={0} {...field('swapCutoff')} />
      <SelectField {...GIVEAWAY} {...field('giveaway')} />
    </Card>
  );
}

function CancelCard({ field }: { field: Field }) {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('settings.swaps.cancelTitle')}</h2>
      <NumberField
        label={t('settings.swaps.selfCancel')}
        hint={t('settings.swaps.selfCancelHint')}
        min={0}
        {...field('selfCancel')}
      />
    </Card>
  );
}

function AlertsField({ field }: { field: Field }) {
  return (
    <TextField
      label={t('settings.swaps.adminAlerts')}
      hint={t('settings.swaps.adminAlertsHint')}
      inputMode="numeric"
      dir="ltr"
      {...field('adminAlerts')}
    />
  );
}

function QuietFields({ field }: { field: Field }) {
  return (
    <>
      <FieldRow>
        <TimeField label={t('settings.swaps.quietFrom')} {...field('quietFrom')} />
        <TimeField label={t('settings.swaps.quietTo')} {...field('quietTo')} />
      </FieldRow>
      <p className={styles.muted}>{t('settings.swaps.quietHint')}</p>
    </>
  );
}

function RemindersCard({ field }: { field: Field }) {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('settings.swaps.remindersTitle')}</h2>
      <TimeField label={t('settings.swaps.evening')} {...field('evening')} />
      <NumberField label={t('settings.swaps.hoursBefore')} min={1} {...field('hoursBefore')} />
      <AlertsField field={field} />
      <QuietFields field={field} />
    </Card>
  );
}

function IncompleteNotice() {
  const { org } = useOrg();
  if (org.settings.selfCancelCutoffHours !== null) return null;
  return <Notice title={t('settings.incomplete.title')} text={t('settings.incomplete.text')} />;
}

function SaveSwaps({ action, isInvalid, save }: ReturnType<typeof useSaveSwaps>) {
  return (
    <>
      {isInvalid && <InlineError>{t('settings.swaps.invalid')}</InlineError>}
      <ErrorLine code={action.errorCode} />
      <div className={styles.actions}>
        <SaveButton isBusy={action.isBusy} onClick={save} />
      </div>
    </>
  );
}

export function SwapsSection({ onSaved }: { onSaved: () => void }): React.JSX.Element {
  const { fields, field } = useSwapsForm();
  const saving = useSaveSwaps(fields, onSaved);
  return (
    <>
      <IncompleteNotice />
      <div className={styles.grid2}>
        <SwapsCard field={field} />
        <CancelCard field={field} />
        <RemindersCard field={field} />
      </div>
      <SaveSwaps {...saving} />
    </>
  );
}
