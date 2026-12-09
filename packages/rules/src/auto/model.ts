// The auto-assign MILP as CPLEX LP text, for HiGHS. The engine only writes the text and reads values
// back; the solver runs in a function.
// Shape: a binary x per candidate pair; minimums are soft (a deficit per member and rule), maximums hard
// after what the member holds; overlap and rest as one row per member and shift start (the shifts running or
// resting at that instant, an interval clique, so rows grow linearly); no-consecutive through a per-date
// indicator. The model always has a solution (nothing assigned), so the answer is a draft plus reasons.
import { effectiveRules } from '../limits.ts';
import { addDays } from '../time/zone.ts';
import { matches, type RuleSet, type Selector, type Shift } from '../types.ts';
import {
  findCandidates,
  freePlaces,
  type AutoInput,
  type AutoMember,
  type Candidates,
} from './candidates.ts';

/** Objective weights: deficits, then empty places, then preferences, then fairness. */
export const WEIGHT = { deficit: 1_000_000, place: 10_000, prefer: 100, fairness: 1 } as const;
const HOUR_MS = 3_600_000;
/** The LP format caps a line's length, so long term lists break every this many terms. */
const TERMS_PER_LINE = 20;

export type AutoModel = {
  candidates: Candidates;
  /** The LP text; variable `x{k}` is `candidates.pairs[k]`. */
  lp: string;
  size: { variables: number; rows: number };
};

type Row = { terms: string[]; sense: '<=' | '>=' | '='; rhs: number };
type Step = { name: string; cost: number };
/** What each part of the model adds: rows, and the extra variables they name. */
type Parts = { rows: Row[]; deficits: string[]; indicators: string[]; steps: Step[] };
/** One member's view of the model: the candidate pairs `mine` are indexes into `candidates.pairs`. */
type MemberScope = {
  rules: RuleSet;
  member: AutoMember;
  m: number;
  mine: number[];
  candidates: Candidates;
};

const none = (): Parts => ({ rows: [], deficits: [], indicators: [], steps: [] });

function merge(parts: Parts[]): Parts {
  return {
    rows: parts.flatMap((part) => part.rows),
    deficits: parts.flatMap((part) => part.deficits),
    indicators: parts.flatMap((part) => part.indicators),
    steps: parts.flatMap((part) => part.steps),
  };
}

const x = (k: number): string => `x${String(k)}`;
const plusX = (k: number): string => `+ ${x(k)}`;

const shiftOfPair = (candidates: Candidates, k: number): Shift | undefined =>
  candidates.shifts[candidates.pairs[k]?.shift ?? -1];

const term = (coefficient: number, name: string): string =>
  coefficient === 1
    ? `+ ${name}`
    : coefficient === -1
      ? `- ${name}`
      : `${coefficient < 0 ? '-' : '+'} ${String(Math.abs(coefficient))} ${name}`;

/** One member's candidate pair indexes. */
function pairsByMember(candidates: Candidates): number[][] {
  const byMember: number[][] = candidates.members.map(() => []);
  candidates.pairs.forEach((pair, k) => byMember[pair.member]?.push(k));
  return byMember;
}

function placeRows(candidates: Candidates): Row[] {
  const byShift: string[][] = candidates.shifts.map(() => []);
  candidates.pairs.forEach((pair, k) => byShift[pair.shift]?.push(plusX(k)));
  return byShift.flatMap((terms, index) => {
    const shift = candidates.shifts[index];
    return shift && terms.length > freePlaces(shift)
      ? [{ terms, sense: '<=' as const, rhs: freePlaces(shift) }]
      : [];
  });
}

/** The member's total and quota limits, after their override. */
function limitsOf(rules: RuleSet, member: AutoMember) {
  const effective = effectiveRules(rules, member.override);
  const total = { id: 't', selector: null as Selector | null, ...effective.total };
  return [total, ...effective.quotas.map((quota, q) => ({ ...quota, id: `q${String(q)}` }))];
}
type Limit = ReturnType<typeof limitsOf>[number];

const maxRows = (terms: string[], max: number | null, held: number): Row[] =>
  max !== null && terms.length > max - held
    ? [{ terms, sense: '<=', rhs: Math.max(0, max - held) }]
    : [];

/** A minimum is soft: the deficit variable takes up what the member cannot reach. */
const minRows = (terms: string[], need: number, deficit: string): Row[] =>
  need > 0 ? [{ terms: [...terms, `+ ${deficit}`], sense: '>=', rhs: need }] : [];

/** One limit for one member: its maximum after what they hold, its minimum as a deficit. */
function limitParts(scope: MemberScope, limit: Limit): Parts {
  const fits = (categoryIds: string[]): boolean =>
    limit.selector === null || matches(limit.selector, categoryIds);
  const held = scope.member.held.filter((shift) => fits(shift.categoryIds)).length;
  const terms = scope.mine
    .filter((k) => fits(shiftOfPair(scope.candidates, k)?.categoryIds ?? []))
    .map(plusX);
  if (terms.length === 0) return none();
  const deficit = `d${String(scope.m)}_${limit.id}`;
  const below = minRows(terms, (limit.min ?? 0) - held, deficit);
  const rows = [...maxRows(terms, limit.max, held), ...below];
  return { ...none(), rows, deficits: below.length > 0 ? [deficit] : [] };
}

type Timed = { k: number; shift: Shift };

function timedPairs(scope: MemberScope): Timed[] {
  return scope.mine
    .map((k) => ({ k, shift: shiftOfPair(scope.candidates, k) }))
    .filter((item): item is Timed => item.shift !== undefined)
    .sort((a, b) => a.shift.startsAt - b.shift.startsAt || a.k - b.k);
}

/** Overlap and rest (11–12): at each candidate's start, at most one of the shifts running or resting. */
function timeParts(scope: MemberScope): Parts {
  const cliques = busyCliques(timedPairs(scope), scope.rules.restHours * HOUR_MS);
  const rows = cliques.map((clique): Row => ({
    terms: clique.map((item) => plusX(item.k)),
    sense: '<=',
    rhs: 1,
  }));
  return { ...none(), rows };
}

/** The distinct sets of two or more pairs running or resting at once, in order of first anchor. */
function busyCliques(items: Timed[], restMs: number): Timed[][] {
  const busyAt = ({ shift }: Timed, at: number): boolean =>
    shift.startsAt <= at && at < shift.endsAt + restMs;
  const byKey = new Map<string, Timed[]>();
  for (const { shift: anchor } of items) {
    const clique = items.filter((item) => busyAt(item, anchor.startsAt));
    if (clique.length >= 2) byKey.set(clique.map((item) => item.k).join(','), clique);
  }
  return [...byKey.values()];
}

function pairsByDate(scope: MemberScope, selector: Selector): Map<string, number[]> {
  const byDate = new Map<string, number[]>();
  for (const k of scope.mine) {
    const shift = shiftOfPair(scope.candidates, k);
    if (shift && matches(selector, shift.categoryIds))
      byDate.set(shift.date, [...(byDate.get(shift.date) ?? []), k]);
  }
  return byDate;
}

/** y ≥ every x of the day: the indicator is 1 when any selector shift that day is drafted. */
function linkDay(out: Parts, indicator: string, pairs: number[]): void {
  if (out.indicators.includes(indicator)) return;
  out.indicators.push(indicator);
  for (const k of pairs)
    out.rows.push({ terms: [plusX(k), `- ${indicator}`], sense: '<=', rhs: 0 });
}

function noConsecutiveParts(scope: MemberScope, selector: Selector, r: number): Parts {
  const name = (date: string): string =>
    `y${String(scope.m)}_${String(r)}_${date.replaceAll('-', '')}`;
  const byDate = pairsByDate(scope, selector);
  const out = none();
  for (const date of [...byDate.keys()].sort()) {
    const next = addDays(date, 1);
    if (!byDate.has(next)) continue;
    for (const day of [date, next]) linkDay(out, name(day), byDate.get(day) ?? []);
    out.rows.push({ terms: [`+ ${name(date)}`, `+ ${name(next)}`], sense: '<=', rhs: 1 });
  }
  return out;
}

/** No-consecutive (13): y = "a selector shift on this date"; two consecutive dates never both. */
const consecutiveParts = (scope: MemberScope): Parts =>
  merge(scope.rules.noConsecutive.map((rule, r) => noConsecutiveParts(scope, rule.selector, r)));

/**
 * Fairness: the member's k-th shift of the period costs k, held ones included, so a shift goes
 * to the member with fewer first. Step l{m}_{i} is the i-th drafted shift; rising costs fill them in order.
 */
function stepParts({ rules, member, m, mine }: MemberScope): Parts {
  const max = effectiveRules(rules, member.override).total.max;
  const held = member.held.length;
  const room = Math.min(mine.length, max === null ? mine.length : Math.max(0, max - held));
  const steps = Array.from({ length: room }, (_, i) => ({
    name: `l${String(m)}_${String(i + 1)}`,
    cost: held + i + 1,
  }));
  if (steps.length === 0) return { ...none(), steps };
  const terms = [...steps.map((step) => `+ ${step.name}`), ...mine.map((k) => `- ${x(k)}`)];
  return { ...none(), rows: [{ terms, sense: '=', rhs: 0 }], steps };
}

function memberParts(scope: MemberScope): Parts {
  const limits = merge(limitsOf(scope.rules, scope.member).map((l) => limitParts(scope, l)));
  return merge([limits, timeParts(scope), stepParts(scope), consecutiveParts(scope)]);
}

function objective(candidates: Candidates, { deficits, steps }: Parts): string[] {
  const terms = candidates.pairs.map((pair, k) =>
    term(-(WEIGHT.place + (pair.isPreferred ? WEIGHT.prefer : 0)), x(k)),
  );
  return [
    ...deficits.map((name) => term(WEIGHT.deficit, name)),
    ...terms,
    ...steps.map((step) => term(WEIGHT.fairness * step.cost, step.name)),
  ];
}

const lines = (terms: string[]): string => {
  const out: string[] = [];
  for (let i = 0; i < terms.length; i += TERMS_PER_LINE)
    out.push(` ${terms.slice(i, i + TERMS_PER_LINE).join(' ')}`);
  return out.join('\n');
};

const rowText = (row: Row, i: number): string =>
  ` c${String(i)}:\n${lines(row.terms)}\n ${row.sense} ${String(row.rhs)}`;

function lpText(candidates: Candidates, parts: Parts): string {
  const bounded = [...parts.indicators, ...parts.steps.map((step) => step.name)];
  return [
    'Minimize',
    ` obj:\n${lines(objective(candidates, parts))}`,
    'Subject To',
    ...parts.rows.map(rowText),
    'Bounds',
    ...bounded.map((name) => ` 0 <= ${name} <= 1`),
    'Binary',
    lines(candidates.pairs.map((_, k) => x(k))),
    'End',
  ].join('\n');
}

export function buildModel(input: AutoInput): AutoModel {
  const candidates = findCandidates(input);
  const byMember = pairsByMember(candidates);
  const parts = merge([
    { ...none(), rows: placeRows(candidates) },
    ...candidates.members.map((member, m) =>
      memberParts({ rules: input.rules, member, m, mine: byMember[m] ?? [], candidates }),
    ),
  ]);
  const extra = parts.deficits.length + parts.indicators.length + parts.steps.length;
  const size = { variables: candidates.pairs.length + extra, rows: parts.rows.length };
  return { candidates, lp: lpText(candidates, parts), size };
}
