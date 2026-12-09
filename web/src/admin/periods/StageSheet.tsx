// One stage of a period's allocation plan, in a sheet: its method, when it runs and the method's
// settings. Times are typed as the org's wall clock and stored as instants.
import {
  instantOf,
  isCalendarDate,
  wallClock,
  type Stage,
  type StageMethod,
} from '@shift-grid/rules';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { Button } from '../../components/Button.tsx';
import { FieldRow, SelectField, TextField } from '../../components/Field.tsx';
import { saveLabel } from '../../components/SaveButton.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useFields, type Bind } from '../../components/useFields.ts';
import { t, type MessageKey } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';

const METHODS: readonly StageMethod[] = ['preferences', 'auto', 'open', 'rounds', 'manual'];
export const METHOD_KEYS: Record<StageMethod, MessageKey> = {
  preferences: 'periods.method.preferences',
  auto: 'periods.method.auto',
  open: 'periods.method.open',
  rounds: 'periods.method.rounds',
  manual: 'periods.method.manual',
};
/** What each method means, in plain words under the choice. */
const METHOD_HINT_KEYS: Record<StageMethod, MessageKey> = {
  preferences: 'periods.methodHint.preferences',
  auto: 'periods.methodHint.auto',
  open: 'periods.methodHint.open',
  rounds: 'periods.methodHint.rounds',
  manual: 'periods.methodHint.manual',
};
const DAY_MS = 86_400_000;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

type Rounds = Extract<Stage, { method: 'rounds' }>['params'];

const DEFAULT_ROUNDS: Rounds = {
  rounds: 2,
  picksPerRound: 1,
  mode: 'parallel',
  turnMinutes: 30,
  quietHours: null,
  order: 'lottery',
  orderBetweenRounds: 'reversed',
};

type SheetProps = {
  stage: Stage | null;
  startsAt: number;
  isBusy: boolean;
  errorCode: string | null;
  onSave: (stage: Stage) => void;
  onDelete: (() => void) | null;
  onClose: () => void;
};

/** The sheet's fields: times as the org's wall clock, numbers as typed. */
type Draft = {
  method: StageMethod;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  cap: string;
  scope: 'all' | 'empty';
};
type Field = Bind<Draft>;
type RoundField = Bind<Rounds>;
type Binding<T> = { value: T; onChange: (value: T) => void };

const capOf = (stage: Stage | null): string =>
  stage?.method === 'open' && stage.params.perMemberCap !== null
    ? String(stage.params.perMemberCap)
    : '';

function draftOf(stage: Stage | null, startsAt: number, timeZone: string): Draft {
  const first = wallClock(stage?.startsAt ?? startsAt, timeZone);
  const last = wallClock(stage?.endsAt ?? startsAt + DAY_MS, timeZone);
  return {
    method: stage?.method ?? 'open',
    startDate: first.date,
    startTime: first.time,
    endDate: last.date,
    endTime: last.time,
    cap: capOf(stage),
    scope: stage?.method === 'auto' ? stage.params.scope : 'all',
  };
}

const isTimedOf = ({ startDate, endDate, startTime, endTime }: Draft): boolean =>
  isCalendarDate(startDate) &&
  isCalendarDate(endDate) &&
  TIME.test(startTime) &&
  TIME.test(endTime);

const atLeast = (text: string, least: number): number =>
  Math.max(least, Number.parseInt(text, 10) || least);

const baseOf = (draft: Draft, id: string, timeZone: string) => ({
  v: 1 as const,
  id,
  startsAt: instantOf(draft.startDate, draft.startTime, timeZone),
  endsAt: instantOf(draft.endDate, draft.endTime, timeZone),
});

function stageOf(draft: Draft, rounds: Rounds, id: string, timeZone: string): Stage {
  const base = baseOf(draft, id, timeZone);
  const { method } = draft;
  const perMemberCap = draft.cap.trim() === '' ? null : atLeast(draft.cap, 1);
  if (method === 'open') return { ...base, method, params: { perMemberCap } };
  if (method === 'auto') return { ...base, method, params: { scope: draft.scope } };
  if (method === 'rounds') return { ...base, method, params: rounds };
  return { ...base, method, params: {} };
}

function useStageDraft({ stage, startsAt, onSave }: SheetProps) {
  const { org } = useOrg();
  const { fields: draft, field } = useFields(() => draftOf(stage, startsAt, org.timezone));
  const rounds = useFields(() => (stage?.method === 'rounds' ? stage.params : DEFAULT_ROUNDS));
  const save = (): void => {
    const id = stage?.id ?? `s-${crypto.randomUUID().slice(0, 8)}`;
    onSave(stageOf(draft, rounds.fields, id, org.timezone));
  };
  return { draft, field, round: rounds.field, save };
}

const methodOptions = () => METHODS.map((value) => ({ value, label: t(METHOD_KEYS[value]) }));

function MethodSelect({ field }: { field: Field }) {
  const method = field('method');
  return (
    <SelectField
      label={t('periods.stage.method')}
      hint={t(METHOD_HINT_KEYS[method.value])}
      options={methodOptions()}
      {...method}
    />
  );
}

function DateField(props: Binding<string> & { label: string }) {
  return <TextField type="date" {...props} />;
}

function TimeField(props: Binding<string> & { label: string }) {
  return <TextField type="time" {...props} />;
}

function WhenFields({ field }: { field: Field }) {
  return (
    <>
      <FieldRow>
        <DateField label={t('periods.stage.startDate')} {...field('startDate')} />
        <TimeField label={t('periods.stage.startTime')} {...field('startTime')} />
      </FieldRow>
      <FieldRow>
        <DateField label={t('periods.stage.endDate')} {...field('endDate')} />
        <TimeField label={t('periods.stage.endTime')} {...field('endTime')} />
      </FieldRow>
    </>
  );
}

function CapField({ field }: { field: Field }) {
  return (
    <TextField
      label={t('periods.stage.cap')}
      hint={t('periods.stage.capHint')}
      type="number"
      inputMode="numeric"
      min={1}
      {...field('cap')}
    />
  );
}

const scopeOptions = (): { value: Draft['scope']; label: string }[] => [
  { value: 'all', label: t('periods.stage.scopeAll') },
  { value: 'empty', label: t('periods.stage.scopeEmpty') },
];

function ScopeSelect({ field }: { field: Field }) {
  return (
    <SelectField label={t('periods.stage.scope')} options={scopeOptions()} {...field('scope')} />
  );
}

/** A whole number of at least one, typed as text. */
function CountField({ label, value, onChange }: Binding<number> & { label: string }) {
  const change = (text: string): void => {
    onChange(atLeast(text, 1));
  };
  return (
    <TextField
      label={label}
      type="number"
      inputMode="numeric"
      min={1}
      value={String(value)}
      onChange={change}
    />
  );
}

const modeOptions = (): { value: Rounds['mode']; label: string }[] => [
  { value: 'parallel', label: t('periods.stage.modeParallel') },
  { value: 'turns', label: t('periods.stage.modeTurns') },
];
const orderOptions = (): { value: Rounds['order']; label: string }[] => [
  { value: 'lottery', label: t('periods.stage.orderLottery') },
  { value: 'rotation', label: t('periods.stage.orderRotation') },
];
const betweenOptions = (): { value: Rounds['orderBetweenRounds']; label: string }[] => [
  { value: 'reversed', label: t('periods.stage.betweenReversed') },
  { value: 'same', label: t('periods.stage.betweenSame') },
];

function TurnFields({ round }: { round: RoundField }) {
  return (
    <>
      <CountField label={t('periods.stage.turnMinutes')} {...round('turnMinutes')} />
      <SelectField label={t('periods.stage.order')} options={orderOptions()} {...round('order')} />
      <SelectField
        label={t('periods.stage.between')}
        options={betweenOptions()}
        {...round('orderBetweenRounds')}
      />
    </>
  );
}

function RoundsFields({ round }: { round: RoundField }) {
  const mode = round('mode');
  return (
    <>
      <FieldRow>
        <CountField label={t('periods.stage.rounds')} {...round('rounds')} />
        <CountField label={t('periods.stage.picksPerRound')} {...round('picksPerRound')} />
      </FieldRow>
      <SelectField label={t('periods.stage.mode')} options={modeOptions()} {...mode} />
      {mode.value === 'turns' && <TurnFields round={round} />}
    </>
  );
}

type MethodProps = { method: StageMethod; field: Field; round: RoundField };

/** The settings of the chosen method; the other methods have none. */
function MethodFields({ method, field, round }: MethodProps) {
  if (method === 'open') return <CapField field={field} />;
  if (method === 'auto') return <ScopeSelect field={field} />;
  if (method === 'rounds') return <RoundsFields round={round} />;
  return null;
}

const sheetFrame = (
  { stage, isBusy, onClose }: SheetProps,
  isTimed: boolean,
  save: () => void,
) => ({
  onClose,
  title: t(stage ? 'periods.stage.edit' : 'periods.stage.add'),
  primary: { label: saveLabel(isBusy), onClick: save, disabled: !isTimed, busy: isBusy },
  secondary: { label: t('action.back'), onClick: onClose },
});

function DeleteButton({ isBusy, onDelete }: { isBusy: boolean; onDelete: () => void }) {
  return (
    <Button variant="quiet" fullWidth disabled={isBusy} onClick={onDelete}>
      {t('periods.stage.delete')}
    </Button>
  );
}

export function StageSheet(props: SheetProps): React.JSX.Element {
  const { draft, field, round, save } = useStageDraft(props);
  const { isBusy, onDelete } = props;
  const footer = onDelete && <DeleteButton isBusy={isBusy} onDelete={onDelete} />;
  return (
    <Sheet opened {...sheetFrame(props, isTimedOf(draft), save)} footer={footer}>
      <MethodSelect field={field} />
      <WhenFields field={field} />
      <MethodFields method={draft.method} field={field} round={round} />
      <ErrorLine code={props.errorCode} />
    </Sheet>
  );
}
