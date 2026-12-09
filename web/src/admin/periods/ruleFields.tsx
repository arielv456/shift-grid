// The pieces of the rules editor that other screens use too: a min–max pair and the line that
// puts numbers into words. An empty field means "no limit".
import { Info } from 'lucide-react';
import { FieldRow, TextField } from '../../components/Field.tsx';
import { t } from '../../i18n/index.ts';
import { SIZE } from '../../theme/tokens.ts';
import styles from './periods.module.css';

const MAX_LIMIT = 99;

export type Limit = { min: number | null; max: number | null };

export const toText = (value: number | null): string => (value === null ? '' : String(value));

/** A typed limit: empty is none; anything else is a whole number between 0 and `max`. */
export function toLimit(text: string, max = MAX_LIMIT): number | null {
  const value = Number.parseInt(text, 10);
  return Number.isNaN(value) ? null : Math.min(Math.max(value, 0), max);
}

/** One line under a card: what the numbers above it mean. */
export function Says({ children }: { children: string }): React.JSX.Element {
  return (
    <p className={styles.says}>
      <Info size={SIZE.iconSmall} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

type NumberProps = {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
};

function LimitField({ label, value, onChange }: NumberProps) {
  const change = (text: string): void => {
    onChange(toLimit(text));
  };
  return (
    <TextField
      label={label}
      type="number"
      inputMode="numeric"
      min={0}
      value={toText(value)}
      onChange={change}
    />
  );
}

type LimitProps = Limit & { onChange: (limit: Limit) => void };

export function LimitFields({ min, max, onChange }: LimitProps): React.JSX.Element {
  const setMin = (value: number | null): void => {
    onChange({ min: value, max });
  };
  const setMax = (value: number | null): void => {
    onChange({ min, max: value });
  };
  return (
    <FieldRow isCompact>
      <LimitField label={t('periods.rules.min')} value={min} onChange={setMin} />
      <LimitField label={t('periods.rules.max')} value={max} onChange={setMax} />
    </FieldRow>
  );
}
