// A toast is a short confirmation: it shows, and after a few seconds it goes away by itself, so it
// never stays on top of the buttons below it. Screens keep rendering it in the shell's `toast` slot.
// It may carry one action, such as undo; using the action hides the toast. While the pointer is on
// the action or it has focus, the timer waits, so a keyboard or screen-reader user can
// reach the action in time (WCAG 2.2.1); it restarts in full when they leave.
import { useEffect, useState } from 'react';

/** Gives the undo toast 5 seconds; every confirmation uses the same time. */
export const TOAST_MS = 5000;

export type ToastAction = { label: string; onClick: () => void };
/** The action as the toast gets it: it reports when the toast is held. */
export type HoldKind = 'focus' | 'pointer';
export type HeldToastAction = ToastAction & { onHold: (kind: HoldKind, isHeld: boolean) => void };

const NOT_HELD = { focus: false, pointer: false };

type Shown = { text: string; action: ToastAction | null } | null;
type Holds = Record<HoldKind, boolean>;
type Setter<T> = (value: T | ((current: T) => T)) => void;

/** A timer is a side effect by nature; a new toast (a new object, even with the same text) restarts it. */
function useHideLater(shown: Shown, isHeld: boolean, setShown: Setter<Shown>): void {
  useEffect(() => {
    if (shown === null || isHeld) return undefined;
    const timer = window.setTimeout(() => {
      setShown(null);
    }, TOAST_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [shown, isHeld, setShown]);
}

export function useToast(): [
  text: string | null,
  show: (text: string, action?: ToastAction) => void,
  action: HeldToastAction | null,
] {
  const [shown, setShown] = useState<Shown>(null);
  // Separate, so a pointer passing over and off the button does not release a keyboard user's hold.
  const [holds, setHolds] = useState<Holds>(NOT_HELD);
  useHideLater(shown, holds.focus || holds.pointer, setShown);
  const show = (text: string, next?: ToastAction): void => {
    setHolds(NOT_HELD);
    setShown({ text, action: next ?? null });
  };
  const action = shown?.action ?? null;
  return [shown?.text ?? null, show, action && heldAction(action, setShown, setHolds)];
}

/** The toast's action as the toast gets it: using it hides the toast, and it reports holds. */
function heldAction(action: ToastAction, setShown: Setter<Shown>, setHolds: Setter<Holds>) {
  return {
    label: action.label,
    onClick: () => {
      setHolds(NOT_HELD);
      setShown(null);
      action.onClick();
    },
    onHold: (kind: HoldKind, isOn: boolean) => {
      setHolds((current) => ({ ...current, [kind]: isOn }));
    },
  };
}
