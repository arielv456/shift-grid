// Swaps (design: M05-Swaps): requests to and from the member, the open-shifts board, and proposing a
// swap, live from Firestore. The tab and the shift to swap are in the address (`?tab=propose&shift=…`), so
// the shift sheet and the notifications open the right view (links to `/swaps`).
import { useSearchParams } from 'react-router';
import { BackLink } from '../components/BackLink.tsx';
import { Button } from '../components/Button.tsx';
import { PillTabs, TabPanel } from '../components/PillTabs.tsx';
import type { Loaded } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { NoPeriod } from '../member/NoPeriod.tsx';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';
import { OrgScreen } from '../org/OrgScreen.tsx';
import { useCanAct } from '../data/useCanAct.ts';
import { MemberPeriodGate, useMemberShell } from '../member/MemberPeriodLayout.tsx';
import { OpenTab } from './OpenTab.tsx';
import { ProposeTab } from './ProposeTab.tsx';
import type { RequestContext } from './RequestCards.tsx';
import { RequestsTab } from './RequestsTab.tsx';
import styles from './swaps.module.css';
import { useSwapActions } from './useSwapActions.ts';
import { useSwaps, type SwapLists } from './useSwaps.ts';

/** The two tabs; proposing is a view of its own, opened from a shift's sheet or the hint line. */
const TABS = ['requests', 'open'] as const;
const VIEWS = [...TABS, 'propose'] as const;
type Tab = (typeof VIEWS)[number];
type Go = (next: Tab, shiftId?: string | null) => void;
const isTab = (value: string | null): value is Tab => VIEWS.some((tab) => tab === value);

function useTab(): { tab: Tab; shiftId: string | null; go: Go } {
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab');
  const go: Go = (next, shiftId = null) => {
    setParams(shiftId ? { tab: next, shift: shiftId } : { tab: next }, { replace: true });
  };
  return { tab: isTab(asked) ? asked : 'requests', shiftId: params.get('shift'), go };
}

function useRequestContext(data: MemberPeriodData, now: number, lists: Loaded<SwapLists>) {
  const isOnline = useCanAct();
  const actions = useSwapActions([lists, data.shifts]);
  const { shell, showToast } = useMemberShell(t('nav.swaps'), data);
  const onToast = (text: string): void => {
    showToast(text);
  };
  const context: RequestContext = { data, now, actions, isOnline, onToast };
  return { context, shell };
}

function Swaps({ data, now }: { data: MemberPeriodData; now: number }): React.JSX.Element {
  const lists = useSwaps(data.periodId);
  const { context, shell } = useRequestContext(data, now, lists);
  const { tab, shiftId, go } = useTab();
  const body = { lists, context, shiftId, go };
  return (
    <OrgScreen {...shell} status={lists.status}>
      {tab === 'propose' ? <ProposeView {...body} /> : <TabsView tab={tab} {...body} />}
    </OrgScreen>
  );
}

type ViewProps = Omit<BodyProps, 'tab'>;

function ProposeRow({ go }: { go: Go }): React.JSX.Element {
  const propose = (): void => {
    go('propose');
  };
  return (
    <div className={styles.proposeRow}>
      <p className={styles.intro}>{t('swaps.proposeHint')}</p>
      <Button variant="compact" onClick={propose}>
        {t('swaps.proposeStart')}
      </Button>
    </div>
  );
}

function TabsView({ tab, go, ...body }: ViewProps & { tab: Exclude<Tab, 'propose'> }) {
  return (
    <>
      <SwapTabs tab={tab} go={go} />
      <ProposeRow go={go} />
      <TabPanel id="swaps" value={tab}>
        <TabBody tab={tab} go={go} {...body} />
      </TabPanel>
    </>
  );
}

function ProposeView(props: ViewProps): React.JSX.Element {
  const { orgId } = useOrg();
  return (
    <>
      <BackLink to={`/o/${orgId}/swaps?tab=requests`} label={t('swaps.backToSwaps')} />
      <section aria-label={t('swaps.proposeTitle')}>
        <TabBody tab="propose" {...props} />
      </section>
    </>
  );
}

function SwapTabs({ tab, go }: { tab: Tab; go: Go }): React.JSX.Element {
  return (
    <PillTabs
      id="swaps"
      label={t('swaps.tabsLabel')}
      value={tab}
      tabs={TABS.map((value) => ({ value, label: t(`swaps.tab.${value}`) }))}
      onChange={(next) => {
        go(next);
      }}
    />
  );
}

type BodyProps = {
  tab: Tab;
  lists: Loaded<SwapLists>;
  context: RequestContext;
  shiftId: string | null;
  go: Go;
};

function TabBody({ tab, lists, context, shiftId, go }: BodyProps): React.JSX.Element | null {
  const onShift = (id: string | null): void => {
    go('propose', id);
  };
  const onSent = (): void => {
    go('requests');
  };
  if (tab === 'propose') {
    return <ProposeTab context={context} shiftId={shiftId} onShift={onShift} onSent={onSent} />;
  }
  if (lists.status !== 'ready') return null;
  if (tab === 'open') return <OpenTab open={lists.data.open} context={context} />;
  return <RequestsTab lists={lists.data} context={context} />;
}

const swapsPage = (data: MemberPeriodData, now: number): React.JSX.Element => (
  <Swaps data={data} now={now} />
);

export function SwapsScreen(): React.JSX.Element {
  const noPeriod = <NoPeriod title={t('nav.swaps')} screen="swaps" />;
  return <MemberPeriodGate title={t('nav.swaps')} noPeriod={noPeriod} page={swapsPage} />;
}
