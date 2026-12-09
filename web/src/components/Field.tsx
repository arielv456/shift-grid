// Form fields of the design (A04-Members, A05-Settings): the label sits above a 48px control and wraps
// it, so the control is named without an id. A hint under the control explains; an error replaces it.
// Both sit outside the label and describe the control (`aria-describedby`), so they are not read as its name.
import { Minus, Plus } from 'lucide-react';
import {
  useId,
  type ChangeEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { SIZE } from '../theme/tokens.ts';
import { IconButton } from './Button.tsx';
import { classNames } from './classNames.ts';
import styles from './Field.module.css';

type Common = {
  label: string;
  /** A short explanation under the control. */
  hint?: string | undefined;
  /** What is wrong and how to fix it; announced when it appears. */
  error?: string | undefined;
};
type NoteProps = Omit<Common, 'label'> & { noteId: string };

/** The error when there is one, else the hint. */
function Note({ noteId, hint, error }: NoteProps): React.JSX.Element | null {
  if (error) {
    return (
      <span id={noteId} role="alert" className={styles.error}>
        {error}
      </span>
    );
  }
  return hint ? (
    <span id={noteId} className={styles.hint}>
      {hint}
    </span>
  ) : null;
}

function Wrap(props: Common & { noteId: string; children: ReactNode }): React.JSX.Element {
  const { label, children, ...note } = props;
  return (
    <div className={styles.field}>
      <label className={styles.label}>
        {label}
        {children}
      </label>
      <Note {...note} />
    </div>
  );
}

/** The note's id for the wrapper, and what the control needs to be described by it. */
function useControl({ label, hint, error }: Common) {
  const noteId = useId();
  return {
    note: { label, hint, error, noteId },
    control: {
      className: styles.control,
      'aria-invalid': error ? true : undefined,
      'aria-describedby': hint || error ? noteId : undefined,
    },
  };
}

type TextFieldProps = Common &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'onChange' | 'value'> & {
    value: string;
    onChange: (value: string) => void;
  };

export function TextField(props: TextFieldProps): React.JSX.Element {
  const { label, hint, error, value, onChange, type = 'text', ...rest } = props;
  const { note, control } = useControl({ label, hint, error });
  const change = (event: ChangeEvent<HTMLInputElement>): void => {
    onChange(event.target.value);
  };
  return (
    <Wrap {...note}>
      <input type={type} value={value} {...control} onChange={change} {...rest} />
    </Wrap>
  );
}

type Option<Value extends string> = { value: Value; label: string };
type SelectFieldProps<Value extends string> = Common &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className' | 'onChange' | 'value'> & {
    value: Value;
    options: readonly Option<Value>[];
    onChange: (value: Value) => void;
  };

export function SelectField<Value extends string>(
  props: SelectFieldProps<Value>,
): React.JSX.Element {
  const { label, hint, error, value, options, onChange, ...rest } = props;
  const { note, control } = useControl({ label, hint, error });
  const change = choosing(options, onChange);
  return (
    <Wrap {...note}>
      <select value={value} {...control} onChange={change} {...rest}>
        <Options options={options} />
      </select>
    </Wrap>
  );
}

/** The select's change handler: it hands on the option, typed, not the raw string. */
function choosing<Value extends string>(
  options: readonly Option<Value>[],
  onChange: (value: Value) => void,
) {
  return (event: ChangeEvent<HTMLSelectElement>): void => {
    const chosen = options.find((option) => option.value === event.target.value);
    if (chosen) onChange(chosen.value);
  };
}

function Options<Value extends string>(props: {
  options: readonly Option<Value>[];
}): React.JSX.Element {
  return (
    <>
      {props.options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </>
  );
}

type CheckFieldProps = {
  label: string;
  /** A fuller name for screen readers when the visible label is one word in a list of many. */
  describe?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Shown but not changeable, e.g. while the choice it depends on is off. */
  disabled?: boolean;
};

/** A checkbox with its label beside it. */
export function CheckField(props: CheckFieldProps): React.JSX.Element {
  return (
    <label className={styles.check}>
      <input type="checkbox" className={styles.checkbox} {...checkboxOf(props)} />
      <span>{props.label}</span>
    </label>
  );
}

function checkboxOf({ describe, checked, onChange, disabled = false }: CheckFieldProps) {
  return {
    'aria-label': describe,
    checked,
    disabled,
    onChange: (event: ChangeEvent<HTMLInputElement>): void => {
      onChange(event.target.checked);
    },
  };
}

type ChoiceProps<Value extends string> = {
  label: string;
  value: Value;
  options: readonly Option<Value>[];
  onChange: (value: Value) => void;
  /** The options share the row equally (the period length of A08-Periods). */
  isEven?: boolean;
};

/** One of a few options, as a row of buttons (the role picker of A04-Members). */
export function Choice<Value extends string>(props: ChoiceProps<Value>): React.JSX.Element {
  const { label, value, options, onChange, isEven = false } = props;
  return (
    <div
      role="group"
      aria-label={label}
      className={classNames(styles.choice, isEven && styles.even)}
    >
      {options.map((option) => (
        <ChoiceOption key={option.value} option={option} value={value} onChange={onChange} />
      ))}
    </div>
  );
}

type ChoiceOptionProps<Value extends string> = {
  option: Option<Value>;
  value: Value;
  onChange: (value: Value) => void;
};

function ChoiceOption<Value extends string>(props: ChoiceOptionProps<Value>): React.JSX.Element {
  const { option, value, onChange } = props;
  const isPressed = option.value === value;
  return (
    <button {...pressable(isPressed, onChange, option.value)} className={styles.option}>
      {option.label}
    </button>
  );
}

/** A button that turns something on or off and tells screen readers which it is. */
function pressable<Value>(isPressed: boolean, onChange: (value: Value) => void, next: Value) {
  return {
    type: 'button' as const,
    'aria-pressed': isPressed,
    onClick: (): void => {
      onChange(next);
    },
  };
}

type ToggleChipProps = {
  label: string;
  pressed: boolean;
  onChange: (pressed: boolean) => void;
  /** `warn` for something a member is kept from (a restriction): amber, with no tick. */
  tone?: 'ok' | 'warn';
};

/** A chip that turns one item of a set on or off (qualifications, restrictions, days of the week). */
export function ToggleChip(props: ToggleChipProps): React.JSX.Element {
  const { label, pressed, onChange, tone = 'ok' } = props;
  return (
    <button {...pressable(pressed, onChange, !pressed)} data-tone={tone} className={styles.toggle}>
      {label}
    </button>
  );
}

/** Fields side by side; `isCompact` keeps each one the width of a short number (A03-Period, rules). */
export function FieldRow(props: { children: ReactNode; isCompact?: boolean }): React.JSX.Element {
  const { children, isCompact = false } = props;
  return <div className={classNames(styles.row, isCompact && styles.compact)}>{children}</div>;
}

type StepperFieldProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** Names of the two buttons for screen readers, e.g. "fewer people". */
  fewerLabel: string;
  moreLabel: string;
};

/** A small whole number with − and + buttons (44px each), read out as it changes. */
export function StepperField(props: StepperFieldProps): React.JSX.Element {
  const { label, value, min, max, onChange, fewerLabel, moreLabel } = props;
  const labelId = useId();
  return (
    <div className={styles.field}>
      <span id={labelId}>{label}</span>
      <div role="group" aria-labelledby={labelId} className={styles.stepper}>
        <Step label={fewerLabel} isOff={value <= min} to={value - 1} onChange={onChange} />
        <Count value={value} />
        <Step label={moreLabel} isOff={value >= max} to={value + 1} onChange={onChange} isMore />
      </div>
    </div>
  );
}

function Count({ value }: { value: number }): React.JSX.Element {
  return (
    <output className={styles.count} aria-live="polite">
      {value}
    </output>
  );
}

type StepProps = {
  label: string;
  isOff: boolean;
  to: number;
  onChange: (value: number) => void;
  isMore?: boolean;
};

function Step({ label, isOff, to, onChange, isMore = false }: StepProps): React.JSX.Element {
  const Icon = isMore ? Plus : Minus;
  const step = (): void => {
    onChange(to);
  };
  return (
    <IconButton label={label} disabled={isOff} onClick={step}>
      <Icon size={SIZE.iconSmall} aria-hidden="true" />
    </IconButton>
  );
}
