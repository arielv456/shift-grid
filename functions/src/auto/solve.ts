// Running the auto-assign model: the engine writes the LP, HiGHS solves it here, the engine reads the
// draft back. Only functions run the solver.
import loadHighs from 'highs';
import {
  buildModel,
  readDraft,
  validateDraft,
  type AutoInput,
  type Draft,
  type SolverOutput,
} from '@shift-grid/rules';

/**
 * A load test proved the best draft for 200 × 500 in 9–21 s in a 2 GiB function. At a 10 s limit the
 * solver overran by up to 10 s while finishing a step; the calling function's timeout allows for that.
 */
export const SOLVER_TIME_LIMIT_SECONDS = 30;

/**
 * HiGHS defaults otherwise (presolve included: the better worst case in the load test). The objective is integer, so
 * an absolute gap below 1 proves the best value. HiGHS follows the same path for the same LP text, so an
 * optimal solve repeats; a solve cut short depends on the machine's speed.
 */
const OPTIONS = {
  time_limit: SOLVER_TIME_LIMIT_SECONDS,
  mip_rel_gap: 0,
  mip_abs_gap: 0.99,
} as const;

export type SolveStats = { variables: number; rows: number; buildMs: number; solveMs: number };

export class SolverError extends Error {
  constructor(readonly status: string) {
    super(`HiGHS ended with status "${status}"`);
  }
}

/**
 * A fresh solver every run: HiGHS keeps its WebAssembly memory after a solve, and a reused one was seen to grow
 * by ~200 MB a run.
 */
export async function solveDraft(
  input: AutoInput,
  clock: () => number = () => performance.now(),
): Promise<{ draft: Draft; stats: SolveStats }> {
  const started = clock();
  const model = buildModel(input);
  const built = clock();
  const output = model.candidates.pairs.length > 0 ? await solve(model.lp) : NOTHING_TO_SOLVE;
  const timing = { buildMs: Math.round(built - started), solveMs: Math.round(clock() - built) };
  const draft = validateDraft(input, readDraft(input, model, output));
  return { draft, stats: { ...model.size, ...timing } };
}

/** No candidate pairs: an empty draft, as optimal as it gets. */
const NOTHING_TO_SOLVE: SolverOutput = { status: 'optimal', values: {} };

async function solve(lp: string): Promise<SolverOutput> {
  const highs = await loadHighs();
  const solution = highs.solve(lp, OPTIONS);
  if (solution.Status !== 'Optimal' && solution.Status !== 'Time limit reached') {
    throw new SolverError(solution.Status);
  }
  // The package types a column as `any` in one branch of its union; read the one number we need.
  const columns: Record<string, { Primal?: unknown }> = solution.Columns;
  const status = solution.Status === 'Optimal' ? 'optimal' : 'timeLimit';
  return { status, values: Object.fromEntries(Object.entries(columns).map(valueOf)) };
}

const valueOf = ([name, { Primal }]: [string, { Primal?: unknown }]): [string, number] => [
  name,
  typeof Primal === 'number' ? Primal : 0,
];
