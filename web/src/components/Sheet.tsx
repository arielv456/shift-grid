// A modal sheet: slides from the bottom on a phone, a centred dialog on a desktop.
// Mantine's Modal provides the focus trap, Escape to close, scroll lock and the dialog semantics; its
// title element names the dialog for screen readers. The parts every sheet has (a detail line, a text,
// one main button, one quiet button) are props, so screens cannot drift from the design.
// The phone's back button closes the sheet rather than the page (`sheetHistory`).
import { Modal, type ModalProps } from '@mantine/core';
import { useEffect, useEffectEvent, type ReactNode } from 'react';
import { Button } from './Button.tsx';
import { openSheetLayer } from './sheetHistory.ts';
import styles from './Sheet.module.css';

type SheetAction = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** The change this button made is on its way (`Button`'s `busy`). */
  busy?: boolean;
};

type SheetProps = {
  opened: boolean;
  onClose: () => void;
  title: string;
  /** What the sheet is about, for example the shift's day and hours. */
  line?: string;
  /** The explanation; line breaks in the text are kept. */
  text?: string;
  /** The main action. `danger` for an action that removes something. */
  primary?: SheetAction;
  /** The quiet second action, usually "close" or "not now". */
  secondary?: SheetAction;
  /** Anything a specific sheet needs between the text and the buttons. */
  children?: ReactNode;
  /** A third, quiet way out below the buttons, for a sheet whose two buttons both act. */
  footer?: ReactNode;
};

const OVERLAY_OPACITY = 0.5;
/** What every sheet looks like: no close button (the quiet button closes), the design's own parts. */
const MODAL_LOOK = {
  withCloseButton: false,
  padding: 0,
  shadow: 'none',
  overlayProps: { backgroundOpacity: OVERLAY_OPACITY },
  transitionProps: { transition: 'slide-up' },
  classNames: {
    inner: styles.inner,
    content: styles.content,
    header: styles.header,
    title: styles.title,
    body: styles.body,
  },
} satisfies Partial<ModalProps>;

/** While the sheet is open, the phone's back button closes it. */
function useCloseOnBack(opened: boolean, onClose: () => void): void {
  const closeOnBack = useEffectEvent(onClose);
  useEffect(() => {
    if (!opened) return undefined;
    return openSheetLayer(closeOnBack);
  }, [opened]);
}

export function Sheet(props: SheetProps): React.JSX.Element {
  const { opened, onClose, title, line, text, primary, secondary, children, footer } = props;
  useCloseOnBack(opened, onClose);
  return (
    <Modal opened={opened} onClose={onClose} title={title} {...MODAL_LOOK}>
      {line && <p className={styles.line}>{line}</p>}
      {text && <p className={styles.text}>{text}</p>}
      {children}
      {primary && <SheetButton action={primary} />}
      {secondary && <SheetButton action={secondary} isQuiet />}
      {footer}
    </Modal>
  );
}

/** The main button, or the quiet second one, which is never shown busy. */
function SheetButton(props: { action: SheetAction; isQuiet?: boolean }): React.JSX.Element {
  const { action, isQuiet = false } = props;
  return (
    <Button
      variant={isQuiet ? 'quiet' : 'primary'}
      fullWidth
      danger={action.danger ?? false}
      busy={isQuiet ? false : (action.busy ?? false)}
      disabled={action.disabled ?? false}
      onClick={action.onClick}
    >
      {action.label}
    </Button>
  );
}
