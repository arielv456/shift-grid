// A member's two actions on a shift: pick and cancel. The server decides; the answer comes back
// whole, so the sheet can tell a place taken a second ago (`FULL`) from a rule (with its values) and from a
// failure to try again. `call` repeats a `BUSY` answer with the same request ID before it returns.
// After an ok answer the shift stays busy until the board's listeners show it.
import { call } from '../api/call.ts';
import { useActionRun, type Watched } from '../api/useActionRun.ts';
import { useCanAct } from '../data/useCanAct.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';

type Params = Record<string, string | number | null>;

export type PickAnswer =
  | { ok: true; assignmentId: string; configChanged: boolean }
  | { ok: false; code: string; ruleId?: string; params?: Params; configChanged?: boolean };

export type CancelAnswer = { ok: true } | { ok: false; code: string; params?: Params };

export type ShiftActions = {
  /** The shift whose call is running, or whose change has not reached the screen yet; one at a time. */
  busyShiftId: string | null;
  pick: (shiftId: string) => Promise<PickAnswer>;
  cancel: (shiftId: string) => Promise<CancelAnswer>;
};

const pickShift = (
  orgId: string,
  input: { periodId: string; shiftId: string; configVersion: number },
) => call<PickAnswer>('pickShift', input, { orgId });

const cancelShift = (orgId: string, input: { periodId: string; shiftId: string }) =>
  call<CancelAnswer>('cancelMyShift', input, { orgId });

/** `watched`: the listener values the change shows in (the period's shifts, the member's own state). */
export function useShiftActions(
  periodId: string,
  configVersion: number,
  watched: Watched,
): ShiftActions {
  const { orgId } = useOrg();
  const { busyId, run } = useActionRun(watched);
  return {
    busyShiftId: busyId,
    pick: (shiftId) => run(shiftId, () => pickShift(orgId, { periodId, shiftId, configVersion })),
    cancel: (shiftId) => run(shiftId, () => cancelShift(orgId, { periodId, shiftId })),
  };
}

/** What a shift's sheets act with: the period, the time, the actions and whether they are on. */
export type ShiftContext = {
  data: MemberPeriodData;
  now: number;
  actions: ShiftActions;
  isOnline: boolean;
};

export function useShiftContext(data: MemberPeriodData, now: number): ShiftContext {
  const { periodId, period, shifts, state } = data;
  const actions = useShiftActions(periodId, period.configVersion, [shifts, state]);
  const isOnline = useCanAct();
  return { data, now, actions, isOnline };
}
