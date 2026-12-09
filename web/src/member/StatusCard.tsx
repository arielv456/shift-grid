// The status card at the top of "my shifts" (design: M02-Home), by stage: the open-stage card, the
// rounds card (a parallel round, or whose turn it is), the preferences card, or one sentence on what
// happens now.
import type { HomeStage } from '@shift-grid/rules';
import { OpeningCard } from '../calendar/OpeningCard.tsx';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import { PreferencesCard } from './PreferencesCard.tsx';
import { RoundsCard } from './RoundsCard.tsx';
import { OpenCard, TextCard } from './StatusParts.tsx';
import { dayAndTime } from './shiftText.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

type Props = {
  data: MemberPeriodData;
  stage: HomeStage;
  /** The home screen's toast, for the outcome of giving up a turn. */
  onToast: (text: string) => void;
};

export function StatusCard({ data, stage, onToast }: Props): React.JSX.Element {
  switch (stage.kind) {
    case 'open':
      return <OpenCard data={data} stage={stage} />;
    case 'rounds':
      return <RoundsCard data={data} stage={stage.stage} onToast={onToast} />;
    case 'preferences':
      return <PreferencesCard data={data} endsAt={stage.endsAt} />;
    case 'before':
      return <BeforeCard data={data} opensAt={stage.opensAt} />;
    default:
      return <QuietCard kind={stage.kind} />;
  }
}

function BeforeCard({ data, opensAt }: { data: MemberPeriodData; opensAt: number }) {
  const { org } = useOrg();
  const period = data.period.name;
  const title = t('home.before', { period, ...dayAndTime(opensAt, org.timezone) });
  return (
    <OpeningCard title={title} periodId={data.periodId} periodName={period} opensAt={opensAt} />
  );
}

type QuietKind = Extract<HomeStage['kind'], 'closed' | 'none' | 'assigning'>;

/** A stage with nothing to pick: the sentence on what happens now. */
function QuietCard({ kind }: { kind: QuietKind }) {
  return <TextCard title={t(`home.${kind}.title`)} text={t(`home.${kind}.text`)} />;
}
