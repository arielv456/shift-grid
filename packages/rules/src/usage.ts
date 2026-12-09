// The super-admin's usage snapshot: pure counting over what the nightly job read. The result
// holds numbers and dates only; uids pass through here to count active users and never come out.
import type { OrgUsage, UsageDaily } from './schema/platform.ts';
import type { Stage } from './schema/period.ts';
import type { SwapStatus } from './schema/swap.ts';
import type { MemberStatusName, Role } from './schema/common.ts';
import { addDays, instantOf, wallClock, type Instant, type LocalDate } from './time/zone.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** Product use and swaps are counted over the 30 days before the snapshot. */
export const USAGE_WINDOW_DAYS = 30;
/** "active in 7 days", and the failed-notification window. */
export const RECENT_DAYS = 7;
/** Stages a member picks in, so a first pick can be timed from the stage's start. */
const PICKING_METHODS: readonly Stage['method'][] = ['open', 'rounds'];

export type UsageMember = { uid: string | null; role: Role; status: MemberStatusName };
export type UsageShift = { headcount: number; assigned: number };
export type UsageInvite = {
  createdAt: Instant;
  kind: 'org' | 'member' | 'firstAdmin';
  uses: number;
};

export type OrgUsageInput = {
  orgId: string;
  status: 'active' | 'disabled';
  members: readonly UsageMember[];
  /** The shifts of the org's active period; `null` when none is active. */
  activePeriodShifts: readonly UsageShift[] | null;
  /** Swaps created since the earlier of the month's start and the 30-day window. */
  swaps: readonly { createdAt: Instant; status: SwapStatus }[];
  lastAdminActionAt: Instant | null;
  /** Invites created in the 30-day window. */
  invites: readonly UsageInvite[];
  /** Minutes from a picking stage's start to each member's first pick in it (`firstPickMinutes`). */
  firstPickMinutes: readonly number[];
  /** `complete` of every member state of the periods closed in the window. */
  closedPeriodStates: readonly boolean[];
  periodsPublished: number;
  periodsWithAuto: number;
  selfCancels: number;
};

export type UsageInput = {
  /** The UTC day the snapshot is for (the day before the night it runs). */
  date: LocalDate;
  now: Instant;
  orgs: readonly OrgUsageInput[];
  /** uid → the user's `lastActiveDate`, for users active in the last 30 days. */
  activeDates: ReadonlyMap<string, LocalDate>;
  failedNotifications7: number;
  integrityMismatches: number | null;
};

/** The middle value, rounded to a whole number; `null` for none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 1
      ? (sorted[middle] ?? 0)
      : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
  return Math.round(value);
}

/**
 * Minutes from the start of each picking stage that started in [from, to] to each member's first pick in
 * it. Assignments from other sources (admin, auto, swap) are not picks.
 */
export function firstPickMinutes(
  stages: readonly Pick<Stage, 'id' | 'method' | 'startsAt'>[],
  assignments: readonly UsageAssignment[],
  from: Instant,
  to: Instant,
): number[] {
  return stages
    .filter((stage) => PICKING_METHODS.includes(stage.method))
    .filter((stage) => stage.startsAt >= from && stage.startsAt <= to)
    .flatMap((stage) =>
      [...firstPicks(stage.id, assignments).values()].map((at) =>
        Math.max(0, Math.round((at - stage.startsAt) / MINUTE_MS)),
      ),
    );
}

export type UsageAssignment = {
  memberId: string;
  source: string;
  stageId: string | null;
  at: Instant;
};

/** Each member's earliest pick in the stage, in the order members first pick. */
function firstPicks(
  stageId: string,
  assignments: readonly UsageAssignment[],
): Map<string, Instant> {
  const first = new Map<string, Instant>();
  for (const assignment of assignments) {
    if (assignment.source !== 'pick' || assignment.stageId !== stageId) continue;
    const seen = first.get(assignment.memberId);
    if (seen === undefined || assignment.at < seen) first.set(assignment.memberId, assignment.at);
  }
  return first;
}

const sumOf = <T>(items: readonly T[], value: (item: T) => number): number =>
  items.reduce((total, item) => total + value(item), 0);

function activePeriodUsage(shifts: readonly UsageShift[] | null): OrgUsage['activePeriod'] {
  if (shifts === null) return null;
  return {
    places: sumOf(shifts, (shift) => shift.headcount),
    taken: sumOf(shifts, (shift) => Math.min(shift.assigned, shift.headcount)),
  };
}

/** What `orgUsage` needs beyond the org: the windows it counts in and who was active when. */
type UsageScope = {
  since7: LocalDate;
  activeDates: ReadonlyMap<string, LocalDate>;
  monthStart: Instant;
};

function memberCounts(
  org: OrgUsageInput,
  scope: UsageScope,
): Pick<OrgUsage, 'members' | 'admins' | 'noLogin' | 'active7' | 'pendingJoins'> {
  const active = org.members.filter((member) => member.status === 'active');
  const lastActive = (uid: string | null): LocalDate | undefined =>
    uid === null ? undefined : scope.activeDates.get(uid);
  return {
    members: active.length,
    admins: active.filter((member) => member.role === 'admin').length,
    noLogin: active.filter((member) => member.uid === null).length,
    active7: active.filter((member) => (lastActive(member.uid) ?? '') >= scope.since7).length,
    pendingJoins: org.members.filter((member) => member.status === 'pending').length,
  };
}

function orgUsage(org: OrgUsageInput, scope: UsageScope): OrgUsage {
  return {
    status: org.status,
    ...memberCounts(org, scope),
    activePeriod: activePeriodUsage(org.activePeriodShifts),
    swapsThisMonth: org.swaps.filter((swap) => swap.createdAt >= scope.monthStart).length,
    lastAdminActionDate:
      org.lastAdminActionAt === null ? null : wallClock(org.lastAdminActionAt, 'UTC').date,
  };
}

function usageTotals(input: UsageInput, usages: OrgUsage[]): UsageDaily['totals'] {
  return {
    orgsActive: usages.filter((usage) => usage.status === 'active').length,
    orgsDisabled: usages.filter((usage) => usage.status === 'disabled').length,
    orgsWaitingForAdmin: usages.filter((usage) => usage.admins === 0).length,
    membersWithAccount: sumOf(usages, (usage) => usage.members - usage.noLogin),
    membersNoLogin: sumOf(usages, (usage) => usage.noLogin),
    ...activeCounts(input),
  };
}

function activeCounts({
  date,
  activeDates,
}: UsageInput): Pick<UsageDaily['totals'], 'activeDay' | 'active7' | 'active30'> {
  const dates = [...activeDates.values()];
  const activeSince = (days: number): number =>
    dates.filter((day) => day >= addDays(date, 1 - days)).length;
  return {
    activeDay: activeSince(1),
    active7: activeSince(RECENT_DAYS),
    active30: activeSince(USAGE_WINDOW_DAYS),
  };
}

function usageEngagement({ orgs, now }: UsageInput): UsageDaily['engagement'] {
  const invites = orgs.flatMap((org) => org.invites.filter((invite) => invite.kind !== 'org'));
  const states = orgs.flatMap((org) => org.closedPeriodStates);
  return {
    invitesSent: invites.length,
    invitesUsed: invites.filter((invite) => invite.uses > 0).length,
    firstPickMedianMinutes: median(orgs.flatMap((org) => org.firstPickMinutes)),
    quotaMet: states.filter(Boolean).length,
    quotaMembers: states.length,
    ...swapCounts(orgs, now),
    ...orgSums(orgs),
  };
}

/** Swaps created in the 30-day window, and how many of them are done. */
function swapCounts(
  orgs: readonly OrgUsageInput[],
  now: Instant,
): Pick<UsageDaily['engagement'], 'swapsRequested' | 'swapsDone'> {
  const windowStart = now - USAGE_WINDOW_DAYS * DAY_MS;
  const inWindow = orgs.flatMap((org) => org.swaps.filter((swap) => swap.createdAt >= windowStart));
  return {
    swapsRequested: inWindow.length,
    swapsDone: inWindow.filter((swap) => swap.status === 'done').length,
  };
}

const orgSums = (
  orgs: readonly OrgUsageInput[],
): Pick<UsageDaily['engagement'], 'selfCancels' | 'periodsPublished' | 'periodsWithAuto'> => ({
  selfCancels: sumOf(orgs, (org) => org.selfCancels),
  periodsPublished: sumOf(orgs, (org) => org.periodsPublished),
  periodsWithAuto: sumOf(orgs, (org) => org.periodsWithAuto),
});

/** The snapshot for `date` from what the nightly job read. */
export function buildUsageSnapshot(input: UsageInput): UsageDaily {
  const { date, now, failedNotifications7, integrityMismatches } = input;
  const scope = usageScope(input);
  const perOrg = input.orgs.map((org) => [org.orgId, orgUsage(org, scope)] as const);
  const usages = perOrg.map(([, usage]) => usage);
  return {
    v: 1,
    date,
    computedAt: now,
    totals: usageTotals(input, usages),
    orgs: Object.fromEntries(perOrg),
    engagement: usageEngagement(input),
    operations: { failedNotifications7, integrityMismatches },
  };
}

const usageScope = ({ date, activeDates }: UsageInput): UsageScope => ({
  since7: addDays(date, 1 - RECENT_DAYS),
  activeDates,
  monthStart: instantOf(`${date.slice(0, 8)}01`, '00:00', 'UTC'),
});
