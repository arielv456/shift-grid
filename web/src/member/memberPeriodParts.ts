// The pure half of useMemberPeriod: how the member's period is put together from its live parts, and when
// it counts as loaded. Kept apart from the hook so it can be tested without Firebase.
import {
  heldOf,
  overrideOf,
  type Category,
  type HeldShift,
  type MemberPrivate,
  type MemberStateDoc,
  type OverrideDoc,
  type Override,
  type Period,
  type Post,
  type Qualification,
  type RoundState,
  type ShiftDoc,
  type ShiftTime,
} from '@shift-grid/rules';
import { readyParts, type Item, type Loaded, type Ready } from '../data/useFirestore.ts';

export type MemberPeriodData = {
  periodId: string;
  period: Period;
  shifts: Item<ShiftDoc>[];
  state: MemberStateDoc | null;
  held: HeldShift[];
  override: Override | null;
  secret: MemberPrivate | null;
  posts: Item<Post>[];
  categories: Item<Category>[];
  qualifications: Item<Qualification>[];
  adjacent: ShiftTime[];
  /** The running turns stage's state; null outside a turns stage and before its order is drawn. */
  round: RoundState | null;
};

/** A neighbour's state: a draft neighbour is the admins' and its read is denied, which means "nothing". */
export function neighbourShifts(loaded: Loaded<MemberStateDoc | null>): ShiftTime[] | null {
  if (loaded.status === 'loading') return null;
  if (loaded.status === 'error' || loaded.data === null) return [];
  return heldOf(loaded.data.items);
}

/** The neighbouring periods' shifts; null while one is still loading. */
type Adjacent = (ShiftTime[] | null)[];

export type Parts = {
  shifts: Loaded<Item<ShiftDoc>[]>;
  state: Loaded<MemberStateDoc | null>;
  override: Loaded<OverrideDoc | null>;
  secret: Loaded<MemberPrivate | null>;
  posts: Loaded<Item<Post>[]>;
  categories: Loaded<Item<Category>[]>;
  qualifications: Loaded<Item<Qualification>[]>;
  round: Loaded<RoundState | null>;
};

/**
 * The member's period once every part has arrived. The round state is waited for only in a turns stage:
 * outside one its read has no path and never arrives, and home must not wait for it; otherwise
 * home stays "loading" in every other stage.
 */
export function combine(
  chosen: Item<Period>,
  parts: Parts,
  adjacent: Adjacent,
  isTurnsStage: boolean,
): Loaded<MemberPeriodData> {
  const round: Loaded<RoundState | null> = isTurnsStage
    ? parts.round
    : { status: 'ready', data: null };
  const ready = readyParts({ ...parts, round });
  if (ready === 'error') return { status: 'error' };
  if (ready === 'loading' || adjacent.some((part) => part === null)) return { status: 'loading' };
  return { status: 'ready', data: dataOf(chosen, ready, adjacent) };
}

function dataOf(chosen: Item<Period>, ready: Ready<Parts>, adjacent: Adjacent): MemberPeriodData {
  const { state, override, ...rest } = ready;
  return {
    ...rest,
    periodId: chosen.id,
    period: chosen.data,
    state,
    held: heldOf(state?.items ?? []),
    override: overrideOf(override),
    adjacent: adjacent.flatMap((part) => part ?? []),
  };
}
