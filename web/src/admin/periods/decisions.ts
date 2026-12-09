// On the client: a change to a published period may come back asking for a decision about the
// assignments it breaks. This hook keeps the change that is waiting, so the same change is sent again with
// the admin's decisions.
import { useState } from 'react';
import type { Answer } from '../../api/call.ts';
import { useAction, type Action } from '../../api/useAction.ts';

export type Violation = {
  shiftId: string;
  assignmentId: string;
  memberId: string;
  code: string;
  ruleId?: string | undefined;
};
export type Found = {
  violations: Violation[];
  overHeadcount: { shiftId: string; assigned: number; headcount: number }[];
};
export type Resolution = { shiftId: string; assignmentId: string; action: 'cancel' | 'exception' };
export type Outcome =
  | { status: 'saved'; shiftId?: string }
  | ({ status: 'needsDecision' } & Found)
  | { status: 'partial'; failed: string[] };
export type OutcomeAnswer = Answer<Outcome, string>;

type Send = (resolutions?: Resolution[]) => Promise<OutcomeAnswer>;

export type Decision = {
  action: Action;
  /** What the admin has to decide about, while a change is waiting. */
  pending: Found | null;
  /** True after a change was carried out only in part. */
  hasPartial: boolean;
  save: (send: Send, onSaved?: () => void) => void;
  decide: (resolutions: Resolution[]) => void;
  cancel: () => void;
};

/** The change that is waiting for a decision, sent again with it. */
type Waiting = { send: Send; onSaved?: (() => void) | undefined };
type Held = { found: Found; waiting: Waiting };
type Setters = { setHeld: (held: Held | null) => void; setHasPartial: (value: boolean) => void };
type Run = (waiting: Waiting, resolutions?: Resolution[]) => void;

const onAnswer =
  (waiting: Waiting, { setHeld, setHasPartial }: Setters) =>
  (answer: Outcome): void => {
    if (answer.status === 'needsDecision') {
      const found = { violations: answer.violations, overHeadcount: answer.overHeadcount };
      setHeld({ found, waiting });
      return;
    }
    setHeld(null);
    if (answer.status === 'partial') setHasPartial(true);
    else waiting.onSaved?.();
  };

const isSettled = (answer: Outcome): boolean => answer.status !== 'needsDecision';

const runner =
  (action: Action, setters: Setters): Run =>
  (waiting, resolutions) => {
    setters.setHasPartial(false);
    action.run(() => waiting.send(resolutions), onAnswer(waiting, setters), isSettled);
  };

const controls = (run: Run, held: Held | null, setHeld: Setters['setHeld'], action: Action) => ({
  save: (send: Send, onSaved?: () => void): void => {
    run({ send, onSaved });
  },
  decide: (resolutions: Resolution[]): void => {
    if (held) run(held.waiting, resolutions);
  },
  cancel: (): void => {
    setHeld(null);
    action.clearError();
  },
});

/** `watched`: the listener values the screen shows the change in (`useAction`). */
export function useDecision(watched: readonly unknown[] = []): Decision {
  const action = useAction(watched);
  const [held, setHeld] = useState<Held | null>(null);
  const [hasPartial, setHasPartial] = useState(false);
  const run = runner(action, { setHeld, setHasPartial });
  const pending = held?.found ?? null;
  return { action, pending, hasPartial, ...controls(run, held, setHeld, action) };
}
