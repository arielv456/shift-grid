// The audit entry. IDs and values only: no names, no contact details, no free text.
import { z } from 'zod';
import { id, instant, V } from './common.ts';

/** Every action that is logged. Add a value here when a new function changes org data. */
export const AUDIT_ACTIONS = [
  'org.create',
  'org.setStatus',
  'org.updateSettings',
  'org.updateRules',
  // The org's own Gmail account; the address stays out of the log (contact details).
  'org.connectMail',
  'org.disconnectMail',
  'catalogue.save',
  'catalogue.archive',
  'holiday.save',
  'invite.create',
  'invite.revoke',
  'member.requestJoin',
  'member.approve',
  'member.decline',
  'member.link',
  'member.add',
  'member.update',
  'member.setRole',
  'member.remove',
  'member.fullDelete',
  'member.leave',
  'invite.firstAdmin',
  'period.create',
  'period.update',
  'period.publish',
  'period.delete',
  'period.transition',
  'period.recur',
  'shift.save',
  'shift.delete',
  'shift.generate',
  'assignment.pick',
  'assignment.admin',
  'assignment.remove',
  'assignment.exception',
  'override.set',
  'reminder.send',
  'swap.propose',
  'swap.post',
  'swap.decline',
  'swap.cancel',
  'swap.pendingAdmin',
  'swap.complete',
  'swap.expire',
  'round.draw',
  'turn.giveUp',
  // Auto-assign drafts and the assignments a published one made.
  'draft.run',
  'draft.edit',
  'draft.discard',
  'draft.publish',
  'assignment.auto',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * An ID, a code, a date, a time or a time zone: no spaces, so a name or a sentence can't be logged
 * by mistake.
 */
const AUDIT_TEXT = /^[A-Za-z0-9_.:/+-]{0,128}$/;
const value = z.union([z.string().regex(AUDIT_TEXT), z.number(), z.boolean(), z.null()]);
const values = z.record(z.string(), z.union([value, z.array(value)]));

const audit = z.object({
  v: V,
  orgId: id,
  at: instant,
  actorUid: z.string().min(1),
  actorMemberId: id.nullable(),
  action: z.enum(AUDIT_ACTIONS),
  periodId: id.optional(),
  shiftId: id.optional(),
  memberIds: z.array(id),
  params: values,
  before: values.optional(),
  after: values.optional(),
});
export type AuditEntry = z.infer<typeof audit>;
export const parseAudit = (data: unknown): AuditEntry => audit.parse(data);
