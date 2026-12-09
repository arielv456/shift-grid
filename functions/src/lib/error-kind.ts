/** A failure's kind, for logs: never its message, which can echo stored values such as names. */
export const errorKind = (error: unknown): string =>
  error instanceof Error ? error.name : 'unknown';
