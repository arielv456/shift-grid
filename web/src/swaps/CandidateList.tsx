// M05 "propose a swap", step 2: other members' places on shifts still ahead, each with the
// pre-check of the member's own side. A place that fails cannot be chosen; the row says why.
import { type ShiftDoc } from '@shift-grid/rules';
import { Chip } from '../components/Card.tsx';
import type { Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { shiftText } from '../member/shiftText.ts';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';
import type { RequestContext } from './RequestCards.tsx';
import styles from './swaps.module.css';
import { useOwnSide, type Refused } from './useOwnSide.ts';

export type Candidate = { shift: Item<ShiftDoc>; memberId: string; name: string };

/** The proposal being made: the chosen place, and the call that sends it. */
export type Proposal = {
  chosen: Candidate | null;
  setChosen: (candidate: Candidate | null) => void;
  error: string | null;
  send: () => void;
};

/** Other members' places on shifts still ahead, one per assignment. */
function candidatesOf(context: RequestContext, memberId: string): Candidate[] {
  const { data, now } = context;
  return data.shifts
    .filter(
      (shift) => shift.data.startsAt > now && !shift.data.assignedMemberIds.includes(memberId),
    )
    .sort((a, b) => a.data.startsAt - b.data.startsAt)
    .flatMap((shift) =>
      shift.data.assignments.map((item) => ({
        shift,
        memberId: item.memberId,
        name: item.displayName,
      })),
    );
}

const keyOf = (candidate: Candidate): string => `${candidate.shift.id}-${candidate.memberId}`;

const isSame = (chosen: Candidate | null, candidate: Candidate): boolean =>
  chosen?.shift.id === candidate.shift.id && chosen.memberId === candidate.memberId;

type ListProps = { given: Item<ShiftDoc>; context: RequestContext; proposal: Proposal };

export function CandidateList(props: ListProps): React.JSX.Element {
  const { membership } = useOrg();
  const candidates = candidatesOf(props.context, membership.memberId);
  return (
    <div className={styles.stack}>
      <p className={styles.stepLabel}>{t('swaps.step2')}</p>
      {candidates.length === 0 && <p className={styles.intro}>{t('swaps.noCandidates')}</p>}
      {candidates.map((candidate) => (
        <CandidateButton key={keyOf(candidate)} candidate={candidate} {...props} />
      ))}
    </div>
  );
}

type CandidateProps = ListProps & { candidate: Candidate };

function useCandidate({ candidate, given, context, proposal }: CandidateProps) {
  const refusal = useOwnSide(context)(given, candidate.shift, candidate.memberId);
  const choose = (): void => {
    proposal.setChosen(candidate);
  };
  return { refusal, isChosen: isSame(proposal.chosen, candidate), choose };
}

function CandidateButton(props: CandidateProps): React.JSX.Element {
  const { refusal, isChosen, choose } = useCandidate(props);
  return (
    <button
      type="button"
      aria-pressed={isChosen}
      disabled={refusal !== null}
      className={[styles.candidate, isChosen ? styles.candidateChosen : ''].join(' ')}
      onClick={choose}
    >
      <CandidateMain candidate={props.candidate} data={props.context.data} refusal={refusal} />
      <CandidateMark refusal={refusal} isChosen={isChosen} />
    </button>
  );
}

type MainProps = { candidate: Candidate; data: MemberPeriodData; refusal: Refused };

function CandidateMain({ candidate, data, refusal }: MainProps): React.JSX.Element {
  const text = shiftText(candidate.shift.data, data);
  return (
    <span className={styles.offerMain}>
      <span className={styles.offerTitle}>{`${text.day}, ${text.category}`}</span>
      <span>{[text.time, candidate.name, text.detail].filter(Boolean).join(', ')}</span>
      {refusal && <span className={styles.subtle}>{refusal.text}</span>}
    </span>
  );
}

function CandidateMark({ refusal, isChosen }: { refusal: Refused; isChosen: boolean }) {
  if (refusal) return <span className={styles.lock}>{refusal.chip}</span>;
  return (
    <Chip tone={isChosen ? 'solid' : 'ok'}>{t(isChosen ? 'swaps.chosen' : 'swaps.fitsShort')}</Chip>
  );
}
