// The member's notification choices (M06, the notifications card): a grid of groups × push / email
// checkboxes, saved on tap. Push for changes to one's own shift is always on, so that cell shows a
// lock; the admin group is for admins only. A group the member never chose gets every channel, as the server reads it.
import type { MemberPrivate, NotificationGroup } from '@shift-grid/rules';
import { Lock } from 'lucide-react';
import { useRequested } from '../../api/awaitUpdate.ts';
import { call } from '../../api/call.ts';
import { useAction } from '../../api/useAction.ts';
import { Card } from '../../components/Card.tsx';
import { t } from '../../i18n/index.ts';
import { SIZE } from '../../theme/tokens.ts';
import { useOrg } from '../OrgContext.ts';
import styles from '../org.module.css';
import type { UpdateMyProfileAnswer } from './DetailsCard.tsx';
import { DevicePush } from './DevicePush.tsx';
import profile from './profile.module.css';
import { ErrorLine } from '../../api/ErrorLine.tsx';

type Prefs = MemberPrivate['notificationPrefs'];
type Channel = 'push' | 'email';

const MEMBER_GROUPS: NotificationGroup[] = ['turns', 'myShifts', 'swaps'];

function channelOf(prefs: Prefs, group: NotificationGroup, channel: Channel): boolean {
  return prefs[group]?.[channel] ?? true;
}

type ChannelProps = { label: string; isOn: boolean; isBusy: boolean; onToggle: () => void };

function ChannelBox({ label, isOn, isBusy, onToggle }: ChannelProps): React.JSX.Element {
  return (
    <label className={profile.box}>
      <input
        type="checkbox"
        className={profile.check}
        checked={isOn}
        aria-label={label}
        aria-disabled={isBusy}
        onChange={onToggle}
      />
    </label>
  );
}

type Props = { prefs: Prefs; onSaved: () => void };

function nextPrefs(prefs: Prefs, group: NotificationGroup, channel: Channel): Prefs {
  const current = {
    push: channelOf(prefs, group, 'push'),
    email: channelOf(prefs, group, 'email'),
  };
  return { ...prefs, [group]: { ...current, [channel]: !current[channel] } };
}

/** The choices as shown: the one just tapped shows at once, before the save comes back. */
function useChoices(stored: Prefs, onSaved: () => void) {
  const { orgId } = useOrg();
  const save = useAction([stored]);
  const requested = useRequested<Prefs>(save.isBusy);
  const prefs = requested.show(stored);
  const toggle = (group: NotificationGroup, channel: Channel): void => {
    const next = nextPrefs(prefs, group, channel);
    requested.request(next);
    save.run(
      () => call<UpdateMyProfileAnswer>('updateMyProfile', { notificationPrefs: next }, { orgId }),
      onSaved,
    );
  };
  return { prefs, save, toggle };
}

type Choices = ReturnType<typeof useChoices>;

const groupsFor = (role: string): NotificationGroup[] =>
  role === 'admin' ? [...MEMBER_GROUPS, 'admin'] : MEMBER_GROUPS;

export function NotificationsCard({ prefs: stored, onSaved }: Props): React.JSX.Element {
  const groups = groupsFor(useOrg().membership.role);
  const choices = useChoices(stored, onSaved);
  return (
    <Card gap={4}>
      <h2 className={styles.cardTitle}>{t('profile.notifications')}</h2>
      <GroupTable groups={groups} choices={choices} />
      <ErrorLine code={choices.save.errorCode} />
      <DevicePush />
      <NotificationsNote />
    </Card>
  );
}

function NotificationsNote(): React.JSX.Element {
  const isAdmin = useOrg().membership.role === 'admin';
  return (
    <p className={[styles.muted, profile.note].join(' ')}>
      {isAdmin ? t('profile.notificationsNoteAdmin') : t('profile.notificationsNote')}
    </p>
  );
}

const CHANNELS: Channel[] = ['push', 'email'];

function GroupTable(props: { groups: NotificationGroup[]; choices: Choices }): React.JSX.Element {
  return (
    <table className={profile.grid}>
      <ChannelHeaders />
      <tbody>
        {props.groups.map((group) => (
          <GroupRow key={group} group={group} choices={props.choices} />
        ))}
      </tbody>
    </table>
  );
}

function ChannelHeaders(): React.JSX.Element {
  return (
    <thead>
      <tr>
        <td />
        {CHANNELS.map((channel) => (
          <th key={channel} scope="col">
            {t(`profile.${channel}`)}
          </th>
        ))}
      </tr>
    </thead>
  );
}

type GroupRowProps = { group: NotificationGroup; choices: Choices };

function GroupRow({ group, choices }: GroupRowProps): React.JSX.Element {
  return (
    <tr>
      <th scope="row" className={profile.groupText}>
        <span className={profile.groupTitle}>{t(`profile.group.${group}.title`)}</span>
        <span className={styles.muted}>{t(`profile.group.${group}.text`)}</span>
      </th>
      {CHANNELS.map((channel) => (
        <td key={channel}>
          <ChannelChoice group={group} channel={channel} choices={choices} />
        </td>
      ))}
    </tr>
  );
}

type ChoiceProps = { group: NotificationGroup; channel: Channel; choices: Choices };

/** "Swaps: email" — the cell's name for a screen reader, which the grid's headers give the eye. */
const channelLabel = (group: NotificationGroup, channel: Channel): string =>
  t('profile.channelLabel', {
    group: t(`profile.group.${group}.title`),
    channel: t(`profile.${channel}`),
  });

function ChannelChoice({ group, channel, choices }: ChoiceProps): React.JSX.Element {
  if (group === 'myShifts' && channel === 'push') return <PushAlways />;
  const toggle = (): void => {
    // Not `disabled` while saving: that would drop the keyboard focus from the box just pressed.
    if (!choices.save.isBusy) choices.toggle(group, channel);
  };
  return (
    <ChannelBox
      label={channelLabel(group, channel)}
      isOn={channelOf(choices.prefs, group, channel)}
      isBusy={choices.save.isBusy}
      onToggle={toggle}
    />
  );
}

/** Push for changes to one's own shift is always on. */
function PushAlways(): React.JSX.Element {
  return (
    <span className={profile.always}>
      <Lock size={SIZE.iconChip} aria-hidden="true" />
      {t('profile.pushAlways')}
    </span>
  );
}
