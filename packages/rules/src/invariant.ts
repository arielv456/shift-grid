/** Thrown when a condition the code relies on does not hold (AGENTS.md: used instead of `!`). */
export class InvariantError extends Error {
  override readonly name = 'InvariantError';
}

/** Asserts that `condition` is truthy; narrows its type for the compiler. */
export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new InvariantError(message);
  }
}
