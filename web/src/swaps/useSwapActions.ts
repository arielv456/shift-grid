// The member's swap actions, and an admin's decision. The server decides and answers whole: done or
// waiting for an admin, or a code with the side and the rule. `call` repeats a `BUSY` answer with the
// same request ID before it returns.
import { useState } from 'react';
import { call } from '../api/call.ts';
import { useActionRun, type Watched } from '../api/useActionRun.ts';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';
import { answerError } from './swapCheck.ts';

type Params = Record<string, string | number | null>;

export type SwapAnswer =
  | { ok: true; status?: 'done' | 'pendingAdmin' | 'declined'; swapId?: string }
  | { ok: false; code: string; side?: 'from' | 'to'; ruleId?: string; params?: Params };

export type DoneAnswer = Extract<SwapAnswer, { ok: true }>;
export type FailedAnswer = Extract<SwapAnswer, { ok: false }>;

export type SwapActions = {
  /** The swap (or shift) whose call is running; one action at a time. */
  busyId: string | null;
  propose: (input: {
    periodId: string;
    shiftId: string;
    otherShiftId: string;
    otherMemberId: string;
  }) => Promise<SwapAnswer>;
  answer: (swapId: string, accept: boolean) => Promise<SwapAnswer>;
  post: (periodId: string, shiftId: string) => Promise<SwapAnswer>;
  take: (swapId: string) => Promise<SwapAnswer>;
  cancel: (swapId: string) => Promise<SwapAnswer>;
  decide: (swapId: string, approve: boolean) => Promise<SwapAnswer>;
};

/** `watched`: listener values the change shows in; the action stays busy until they move. */
export function useSwapActions(watched: Watched = []): SwapActions {
  const { orgId } = useOrg();
  const { busyId, run } = useActionRun(watched);
  const send = (id: string, name: string, input: object) =>
    run(id, () => call<SwapAnswer>(name, input, { orgId }));
  return {
    busyId,
    propose: (input) => send(input.otherShiftId, 'proposeExchange', input),
    answer: (swapId, accept) => send(swapId, 'answerExchange', { swapId, accept }),
    post: (periodId, shiftId) => send(shiftId, 'postGiveaway', { periodId, shiftId }),
    take: (swapId) => send(swapId, 'takeGiveaway', { swapId }),
    cancel: (swapId) => send(swapId, 'cancelSwap', { swapId }),
    decide: (swapId, approve) => send(swapId, 'decideSwap', { swapId, approve }),
  };
}

export type SwapCall = {
  error: string | null;
  send: (sent: Promise<SwapAnswer>, onDone: (answer: DoneAnswer) => void) => void;
};

/** A swap call's failure as the line under it, cleared when it runs again; `onDone` acts on success. */
type FailText = (answer: FailedAnswer) => string;

export function useSwapCall(data: MemberPeriodData, failText?: FailText): SwapCall {
  const { org } = useOrg();
  const [error, setError] = useState<string | null>(null);
  const textOf = failText ?? ((answer: FailedAnswer) => answerError(answer, data, org.timezone));
  const send: SwapCall['send'] = (sent, onDone) => {
    setError(null);
    void sent.then((answer) => {
      if (answer.ok) onDone(answer);
      else setError(textOf(answer));
    });
  };
  return { error, send };
}
