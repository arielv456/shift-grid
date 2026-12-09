// The auto-assign draft, for admins (design: A02-AutoDraft): run auto-assign for the period,
// review the draft — the summary, the new assignments by day, the shifts left empty with their reasons and
// the members still incomplete (admins only) — then publish it, take single places out, or delete it.
// Run and publish can take up to about two minutes: the screen stays usable, and the draft listener shows
// the result even if the call's answer is lost.
import type { DraftDoc } from '@shift-grid/rules';
import { Wand } from 'lucide-react';
import { useParams } from 'react-router';
import { errorText } from '../../api/errors.ts';
import { BackLink } from '../../components/BackLink.tsx';
import { Button, ButtonLink } from '../../components/Button.tsx';
import { Toast } from '../../components/Card.tsx';
import { EmptyState, InlineError, Notice } from '../../components/States.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { OrgScreen, StatusScreen } from '../../org/OrgScreen.tsx';
import { SIZE } from '../../theme/tokens.ts';
import { actionErrorText, publishedResult, type LongError } from './autoDraft.ts';
import styles from './autoDraft.module.css';
import { DiscardSheet, PublishSheet, RunSheet, ScopeChoice } from './AutoSheets.tsx';
import { DraftBody, SkippedCard } from './DraftSections.tsx';
import { useLongState } from './longAction.ts';
import { PublishedCard, PublishingCard, RunningCard } from './StatusCards.tsx';
import { useAutoDraft } from './useAutoDraft.ts';
import {
  closeDiscard,
  discard,
  dismissError,
  openSheet,
  publish,
  removeRow,
  retry,
  run,
  useAutoScreen,
  type Screen,
  type ScreenProps,
} from './useAutoScreen.ts';

type ScreenView = { screen: Screen };
type DraftView = ScreenView & { draft: Item<DraftDoc> };

const frameOf = (screen: Screen, orgName: string) => ({
  title: t('autoDraft.title'),
  context: t('nav.context', { org: orgName, period: screen.data.period.name }),
  isAdminScreen: true,
  hasOwnBackLink: true,
  toast: screen.toast && <Toast>{screen.toast}</Toast>,
});

function LongErrorLine({ screen, error }: ScreenView & { error: LongError }) {
  return (
    <div className={styles.actions}>
      <InlineError>{actionErrorText(error.code, error.kind)}</InlineError>
      <Button variant="compact" onClick={retry(screen)} disabled={!screen.canAct}>
        {t('state.retry')}
      </Button>
      <Button variant="compact" onClick={dismissError(screen)}>
        {t('action.done')}
      </Button>
    </div>
  );
}

function Notices({ screen }: ScreenView) {
  const { isClosed, error, edit, sheet } = screen;
  return (
    <>
      {isClosed && <Notice title={t('autoDraft.closed.title')} text={t('autoDraft.closed.text')} />}
      {error && <LongErrorLine screen={screen} error={error} />}
      {edit.errorCode !== null && sheet === null && (
        <InlineError>{actionErrorText(edit.errorCode, 'edit')}</InlineError>
      )}
    </>
  );
}

function FirstRun({ screen }: ScreenView) {
  return (
    <div className={styles.page}>
      <ScopeChoice value={screen.scope} onChange={screen.setScope} />
      <Button fullWidth onClick={run(screen)} disabled={!screen.canAct}>
        {t('autoDraft.run')}
      </Button>
      <p className={styles.hint}>{t('autoDraft.runHint')}</p>
    </div>
  );
}

function EmptyDraft({ screen }: ScreenView) {
  return (
    <EmptyState
      icon={<Wand size={SIZE.iconState} aria-hidden="true" />}
      title={t('autoDraft.empty.title')}
      text={t('autoDraft.empty.text')}
      action={screen.isClosed ? undefined : <FirstRun screen={screen} />}
    />
  );
}

function Publishing({ screen, draft }: DraftView) {
  return (
    <PublishingCard
      draft={draft.data}
      isStopped={screen.long.pending === null}
      canResume={screen.isOnline && !screen.isClosed}
      onResume={publish(screen, draft)}
    />
  );
}

/** This screen's own publish answer when it has one, else what the draft shows. */
const publishedCounts = ({ long }: Screen, draft: Item<DraftDoc>) =>
  long.draftId === draft.id && long.published
    ? long.published
    : { published: publishedResult(draft.data).published, skipped: draft.data.skipped.length };

function Published({ screen, draft }: DraftView) {
  return (
    <>
      <PublishedCard
        counts={publishedCounts(screen, draft)}
        periodStatus={screen.data.period.status}
        overview={screen.overview}
        canRun={screen.canAct}
        onRun={openSheet(screen, 'run')}
      />
      <SkippedCard data={screen.data} draft={draft.data} />
    </>
  );
}

function Draft({ screen, draft }: DraftView) {
  return (
    <DraftBody
      data={screen.data}
      draft={draft}
      isEditable={screen.mode === 'draft'}
      canAct={screen.canAct}
      canDiscard={screen.canDiscard}
      isBusy={screen.edit.isBusy}
      onSheet={screen.setSheet}
      onRemove={removeRow(screen, draft)}
    />
  );
}

function ModeBody({ screen }: ScreenView) {
  const { mode, long } = screen;
  const draft = screen.data.draft;
  return (
    <>
      {mode === 'running' && long.pending && <RunningCard startedAt={long.pending.startedAt} />}
      {mode === 'empty' && <EmptyDraft screen={screen} />}
      {mode === 'publishing' && draft && <Publishing screen={screen} draft={draft} />}
      {mode === 'published' && draft && <Published screen={screen} draft={draft} />}
      {(mode === 'draft' || mode === 'publishing') && draft && (
        <Draft screen={screen} draft={draft} />
      )}
    </>
  );
}

function ConfirmPublish({ screen, draft }: DraftView) {
  return (
    <PublishSheet
      draft={draft.data}
      periodStatus={screen.data.period.status}
      disabled={!screen.canAct}
      onPublish={publish(screen, draft)}
      onClose={openSheet(screen, null)}
    />
  );
}

function ConfirmDiscard({ screen, draft }: DraftView) {
  const { edit } = screen;
  return (
    <DiscardSheet
      disabled={!screen.isOnline}
      busy={edit.isBusy}
      errorText={edit.errorCode === null ? null : actionErrorText(edit.errorCode, 'edit')}
      onDiscard={discard(screen, draft)}
      onClose={closeDiscard(screen)}
    />
  );
}

function ConfirmRun({ screen }: ScreenView) {
  return (
    <RunSheet
      scope={screen.scope}
      hasDraft={screen.data.draft?.data.status === 'draft'}
      disabled={!screen.canAct}
      onScope={screen.setScope}
      onRun={run(screen)}
      onClose={openSheet(screen, null)}
    />
  );
}

function Sheets({ screen }: ScreenView) {
  const { sheet, edit } = screen;
  const draft = screen.data.draft;
  return (
    <>
      {sheet === 'publish' && draft && <ConfirmPublish screen={screen} draft={draft} />}
      {(sheet === 'discard' || (sheet === 'discarded' && edit.isBusy)) && draft && (
        <ConfirmDiscard screen={screen} draft={draft} />
      )}
      {sheet === 'run' && <ConfirmRun screen={screen} />}
    </>
  );
}

function Page({ screen }: ScreenView) {
  return (
    <div className={styles.page}>
      <BackLink to={screen.overview} label={t('autoDraft.back')} />
      <Notices screen={screen} />
      <ModeBody screen={screen} />
    </div>
  );
}

function AutoDraft(props: ScreenProps) {
  const screen = useAutoScreen(props);
  const { org } = useOrg();
  return (
    <OrgScreen {...frameOf(screen, org.name)}>
      <Page screen={screen} />
      <Sheets screen={screen} />
    </OrgScreen>
  );
}

function NotFound() {
  const { orgId } = useOrg();
  return (
    <OrgScreen title={t('autoDraft.title')} isAdminScreen>
      <Notice
        title={t('autoDraft.notFoundTitle')}
        text={errorText('NOT_FOUND')}
        action={<ButtonLink to={`/o/${orgId}/admin/periods`}>{t('overview.toPeriods')}</ButtonLink>}
      />
    </OrgScreen>
  );
}

export function AutoDraftScreen(): React.JSX.Element {
  const { orgId } = useOrg();
  const { periodId = '' } = useParams();
  const longKey = `${orgId}/${periodId}`;
  const long = useLongState(longKey);
  const loaded = useAutoDraft(periodId, long.draftId);
  if (loaded.status !== 'ready') {
    return <StatusScreen title={t('autoDraft.title')} status={loaded.status} />;
  }
  if (loaded.data === null) return <NotFound />;
  return <AutoDraft periodId={periodId} data={loaded.data} longKey={longKey} long={long} />;
}
