// Step 2 of the period editor, "how members get shifts": with no stage yet, a plain choice
// with this period's real times; after that, the plan in order, one stage at a time in a sheet.
// The recurring-period settings live in step 4 (RecurrenceCard). Every change is saved at once, and the
// buttons stay busy until the listener brings the change.
import type { Period, Stage } from '@shift-grid/rules';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { call } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction, type Action } from '../../api/useAction.ts';
import { Button, ButtonLink, IconButton } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import shared from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import { SCOPE_PARAM } from '../auto/autoDraft.ts';
import { StageChoice, stageWhenText, type StageChoiceValue } from '../setup/StageChoice.tsx';
import { manualStagePreset, openStagePreset } from '../setup/stagePreset.ts';
import type { OutcomeAnswer } from './decisions.ts';
import styles from './periods.module.css';
import { METHOD_KEYS, StageSheet } from './StageSheet.tsx';

const HOUR_MS = 3_600_000;

type RoundsParams = Extract<Stage, { method: 'rounds' }>['params'];

const autoText = (scope: 'all' | 'empty'): string =>
  t(scope === 'all' ? 'periods.methodText.autoAll' : 'periods.methodText.autoEmpty');

const openText = (cap: number | null): string =>
  cap === null ? t('periods.methodText.open') : t('periods.methodText.openCap', { cap });

const roundsText = ({ rounds, picksPerRound }: RoundsParams): string =>
  t('periods.methodText.rounds', { rounds, picks: picksPerRound });

/** What one stage means, in plain words, under its name. */
function describeStage(stage: Stage): string {
  if (stage.method === 'auto') return autoText(stage.params.scope);
  if (stage.method === 'open') return openText(stage.params.perMemberCap);
  if (stage.method === 'rounds') return roundsText(stage.params);
  return t(
    stage.method === 'preferences' ? 'periods.methodText.preferences' : 'periods.methodText.manual',
  );
}

type Props = { periodId: string; period: Period; onSaved: () => void };
/** The stage open in the sheet (null: a new one), and whether its change was saved. */
type Editing = { stage: Stage | null; isSaved: boolean };

const stagesRequest = (periodId: string, stages: Stage[], orgId: string) => () =>
  call<OutcomeAnswer>(
    'updatePeriod',
    { periodId, stages: [...stages].sort((a, b) => a.startsAt - b.startsAt) },
    { orgId },
  );

function useEditingStage(action: Action) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const open = (stage: Stage | null) => (): void => {
    action.clearError();
    setEditing({ stage, isSaved: false });
  };
  const close = (): void => {
    setEditing(null);
  };
  const markSaved = (): void => {
    setEditing((current) => current && { ...current, isSaved: true });
  };
  return { editing, open, close, markSaved };
}

function useStages({ periodId, period, onSaved }: Props) {
  const { orgId } = useOrg();
  const action = useAction([period]);
  // A saved sheet stays open, busy, until the period shows the change.
  const sheet = useEditingStage(action);
  const save = (stages: Stage[]): void => {
    action.run(stagesRequest(periodId, stages, orgId), () => {
      sheet.markSaved();
      onSaved();
    });
  };
  const isSheetOpen = sheet.editing !== null && (!sheet.editing.isSaved || action.isBusy);
  return { action, sheet, save, isSheetOpen };
}

type Stages = ReturnType<typeof useStages>;

const presetFor = (
  choice: StageChoiceValue,
  period: Period,
  now: number,
  timeZone: string,
): Stage =>
  choice === 'open'
    ? openStagePreset(period, now, timeZone)
    : manualStagePreset(period, now, timeZone);

function useFirstChoice(period: Period, save: Stages['save']) {
  const { org } = useOrg();
  const [choice, setChoice] = useState<StageChoiceValue>('open');
  // The choice shows times worked out once; saving works them out again, so they never lie in the past.
  const [preview] = useState(() => ({
    open: openStagePreset(period, Date.now(), org.timezone),
    manual: manualStagePreset(period, Date.now(), org.timezone),
  }));
  const saveChoice = (): void => {
    save([presetFor(choice, period, Date.now(), org.timezone)]);
  };
  return { choice, setChoice, preview, saveChoice };
}

type First = ReturnType<typeof useFirstChoice>;

function ChoiceField({ period, first }: { period: Period; first: First }) {
  const { org } = useOrg();
  return (
    <StageChoice
      periodName={period.name}
      {...first.preview}
      value={first.choice}
      onChange={first.setChoice}
      timeZone={org.timezone}
    />
  );
}

function MoreStages({ onClick }: { onClick: () => void }) {
  return (
    <>
      <Button variant="quiet" fullWidth onClick={onClick}>
        {t('periods.choice.more')}
      </Button>
      <p className={shared.muted}>{t('periods.choice.moreHint')}</p>
    </>
  );
}

/** With no stage yet: a plain choice with this period's real times. */
function FirstChoice({ period, stages }: { period: Period; stages: Stages }) {
  const first = useFirstChoice(period, stages.save);
  return (
    <Card gap={12}>
      <ChoiceField period={period} first={first} />
      <Button fullWidth busy={stages.action.isBusy} onClick={first.saveChoice}>
        {t('periods.choice.save')}
      </Button>
      <MoreStages onClick={stages.sheet.open(null)} />
    </Card>
  );
}

function AutoLink({ stage, periodId }: { stage: Stage; periodId: string }) {
  const { orgId } = useOrg();
  if (stage.method !== 'auto') return null;
  return (
    <span>
      <ButtonLink
        to={`/o/${orgId}/admin/periods/${periodId}/auto?${SCOPE_PARAM}=${stage.params.scope}`}
      >
        {t('autoDraft.fromStage')}
      </ButtonLink>
    </span>
  );
}

function StageText({ stage, periodId }: { stage: Stage; periodId: string }) {
  const { org } = useOrg();
  return (
    <span className={styles.periodText}>
      <strong>{t(METHOD_KEYS[stage.method])}</strong>
      <span>{stageWhenText(stage, org.timezone)}</span>
      <span className={shared.muted}>{describeStage(stage)}</span>
      <AutoLink stage={stage} periodId={periodId} />
    </span>
  );
}

function EditStage({ stage, onClick }: { stage: Stage; onClick: () => void }) {
  return (
    <IconButton
      label={t('periods.stage.editNamed', { name: t(METHOD_KEYS[stage.method]) })}
      onClick={onClick}
    >
      <Pencil size={SIZE.iconSmall} aria-hidden="true" />
    </IconButton>
  );
}

type ItemProps = { stage: Stage; index: number; periodId: string; onEdit: (() => void) | null };

function StageItem({ stage, index, periodId, onEdit }: ItemProps) {
  return (
    <li className={styles.stage}>
      <span className={styles.stageNumber} aria-hidden="true">
        {index + 1}
      </span>
      <StageText stage={stage} periodId={periodId} />
      {onEdit && <EditStage stage={stage} onClick={onEdit} />}
    </li>
  );
}

type ListProps = Props & { stages: Stages; isLocked: boolean };

/** The plan in order; each stage opens in the sheet. */
function StageList({ period, periodId, stages, isLocked }: ListProps) {
  return (
    <ol className={styles.stages}>
      {period.stages.map((stage, index) => (
        <StageItem
          key={stage.id}
          stage={stage}
          index={index}
          periodId={periodId}
          onEdit={isLocked ? null : stages.sheet.open(stage)}
        />
      ))}
    </ol>
  );
}

function AddAfter({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="secondary" fullWidth onClick={onClick}>
      <Plus size={SIZE.icon} aria-hidden="true" />
      <span>{t('periods.stage.addAfter')}</span>
    </Button>
  );
}

const without = (stages: Stage[], id: string | undefined): Stage[] =>
  stages.filter((item) => item.id !== id);

type SheetProps = { period: Period; stages: Stages };

const handlersOf = (period: Period, stages: Stages, stage: Stage | null) => ({
  onSave: (saved: Stage): void => {
    stages.save([...without(period.stages, saved.id), saved]);
  },
  onDelete: stage
    ? (): void => {
        stages.save(without(period.stages, stage.id));
      }
    : null,
  onClose: stages.sheet.close,
});

function OpenStageSheet({ period, stages }: SheetProps) {
  const [nextStart] = useState(() => Math.ceil(Date.now() / HOUR_MS) * HOUR_MS);
  const { editing } = stages.sheet;
  if (!editing || !stages.isSheetOpen) return null;
  return (
    <StageSheet
      key={editing.stage?.id ?? 'new'}
      stage={editing.stage}
      startsAt={period.stages.at(-1)?.endsAt ?? nextStart}
      isBusy={stages.action.isBusy}
      errorCode={stages.action.errorCode}
      {...handlersOf(period, stages, editing.stage)}
    />
  );
}

const tabState = ({ period }: Props) => ({
  period,
  isLocked: period.status === 'archived',
  hasStages: period.stages.length > 0,
});

export function StagesTab(props: Props): React.JSX.Element {
  const stages = useStages(props);
  const { period, isLocked, hasStages } = tabState(props);
  return (
    <>
      {period.stages.length > 1 && <p className={shared.muted}>{t('periods.stage.intro')}</p>}
      {!hasStages && !isLocked && <FirstChoice period={period} stages={stages} />}
      {hasStages && <StageList {...props} stages={stages} isLocked={isLocked} />}
      {hasStages && !isLocked && <AddAfter onClick={stages.sheet.open(null)} />}
      {!stages.isSheetOpen && <ErrorLine code={stages.action.errorCode} />}
      <OpenStageSheet period={period} stages={stages} />
    </>
  );
}
