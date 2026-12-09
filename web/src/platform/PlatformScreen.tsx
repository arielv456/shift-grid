// Organizations, for the super-admin only (design: P01-Orgs): the list, a new org, disable and
// enable, and a new invite for the first admin of an org that still has nobody in it. The server answers with a name, a status and a count per org — nothing from inside an org.
import { useQueryClient } from '@tanstack/react-query';
import type { User } from 'firebase/auth';
import { Building2, Plus } from 'lucide-react';
import { useState } from 'react';
import { ErrorPanel } from '../api/ErrorLine.tsx';
import { Button } from '../components/Button.tsx';
import { Toast } from '../components/Card.tsx';
import { CopyLink } from '../components/CopyLink.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { EmptyState, Skeleton } from '../components/States.tsx';
import { useOpen } from '../components/useOpen.ts';
import { useToast } from '../components/useToast.ts';
import { t } from '../i18n/index.ts';
import styles from '../org/org.module.css';
import { SIZE } from '../theme/tokens.ts';
import { NewOrgSheet } from './NewOrgSheet.tsx';
import { OrgCard } from './OrgCard.tsx';
import { ORGS_KEY, useOrgList } from './platformNav.tsx';
import { PlatformShell } from './PlatformShell.tsx';
import type { LiveOrg } from './usageView.ts';

export type OrgRow = LiveOrg;
type Created = { link: string | null } | null;

function useRefreshOrgs(): () => void {
  const client = useQueryClient();
  return () => void client.invalidateQueries({ queryKey: ORGS_KEY });
}

/** A new org closes its sheet and opens the one with its first admin's link. */
function useCreating() {
  const refresh = useRefreshOrgs();
  const creating = useOpen();
  const [created, setCreated] = useState<Created>(null);
  const onCreated = (link: string | null): void => {
    creating.close();
    setCreated({ link });
    refresh();
  };
  const forget = (): void => {
    setCreated(null);
  };
  return { creating, created, onCreated, forget };
}

/** A changed status is told in a toast, and the list read again. */
function useChangeToast() {
  const refresh = useRefreshOrgs();
  const [toast, setToast] = useToast();
  const changed = (text: string): void => {
    setToast(text);
    refresh();
  };
  return { toast, changed };
}

export function PlatformScreen({ user }: { user: User }): React.JSX.Element {
  const { toast, changed } = useChangeToast();
  const { creating, created, onCreated, forget } = useCreating();
  return (
    <PlatformShell user={user} title={t('platform.title')} toast={toast && <Toast>{toast}</Toast>}>
      <Intro onNew={creating.open} />
      <OrgList onChanged={changed} />
      <NewOrgSheet opened={creating.isOpen} onClose={creating.close} onCreated={onCreated} />
      <CreatedSheet created={created} onClose={forget} />
    </PlatformShell>
  );
}

function Intro({ onNew }: { onNew: () => void }): React.JSX.Element {
  return (
    <div className={styles.between}>
      <p className={styles.muted}>{t('platform.intro')}</p>
      <Button onClick={onNew}>
        <Plus size={SIZE.iconMedium} aria-hidden="true" />
        <span>{t('platform.new.title')}</span>
      </Button>
    </div>
  );
}

function OrgList({ onChanged }: { onChanged: (text: string) => void }): React.JSX.Element | null {
  const orgs = useOrgList();
  if (orgs.isPending) return <Skeleton label={t('state.loading')} />;
  if (!orgs.data) return null;
  if (!orgs.data.ok)
    return <ErrorPanel code={orgs.data.code} onRetry={() => void orgs.refetch()} />;
  if (orgs.data.orgs.length === 0) return <NoOrgs />;
  return (
    <div className={styles.grid3}>
      {orgs.data.orgs.map((org) => (
        <OrgCard key={org.orgId} org={org} onChanged={onChanged} />
      ))}
    </div>
  );
}

function NoOrgs(): React.JSX.Element {
  return (
    <EmptyState
      icon={<Building2 size={SIZE.iconState} aria-hidden="true" />}
      title={t('platform.empty.title')}
      text={t('platform.empty.text')}
    />
  );
}

function CreatedSheet({ created, onClose }: { created: Created; onClose: () => void }) {
  return (
    <Sheet
      opened={created !== null}
      onClose={onClose}
      title={t('platform.created.title')}
      text={t(created?.link ? 'platform.created.text' : 'platform.created.noLink')}
      primary={{ label: t('action.done'), onClick: onClose }}
    >
      {created?.link && <CopyLink url={created.link} />}
    </Sheet>
  );
}
