// A published period's actions on its page (design: A01-Overview): "auto-fill" — auto-assign for the empty shifts only
// (`scope: empty`) — while the period can still take assignments; "share on WhatsApp" through the Web
// Share API, or a wa.me link where the browser has none; and the way to the printable board. A draft
// is the admins' alone, so it is neither shared nor printed until it is published.
import { Printer, Share2, Wand } from 'lucide-react';
import { Button, ButtonLink } from '../../components/Button.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { SIZE } from '../../theme/tokens.ts';
import { SCOPE_PARAM } from '../auto/autoDraft.ts';
import { boardDays, shareText } from './board-text.ts';
import styles from './print.module.css';
import type { AdminPeriodData } from './useAdminPeriod.ts';

const WHATSAPP_SHARE = 'https://wa.me/?text=';
export const AUTO_FILL = `${SCOPE_PARAM}=empty`;

const isCancelled = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'AbortError';

type Props = { data: AdminPeriodData; onToast: (text: string) => void };

/** Shares the board as text: the Web Share API, or a wa.me link where the browser has none. */
export function useShare(data: AdminPeriodData, onToast: (text: string) => void) {
  const { org } = useOrg();
  return (): void => {
    const header = t('overview.share.header', { org: org.name, period: data.period.name });
    const text = shareText(header, boardDays(data));
    if (typeof navigator.share !== 'function') {
      window.open(`${WHATSAPP_SHARE}${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
      return;
    }
    // Closing the share sheet is the user's choice, not a failure.
    navigator.share({ text }).catch((error: unknown) => {
      if (!isCancelled(error)) onToast(t('overview.share.failed'));
    });
  };
}

/** The way to a period's printable board. */
export function PrintLink({
  periodId,
  label,
}: {
  periodId: string;
  label: string;
}): React.JSX.Element {
  const { orgId } = useOrg();
  return (
    <ButtonLink to={`/o/${orgId}/admin/periods/${periodId}/print`}>
      <Printer size={SIZE.iconMedium} aria-hidden="true" />
      <span>{label}</span>
    </ButtonLink>
  );
}

/** Auto-assign for the empty places of a period. */
export function AutoFillLink({ periodId }: { periodId: string }): React.JSX.Element {
  const { orgId } = useOrg();
  return (
    <ButtonLink to={`/o/${orgId}/admin/periods/${periodId}/auto?${AUTO_FILL}`}>
      <Wand size={SIZE.iconMedium} aria-hidden="true" />
      <span>{t('autoDraft.autoFill')}</span>
    </ButtonLink>
  );
}

function ShareLinks({ data, onToast }: Props) {
  const share = useShare(data, onToast);
  return (
    <>
      <Button variant="compact" onClick={share}>
        <Share2 size={SIZE.iconMedium} aria-hidden="true" />
        <span>{t('overview.share.button')}</span>
      </Button>
      <PrintLink periodId={data.periodId} label={t('overview.print.button')} />
    </>
  );
}

export function ShareActions({ data, onToast }: Props): React.JSX.Element | null {
  const { status } = data.period;
  const canAutoFill = status !== 'closed' && status !== 'archived';
  const canShare = status !== 'draft';
  if (!canAutoFill && !canShare) return null;
  return (
    <div className={styles.actions}>
      {canAutoFill && <AutoFillLink periodId={data.periodId} />}
      {canShare && <ShareLinks data={data} onToast={onToast} />}
    </div>
  );
}
