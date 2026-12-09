// An admin adds a date to the holiday calendar, or switches a date on or off. The yearly fill
// never overwrites these: it only adds dates that have no document (fill.ts).
import type { DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import { isCalendarDate, localDate, name, parseHoliday } from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs } from '../lib/acting.ts';
import { finish, withMember, type Answer, type MemberContext } from '../lib/callable.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { recomputeCategories } from '../periods/calendar.ts';

/** A real calendar date: the pattern alone would let 31 February through. */
const date = localDate.refine(isCalendarDate);

export type SaveHolidayAnswer = Answer<object, 'NAME_REQUIRED'>;

const holidayInput = z.object({
  date,
  enabled: z.boolean(),
  /** Needed only for a date the calendar does not have yet. */
  name: name.optional(),
  kind: z.enum(['erev', 'chag']).default('chag'),
});
type HolidayInput = z.infer<typeof holidayInput>;

/** Switches a known date on or off, or adds a new one; a new date needs a name. */
function saveIn(saving: Saving, snap: DocumentSnapshot): SaveHolidayAnswer {
  const { transaction, context, input } = saving;
  if (snap.exists) {
    switchHoliday(saving, snap);
  } else if (input.name === undefined) {
    return { ok: false, code: 'NAME_REQUIRED' };
  } else {
    addHoliday(saving, snap, input.name);
  }
  const params = { date: input.date, enabled: input.enabled, isNew: !snap.exists };
  auditAs(actingIn(transaction, context), { action: 'holiday.save', params });
  return finish(transaction, context, { ok: true });
}

/** One save: the admin's transaction and what they asked. */
type Saving = { transaction: Transaction; context: MemberContext; input: HolidayInput };

/** A known date: switched on or off; only a manual date is renamed. */
function switchHoliday({ transaction, input }: Saving, snap: DocumentSnapshot): void {
  const isManual = parseHoliday(snap.data()).source === 'manual';
  const rename = input.name !== undefined && isManual ? { name: input.name } : {};
  transaction.update(snap.ref, { enabled: input.enabled, ...rename });
}

function addHoliday(saving: Saving, snap: DocumentSnapshot, name: string): void {
  const { context, input } = saving;
  saving.transaction.create(snap.ref, {
    v: 1,
    orgId: context.orgId,
    date: input.date,
    name,
    kind: input.kind,
    source: 'manual',
    enabled: input.enabled,
  });
}

export const saveHoliday = withMember('admin', {
  input: holidayInput,
  rateLimit: GENERAL_LIMIT,
  handler: async (context, input): Promise<SaveHolidayAnswer> => {
    const { db } = context.deps;
    const ref = db.doc(`orgs/${context.orgId}/holidays/${input.date}`);
    const answer = await db.runTransaction(async (transaction): Promise<SaveHolidayAnswer> =>
      saveIn({ transaction, context, input }, await transaction.get(ref)),
    );
    // The categories of shifts around this date follow the calendar.
    if (answer.ok) await recomputeCategories(db, context.org, context.deps.now());
    return answer;
  },
});
