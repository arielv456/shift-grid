// Everything the admin's overview and gap filling read, live: the periods for the
// picker, the chosen period's shifts, every member state and override in it, the active members with their
// qualifications and restrictions, feasibility and the kept exceptions, the catalogue names, and each
// member's shifts in the neighbouring periods. Admins only: the Rules refuse these lists to members.
import {
  currentPeriod,
  heldOf,
  overrideOf,
  parseCategory,
  parseFeasibility,
  parseMember,
  parseMemberPrivate,
  parseMemberState,
  parseOverride,
  parsePost,
  parseQualification,
  parseShift,
  parseViolationsDoc,
  type Category,
  type FeasibilityDoc,
  type MemberDoc,
  type MemberPrivate,
  type MemberStateDoc,
  type Override,
  type OverrideDoc,
  type Period,
  type Post,
  type Qualification,
  type ShiftDoc,
  type ShiftTime,
  type ViolationsDoc,
} from '@shift-grid/rules';
import { where } from 'firebase/firestore';
import {
  LIST_LIMIT,
  useCollection,
  useDocument,
  type Item,
  readyParts,
  type Loaded,
  type Ready,
} from '../../data/useFirestore.ts';
import { usePeriods } from '../../data/usePeriods.ts';
import { LOCALE } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';

export type AdminPeriodData = {
  /** Every period, newest first, for the picker. */
  periods: Item<Period>[];
  periodId: string;
  period: Period;
  shifts: Item<ShiftDoc>[];
  /** The list stopped at its limit, so totals would be wrong: the screen says so. */
  isTruncated: boolean;
  states: Map<string, MemberStateDoc>;
  overrides: Map<string, Override>;
  /** Active members, by name. */
  members: Item<MemberDoc>[];
  secrets: Map<string, MemberPrivate>;
  feasibility: FeasibilityDoc | null;
  violations: ViolationsDoc | null;
  posts: Item<Post>[];
  categories: Item<Category>[];
  qualifications: Item<Qualification>[];
  /** Each member's shifts in the period before and after. */
  adjacent: Map<string, ShiftTime[]>;
};

type PeriodParts = {
  shifts: Loaded<Item<ShiftDoc>[]>;
  states: Loaded<Item<MemberStateDoc>[]>;
  overrides: Loaded<Item<OverrideDoc>[]>;
  feasibility: Loaded<FeasibilityDoc | null>;
  violations: Loaded<ViolationsDoc | null>;
};

type OrgParts = {
  members: Loaded<Item<MemberDoc>[]>;
  secrets: Loaded<Item<MemberPrivate>[]>;
  posts: Loaded<Item<Post>[]>;
  categories: Loaded<Item<Category>[]>;
  qualifications: Loaded<Item<Qualification>[]>;
};

type Near = Loaded<Item<MemberStateDoc>[]> | null;
type Parts = PeriodParts & OrgParts & { prev: Near; next: Near };

function byMember<T, U>(items: Item<T>[] | null, map: (data: T) => U): Map<string, U> {
  return new Map((items ?? []).map((item) => [item.id, map(item.data)]));
}

function adjacentOf(lists: (Item<MemberStateDoc>[] | null)[]): Map<string, ShiftTime[]> {
  const found = new Map<string, ShiftTime[]>();
  for (const item of lists.flatMap((list) => list ?? [])) {
    found.set(item.id, [...(found.get(item.id) ?? []), ...heldOf(item.data.items)]);
  }
  return found;
}

/** The period the overview opens on: the one running now or next, else the newest (a draft too). */
function defaultPeriod(
  periods: Item<Period>[],
  timeZone: string,
  now: number,
): Item<Period> | null {
  return currentPeriod(periods, timeZone, now) ?? periods[0] ?? null;
}

function useChosen(periodId: string | null, now: number, isStrict: boolean) {
  const { orgId, org } = useOrg();
  const periods = usePeriods(orgId);
  const list = periods.status === 'ready' ? periods.data : [];
  const found = list.find((item) => item.id === periodId) ?? null;
  const chosen = found ?? (isStrict ? null : defaultPeriod(list, org.timezone, now));
  return { orgPath: `orgs/${orgId}`, periods, list, chosen };
}

function usePeriodParts(base: string | null): PeriodParts {
  return {
    shifts: useCollection(base && `${base}/shifts`, parseShift),
    states: useCollection(base && `${base}/memberStates`, parseMemberState),
    overrides: useCollection(base && `${base}/overrides`, parseOverride),
    feasibility: useDocument(base && `${base}/admin/feasibility`, parseFeasibility),
    violations: useDocument(base && `${base}/admin/violations`, parseViolationsDoc),
  };
}

const ACTIVE = [where('status', '==', 'active')];

function useOrgParts(orgPath: string): OrgParts {
  return {
    members: useCollection(`${orgPath}/members`, parseMember, ACTIVE, 'active'),
    secrets: useCollection(`${orgPath}/memberPrivate`, parseMemberPrivate),
    posts: useCollection(`${orgPath}/posts`, parsePost),
    categories: useCollection(`${orgPath}/categories`, parseCategory),
    qualifications: useCollection(`${orgPath}/qualifications`, parseQualification),
  };
}

/** A neighbouring period's member states; null when there is no such period. */
function useNear(orgPath: string, periodId: string | null | undefined): Near {
  const path = periodId ? `${orgPath}/periods/${periodId}/memberStates` : null;
  const loaded = useCollection(path, parseMemberState);
  return path === null ? null : loaded;
}

function useParts(orgPath: string, chosen: Item<Period> | null): Parts {
  return {
    ...usePeriodParts(chosen ? `${orgPath}/periods/${chosen.id}` : null),
    ...useOrgParts(orgPath),
    prev: useNear(orgPath, chosen?.data.prevPeriodId),
    next: useNear(orgPath, chosen?.data.nextPeriodId),
  };
}

const overridesOf = (items: Item<OverrideDoc>[]): Map<string, Override> =>
  new Map(
    items.flatMap((item) => {
      const override = overrideOf(item.data);
      return override ? [[item.id, override] as const] : [];
    }),
  );

const activeMembers = (items: Item<MemberDoc>[]): Item<MemberDoc>[] =>
  items
    .filter((item) => !item.data.archived)
    .sort((a, b) => a.data.displayName.localeCompare(b.data.displayName, LOCALE));

function toData(list: Item<Period>[], chosen: Item<Period>, ready: Ready<Parts>): AdminPeriodData {
  const { prev, next, states, overrides, members, secrets, ...rest } = ready;
  return {
    ...rest,
    periods: list,
    periodId: chosen.id,
    period: chosen.data,
    isTruncated: rest.shifts.length >= LIST_LIMIT,
    states: byMember(states, (state) => state),
    overrides: overridesOf(overrides),
    members: activeMembers(members),
    secrets: byMember(secrets, (secret) => secret),
    adjacent: adjacentOf([prev, next]),
  };
}

/**
 * `periodId` is the one the admin picked (null: the default); `data` is null when there is no period.
 * `isStrict`: the id comes from the address (a period's page), so an unknown id finds nothing
 * rather than falling back to another period's numbers.
 */
export function useAdminPeriod(
  periodId: string | null,
  now: number,
  isStrict = false,
): Loaded<AdminPeriodData | null> {
  const { orgPath, periods, list, chosen } = useChosen(periodId, now, isStrict);
  const parts = useParts(orgPath, chosen);
  if (periods.status !== 'ready') return periods;
  if (!chosen) return { status: 'ready', data: null };
  const ready = readyParts(parts);
  if (ready === 'error' || ready === 'loading') return { status: ready };
  return { status: 'ready', data: toData(list, chosen, ready) };
}
