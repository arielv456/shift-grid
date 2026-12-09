// The outbox: one entry per event, holding a template key and plain params. The text is rendered
// per channel and locale when it is sent, so the outbox never stores a sentence or a name.
import { z } from 'zod';
import { id, instant, V } from './common.ts';
import type { NotificationGroup } from './member.ts';

/** Every event that writes to the outbox. A phase adds its events here together with their templates. */
export const OUTBOX_TEMPLATES = [
  // Changes to a member's own shift: always sent.
  'shift.cancelledByRuleChange',
  'shift.assignedByAdmin',
  'shift.removedByAdmin',
  'shift.deleted',
  'shift.moved',
  'period.yourShifts',
  // To the admins.
  'period.recurringDraft',
  'period.autoPublishFailed',
  'period.recurrenceSkipped',
  // A member left or was removed; their shifts still ahead reopened.
  'member.left',
  // An admin's "send a reminder" to members who haven't completed.
  'period.completeReminder',
  // Written by the dispatcher: a picking stage opened, or closes soon for members not complete.
  'period.stageOpened',
  'period.stageClosing',
  // Before a shift, per the org's `memberReminders`.
  'shift.reminder',
  // To the admins: shifts starting within `adminEmptyAlertsHours` still missing people.
  'admin.understaffed',
  // To the admins: someone asked to join through the org link.
  'member.joinRequest',
  // Swaps: a request to the other side; a decline or a wait for the admins, to the one who asked;
  // a request or offer that was cancelled or expired, to whoever it involved.
  'swap.request',
  'swap.declined',
  'swap.waitingForAdmin',
  'swap.cancelled',
  // A completed swap changed the member's shifts, and the admins hear of it.
  'shift.swapped',
  'admin.swapPending',
  'admin.swapDone',
  // The member whose turn starts in a turns stage; sent when the turn's clock starts.
  'turn.yours',
  // A published auto-assign draft gave the member shifts; one notice per member.
  'shift.assignedByDraft',
  // To the admins: an `auto` stage started, or ends within 2 hours, and no draft was run.
  'admin.autoNotRun',
  // To the admins: the org's own Gmail account refused its login; emails go from the system account.
  'admin.mailFailed',
] as const;
export type OutboxTemplate = (typeof OUTBOX_TEMPLATES)[number];

export const OUTBOX_CHANNELS = ['push', 'email'] as const;
export type OutboxChannel = (typeof OUTBOX_CHANNELS)[number];

/** How an event is delivered: its preference group, its channels, and how quiet time treats it. */
export type TemplateRule = {
  group: NotificationGroup;
  channels: readonly OutboxChannel[];
  /** A change to the member's own shift; its push can't be turned off. */
  isOwnShiftChange: boolean;
  /** Its push waits for the end of the org's quiet time; its email goes at once. */
  isDeferrable: boolean;
};

const BOTH = ['push', 'email'] as const;
const PUSH_ONLY = ['push'] as const;
const OWN_SHIFT: TemplateRule = {
  group: 'myShifts',
  channels: BOTH,
  isOwnShiftChange: true,
  isDeferrable: false,
};
const SWAP_NOTICE: TemplateRule = {
  group: 'swaps',
  channels: BOTH,
  isOwnShiftChange: false,
  isDeferrable: true,
};
const ADMIN_ALERT: TemplateRule = {
  group: 'admin',
  channels: BOTH,
  isOwnShiftChange: false,
  isDeferrable: false,
};

/** One row per template: a new event can't be written without deciding how it is delivered. */
export const TEMPLATE_RULES: Record<OutboxTemplate, TemplateRule> = {
  'shift.cancelledByRuleChange': OWN_SHIFT,
  'shift.assignedByAdmin': OWN_SHIFT,
  'shift.removedByAdmin': OWN_SHIFT,
  'shift.deleted': OWN_SHIFT,
  'shift.moved': OWN_SHIFT,
  // Shifts given while the period was a draft: new assignments of the member's own.
  'period.yourShifts': OWN_SHIFT,
  'period.recurringDraft': ADMIN_ALERT,
  'period.autoPublishFailed': ADMIN_ALERT,
  'period.recurrenceSkipped': ADMIN_ALERT,
  'member.left': ADMIN_ALERT,
  // Like "stage closing soon": about picking, so a member may turn it off; a reminder, so quiet time
  // doesn't hold it back.
  'period.completeReminder': {
    group: 'turns',
    channels: BOTH,
    isOwnShiftChange: false,
    isDeferrable: false,
  },
  // The one non-urgent event so far; a stage opening at night is announced in the morning.
  'period.stageOpened': {
    group: 'turns',
    channels: BOTH,
    isOwnShiftChange: false,
    isDeferrable: true,
  },
  'period.stageClosing': {
    group: 'turns',
    channels: BOTH,
    isOwnShiftChange: false,
    isDeferrable: false,
  },
  'shift.reminder': {
    group: 'myShifts',
    channels: PUSH_ONLY,
    isOwnShiftChange: false,
    isDeferrable: false,
  },
  'admin.understaffed': ADMIN_ALERT,
  'member.joinRequest': { ...ADMIN_ALERT, channels: PUSH_ONLY },
  // Swap requests and answers are not urgent: quiet time holds their push.
  'swap.request': SWAP_NOTICE,
  'swap.declined': SWAP_NOTICE,
  'swap.waitingForAdmin': SWAP_NOTICE,
  'swap.cancelled': SWAP_NOTICE,
  'shift.swapped': OWN_SHIFT,
  'admin.swapPending': { ...ADMIN_ALERT, channels: PUSH_ONLY },
  'admin.swapDone': { ...ADMIN_ALERT, channels: PUSH_ONLY },
  // A turn may be 30 minutes: the org's quiet time must not hold it back. Its own send time already
  // waits for the end of the stage's quiet hours.
  'turn.yours': {
    group: 'turns',
    channels: BOTH,
    isOwnShiftChange: false,
    isDeferrable: false,
  },
  'shift.assignedByDraft': OWN_SHIFT,
  'admin.autoNotRun': { ...ADMIN_ALERT, channels: PUSH_ONLY },
  // Push only: the account that would carry its email is the one that just failed.
  'admin.mailFailed': { ...ADMIN_ALERT, channels: PUSH_ONLY },
};

/**
 * `periods/{p}/admin/notices`: what the dispatcher already announced for a period, so each notice
 * goes once however often it looks. Written only by the dispatcher, read by admins.
 */
const notices = z.object({
  v: V,
  orgId: id,
  /** Stages whose opening was announced. */
  openedStageIds: z.array(id),
  /** Stages whose "closing soon" went to the members not complete. */
  closingStageIds: z.array(id),
  /** `shiftId:hours` pairs already in an under-staffed alert. */
  understaffed: z.array(z.string().min(1).max(160)),
  /** `stageId:start` / `stageId:late` reminders already sent for an `auto` stage nobody ran. */
  autoReminders: z.array(z.string().min(1).max(160)).default([]),
});
export type NoticesDoc = z.infer<typeof notices>;
export const parseNotices = (data: unknown): NoticesDoc => notices.parse(data);
export const emptyNotices = (orgId: string): NoticesDoc => ({
  v: 1,
  orgId,
  openedStageIds: [],
  closingStageIds: [],
  understaffed: [],
  autoReminders: [],
});

const outbox = z.object({
  v: V,
  orgId: id,
  template: z.enum(OUTBOX_TEMPLATES),
  /** IDs, dates and numbers only: whatever the template needs to be rendered later. */
  params: z.record(z.string(), z.union([z.string().max(128), z.number(), z.null()])),
  /** Member IDs. A member with no account gets nothing; that is decided when sending. */
  recipients: z.array(id).min(1),
  sendAt: instant,
  /** An open list on purpose: later channels are added without a migration. */
  channels: z.array(z.string().min(1)).min(1),
  status: z.enum(['pending', 'sent', 'failed']),
  attempts: z.number().int().min(0),
  lastError: z.string().nullable(),
  sentAt: instant.nullable(),
  /**
   * `memberId:channel` pairs already handled (sent, or skipped for good), so a retry reaches only the rest
   * and a push sent before an email failed is not sent again. Entries
   * written before the field existed start empty.
   */
  done: z.array(z.string().min(1).max(160)).default([]),
});
export type OutboxEntry = z.infer<typeof outbox>;
export const parseOutbox = (data: unknown): OutboxEntry => outbox.parse(data);
