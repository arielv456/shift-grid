// The decision sheet: every assignment a change breaks, with the rule it breaks, and for each one
// "cancel" (the member is told and the place reopens) or "keep as a one-time exception". When a shift has
// more people than places, the admin chooses who leaves; nothing is removed automatically.
import { formatDayDate, formatTimeRange, type RuleSet, type ShiftDoc } from '@shift-grid/rules';
import { useState } from 'react';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { CheckField, Choice } from '../../components/Field.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t, type MessageKey } from '../../i18n/index.ts';
import shared from '../../org/org.module.css';
import type { Found, Resolution, Violation } from './decisions.ts';
import styles from './periods.module.css';
import { quotaLabelOf } from './ruleText.ts';

const CODE_KEYS: Record<string, MessageKey> = {
  TOTAL_MAX: 'periods.violation.TOTAL_MAX',
  QUOTA_MAX: 'periods.violation.QUOTA_MAX',
  OVERLAP: 'periods.violation.OVERLAP',
  REST: 'periods.violation.REST',
  CONSECUTIVE: 'periods.violation.CONSECUTIVE',
  NOT_QUALIFIED: 'periods.violation.NOT_QUALIFIED',
  RESTRICTED: 'periods.violation.RESTRICTED',
};

type Shifts = Item<ShiftDoc>[];
type Choices = Record<string, Resolution['action']>;
/** Per over-full shift, the assignments the admin chose to remove. */
type Leaving = Record<string, string[]>;
type Row = { assignmentId: string; shiftId: string; rules: Violation[] };
type Over = Found['overHeadcount'][number];

const shiftOf = (shifts: Shifts, shiftId: string): ShiftDoc | undefined =>
  shifts.find((item) => item.id === shiftId)?.data;

const shiftText = (shift: ShiftDoc | undefined): string =>
  shift
    ? `${formatDayDate(shift.date)} · ${formatTimeRange(shift.startLocal, shift.endLocal)}`
    : '';

const nameOf = (shift: ShiftDoc | undefined, assignmentId: string): string =>
  shift?.assignments.find((item) => item.id === assignmentId)?.displayName ?? '';

function ruleText(violation: Violation, rules: RuleSet): string {
  const key = CODE_KEYS[violation.code];
  return key ? t(key, { label: quotaLabelOf(rules, violation.ruleId) }) : violation.code;
}

// One row per assignment, with every rule it breaks.
const rowsOf = (found: Found): Row[] =>
  [...new Set(found.violations.map((item) => item.assignmentId))].map((id) => {
    const all = found.violations.filter((item) => item.assignmentId === id);
    return { assignmentId: id, shiftId: all[0]?.shiftId ?? '', rules: all };
  });

type Chosen = { rows: Row[]; choices: Choices; leaving: Leaving };

function cancelledIn(shiftId: string, { rows, choices, leaving }: Chosen): number {
  const cancelled = rows
    .filter((row) => row.shiftId === shiftId && choices[row.assignmentId] === 'cancel')
    .map((row) => row.assignmentId);
  return new Set([...(leaving[shiftId] ?? []), ...cancelled]).size;
}

/** Every broken assignment has an answer, and no shift is left with more people than places. */
const isCompleteOf = (found: Found, chosen: Chosen): boolean =>
  chosen.rows.every((row) => chosen.choices[row.assignmentId] !== undefined) &&
  found.overHeadcount.every(
    (over) => over.assigned - cancelledIn(over.shiftId, chosen) <= over.headcount,
  );

const decidedOf = ({ rows, choices }: Chosen): Resolution[] =>
  rows.flatMap((row): Resolution[] => {
    const action = choices[row.assignmentId];
    return action ? [{ shiftId: row.shiftId, assignmentId: row.assignmentId, action }] : [];
  });

function resolutionsOf(chosen: Chosen): Resolution[] {
  const decided = decidedOf(chosen);
  const removed = Object.entries(chosen.leaving).flatMap(([shiftId, ids]) =>
    ids
      .filter((id) => !decided.some((item) => item.assignmentId === id))
      .map((assignmentId): Resolution => ({ shiftId, assignmentId, action: 'cancel' })),
  );
  return [...decided, ...removed];
}

const toggled = (all: Leaving, shiftId: string, id: string, isOn: boolean): Leaving => {
  const now = all[shiftId] ?? [];
  return { ...all, [shiftId]: isOn ? [...now, id] : now.filter((item) => item !== id) };
};

function useChoices() {
  const [choices, setChoices] = useState<Choices>({});
  const [leaving, setLeaving] = useState<Leaving>({});
  const choose =
    (assignmentId: string) =>
    (value: Resolution['action'] | 'none'): void => {
      if (value !== 'none') setChoices((all) => ({ ...all, [assignmentId]: value }));
    };
  const toggle =
    (shiftId: string, assignmentId: string) =>
    (isOn: boolean): void => {
      setLeaving((all) => toggled(all, shiftId, assignmentId, isOn));
    };
  return { choices, leaving, choose, toggle };
}

type Choosing = ReturnType<typeof useChoices>;

const choiceOptions = (): { value: Resolution['action']; label: string }[] => [
  { value: 'cancel', label: t('periods.decision.cancel') },
  { value: 'exception', label: t('periods.decision.exception') },
];

type RowProps = { row: Row; shifts: Shifts; rules: RuleSet; choosing: Choosing };
type FactsProps = { name: string; shift: ShiftDoc | undefined; row: Row; rules: RuleSet };

function RowFacts({ name, shift, row, rules }: FactsProps) {
  return (
    <>
      <strong>{name}</strong>
      <span className={shared.muted}>{shiftText(shift)}</span>
      <span className={shared.muted}>
        {row.rules.map((item) => ruleText(item, rules)).join(' · ')}
      </span>
    </>
  );
}

function ViolationRow({ row, shifts, rules, choosing }: RowProps) {
  const shift = shiftOf(shifts, row.shiftId);
  const name = nameOf(shift, row.assignmentId);
  return (
    <li className={styles.decision}>
      <RowFacts name={name} shift={shift} row={row} rules={rules} />
      <Choice
        label={t('periods.decision.choiceFor', { name })}
        value={choosing.choices[row.assignmentId] ?? 'none'}
        options={choiceOptions()}
        onChange={choosing.choose(row.assignmentId)}
      />
    </li>
  );
}

const overText = ({ assigned, headcount }: Over): string =>
  t('periods.decision.over', { count: assigned - headcount, assigned, headcount });

type OverProps = { over: Over; shifts: Shifts; choosing: Choosing };
type Assignment = ShiftDoc['assignments'][number];

function LeaveCheck({
  over,
  assignment,
  choosing,
}: Omit<OverProps, 'shifts'> & { assignment: Assignment }) {
  const leaving = choosing.leaving[over.shiftId] ?? [];
  return (
    <CheckField
      label={assignment.displayName}
      describe={t('periods.decision.remove', { name: assignment.displayName })}
      checked={leaving.includes(assignment.id)}
      onChange={choosing.toggle(over.shiftId, assignment.id)}
    />
  );
}

function OverRow({ over, shifts, choosing }: OverProps) {
  const shift = shiftOf(shifts, over.shiftId);
  return (
    <li className={styles.decision}>
      <strong>{shiftText(shift)}</strong>
      <span className={shared.muted}>{overText(over)}</span>
      {(shift?.assignments ?? []).map((assignment) => (
        <LeaveCheck key={assignment.id} over={over} assignment={assignment} choosing={choosing} />
      ))}
    </li>
  );
}

type Props = {
  found: Found;
  shifts: Shifts;
  rules: RuleSet;
  isBusy: boolean;
  errorCode: string | null;
  onDecide: (resolutions: Resolution[]) => void;
  onClose: () => void;
};

const sheetFrame = ({ found, isBusy, onDecide, onClose }: Props, chosen: Chosen) => ({
  onClose,
  title: t('periods.decision.title'),
  text: t('periods.decision.text'),
  primary: {
    label: isBusy ? t('state.saving') : t('periods.decision.confirm'),
    onClick: (): void => {
      onDecide(resolutionsOf(chosen));
    },
    disabled: !isCompleteOf(found, chosen),
    busy: isBusy,
  },
  secondary: { label: t('periods.decision.back'), onClick: onClose },
});

function DecisionRows({ rows, choosing, ...props }: Props & { rows: Row[]; choosing: Choosing }) {
  return (
    <ul className={shared.rows}>
      {rows.map((row) => (
        <ViolationRow key={row.assignmentId} row={row} {...props} choosing={choosing} />
      ))}
      {props.found.overHeadcount.map((over) => (
        <OverRow key={over.shiftId} over={over} {...props} choosing={choosing} />
      ))}
    </ul>
  );
}

export function DecisionSheet(props: Props): React.JSX.Element {
  const choosing = useChoices();
  const rows = rowsOf(props.found);
  const chosen = { rows, choices: choosing.choices, leaving: choosing.leaving };
  return (
    <Sheet opened {...sheetFrame(props, chosen)}>
      <DecisionRows {...props} rows={rows} choosing={choosing} />
      <ErrorLine code={props.errorCode} />
    </Sheet>
  );
}
