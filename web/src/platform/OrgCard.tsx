// One org on the organizations screen: its name, status and member count, disable (asked first)
// and enable, and a new first-admin invite while nobody has joined.
import { call, type Answer } from '../api/call.ts';
import { ErrorLine } from '../api/ErrorLine.tsx';
import { useAction } from '../api/useAction.ts';
import { Button } from '../components/Button.tsx';
import { Card, Chip } from '../components/Card.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { useOpen } from '../components/useOpen.ts';
import { t } from '../i18n/index.ts';
import styles from '../org/org.module.css';
import { FirstAdminInvite } from './FirstAdminInvite.tsx';
import type { OrgRow } from './PlatformScreen.tsx';

type StatusAnswer = Answer<object, 'NOT_FOUND'>;
type Changed = (text: string) => void;

/** `to(status)` is the handler that sets it; disabling is confirmed in a sheet first. */
function useOrgStatus(org: OrgRow, onChanged: Changed) {
  const confirming = useOpen();
  const action = useAction();
  const to = (status: OrgRow['status']) => (): void => {
    const done = t(status === 'active' ? 'platform.enabled' : 'platform.disabled', {
      org: org.name,
    });
    const send = () => call<StatusAnswer>('setOrgStatus', { orgId: org.orgId, status });
    action.run(send, () => {
      confirming.close();
      onChanged(done);
    });
  };
  return { confirming, action, to };
}

type Status = ReturnType<typeof useOrgStatus>;
type PartProps = { org: OrgRow; status: Status };

type OrgCardProps = { org: OrgRow; onChanged: Changed };

export function OrgCard({ org, onChanged }: OrgCardProps): React.JSX.Element {
  const status = useOrgStatus(org, onChanged);
  return (
    <Card>
      <OrgHeading org={org} />
      <span className={styles.muted}>{t('platform.members', { count: org.activeMembers })}</span>
      {!status.confirming.isOpen && <ErrorLine code={status.action.errorCode} />}
      <OrgActions org={org} status={status} />
      <DisableSheet org={org} status={status} />
    </Card>
  );
}

function OrgHeading({ org }: { org: OrgRow }): React.JSX.Element {
  const isActive = org.status === 'active';
  return (
    <div className={styles.between}>
      <strong>{org.name}</strong>
      <Chip tone={isActive ? 'ok' : 'neutralMuted'}>
        {t(isActive ? 'platform.statusActive' : 'platform.statusDisabled')}
      </Chip>
    </div>
  );
}

function OrgActions({ org, status }: PartProps): React.JSX.Element {
  const isActive = org.status === 'active';
  const onClick = isActive ? status.confirming.open : status.to('active');
  return (
    <div className={styles.actions}>
      <Button variant="compact" busy={status.action.isBusy} onClick={onClick}>
        {t(isActive ? 'platform.disable' : 'platform.enable')}
      </Button>
      {isActive && org.activeMembers === 0 && <FirstAdminInvite org={org} />}
    </div>
  );
}

const disableButton = ({ action, to }: Status) => ({
  label: t('platform.disable'),
  danger: true,
  busy: action.isBusy,
  onClick: to('disabled'),
});

function DisableSheet({ org, status }: PartProps): React.JSX.Element {
  const { confirming, action } = status;
  return (
    <Sheet
      opened={confirming.isOpen}
      onClose={confirming.close}
      title={t('platform.confirmDisable.title', { org: org.name })}
      text={t('platform.confirmDisable.text')}
      primary={disableButton(status)}
      secondary={{ label: t('action.back'), onClick: confirming.close }}
    >
      <ErrorLine code={action.errorCode} />
    </Sheet>
  );
}
