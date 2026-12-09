// Writing to the outbox. An entry is added in the same write as the change it reports, so a change
// to someone's shift can never happen without its notification. Sending is the dispatcher's work.
import type {
  DocumentReference,
  Firestore,
  Transaction,
  WriteBatch,
} from 'firebase-admin/firestore';
import { parseOutbox, TEMPLATE_RULES, type OutboxTemplate, type ShiftDoc } from '@shift-grid/rules';

/**
 * Recipients per entry. An entry is sent in one go, so a long list is split: 500 emails one after another
 * could outlast the dispatcher run, and a run killed mid-entry sends that entry again.
 */
export const OUTBOX_CHUNK = 50;
/** Firestore's code for "a document with this ID already exists". */
const ALREADY_EXISTS = 6;

export type OutboxInput = {
  template: OutboxTemplate;
  params?: Record<string, string | number | null>;
  /** Member IDs; nothing is written when the list is empty. */
  recipients: string[];
};

export type ShiftParams = {
  periodId: string;
  shiftId: string;
  postId: string;
  date: string;
  startLocal: string;
  endLocal: string;
};

type Named = Pick<ShiftDoc, 'postId' | 'date' | 'startLocal' | 'endLocal'>;

/** What a notice needs to name a shift: IDs, the date and the hours (never a name). */
export const shiftParams = (periodId: string, shiftId: string, shift: Named): ShiftParams => ({
  periodId,
  shiftId,
  postId: shift.postId,
  date: shift.date,
  startLocal: shift.startLocal,
  endLocal: shift.endLocal,
});

/** The entries for `input`, one per chunk of recipients, checked before anything is stored. */
function entriesOf(orgId: string, at: number, input: OutboxInput) {
  return chunksOf([...new Set(input.recipients)]).map((chunk) => entryOf(orgId, at, input, chunk));
}

function chunksOf(recipients: string[]): string[][] {
  const chunks: string[][] = [];
  for (let start = 0; start < recipients.length; start += OUTBOX_CHUNK) {
    chunks.push(recipients.slice(start, start + OUTBOX_CHUNK));
  }
  return chunks;
}

function entryOf(orgId: string, at: number, input: OutboxInput, recipients: string[]) {
  const entry = {
    v: 1 as const,
    orgId,
    template: input.template,
    params: input.params ?? {},
    recipients,
    sendAt: at,
    channels: [...TEMPLATE_RULES[input.template].channels],
    ...pending(),
  };
  // Refuses anything that is not a plain value before it is stored.
  parseOutbox(entry);
  return { ...entry, sendAt: new Date(at) };
}

/** A new entry's sending state: nothing tried yet. */
const pending = () => ({
  status: 'pending' as const,
  attempts: 0,
  lastError: null,
  sentAt: null,
  done: [],
});

/** Adds the entries to the writer's change; returns their references (none when there is no one to tell). */
export function addOutbox(
  writer: Transaction | WriteBatch,
  db: Firestore,
  orgId: string,
  at: number,
  input: OutboxInput,
): DocumentReference[] {
  return entriesOf(orgId, at, input).map((entry) => {
    const ref = db.collection(`orgs/${orgId}/outbox`).doc();
    writer.create(ref, entry);
    return ref;
  });
}

/**
 * Writes the entries under IDs made from `key`, each at most once: a second call with the same key finds
 * them and writes nothing. For notices the dispatcher finds by time, which a repeated run finds again.
 * One create per entry: in a batch, one existing ID would fail the others.
 */
export async function addOutboxOnce(
  db: Firestore,
  orgId: string,
  key: string,
  at: number,
  input: OutboxInput,
): Promise<number> {
  let written = 0;
  for (const [index, entry] of entriesOf(orgId, at, input).entries()) {
    const id = index === 0 ? key : `${key}-${String(index + 1)}`;
    if (await createOnce(db.doc(`orgs/${orgId}/outbox/${id}`), entry)) written += 1;
  }
  return written;
}

/** Creates the document unless it exists; true when this call wrote it. */
async function createOnce(ref: DocumentReference, data: object): Promise<boolean> {
  try {
    await ref.create(data);
    return true;
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : null;
    if (code !== ALREADY_EXISTS) throw error;
    return false;
  }
}
