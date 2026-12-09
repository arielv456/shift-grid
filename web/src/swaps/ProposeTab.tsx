// M05 "propose a swap": 1. the member's shift (from the shift sheet, or chosen here), 2. another
// member's shift, each with the pre-check of the member's own side, 3. send. The other member is
// notified and decides; the server checks both sides again on their accept.
import { type ShiftDoc } from '@shift-grid/rules';
import { useState } from 'react';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { InlineError } from '../components/States.tsx';
import type { Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { shiftText, shortLine, type ShiftText } from '../member/shiftText.ts';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';
import { CandidateList, type Candidate, type Proposal } from './CandidateList.tsx';
import type { RequestContext } from './RequestCards.tsx';
import { shiftById } from './swapCheck.ts';
import styles from './swaps.module.css';
import { useSwapCall } from './useSwapActions.ts';

type OnShift = (shiftId: string | null) => void;

type ProposeProps = {
  context: RequestContext;
  shiftId: string | null;
  onShift: OnShift;
  onSent: () => void;
};

export function ProposeTab(props: ProposeProps): React.JSX.Element {
  const { context, shiftId, onShift } = props;
  const { membership } = useOrg();
  const given = shiftId ? shiftById(context.data, shiftId) : undefined;
  if (!given?.data.assignedMemberIds.includes(membership.memberId)) {
    return <PickOwnShift context={context} onShift={onShift} />;
  }
  return <ProposeFor {...props} given={given} />;
}

type PickProps = { context: RequestContext; onShift: OnShift };

function PickOwnShift({ context, onShift }: PickProps): React.JSX.Element {
  const { membership } = useOrg();
  const mine = ownShiftsAhead(context, membership.memberId);
  return (
    <div className={styles.stack}>
      <p className={styles.stepLabel}>{t('swaps.step1')}</p>
      {mine.length === 0 && <p className={styles.intro}>{t('swaps.noShiftsToSwap')}</p>}
      {mine.map((shift) => (
        <OwnShiftButton key={shift.id} shift={shift} data={context.data} onShift={onShift} />
      ))}
    </div>
  );
}

function ownShiftsAhead({ data, now }: RequestContext, memberId: string): Item<ShiftDoc>[] {
  return data.shifts
    .filter((shift) => shift.data.startsAt > now && shift.data.assignedMemberIds.includes(memberId))
    .sort((a, b) => a.data.startsAt - b.data.startsAt);
}

type OwnShiftProps = { shift: Item<ShiftDoc>; data: MemberPeriodData; onShift: OnShift };

function OwnShiftButton({ shift, data, onShift }: OwnShiftProps): React.JSX.Element {
  const pick = (): void => {
    onShift(shift.id);
  };
  const { detail } = shiftText(shift.data, data);
  return (
    <button type="button" className={styles.candidate} onClick={pick}>
      <span className={styles.offerMain}>
        <span className={styles.offerTitle}>{shortLine(shift.data, data)}</span>
        {detail !== '' && <span>{detail}</span>}
      </span>
    </button>
  );
}

type ForProps = ProposeProps & { given: Item<ShiftDoc> };

function ProposeFor({ context, given, onShift, onSent }: ForProps): React.JSX.Element {
  const proposal = useProposal(context, given, onSent);
  const change = (): void => {
    proposal.setChosen(null);
    onShift(null);
  };
  return (
    <div className={styles.columns}>
      <GivenCard given={given} context={context} proposal={proposal} onChange={change} />
      <CandidateList given={given} context={context} proposal={proposal} />
    </div>
  );
}

const proposalOf = (data: MemberPeriodData, given: Item<ShiftDoc>, chosen: Candidate) => ({
  periodId: data.periodId,
  shiftId: given.id,
  otherShiftId: chosen.shift.id,
  otherMemberId: chosen.memberId,
});

function useProposal(context: RequestContext, given: Item<ShiftDoc>, onSent: () => void): Proposal {
  const [chosen, setChosen] = useState<Candidate | null>(null);
  const call = useSwapCall(context.data);
  const send = (): void => {
    if (!chosen) return;
    call.send(context.actions.propose(proposalOf(context.data, given, chosen)), () => {
      context.onToast(t('swaps.toast.sent', { name: chosen.name }));
      onSent();
    });
  };
  return { chosen, setChosen, error: call.error, send };
}

type GivenProps = {
  given: Item<ShiftDoc>;
  context: RequestContext;
  proposal: Proposal;
  onChange: () => void;
};

function GivenCard({ given, context, proposal, onChange }: GivenProps): React.JSX.Element {
  const text = shiftText(given.data, context.data);
  return (
    <Card as="section">
      <p className={styles.stepLabel}>{t('swaps.step1')}</p>
      <GivenTitle text={text} onChange={onChange} />
      <p className={styles.meta}>{[text.time, text.detail].filter(Boolean).join(', ')}</p>
      <SendStep context={context} proposal={proposal} />
    </Card>
  );
}

type TitleProps = { text: ShiftText; onChange: () => void };

function GivenTitle({ text, onChange }: TitleProps): React.JSX.Element {
  return (
    <div className={styles.titleRow}>
      <h2 className={styles.cardTitle}>{`${text.day}, ${text.category}`}</h2>
      <Button variant="compact" onClick={onChange}>
        {t('swaps.changeShift')}
      </Button>
    </div>
  );
}

type SendProps = { context: RequestContext; proposal: Proposal };

function SendStep({ context, proposal }: SendProps): React.JSX.Element {
  const { chosen } = proposal;
  return (
    <>
      <p className={styles.stepLabel}>{t('swaps.step3')}</p>
      {/* Announces the choice made in the list below (step 2). */}
      <p className={styles.meta} aria-live="polite">
        {chosen ? t('swaps.sendText', { name: chosen.name }) : t('swaps.chooseFirst')}
      </p>
      {proposal.error && <InlineError>{proposal.error}</InlineError>}
      <SendButton context={context} proposal={proposal} />
    </>
  );
}

function SendButton({ context, proposal }: SendProps): React.JSX.Element {
  const isBusy = context.actions.busyId !== null;
  return (
    <Button
      fullWidth
      disabled={!proposal.chosen || !context.isOnline}
      busy={isBusy}
      onClick={proposal.send}
    >
      {isBusy ? t('state.saving') : t('swaps.send')}
    </Button>
  );
}
