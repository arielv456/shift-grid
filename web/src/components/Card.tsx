import type { ReactNode } from 'react';
import styles from './Card.module.css';
import { classNames } from './classNames.ts';

type CardProps = {
  /** `surface`: the standard card. `soft`: a tinted notice. `dashed`: an empty-state placeholder. */
  tone?: 'surface' | 'soft' | 'dashed';
  /** A one-line list row (title on one side, actions on the other). */
  row?: boolean;
  /** Space between the card's children, in px; one of the steps the design uses. */
  gap?: 4 | 6 | 8 | 12 | 14;
  as?: 'section' | 'article' | 'aside' | 'div';
  /** Names a landmark (`aside`, `section`) when a screen has more than one of its kind. */
  label?: string;
  children: ReactNode;
};

const GAP_CLASS = { 4: styles.gap4, 6: styles.gap6, 8: styles.gap8, 12: '', 14: styles.gap14 };

export function Card(props: CardProps): React.JSX.Element {
  const { tone = 'surface', row = false, gap = 12, as: Tag = 'section', label, children } = props;
  const className = classNames(styles.card, styles[tone], row && styles.row, GAP_CLASS[gap]);
  return (
    <Tag className={className} aria-label={label}>
      {children}
    </Tag>
  );
}

type ChipTone =
  'ok' | 'warn' | 'primarySoft' | 'solid' | 'neutral' | 'neutralMuted' | 'outline' | 'muted';
const CHIP_CLASS: Record<ChipTone, string | undefined> = {
  ok: styles.chipOk,
  warn: styles.chipWarn,
  primarySoft: styles.chipPrimarySoft,
  solid: styles.chipSolid,
  neutral: styles.chipNeutral,
  neutralMuted: styles.chipNeutralMuted,
  outline: styles.chipOutline,
  muted: styles.chipMuted,
};

type ChipProps = { tone: ChipTone; large?: boolean; children: ReactNode };

/** A small status label. The text carries the meaning; the colour only supports it. */
export function Chip({ tone, large = false, children }: ChipProps): React.JSX.Element {
  const className = classNames(styles.chip, CHIP_CLASS[tone], large && styles.chipLarge);
  return <span className={className}>{children}</span>;
}

type ToastAction = {
  label: string;
  onClick: () => void;
  onHold?: (kind: 'focus' | 'pointer', isHeld: boolean) => void;
};

type ToastProps = {
  children: ReactNode;
  /** An optional single action, such as undo; `onHold` pauses the toast's timer (useToast). */
  action?: ToastAction | null;
};

/**
 * A short confirmation. Render it inside AppShell's `toast` slot: the slot is the live region and is
 * always in the page, so screen readers announce the toast when it appears.
 */
export function Toast({ children, action }: ToastProps): React.JSX.Element {
  return (
    <div className={styles.toast}>
      <span className={styles.toastText}>{children}</span>
      {action && <ToastButton action={action} />}
    </div>
  );
}

/** The action holds the toast while the pointer is on it or it has focus. */
function ToastButton({ action }: { action: ToastAction }): React.JSX.Element {
  return (
    <button
      type="button"
      className={styles.toastAction}
      onClick={action.onClick}
      {...holdHandlers(action)}
    >
      {action.label}
    </button>
  );
}

function holdHandlers(action: ToastAction) {
  const hold = (kind: 'focus' | 'pointer', isHeld: boolean) => () => {
    action.onHold?.(kind, isHeld);
  };
  return {
    onPointerEnter: hold('pointer', true),
    onPointerLeave: hold('pointer', false),
    onFocus: hold('focus', true),
    onBlur: hold('focus', false),
  };
}
