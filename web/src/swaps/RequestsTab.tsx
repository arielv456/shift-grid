// M05 "requests": for admins, the swaps waiting for their approval; exchanges offered to the
// member; the member's own live offers and takes; and the period's history. Desktop: two columns.
import { formatDayDate, LIVE_SWAP_STATUSES, type SwapDoc } from '@shift-grid/rules';
import { ArrowRightLeft } from 'lucide-react';
import { EmptyState } from '../components/States.tsx';
import type { Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';
import { SIZE } from '../theme/tokens.ts';
import { ApprovalCard } from './ApprovalCard.tsx';
import { IncomingCard } from './IncomingCard.tsx';
import { OwnCard, type RequestContext } from './RequestCards.tsx';
import { partyName, shiftById } from './swapCheck.ts';
import styles from './swaps.module.css';
import type { SwapLists } from './useSwaps.ts';

const isLive = (swap: SwapDoc): boolean => LIVE_SWAP_STATUSES.includes(swap.status);

type ListProps = { items: Item<SwapDoc>[]; context: RequestContext };

/** The member's swaps by where they stand: offered to them, their own live ones, and the rest. */
function useGroups(lists: SwapLists) {
  const { membership } = useOrg();
  const me = membership.memberId;
  const incoming = lists.mine.filter(
    ({ data: swap }) =>
      swap.type === 'exchange' && swap.status === 'open' && swap.to?.memberId === me,
  );
  const own = lists.mine.filter(
    (item) => isLive(item.data) && !incoming.some((entry) => entry.id === item.id),
  );
  const history = lists.mine.filter((item) => !isLive(item.data));
  return { pending: lists.pending, incoming, own, history };
}

type RequestsProps = { lists: SwapLists; context: RequestContext };

export function RequestsTab({ lists, context }: RequestsProps): React.JSX.Element {
  const groups = useGroups(lists);
  if (Object.values(groups).every((group) => group.length === 0)) return <NoRequests />;
  return (
    <div className={styles.stack}>
      <Pending items={groups.pending} context={context} />
      <div className={styles.columns}>
        <IncomingList items={groups.incoming} context={context} />
        <OwnColumn own={groups.own} history={groups.history} context={context} />
      </div>
    </div>
  );
}

type ColumnProps = { own: Item<SwapDoc>[]; history: Item<SwapDoc>[]; context: RequestContext };

function OwnColumn({ own, history, context }: ColumnProps): React.JSX.Element {
  return (
    <div className={styles.stack}>
      <OwnList items={own} context={context} />
      <History items={history} context={context} />
    </div>
  );
}

function NoRequests(): React.JSX.Element {
  return (
    <EmptyState
      icon={<ArrowRightLeft size={SIZE.iconState} aria-hidden="true" />}
      title={t('swaps.emptyTitle')}
      text={t('swaps.emptyText')}
    />
  );
}

function Pending({ items, context }: ListProps): React.JSX.Element | null {
  if (items.length === 0) return null;
  return (
    <section className={styles.stack} aria-labelledby="swaps-pending">
      <h2 id="swaps-pending" className={styles.sectionTitle}>
        {t('swaps.pendingTitle', { count: items.length })}
      </h2>
      {items.map((item) => (
        <ApprovalCard key={item.id} item={item} context={context} />
      ))}
    </section>
  );
}

type SectionProps = { id: string; title: string; empty: string; children: React.ReactNode[] };

/** A titled list of cards, or a line saying there are none. */
function CardSection({ id, title, empty, children }: SectionProps): React.JSX.Element {
  return (
    <section className={styles.stack} aria-labelledby={id}>
      <h2 id={id} className={styles.sectionTitle}>
        {title}
      </h2>
      {children.length === 0 ? <p className={styles.intro}>{empty}</p> : children}
    </section>
  );
}

function IncomingList({ items, context }: ListProps): React.JSX.Element {
  const title = t('swaps.incoming', { count: items.length });
  return (
    <CardSection id="swaps-incoming" title={title} empty={t('swaps.noIncoming')}>
      {items.map((item) => (
        <IncomingCard key={item.id} item={item} context={context} />
      ))}
    </CardSection>
  );
}

function OwnList({ items, context }: ListProps): React.JSX.Element {
  return (
    <CardSection
      id="swaps-own"
      title={t('swaps.own', { count: items.length })}
      empty={t('swaps.noOwn')}
    >
      {items.map((item) => (
        <OwnCard key={item.id} item={item} context={context} />
      ))}
    </CardSection>
  );
}

function History({ items, context }: ListProps): React.JSX.Element | null {
  if (items.length === 0) return null;
  return (
    <section className={styles.stack} aria-labelledby="swaps-history">
      <h2 id="swaps-history" className={styles.sectionTitle}>
        {t('swaps.history')}
      </h2>
      <ul className={styles.history}>
        {items.map((item) => (
          <HistoryRow key={item.id} swap={item.data} data={context.data} />
        ))}
      </ul>
    </section>
  );
}

function historyLabel(swap: SwapDoc, data: MemberPeriodData, memberId: string): string {
  const shift = shiftById(data, swap.from.shiftId);
  const day = shift ? formatDayDate(shift.data.date) : '';
  const otherId =
    swap.from.memberId === memberId ? (swap.to?.memberId ?? null) : swap.from.memberId;
  const other = partyName(data, swap, otherId);
  if (swap.type === 'exchange' && other) return t('swaps.historyExchange', { name: other, day });
  return t('swaps.historyGiveaway', { day });
}

function HistoryRow({ swap, data }: { swap: SwapDoc; data: MemberPeriodData }): React.JSX.Element {
  const { membership } = useOrg();
  return (
    <li className={styles.historyRow}>
      <span>{historyLabel(swap, data, membership.memberId)}</span>
      <span className={swap.status === 'done' ? styles.historyDone : styles.historyStatus}>
        {t(`swaps.status.${swap.status}`)}
      </span>
    </li>
  );
}
