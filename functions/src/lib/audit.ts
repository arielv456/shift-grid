// The audit log. Append-only: this module only creates entries. IDs and values, never names, contact
// details or free text; names are resolved when the log is read.
import type { Firestore, Transaction, WriteBatch } from 'firebase-admin/firestore';
import { parseAudit, type AuditAction } from '@shift-grid/rules';

type Value = string | number | boolean | null;
type Values = Record<string, Value | Value[]>;

export type AuditInput = {
  action: AuditAction;
  actorUid: string;
  actorMemberId: string | null;
  periodId?: string | undefined;
  shiftId?: string | undefined;
  memberIds?: string[];
  params?: Values;
  before?: Values;
  after?: Values;
};

/** Adds an audit entry to the write that makes the change, so the two can't come apart. */
export function addAudit(
  writer: Transaction | WriteBatch,
  db: Firestore,
  orgId: string,
  at: number,
  input: AuditInput,
): void {
  const entry = auditEntry(orgId, at, input);
  // Refuses anything that is not an ID or a plain value before it reaches the log.
  parseAudit(entry);
  const ref = db.collection(`orgs/${orgId}/audit`).doc();
  writer.create(ref, { ...entry, at: new Date(at) });
}

const auditEntry = (orgId: string, at: number, input: AuditInput): Record<string, unknown> => ({
  v: 1,
  orgId,
  at,
  actorUid: input.actorUid,
  actorMemberId: input.actorMemberId,
  action: input.action,
  memberIds: input.memberIds ?? [],
  params: input.params ?? {},
  ...optionalParts(input),
});

/** The parts an entry carries only when they apply. */
const optionalParts = ({
  periodId,
  shiftId,
  before,
  after,
}: AuditInput): Record<string, unknown> => ({
  ...(periodId === undefined ? {} : { periodId }),
  ...(shiftId === undefined ? {} : { shiftId }),
  ...(before ? { before } : {}),
  ...(after ? { after } : {}),
});
