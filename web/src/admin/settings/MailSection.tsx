// Sending emails: which Gmail account the org's emails come from. Not connected, connected or
// failed, read from `mailSender/current` (admins only). The App Password is typed into the sheet, sent
// once to `connectOrgMail`, and never shown or read back.
import { parseMailSender, type MailSender } from '@shift-grid/rules';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { InlineError, Skeleton } from '../../components/States.tsx';
import { useOpen, type Opening } from '../../components/useOpen.ts';
import { useDocument } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from '../../org/org.module.css';
import { ConnectMailSheet, DisconnectMailSheet } from './MailSheets.tsx';

type MailSectionProps = { onSaved: () => void };

export function MailSection({ onSaved }: MailSectionProps): React.JSX.Element {
  const { orgId } = useOrg();
  const sender = useDocument(`orgs/${orgId}/mailSender/current`, parseMailSender);
  if (sender.status === 'loading') return <Skeleton label={t('state.loading')} />;
  if (sender.status === 'error') return <InlineError>{t('state.errorText')}</InlineError>;
  return <MailCard sender={sender.data} onSaved={onSaved} />;
}

type MailCardProps = { sender: MailSender | null; onSaved: () => void };

function MailCard({ sender, onSaved }: MailCardProps): React.JSX.Element {
  const connecting = useOpen();
  const disconnecting = useOpen();
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('settings.mail.title')}</h2>
      <p>{statusText(sender)}</p>
      <MailActions sender={sender} connecting={connecting} disconnecting={disconnecting} />
      <ConnectMailSheet opening={connecting} sender={sender} onSaved={onSaved} />
      <DisconnectMailSheet opening={disconnecting} sender={sender} onSaved={onSaved} />
    </Card>
  );
}

function statusText(sender: MailSender | null): string {
  if (sender === null) return t('settings.mail.none');
  const { address } = sender;
  return sender.status === 'ok'
    ? t('settings.mail.connected', { address })
    : t('settings.mail.failed', { address });
}

type ActionsProps = { sender: MailSender | null; connecting: Opening; disconnecting: Opening };

function MailActions({ sender, connecting, disconnecting }: ActionsProps): React.JSX.Element {
  const connectLabel = sender === null ? 'settings.mail.connect' : 'settings.mail.replace';
  return (
    <div className={styles.actions}>
      <Button variant={sender?.status === 'ok' ? 'secondary' : 'primary'} onClick={connecting.open}>
        {t(sender?.status === 'failed' ? 'settings.mail.reconnect' : connectLabel)}
      </Button>
      {sender && (
        <Button variant="quiet" danger onClick={disconnecting.open}>
          {t('settings.mail.disconnect')}
        </Button>
      )}
    </div>
  );
}
