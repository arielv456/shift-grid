// The join requests tab (design: A04-Members): each request with "approve" and "decline"; the row
// stays busy until the list shows the answer.
import { formatInstantDate, type MemberDoc } from '@shift-grid/rules';
import { Users } from 'lucide-react';
import { useState } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { EmptyState } from '../../components/States.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';

type DecideAnswer = Answer<object, 'NOT_PENDING'>;
type Decision = 'approve' | 'decline';
type OnToast = (text: string) => void;

const DECISIONS = {
  approve: {
    variant: 'compactPrimary',
    label: 'members.pending.approve',
    named: 'members.pending.approveName',
    toast: 'members.pending.approved',
  },
  decline: {
    variant: 'compact',
    label: 'members.pending.decline',
    named: 'members.pending.declineName',
    toast: 'members.pending.declined',
  },
} as const;

function useDecide(item: Item<MemberDoc>, onToast: OnToast) {
  const { orgId } = useOrg();
  const action = useAction([item]);
  const [pressed, setPressed] = useState<Decision | null>(null);
  const decide = (decision: Decision) => (): void => {
    setPressed(decision);
    action.run(
      () => call<DecideAnswer>('decideJoinRequest', { memberId: item.id, decision }, { orgId }),
      () => {
        onToast(t(DECISIONS[decision].toast, { name: item.data.displayName }));
      },
    );
  };
  return { action, pressed, decide };
}

type Decider = ReturnType<typeof useDecide>;
type ButtonProps = { decision: Decision; item: Item<MemberDoc>; decider: Decider };

function DecisionButton({ decision, item, decider }: ButtonProps) {
  const { variant, label, named } = DECISIONS[decision];
  const { action, pressed } = decider;
  return (
    <Button
      variant={variant}
      disabled={action.isBusy}
      busy={action.isBusy && pressed === decision}
      aria-label={t(named, { name: item.data.displayName })}
      onClick={decider.decide(decision)}
    >
      {t(label)}
    </Button>
  );
}

function RequestText({ item }: { item: Item<MemberDoc> }) {
  const { org } = useOrg();
  return (
    <div className={styles.requestText}>
      <strong>{item.data.displayName}</strong>
      <span className={styles.rowMeta}>
        {t('members.pending.asked', { date: formatInstantDate(item.data.joinedAt, org.timezone) })}
      </span>
    </div>
  );
}

type RequestProps = { item: Item<MemberDoc>; onToast: OnToast };

function PendingRequest({ item, onToast }: RequestProps) {
  const decider = useDecide(item, onToast);
  return (
    <Card>
      <div className={styles.request}>
        <RequestText item={item} />
        <div className={styles.actions}>
          <DecisionButton decision="approve" item={item} decider={decider} />
          <DecisionButton decision="decline" item={item} decider={decider} />
        </div>
      </div>
      <ErrorLine code={decider.action.errorCode} />
    </Card>
  );
}

type ListProps = { pending: Item<MemberDoc>[]; onToast: OnToast };

function NoRequests() {
  return (
    <EmptyState
      icon={<Users size={SIZE.iconState} aria-hidden="true" />}
      title={t('members.pending.empty.title')}
      text={t('members.pending.empty.text')}
    />
  );
}

export function PendingRequests({ pending, onToast }: ListProps): React.JSX.Element {
  if (pending.length === 0) return <NoRequests />;
  return (
    <>
      {pending.map((item) => (
        <PendingRequest key={item.id} item={item} onToast={onToast} />
      ))}
    </>
  );
}
