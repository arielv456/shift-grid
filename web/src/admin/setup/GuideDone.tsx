// The end of the first-period guide: the period is published, kept as a draft, or saved as a
// draft because the check refused to publish it. A published period leads to inviting the members; a
// draft leads to the editor, and a refused one lists what to fix and opens the editor's check step.
import { parseFeasibility, parseMember, parsePeriod, parsePost } from '@shift-grid/rules';
import { CircleCheck, FileText } from 'lucide-react';
import { ButtonLink } from '../../components/Button.tsx';
import { InlineError } from '../../components/States.tsx';
import type { ReactNode } from 'react';
import { readyParts, useCollection, useDocument } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { SIZE } from '../../theme/tokens.ts';
import { issueText } from '../periods/FeasibilityTab.tsx';
import { StepHead } from './GuideParts.tsx';
import styles from './guide.module.css';

const OUTCOMES = ['published', 'draft', 'refused'] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const isOutcome = (value: string | null): value is Outcome =>
  OUTCOMES.some((outcome) => outcome === value);

function useIssueParts(periodId: string) {
  const { orgId } = useOrg();
  const base = `orgs/${orgId}/periods/${periodId}`;
  return readyParts({
    period: useDocument(base, parsePeriod),
    feasibility: useDocument(`${base}/admin/feasibility`, parseFeasibility),
    members: useCollection(`orgs/${orgId}/members`, parseMember),
    posts: useCollection(`orgs/${orgId}/posts`, parsePost),
  });
}

/** What the check found, in the editor's words. */
function Issues({ periodId }: { periodId: string }): React.JSX.Element | null {
  const parts = useIssueParts(periodId);
  if (typeof parts === 'string' || parts.period === null) return null;
  const names = { rules: parts.period.rules, members: parts.members, posts: parts.posts };
  const errors = (parts.feasibility?.issues ?? []).filter((issue) => issue.severity === 'error');
  return (
    <>
      {errors.map((issue, index) => (
        <InlineError key={String(index)}>{issueText(issue, names)}</InlineError>
      ))}
    </>
  );
}

function useLinks(periodId: string) {
  const { orgId } = useOrg();
  const editor = `/o/${orgId}/admin/periods/${periodId}`;
  return { editor, invite: `/o/${orgId}/admin/members?tab=invites` };
}

type Link = { to: string; label: string };

function DoneLinks({ primary, quiet }: { primary: Link; quiet: Link }) {
  return (
    <div className={styles.footer}>
      <ButtonLink to={primary.to} variant="primary" fullWidth>
        {primary.label}
      </ButtonLink>
      <ButtonLink to={quiet.to} variant="quiet" fullWidth>
        {quiet.label}
      </ButtonLink>
    </div>
  );
}

function DoneIcon({ icon, tone }: { icon: ReactNode; tone?: 'draft' }) {
  return (
    <span className={styles.doneIcon} data-tone={tone}>
      {icon}
    </span>
  );
}

function Published({ periodId }: { periodId: string }) {
  const { editor, invite } = useLinks(periodId);
  const invitePrimary = { to: invite, label: t('guide.done.invite') };
  return (
    <>
      <DoneIcon icon={<CircleCheck size={SIZE.iconState} aria-hidden="true" />} />
      <StepHead title={t('guide.done.title')} text={t('guide.done.text')} />
      <DoneLinks primary={invitePrimary} quiet={{ to: editor, label: t('guide.toEditor') }} />
    </>
  );
}

const draftTexts = (isRefused: boolean) => ({
  title: t(isRefused ? 'guide.done.refusedTitle' : 'guide.done.draftTitle'),
  text: t(isRefused ? 'guide.done.refusedText' : 'guide.done.draftText'),
});

/** A refused period opens the editor's check step; a draft opens the editor. */
const fixLink = (editor: string, isRefused: boolean): Link =>
  isRefused
    ? { to: `${editor}?tab=feasibility`, label: t('guide.done.fix') }
    : { to: editor, label: t('guide.toEditor') };

function Drafted({ periodId, isRefused }: { periodId: string; isRefused: boolean }) {
  const { editor, invite } = useLinks(periodId);
  return (
    <>
      <DoneIcon tone="draft" icon={<FileText size={SIZE.iconState} aria-hidden="true" />} />
      <StepHead {...draftTexts(isRefused)} />
      {isRefused && <Issues periodId={periodId} />}
      <DoneLinks
        primary={fixLink(editor, isRefused)}
        quiet={{ to: invite, label: t('guide.done.invite') }}
      />
    </>
  );
}

export function GuideDone(props: { periodId: string; outcome: Outcome }): React.JSX.Element {
  const { periodId, outcome } = props;
  if (outcome === 'published') return <Published periodId={periodId} />;
  return <Drafted periodId={periodId} isRefused={outcome === 'refused'} />;
}
