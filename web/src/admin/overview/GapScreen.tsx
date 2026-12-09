// Gap filling (design: A01-Overview gap-filling state): the empty shift, the members who fit it sorted by
// what they still need, and the ones who don't with the rule that stops them. Assigning goes through
// the assign sheet (AssignSheet).
import { formatDayDate, type RankedCandidate, type ShiftDoc } from '@shift-grid/rules';
import { useState } from 'react';
import { useParams } from 'react-router';
import { errorText } from '../../api/errors.ts';
import { BackLink } from '../../components/BackLink.tsx';
import { ButtonLink } from '../../components/Button.tsx';
import { Card, Chip, Toast } from '../../components/Card.tsx';
import { Notice } from '../../components/States.tsx';
import { BACK_STATE } from '../../components/scrollMemory.ts';
import { useSheetNavigate } from '../../components/useSheetNavigate.ts';
import { useNow } from '../../data/useNow.ts';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { periodContext } from '../../member/NoPeriod.tsx';
import { useOrg } from '../../org/OrgContext.ts';
import { OrgScreen, StatusScreen } from '../../org/OrgScreen.tsx';
import { shiftSub } from '../shiftLine.ts';
import { useSharedAdminPeriod } from './AdminPeriodLayout.tsx';
import { AssignSheet, type Asking } from './AssignSheet.tsx';
import { GapCandidates } from './GapCandidates.tsx';
import { candidatesFor, isOpen } from './overview.ts';
import styles from './overview.module.css';
import type { AdminPeriodData } from './useAdminPeriod.ts';

type GapProps = { data: AdminPeriodData; shift: Item<ShiftDoc> };
type PageProps = GapProps & { onAsk: (asking: Asking) => void };

const memberOf = (data: AdminPeriodData, memberId: string) =>
  data.members.find((member) => member.id === memberId)?.data;

const askingOf = (candidate: RankedCandidate, data: AdminPeriodData): Asking => {
  const member = memberOf(data, candidate.memberId);
  return {
    memberId: candidate.memberId,
    name: member?.displayName ?? '',
    warnings: candidate.warnings,
    isChanged: false,
    hasAccount: member?.uid !== null,
  };
};

/** The toast after an assignment: a no-login member gets no notification, so none is claimed. */
function savedText(asking: Asking, isDraft: boolean): string {
  if (isDraft) return t('gap.savedDraft');
  return t(asking.hasAccount ? 'gap.saved' : 'gap.savedNoLogin', { name: asking.name });
}

function MissingChip({ count }: { count: number }) {
  const { org } = useOrg();
  const { member, memberPlural: members } = org.terms;
  return (
    <div>
      <Chip tone="warn">{t('gap.missing', { count, member, members })}</Chip>
    </div>
  );
}

function ShiftCard({ data, shift }: { data: AdminPeriodData; shift: ShiftDoc }) {
  const left = shift.headcount - shift.assignedMemberIds.length;
  return (
    <Card gap={6}>
      <span className={styles.statLabel}>{t('gap.openShift')}</span>
      <h2 className={styles.gapTitle}>{formatDayDate(shift.date)}</h2>
      <span>{shiftSub(shift, data)}</span>
      {left > 0 && <MissingChip count={left} />}
    </Card>
  );
}

function Candidates({ data, shift, onAsk }: PageProps) {
  const now = useNow();
  const ask = (candidate: RankedCandidate): void => {
    onAsk(askingOf(candidate, data));
  };
  const nameOfMember = (memberId: string): string => memberOf(data, memberId)?.displayName ?? '';
  const lists = { ranking: candidatesFor(data, shift, now), nameFor: nameOfMember };
  return <GapCandidates data={data} shift={shift.data} {...lists} onAsk={ask} />;
}

function GapPage(props: PageProps) {
  const { orgId } = useOrg();
  const { data, shift } = props;
  return (
    <div className={styles.page}>
      <BackLink to={`/o/${orgId}/admin/periods/${data.periodId}`} label={t('gap.back')} />
      <div className={styles.gapColumns}>
        <ShiftCard data={data} shift={shift.data} />
        <div className={styles.candidates}>
          {isOpen(shift.data) ? <Candidates {...props} /> : <FullNotice />}
        </div>
      </div>
    </div>
  );
}

function FullNotice() {
  return <Notice title={t('gap.fullTitle')} text={t('gap.full')} />;
}

const BACK_REPLACE = { replace: true, state: BACK_STATE } as const;

type AssignProps = GapProps & { asking: Asking; onAsked: (asking: Asking | null) => void };

/** The open assign sheet: once done, the toast says so and the period's page shows it. */
function GapAssign({ onAsked, ...rest }: AssignProps) {
  const { orgId } = useOrg();
  const { showToast } = useSharedAdminPeriod();
  const navigate = useSheetNavigate();
  const close = (): void => {
    onAsked(null);
  };
  const done = (asking: Asking): void => {
    onAsked(null);
    showToast(savedText(asking, rest.data.period.status === 'draft'));
    // Back where the board was left, so the next gap is one tap away; the filled shift's own
    // page is replaced, so back from the period does not reopen it.
    navigate(`/o/${orgId}/admin/periods/${rest.data.periodId}`, BACK_REPLACE);
  };
  return <AssignSheet {...rest} onAsked={onAsked} onClose={close} onDone={done} />;
}

function Gap({ data, shift }: GapProps): React.JSX.Element {
  const { org } = useOrg();
  const { toast } = useSharedAdminPeriod();
  const [asking, setAsking] = useState<Asking | null>(null);
  const screen = {
    context: periodContext(org.name, data.period.name),
    toast: toast && <Toast>{toast}</Toast>,
  };
  return (
    <OrgScreen title={t('gap.title')} {...screen} isAdminScreen hasOwnBackLink>
      <GapPage data={data} shift={shift} onAsk={setAsking} />
      {asking && <GapAssign data={data} shift={shift} asking={asking} onAsked={setAsking} />}
    </OrgScreen>
  );
}

/** A shift that is gone (deleted, or another period's link) leads back to the periods list. */
function NotFound(): React.JSX.Element {
  const { orgId } = useOrg();
  return (
    <OrgScreen title={t('gap.title')} isAdminScreen>
      <Notice
        title={t('gap.notFoundTitle')}
        text={errorText('NOT_FOUND')}
        action={<ButtonLink to={`/o/${orgId}/admin/periods`}>{t('overview.toPeriods')}</ButtonLink>}
      />
    </OrgScreen>
  );
}

export function GapScreen(): React.JSX.Element {
  const { loaded } = useSharedAdminPeriod();
  const { shiftId } = useParams();
  if (loaded.status !== 'ready') {
    return <StatusScreen title={t('gap.title')} status={loaded.status} />;
  }
  const shift = loaded.data?.shifts.find((item) => item.id === shiftId);
  if (!loaded.data || !shift) return <NotFound />;
  return <Gap data={loaded.data} shift={shift} />;
}
