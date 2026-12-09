// A period's status in words and as a chip: the periods list, a period's page, the dashboard and
// the reports picker.
import type { PeriodStatus } from '@shift-grid/rules';
import { Chip } from '../../components/Card.tsx';
import { t, type MessageKey } from '../../i18n/index.ts';

export const STATUS_KEYS: Record<PeriodStatus, MessageKey> = {
  draft: 'periods.status.draft',
  scheduled: 'periods.status.scheduled',
  active: 'periods.status.active',
  closed: 'periods.status.closed',
  archived: 'periods.status.archived',
};

const STATUS_TONES = {
  draft: 'neutral',
  scheduled: 'primarySoft',
  active: 'ok',
  closed: 'neutral',
  archived: 'neutralMuted',
} as const;

export function StatusChip({ status }: { status: PeriodStatus }): React.JSX.Element {
  return <Chip tone={STATUS_TONES[status]}>{t(STATUS_KEYS[status])}</Chip>;
}
