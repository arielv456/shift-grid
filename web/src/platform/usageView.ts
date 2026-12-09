// What the usage screen draws from the snapshots and the live org list: pure, so the
// numbers on the screen are tested apart from the listeners.
import type { OrgUsage, UsageDaily } from '@shift-grid/rules';

/** The live org list (`listOrgs`): name, status and the counts that are live on the usage screen. */
export type LiveOrg = {
  orgId: string;
  name: string;
  status: 'active' | 'disabled';
  activeMembers: number;
  pendingJoins: number;
};

export type OrgTotals = { total: number; active: number; disabled: number; waiting: number };

/** Live org counts; an active org with no member yet is waiting for its first admin. */
export function orgTotals(orgs: readonly LiveOrg[]): OrgTotals {
  const active = orgs.filter((org) => org.status === 'active');
  return {
    total: orgs.length,
    active: active.length,
    disabled: orgs.length - active.length,
    waiting: active.filter((org) => org.activeMembers === 0).length,
  };
}

/** Whole percent of a part, 0 for an empty whole. */
export function percent(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 100);
}

/** Users active per day, oldest first, from snapshots in any order. */
export function activeSeries(snapshots: readonly UsageDaily[]): { date: string; count: number }[] {
  return [...snapshots]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((snapshot) => ({ date: snapshot.date, count: snapshot.totals.activeDay }));
}

/** The newest snapshot, or null before the first night. */
export function latest(snapshots: readonly UsageDaily[]): UsageDaily | null {
  return snapshots.reduce<UsageDaily | null>(
    (best, snapshot) => (best === null || snapshot.date > best.date ? snapshot : best),
    null,
  );
}

export type OrgRowView = { live: LiveOrg; usage: OrgUsage | null };

/** One row per live org, in the live list's order, with that org's numbers from the snapshot if any. */
export function orgRows(orgs: readonly LiveOrg[], snapshot: UsageDaily | null): OrgRowView[] {
  return orgs.map((live) => ({ live, usage: snapshot?.orgs[live.orgId] ?? null }));
}

/** Points of a line chart in a `width × height` box, oldest on the left; flat when every value is 0. */
export function chartPoints(values: readonly number[], width: number, height: number): string {
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  return values
    .map(
      (value, index) =>
        `${String(Math.round(index * step))},${String(Math.round(height - (value / max) * height))}`,
    )
    .join(' ');
}
