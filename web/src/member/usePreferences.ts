// The member's own marks: read live from their preferences document, saved one tap at a time
// through the `savePreference` callable (the client never writes). The save state is the pure
// one of preferences.ts; this hook only keeps it and makes the calls.
import { parsePreferences, type Preference, type PreferencesDoc } from '@shift-grid/rules';
import { useRef, useState } from 'react';
import { call } from '../api/call.ts';
import { actionKey, settle } from '../api/retry-ids.ts';
import { useDocument, type Loaded } from '../data/useFirestore.ts';
import { useOrg } from '../org/OrgContext.ts';
import { answerMark, shownMark, tapMark, type Pending } from './preferences.ts';

/** The member's preferences document of a period; `data` is null until they mark something. */
export function usePreferencesDoc(periodId: string): Loaded<PreferencesDoc | null> {
  const { orgId, membership } = useOrg();
  return useDocument(
    `orgs/${orgId}/periods/${periodId}/preferences/${membership.memberId}`,
    parsePreferences,
  );
}

type SaveAnswer = { ok: true } | { ok: false; code: string };

const SAVE = 'savePreference';

export type PreferenceSaver = {
  pending: Pending;
  markOf: (shiftId: string) => Preference;
  mark: (shiftId: string, mark: Preference) => void;
};

type OnFailed = (shiftId: string, code: string) => void;
type Doc = PreferencesDoc | null;

/** The marks in flight, kept in a ref too: the calls answer outside React's render, so they work on the
 * latest state, not a render's copy. */
function usePending() {
  const [pending, setPending] = useState<Pending>({});
  const latest = useRef<Pending>({});
  const update = (next: Pending): void => {
    latest.current = next;
    setPending(next);
  };
  return { pending, latest, update };
}

type Marks = ReturnType<typeof usePending>;

function useSend(periodId: string, marks: Marks, onFailed: OnFailed) {
  const { orgId } = useOrg();
  const send = (shiftId: string, mark: Preference): void => {
    const input = { periodId, shiftId, mark };
    void call<SaveAnswer>(SAVE, input, { orgId }).then((answer) => {
      // Setting a mark is idempotent, so a call that got no answer needs no kept request ID — and a
      // kept one would make a later tap back to this mark replay the old answer without writing it.
      if (!answer.ok && answer.code === 'NETWORK') settle(actionKey(SAVE, orgId, input));
      const step = answerMark(marks.latest.current, shiftId, answer.ok);
      marks.update(step.pending);
      if (!answer.ok) onFailed(shiftId, answer.code);
      if (step.send !== null) send(shiftId, step.send);
    });
  };
  return send;
}

/**
 * Optimistic marks over the stored document. `onFail` hears the shift and the code of a mark that was
 * not saved; the mark has already gone back to the stored one by then (no silent failure).
 */
export function usePreferenceSaver(periodId: string, doc: Doc, onFail: OnFailed): PreferenceSaver {
  const marks = usePending();
  const send = useSend(periodId, marks, onFail);
  return {
    pending: marks.pending,
    markOf: (shiftId) => shownMark(marks.pending, doc, shiftId),
    mark: (shiftId, mark) => {
      const step = tapMark(marks.latest.current, shiftId, mark, doc?.updatedAt ?? null);
      marks.update(step.pending);
      if (step.send !== null) send(shiftId, step.send);
    },
  };
}
