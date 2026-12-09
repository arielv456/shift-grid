/** Flattens nested messages into the dotted keys @formatjs expects. */
export function flattenMessages(messages: object, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(messages) as [string, unknown][]) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out[path] = value;
    else if (typeof value === 'object' && value !== null) {
      Object.assign(out, flattenMessages(value, path));
    }
  }
  return out;
}
