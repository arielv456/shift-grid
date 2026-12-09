// Members, for admins (design: A04-Members): the list with search, the join requests, and the
// invites. Editing one member is its own route (MemberScreen). Phones and emails are not on this screen
// at all; "who completed" joins the list when periods exist.
import { parseInvite, parseMember, type Invite, type MemberDoc } from '@shift-grid/rules';
import { useSearchParams } from 'react-router';
import { Toast } from '../../components/Card.tsx';
import { PillTabs, TabPanel } from '../../components/PillTabs.tsx';
import { useToast } from '../../components/useToast.ts';
import { readyParts, useCollection, type Item } from '../../data/useFirestore.ts';
import { LOCALE, t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { OrgScreen } from '../../org/OrgScreen.tsx';
import { InvitesTab } from './InvitesTab.tsx';
import { MemberList } from './MemberList.tsx';
import { PendingRequests } from './PendingRequests.tsx';

type Tab = 'members' | 'pending' | 'invites';
const TABS: readonly Tab[] = ['members', 'pending', 'invites'];
const isTab = (value: string | null): value is Tab => TABS.some((tab) => tab === value);

type OnToast = (text: string) => void;
type Members = Item<MemberDoc>[];

function byName(a: Item<MemberDoc>, b: Item<MemberDoc>): number {
  return a.data.displayName.localeCompare(b.data.displayName, LOCALE);
}

function useMembersData() {
  const { orgId } = useOrg();
  const members = useCollection(`orgs/${orgId}/members`, parseMember);
  const invites = useCollection<Invite>(`orgs/${orgId}/invites`, parseInvite);
  return { members, ready: readyParts({ members, invites }) };
}

type MembersData = Exclude<ReturnType<typeof useMembersData>['ready'], 'loading' | 'error'>;

function useTab() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: Tab = isTab(requested) ? requested : 'members';
  const setTab = (next: Tab): void => {
    setParams(next === 'members' ? {} : { tab: next }, { replace: true });
  };
  return { tab, setTab };
}

const groupsOf = (all: Members) => ({
  active: all.filter((item) => item.data.status === 'active').sort(byName),
  pending: all
    .filter((item) => item.data.status === 'pending')
    .sort((a, b) => a.data.joinedAt - b.data.joinedAt),
});

type Groups = ReturnType<typeof groupsOf>;

const tabsOf = ({ active, pending }: Groups): { value: Tab; label: string }[] => [
  { value: 'members', label: t('members.tab.members', { count: active.length }) },
  { value: 'pending', label: t('members.tab.pending', { count: pending.length }) },
  { value: 'invites', label: t('members.tab.invites') },
];

type Tabs = ReturnType<typeof useTab>;

function MembersTabs({ tab, setTab, groups }: Tabs & { groups: Groups }) {
  return (
    <PillTabs
      id="members"
      label={t('nav.members')}
      value={tab}
      tabs={tabsOf(groups)}
      onChange={setTab}
    />
  );
}

type BodyProps = { data: MembersData; list: unknown; onToast: OnToast };

function TabBody({ tab, groups, data, list, onToast }: BodyProps & { tab: Tab; groups: Groups }) {
  if (tab === 'members')
    return <MemberList members={groups.active} list={list} onToast={onToast} />;
  if (tab === 'pending') return <PendingRequests pending={groups.pending} onToast={onToast} />;
  return <InvitesTab invites={data.invites} members={data.members} onToast={onToast} />;
}

function MembersBody(props: BodyProps) {
  const tabs = useTab();
  const groups = groupsOf(props.data.members);
  return (
    <>
      <MembersTabs {...tabs} groups={groups} />
      <TabPanel id="members" value={tabs.tab}>
        <TabBody {...props} tab={tabs.tab} groups={groups} />
      </TabPanel>
    </>
  );
}

export function MembersScreen(): React.JSX.Element {
  const { members, ready } = useMembersData();
  const [toast, setToast] = useToast();
  return (
    <OrgScreen
      title={t('nav.members')}
      isAdminScreen
      status={typeof ready === 'string' ? ready : 'ready'}
      toast={toast && <Toast>{toast}</Toast>}
    >
      {typeof ready !== 'string' && <MembersBody data={ready} list={members} onToast={setToast} />}
    </OrgScreen>
  );
}
