// The card at the top of the preferences screen (M04-Preferences): the counter, the save state, what
// the marks mean and until when, and the warning when too many shifts are marked "cannot".
import { TOTAL_RULE_ID } from '@shift-grid/rules';
import { Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { Card, Chip } from '../components/Card.tsx';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import { SIZE } from '../theme/tokens.ts';
import styles from './member.module.css';
import { isSaving, markedCount, type Shortfall } from './preferences.ts';
import prefStyles from './preferences.module.css';
import { dayAndTime } from './shiftText.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';
import type { Marking } from './useMarking.ts';

const chipIcon = {
  size: SIZE.iconSmall,
  'aria-hidden': true,
  className: prefStyles.chipIcon,
} as const;

const SAVE_STATES = {
  offline: { tone: 'warn', Icon: CircleAlert, text: 'preferences.cantSave' },
  saving: { tone: 'neutralMuted', Icon: LoaderCircle, text: 'preferences.saving' },
  saved: { tone: 'ok', Icon: Check, text: 'preferences.saved' },
} as const;

function saveState(isOnline: boolean, isBusy: boolean): keyof typeof SAVE_STATES {
  if (!isOnline) return 'offline';
  return isBusy ? 'saving' : 'saved';
}

/** "Saved automatically", "saving…", or that nothing can be saved right now. */
function SaveChip({ isOnline, isBusy }: { isOnline: boolean; isBusy: boolean }): React.JSX.Element {
  const { tone, Icon, text } = SAVE_STATES[saveState(isOnline, isBusy)];
  return (
    <Chip tone={tone}>
      <Icon {...chipIcon} />
      {t(text)}
    </Chip>
  );
}

function warningText(shortfall: Shortfall, data: MemberPeriodData): string {
  const label = data.period.rules.quotas.find((item) => item.id === shortfall.ruleId)?.label;
  return shortfall.ruleId === TOTAL_RULE_ID || label === undefined
    ? t('preferences.tooFew.total')
    : t('preferences.tooFew.quota', { label });
}

export type SummaryProps = {
  data: MemberPeriodData;
  marking: Marking;
  endsAt: number;
  isOnline: boolean;
};

export function Summary({ data, marking, endsAt, isOnline }: SummaryProps): React.JSX.Element {
  const { shortfall } = marking;
  return (
    <Card>
      <SummaryHead marking={marking} isOnline={isOnline} />
      <SummaryNotes endsAt={endsAt} warning={shortfall && warningText(shortfall, data)} />
    </Card>
  );
}

function SummaryHead({ marking, isOnline }: { marking: Marking; isOnline: boolean }) {
  const { items, saver } = marking;
  const marked = markedCount(items, saver.markOf);
  return (
    <div className={prefStyles.summaryRow}>
      <h2 className={prefStyles.summaryTitle}>
        {t('preferences.marked', { marked, total: items.length })}
      </h2>
      <SaveChip isOnline={isOnline} isBusy={isSaving(saver.pending)} />
    </div>
  );
}

function SummaryNotes({ endsAt, warning }: { endsAt: number; warning: string | null }) {
  const { org } = useOrg();
  return (
    // A live region from the start, so screen readers announce the warning when it appears.
    <div role="status" className={prefStyles.notes}>
      <p className={styles.secondary}>
        {t('preferences.explain', dayAndTime(endsAt, org.timezone))}
      </p>
      {warning !== null && <p className={prefStyles.warning}>{warning}</p>}
    </div>
  );
}
