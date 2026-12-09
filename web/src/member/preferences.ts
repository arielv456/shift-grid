// Marking preferences (design: M04-Preferences), the parts with no React or Firebase in them: which
// shifts the member marks, the counter, the "too few left" warning, and the save state behind the
// optimistic marks. The screen and the home card are thin wrappers around these.
import {
  own,
  preferenceShortfall,
  type Instant,
  type Preference,
  type PreferencesDoc,
  type ShiftDoc,
} from '@shift-grid/rules';
import type { Item } from '../data/useFirestore.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

/** A shift with no mark is `can`. */
export const DEFAULT_MARK: Preference = 'can';

/** The stored mark of one shift; a missing document or key is `can`. */
export function storedMark(doc: PreferencesDoc | null, shiftId: string): Preference {
  return (doc ? own(doc.byShift, shiftId) : undefined) ?? DEFAULT_MARK;
}

/**
 * The shifts the member marks — those of posts whose every required qualification the member has
 * (the rest are hidden), by start time.
 */
export function markableShifts(data: MemberPeriodData): Item<ShiftDoc>[] {
  const mine = new Set(data.secret?.qualificationIds ?? []);
  const required = new Map(
    data.posts.map((post) => [post.id, post.data.requiredQualificationIds] as const),
  );
  return data.shifts
    .filter((item) => (required.get(item.data.postId) ?? []).every((id) => mine.has(id)))
    .sort((a, b) => a.data.startsAt - b.data.startsAt || a.id.localeCompare(b.id));
}

export type DayGroup = { date: string; items: Item<ShiftDoc>[] };

/** Groups shifts already in order by their date, keeping the order. */
export function groupByDay(items: Item<ShiftDoc>[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last?.date === item.data.date) last.items.push(item);
    else groups.push({ date: item.data.date, items: [item] });
  }
  return groups;
}

/** The counter "marked {n} of {total}": a shift counts once it is anything but the default. */
export function markedCount(
  items: Item<ShiftDoc>[],
  markOf: (shiftId: string) => Preference,
): number {
  return items.filter((item) => markOf(item.id) !== DEFAULT_MARK).length;
}

export type Shortfall = { ruleId: string };

type ShortfallInput = Omit<Parameters<typeof preferenceShortfall>[0], 'shifts'> & {
  /** The shifts the member marks (qualified only). */
  items: Item<ShiftDoc>[];
};

/** The "too few left" warning, from the rules engine (`preferenceShortfall`). */
export function cannotShortfall({ items, ...rest }: ShortfallInput): Shortfall | null {
  return preferenceShortfall({
    ...rest,
    shifts: items.map((item) => ({ ...item.data, id: item.id })),
  });
}

// The save state. A tap shows its mark at once (optimistic) and sends it; one call per shift at a time,
// so answers can't arrive out of order. A tap while that shift's call runs is kept as the wanted mark and
// sent when the answer comes. A refusal drops the entry, so the screen falls back to the stored mark —
// which is also the truth when a call that got no answer did land on the server.

export type PendingMark = {
  /** What the member chose last: the mark shown. */
  wanted: Preference;
  /** What the running (or last) call sent. */
  sent: Preference;
  status: 'saving' | 'saved';
  /** The stored document's `updatedAt` at the first tap; a newer document means the server has spoken. */
  base: Instant | null;
};

export type Pending = Record<string, PendingMark>;

type Step = { pending: Pending; send: Preference | null };

/** A tap on a mark. `send` is the mark to call the server with now, if any. */
export function tapMark(
  pending: Pending,
  shiftId: string,
  mark: Preference,
  storedAt: Instant | null,
): Step {
  const entry = own(pending, shiftId);
  if (entry?.status === 'saving') {
    return { pending: { ...pending, [shiftId]: { ...entry, wanted: mark } }, send: null };
  }
  const next: PendingMark = { wanted: mark, sent: mark, status: 'saving', base: storedAt };
  return { pending: { ...pending, [shiftId]: next }, send: mark };
}

type Answered = Step & { failed: boolean };

/** The server's answer to the running call of a shift. `failed` is set when the mark was not saved. */
export function answerMark(pending: Pending, shiftId: string, isOk: boolean): Answered {
  const entry = own(pending, shiftId);
  if (!entry) return { pending, send: null, failed: !isOk };
  if (!isOk) {
    const rest = Object.fromEntries(Object.entries(pending).filter(([id]) => id !== shiftId));
    return { pending: rest, send: null, failed: true };
  }
  if (entry.wanted !== entry.sent) {
    const next: PendingMark = { ...entry, sent: entry.wanted };
    return { pending: { ...pending, [shiftId]: next }, send: entry.wanted, failed: false };
  }
  const saved: PendingMark = { ...entry, status: 'saved' };
  return { pending: { ...pending, [shiftId]: saved }, send: null, failed: false };
}

/** The mark to show: the member's own while it is saving or the listener has not caught up yet. */
export function shownMark(
  pending: Pending,
  doc: PreferencesDoc | null,
  shiftId: string,
): Preference {
  const entry = own(pending, shiftId);
  const storedAt = doc?.updatedAt ?? null;
  if (entry && (entry.status === 'saving' || entry.base === storedAt)) return entry.wanted;
  return storedMark(doc, shiftId);
}

/** Whether any call is running, for the "saving" chip. */
export const isSaving = (pending: Pending): boolean =>
  Object.values(pending).some((entry) => entry.status === 'saving');
