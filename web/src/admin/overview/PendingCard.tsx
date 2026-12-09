// "not completed yet" (admins only) and "send a reminder": the sheet lists the members who
// haven't completed, all selected; the server works out again who still owes shifts and reminds only them.
import { TOTAL_RULE_ID } from '@shift-grid/rules';
import { useState } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { useAction } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { CheckField } from '../../components/Field.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useOpen } from '../../components/useOpen.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { remindable, type Pending } from './overview.ts';
import styles from './overview.module.css';
import type { AdminPeriodData } from './useAdminPeriod.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';

type ReminderAnswer = Answer<
  { sent: number; skipped: number },
  'NOT_FOUND' | 'NOT_PUBLISHED' | 'PERIOD_ENDED'
>;

/** What a member still needs, in one line: nothing picked yet, a quota, or a number of shifts. */
export function needText(pending: Omit<Pending, 'hasAccount'>, data: AdminPeriodData): string {
  const total = pending.missing.find((item) => item.ruleId === TOTAL_RULE_ID);
  if (pending.count === 0 && total) return t('overview.need.nothing', { count: total.deficit });
  const quota = pending.missing.find((item) => item.ruleId !== TOTAL_RULE_ID);
  const label = data.period.rules.quotas.find((item) => item.id === quota?.ruleId)?.label;
  if (quota && label !== undefined) {
    return t('overview.need.quota', { count: quota.deficit, label });
  }
  return t('overview.need.total', { count: total?.deficit ?? 0 });
}

/** The row's line: what is missing, and for a no-login member that only the admins can fill it. */
const rowText = (pending: Pending, data: AdminPeriodData): string =>
  pending.hasAccount
    ? needText(pending, data)
    : t('overview.needNoLogin', { need: needText(pending, data) });

type Pendings = { data: AdminPeriodData; pending: Pending[] };
type ReminderProps = Pendings & { onClose: () => void; onSent: (text: string) => void };

const sentText = (sent: number): string =>
  sent === 0 ? t('overview.remind.noneSent') : t('overview.remind.sent', { count: sent });

function useReminder({ data, pending, onSent }: ReminderProps) {
  const { orgId } = useOrg();
  const action = useAction();
  const [chosen, setChosen] = useState(() => new Set(pending.map((item) => item.memberId)));
  const input = { periodId: data.periodId, memberIds: [...chosen] };
  const send = (): void => {
    action.run(
      () => call<ReminderAnswer>('sendReminder', input, { orgId }),
      (answer) => {
        onSent(sentText(answer.sent));
      },
    );
  };
  return { action, chosen, setChosen, send };
}

type Reminder = ReturnType<typeof useReminder>;

const reminderSheet = (onClose: () => void, { chosen, send, action }: Reminder) => ({
  title: t('overview.remind.title'),
  text: t('overview.remind.text'),
  primary: {
    label: t('overview.remind.send', { count: chosen.size }),
    onClick: send,
    disabled: chosen.size === 0,
    busy: action.isBusy,
  },
  secondary: { label: t('overview.remind.back'), onClick: onClose },
});

function toggled(chosen: Set<string>, memberId: string, isChecked: boolean): Set<string> {
  const next = new Set(chosen);
  if (isChecked) next.add(memberId);
  else next.delete(memberId);
  return next;
}

type ChooseProps = { item: Pending; chosen: Set<string>; onChange: (chosen: Set<string>) => void };

function ChooseMember({ item, chosen, onChange }: ChooseProps) {
  const change = (isChecked: boolean): void => {
    onChange(toggled(chosen, item.memberId, isChecked));
  };
  return (
    <CheckField
      label={item.name}
      describe={t('overview.remind.select', { name: item.name })}
      checked={chosen.has(item.memberId)}
      onChange={change}
    />
  );
}

export function ReminderSheet(props: ReminderProps): React.JSX.Element {
  const reminder = useReminder(props);
  return (
    <Sheet opened onClose={props.onClose} {...reminderSheet(props.onClose, reminder)}>
      <ul className={styles.checkList}>
        {props.pending.map((item) => (
          <li key={item.memberId}>
            <ChooseMember item={item} chosen={reminder.chosen} onChange={reminder.setChosen} />
          </li>
        ))}
      </ul>
      <ErrorLine code={reminder.action.errorCode} />
    </Sheet>
  );
}

function PendingList({ data, pending }: Pendings) {
  if (pending.length === 0) return <p className={styles.hint}>{t('overview.allCompleted')}</p>;
  return (
    <ul className={styles.rows}>
      {pending.map((item) => (
        <li key={item.memberId} className={styles.row}>
          <strong>{item.name}</strong>
          <span className={styles.rowEnd}>{rowText(item, data)}</span>
        </li>
      ))}
    </ul>
  );
}

type CardProps = Pendings & { onToast: (text: string) => void };

/** Members can't see a draft, and after the last stage there is nothing to pick. */
const canRemind = ({ data, pending }: Pendings): boolean =>
  ['scheduled', 'active'].includes(data.period.status) && remindable(pending).length > 0;

function RemindButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="outline" fullWidth onClick={onClick}>
      {t('overview.remindAll')}
    </Button>
  );
}

function Remind({ data, pending, onToast }: CardProps) {
  const reminding = useOpen();
  const sent = (text: string): void => {
    reminding.close();
    onToast(text);
  };
  return (
    <>
      <RemindButton onClick={reminding.open} />
      {reminding.isOpen && (
        <ReminderSheet data={data} pending={pending} onClose={reminding.close} onSent={sent} />
      )}
    </>
  );
}

export function PendingCard(props: CardProps): React.JSX.Element {
  const { data, pending } = props;
  return (
    <Card gap={12}>
      <h2 className={styles.cardTitle}>{t('overview.notCompleted', { count: pending.length })}</h2>
      <p className={styles.hint}>{t('overview.notCompletedHint')}</p>
      <PendingList data={data} pending={pending} />
      {data.period.status === 'draft' && pending.length > 0 && (
        <p className={styles.hint}>{t('overview.remind.notPublished')}</p>
      )}
      {canRemind(props) && <Remind {...props} pending={remindable(pending)} />}
    </Card>
  );
}
