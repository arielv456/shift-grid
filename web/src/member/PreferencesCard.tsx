// The home card of a preferences stage (design: M02-Home "preferences"): mark preferences for the
// period, how many shifts are marked so far, the way to the marking screen, and until when.
import type { PreferencesDoc } from '@shift-grid/rules';
import { ButtonLink } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import type { Loaded } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import styles from './member.module.css';
import { markableShifts, markedCount, storedMark } from './preferences.ts';
import { dayAndTime } from './shiftText.ts';
import { TimeLine } from './TimeLine.tsx';
import type { MemberPeriodData } from './useMemberPeriod.ts';
import { usePreferencesDoc } from './usePreferences.ts';

/**
 * The counter needs the member's marks; until they arrive (or if they can't be read) the card still
 * offers the way in, and the marking screen shows the state of the read itself.
 */
function countedText(data: MemberPeriodData, loaded: Loaded<PreferencesDoc | null>): string {
  if (loaded.status !== 'ready') return t('home.preferences.unmarked');
  const items = markableShifts(data);
  const marked = markedCount(items, (shiftId) => storedMark(loaded.data, shiftId));
  return t('home.preferences.counted', { marked, total: items.length });
}

type CardProps = { data: MemberPeriodData; endsAt: number };

export function PreferencesCard({ data, endsAt }: CardProps): React.JSX.Element {
  const { orgId, org } = useOrg();
  const counted = countedText(data, usePreferencesDoc(data.periodId));
  const headline = t('home.preferences.headline', { period: data.period.name });
  return (
    <Card gap={14}>
      <h2 className={styles.headline}>{headline}</h2>
      <p className={styles.body}>{counted}</p>
      <ButtonLink to={`/o/${orgId}/preferences`} variant="primary" fullWidth>
        {t('preferences.title')}
      </ButtonLink>
      <TimeLine>{t('home.preferences.until', dayAndTime(endsAt, org.timezone))}</TimeLine>
    </Card>
  );
}
