// A member's own limits for one period: the admin picks a period that is not archived
// and replaces the total or a quota for this member only. Both fields empty = the period's rule applies.
// The design has no picture of this card; it follows the member card's layout.
import { parseOverride, parsePeriod, type OverrideDoc, type Period } from '@shift-grid/rules';
import { limit as limitTo, orderBy } from 'firebase/firestore';
import { useState } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { errorText } from '../../api/errors.ts';
import { useAction } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { SelectField, TextField } from '../../components/Field.tsx';
import { InlineError } from '../../components/States.tsx';
import { useCollection, useDocument, type Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from '../../org/org.module.css';
import { LimitFields } from '../periods/ruleFields.tsx';

/** The newest periods only: an override for an old period changes nothing (reads stay bounded, AGENTS.md). */
const PERIODS_SHOWN = 12;
const NEWEST = [orderBy('startDate', 'desc'), limitTo(PERIODS_SHOWN)];
const REASON_MAX = 200;

type Limit = { min: number | null; max: number | null };
type Quotas = Record<string, Limit>;
type Next = { total: Limit | null; quotas: Quotas };
type Quota = Period['rules']['quotas'][number];
type OnSaved = (text: string) => void;

const NO_LIMIT: Limit = { min: null, max: null };
const isEmpty = (value: Limit): boolean => value.min === null && value.max === null;
const isReversed = (value: Limit): boolean =>
  value.min !== null && value.max !== null && value.min > value.max;

function ruleText(value: Limit): string {
  const none = t('members.override.none');
  return t('members.override.inPeriod', {
    min: value.min === null ? none : String(value.min),
    max: value.max === null ? none : String(value.max),
  });
}

type FormProps = { periodId: string; period: Period; memberId: string; onSaved: OnSaved };
type FieldsProps = FormProps & { saved: OverrideDoc | null };

function useLimits(saved: OverrideDoc | null) {
  const [total, setTotal] = useState<Limit>(saved?.total ?? NO_LIMIT);
  const [quotas, setQuotas] = useState<Quotas>(saved?.quotas ?? {});
  const [reason, setReason] = useState(saved?.reason ?? '');
  return { total, setTotal, quotas, setQuotas, reason, setReason };
}

const overrideInput = ({ periodId, memberId }: FieldsProps, next: Next, reason: string) => {
  const trimmed = reason.trim();
  return { periodId, memberId, ...next, reason: trimmed === '' ? null : trimmed };
};

function useOverride(props: FieldsProps) {
  const { orgId } = useOrg();
  const action = useAction([props.saved]);
  const limits = useLimits(props.saved);
  const send = (next: Next, text: string): void => {
    const input = overrideInput(props, next, limits.reason);
    action.run(
      () => call<Answer<object, string>>('setOverride', input, { orgId }),
      () => {
        props.onSaved(text);
      },
    );
  };
  return { ...limits, action, send };
}

type Override = ReturnType<typeof useOverride>;
type OverrideView = { override: Override };

const isValidOf = ({ total, quotas }: Override): boolean =>
  ![total, ...Object.values(quotas)].some(isReversed);

/** Only quotas the period still has, and only those with a value. */
const keptQuotas = (quotas: Quotas, period: Period): Quotas =>
  Object.fromEntries(
    Object.entries(quotas).filter(
      ([id, value]) => !isEmpty(value) && period.rules.quotas.some((quota) => quota.id === id),
    ),
  );

const save = (override: Override, period: Period) => (): void => {
  const { total, quotas } = override;
  override.send(
    { total: isEmpty(total) ? null : total, quotas: keptQuotas(quotas, period) },
    t('state.saved'),
  );
};

function TotalFields({ period, override }: OverrideView & { period: Period }) {
  const { total } = override;
  return (
    <>
      <h3 className={styles.subhead}>{t('periods.rules.total')}</h3>
      <p className={styles.muted}>{ruleText(period.rules.total)}</p>
      <LimitFields min={total.min} max={total.max} onChange={override.setTotal} />
    </>
  );
}

function QuotaFields({ quota, override }: OverrideView & { quota: Quota }) {
  const value = override.quotas[quota.id] ?? NO_LIMIT;
  const change = (next: Limit): void => {
    override.setQuotas((current) => ({ ...current, [quota.id]: next }));
  };
  return (
    <>
      <h3 className={styles.subhead}>{quota.label}</h3>
      <p className={styles.muted}>{ruleText(quota)}</p>
      <LimitFields min={value.min} max={value.max} onChange={change} />
    </>
  );
}

function QuotaList({ period, override }: OverrideView & { period: Period }) {
  return period.rules.quotas.map((quota) => (
    <QuotaFields key={quota.id} quota={quota} override={override} />
  ));
}

function ReasonField({ override }: OverrideView) {
  return (
    <TextField
      label={t('members.override.reason')}
      maxLength={REASON_MAX}
      value={override.reason}
      onChange={override.setReason}
    />
  );
}

function RemoveButton({ override }: OverrideView) {
  const remove = (): void => {
    override.send({ total: null, quotas: {} }, t('members.override.removed'));
  };
  return (
    <Button variant="quiet" disabled={override.action.isBusy} onClick={remove}>
      {t('members.override.remove')}
    </Button>
  );
}

type ActionsProps = OverrideView & { period: Period; hasSaved: boolean; isValid: boolean };

function OverrideActions({ override, period, hasSaved, isValid }: ActionsProps) {
  return (
    <div className={styles.actions}>
      <Button disabled={!isValid} busy={override.action.isBusy} onClick={save(override, period)}>
        {t('members.override.save')}
      </Button>
      {hasSaved && <RemoveButton override={override} />}
    </div>
  );
}

function OverrideFields(props: FieldsProps): React.JSX.Element {
  const override = useOverride(props);
  const isValid = isValidOf(override);
  const view = { override, period: props.period };
  return (
    <>
      <TotalFields {...view} />
      <QuotaList {...view} />
      <ReasonField override={override} />
      {!isValid && <InlineError>{t('members.override.reversed')}</InlineError>}
      <ErrorLine code={override.action.errorCode} />
      <OverrideActions {...view} hasSaved={props.saved !== null} isValid={isValid} />
    </>
  );
}

function OverrideForm(props: FormProps): React.JSX.Element | null {
  const { orgId } = useOrg();
  const saved = useDocument(
    `orgs/${orgId}/periods/${props.periodId}/overrides/${props.memberId}`,
    parseOverride,
  );
  if (saved.status === 'error') return <InlineError>{errorText('GENERIC')}</InlineError>;
  if (saved.status !== 'ready') return null;
  // A new saved version (after a save here or by another admin) starts the form again from it.
  return <OverrideFields key={saved.data?.at ?? 'none'} {...props} saved={saved.data} />;
}

function usePicking() {
  const { orgId } = useOrg();
  const [chosen, setChosen] = useState<string | null>(null);
  const periods = useCollection(`orgs/${orgId}/periods`, parsePeriod, NEWEST, 'override');
  const live =
    periods.status === 'ready'
      ? periods.data.filter((item) => item.data.status !== 'archived')
      : [];
  const current = live.find((item) => item.id === chosen) ?? live[0];
  return { status: periods.status, live, current, setChosen };
}

type Picking = ReturnType<typeof usePicking>;

function PeriodSelect({ picking, current }: { picking: Picking; current: Item<Period> }) {
  return (
    <SelectField
      label={t('members.override.period')}
      value={current.id}
      options={picking.live.map((item) => ({ value: item.id, label: item.data.name }))}
      onChange={picking.setChosen}
    />
  );
}

type CardProps = { memberId: string; onSaved: OnSaved };

function PeriodOverride({ picking, memberId, onSaved }: CardProps & { picking: Picking }) {
  const { current } = picking;
  if (current === undefined) return null;
  const form = { periodId: current.id, period: current.data, memberId, onSaved };
  return (
    <>
      <PeriodSelect picking={picking} current={current} />
      <OverrideForm key={current.id} {...form} />
    </>
  );
}

export function OverrideCard(props: CardProps): React.JSX.Element {
  const picking = usePicking();
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('members.override.title')}</h2>
      <p className={styles.muted}>{t('members.override.text')}</p>
      {picking.status === 'error' && <InlineError>{errorText('GENERIC')}</InlineError>}
      {picking.status === 'ready' && picking.current === undefined && (
        <p className={styles.muted}>{t('members.override.noPeriods')}</p>
      )}
      <PeriodOverride picking={picking} {...props} />
    </Card>
  );
}
