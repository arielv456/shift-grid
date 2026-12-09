// The two lists of gap filling: the members who fit the shift, sorted by what they still need, and the
// ones who don't, each with the first rule that stops them and "assign anyway".
import type { Ranking, RankedCandidate, ShiftDoc } from '@shift-grid/rules';
import { Lock } from 'lucide-react';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { t } from '../../i18n/index.ts';
import { nameOf } from '../../member/shiftText.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { SIZE } from '../../theme/tokens.ts';
import styles from './overview.module.css';
import { needText } from './PendingCard.tsx';
import type { AdminPeriodData } from './useAdminPeriod.ts';
import { whyText } from './whyText.ts';

type ListProps = {
  data: AdminPeriodData;
  shift: ShiftDoc;
  nameFor: (memberId: string) => string;
  onAsk: (candidate: RankedCandidate) => void;
};
type CandidateProps = ListProps & { candidate: RankedCandidate };
type ListOf = ListProps & { candidates: RankedCandidate[] };

const ASSIGN = {
  plain: { variant: 'compactPrimary', named: 'gap.assignNamed', label: 'gap.assign' },
  anyway: { variant: 'compact', named: 'gap.assignAnywayNamed', label: 'gap.assignAnyway' },
} as const;

type AssignProps = { kind: keyof typeof ASSIGN; name: string; onClick: () => void };

function AssignButton({ kind, name, onClick }: AssignProps) {
  const { variant, named, label } = ASSIGN[kind];
  return (
    <Button variant={variant} aria-label={t(named, { name })} onClick={onClick}>
      {t(label)}
    </Button>
  );
}

/** What the member still needs, or that they are complete already. */
function needLine({ data, candidate }: CandidateProps, name: string): string {
  if (candidate.missing.length === 0) return t('gap.completeAlready');
  const count = data.states.get(candidate.memberId)?.items.length ?? 0;
  return needText({ memberId: candidate.memberId, name, count, missing: candidate.missing }, data);
}

/** The qualifications the shift's post requires, which the member has. */
function Qualifications({ data, shift }: ListProps) {
  const post = data.posts.find((item) => item.id === shift.postId);
  return (
    <>
      {(post?.data.requiredQualificationIds ?? []).map((id) => (
        <span key={id} className={styles.okText}>
          {t('gap.hasQualification', { qualification: nameOf(data.qualifications, id) })}
        </span>
      ))}
    </>
  );
}

function CandidateText({ name, ...props }: CandidateProps & { name: string }) {
  return (
    <div className={styles.candidateText}>
      <strong>{name}</strong>
      <span className={styles.hint}>{needLine(props, name)}</span>
      <Qualifications {...props} />
    </div>
  );
}

function EligibleCard(props: CandidateProps): React.JSX.Element {
  const { candidate, nameFor, onAsk } = props;
  const name = nameFor(candidate.memberId);
  const assign = (): void => {
    onAsk(candidate);
  };
  return (
    <Card row gap={12} as="article">
      <CandidateText {...props} name={name} />
      <AssignButton kind="plain" name={name} onClick={assign} />
    </Card>
  );
}

/** The first rule that stops the member, as a short phrase. */
function useFirstWhy({ data, shift, candidate }: CandidateProps): string | null {
  const { org } = useOrg();
  const first = candidate.warnings[0];
  const about = { memberId: candidate.memberId, postId: shift.postId };
  return first ? whyText(first, about, data, org.timezone) : null;
}

function BlockedText({ name, why }: { name: string; why: string | null }) {
  return (
    <span className={styles.blockedText}>
      <strong>{name}</strong>
      <span className={styles.blockedWhy}>{why}</span>
    </span>
  );
}

function NotEligibleRow(props: CandidateProps) {
  const { candidate } = props;
  const name = props.nameFor(candidate.memberId);
  const why = useFirstWhy(props);
  const ask = (): void => {
    props.onAsk(candidate);
  };
  return (
    <li className={styles.blockedRow}>
      <Lock size={SIZE.iconSmall} aria-hidden="true" />
      <BlockedText name={name} why={why} />
      <AssignButton kind="anyway" name={name} onClick={ask} />
    </li>
  );
}

function EligibleList({ candidates, ...list }: ListOf) {
  return (
    <>
      <h2 className={styles.cardTitle}>{t('gap.eligible', { count: candidates.length })}</h2>
      <p className={styles.hint}>{t('gap.eligibleHint')}</p>
      {candidates.length === 0 && <p className={styles.dashed}>{t('gap.noneEligible')}</p>}
      {candidates.map((candidate) => (
        <EligibleCard key={candidate.memberId} candidate={candidate} {...list} />
      ))}
    </>
  );
}

function NotEligibleList({ candidates, ...list }: ListOf) {
  return (
    <>
      <h2 className={styles.cardTitle}>{t('gap.notEligible', { count: candidates.length })}</h2>
      <ul className={styles.rows}>
        {candidates.map((candidate) => (
          <NotEligibleRow key={candidate.memberId} candidate={candidate} {...list} />
        ))}
      </ul>
    </>
  );
}

export function GapCandidates(props: ListProps & { ranking: Ranking }): React.JSX.Element {
  const { ranking, ...list } = props;
  return (
    <>
      <EligibleList candidates={ranking.eligible} {...list} />
      {ranking.notEligible.length > 0 && (
        <NotEligibleList candidates={ranking.notEligible} {...list} />
      )}
    </>
  );
}
