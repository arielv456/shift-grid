// Sending one outbox entry. Fake senders stand in for FCM and Gmail. Only this file's own
// entries are delivered (deliverOne by reference): the cross-org batch (sendDue) would also send entries
// other test files leave in the shared emulator. Runs with `npm run test:emulator`.
import { parseOutbox, RETRY_DELAYS_MS, type OutboxTemplate } from '@shift-grid/rules';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addOutbox } from '../../src/lib/outbox.ts';
import {
  deliverOne,
  type NotifyDeps,
  type PushMessage,
  type PushOutcome,
} from '../../src/notify/deliver.ts';
import type { EmailText } from '../../src/notify/render.ts';
import { emailCounterPath, sendDue } from '../../src/notify/send-due.ts';
import { fakeMail } from '../fake-mail.ts';
import { createWorld, seedMember, seedOrg, type SeededOrg, type Who, type World } from './world.ts';

const NOW = Date.UTC(2030, 4, 10, 9); // 12:00 in the org's zone: outside quiet time.
// What every writer of a shift notice stores (assignments.ts, shifts.ts, assign.ts).
const SHIFT = {
  periodId: 'p1',
  shiftId: 's1',
  postId: 'post1',
  date: '2030-05-12',
  startLocal: '22:00',
  endLocal: '06:00',
};

let world: World;
let org: SeededOrg;
let other: SeededOrg;
let crew: Record<'ada' | 'ben' | 'cal', { who: Who; memberId: string }>;
let pushes: PushMessage[];
let emails: { to: string; email: EmailText }[];
let outcome: (message: PushMessage) => PushOutcome;

const deps = (overrides: Partial<NotifyDeps> = {}): NotifyDeps => ({
  sendPush: (messages) => {
    pushes.push(...messages);
    return Promise.resolve(messages.map((message) => outcome(message)));
  },
  sendEmail: (to, email) => {
    emails.push({ to, email });
    return Promise.resolve();
  },
  mail: fakeMail(),
  siteOrigin: 'https://example.test',
  ...overrides,
});

async function addDevice(who: Who, deviceId: string): Promise<void> {
  await world.db.doc(`users/${who.uid}/devices/${deviceId}`).set({
    v: 1,
    installationId: `fid-${deviceId}`,
    platform: 'android',
    createdAt: new Date(NOW),
    lastSeenAt: new Date(NOW),
  });
}

async function write(
  template: OutboxTemplate,
  recipients: string[],
  params: Record<string, string | number> = SHIFT,
  target = org,
): Promise<FirebaseFirestore.DocumentReference> {
  const batch = world.db.batch();
  const [ref] = addOutbox(batch, world.db, target.orgId, NOW, { template, params, recipients });
  if (ref === undefined) throw new Error('no outbox entry');
  await batch.commit();
  return ref;
}

const read = async (ref: FirebaseFirestore.DocumentReference) =>
  parseOutbox((await ref.get()).data());

const setPrefs = (memberId: string, prefs: Record<string, { push: boolean; email: boolean }>) =>
  world.db.doc(`orgs/${org.orgId}/memberPrivate/${memberId}`).update({ notificationPrefs: prefs });

beforeAll(async () => {
  world = await createWorld();
  org = await seedOrg(world, 'notify');
  other = await seedOrg(world, 'notify-other');
  crew = {
    ada: await seedMember(world, org, 'ada'),
    ben: await seedMember(world, org, 'ben'),
    cal: await seedMember(world, org, 'cal'),
  };
  await addDevice(crew.ada.who, 'ada-phone');
  await addDevice(crew.ben.who, 'ben-phone');
  await addDevice(org.admin, 'admin-phone');
});

afterAll(() => world.close());

beforeEach(() => {
  pushes = [];
  emails = [];
  outcome = () => 'sent';
});

describe('deliverOne', () => {
  it('pushes and emails a change to a member own shift, then marks it sent', async () => {
    const ref = await write('shift.assignedByAdmin', [crew.ada.memberId]);
    const result = await deliverOne(world.db, ref, NOW, deps(), 0);
    expect(result).toEqual({ status: 'sent', emailsSent: 1 });
    expect(pushes.map((push) => push.installationId)).toEqual(['fid-ada-phone']);
    expect(pushes[0]?.link).toBe(`https://example.test/o/${org.orgId}`);
    expect(emails.map((item) => item.to)).toEqual([crew.ada.who.email]);
    const stored = await read(ref);
    expect(stored).toMatchObject({ status: 'sent', sentAt: NOW, attempts: 0 });
    expect(stored.done.sort()).toEqual([`${crew.ada.memberId}:email`, `${crew.ada.memberId}:push`]);
  });

  it('sends once when two runs reach the same entry', async () => {
    const ref = await write('shift.deleted', [crew.ada.memberId]);
    const [first, second] = await Promise.all([
      deliverOne(world.db, ref, NOW, deps(), 0),
      deliverOne(world.db, ref, NOW, deps(), 0),
    ]);
    expect([first.status, second.status].sort()).toEqual(['notClaimed', 'sent']);
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(1);
  });

  it('still pushes a change to the member own shift with every switch off', async () => {
    await setPrefs(crew.ben.memberId, { myShifts: { push: false, email: false } });
    const ref = await write('shift.moved', [crew.ben.memberId]);
    await deliverOne(world.db, ref, NOW, deps(), 0);
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(0);
    await setPrefs(crew.ben.memberId, {});
  });

  it('sends no email to a member who turned it off for the group', async () => {
    await setPrefs(crew.ben.memberId, { turns: { push: true, email: false } });
    const ref = await write('period.completeReminder', [crew.ben.memberId], { periodId: 'p1' });
    await deliverOne(world.db, ref, NOW, deps(), 0);
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(0);
    expect((await read(ref)).status).toBe('sent');
    await setPrefs(crew.ben.memberId, {});
  });

  it('retries only the failed channel, after 1 minute', async () => {
    outcome = () => 'failed';
    const ref = await write('shift.removedByAdmin', [crew.ada.memberId]);
    expect((await deliverOne(world.db, ref, NOW, deps(), 0)).status).toBe('retry');
    const waiting = await read(ref);
    expect(waiting).toMatchObject({ status: 'pending', attempts: 1, lastError: 'sendFailed' });
    expect(waiting.sendAt).toBe(NOW + (RETRY_DELAYS_MS[0] ?? 0));
    expect(waiting.done).toEqual([`${crew.ada.memberId}:email`]);

    outcome = () => 'sent';
    expect((await deliverOne(world.db, ref, NOW, deps(), 0)).status).toBe('notClaimed');
    const later = waiting.sendAt;
    expect((await deliverOne(world.db, ref, later, deps(), 0)).status).toBe('sent');
    expect(pushes).toHaveLength(2);
    expect(emails).toHaveLength(1);
  });

  it('retries when the push service itself is down, then gives up', async () => {
    const down = deps({ sendPush: () => Promise.reject(new Error('unavailable')) });
    const ref = await write('shift.moved', [crew.ada.memberId]);
    let clock = NOW;
    const statuses: string[] = [];
    for (let run = 0; run < 4; run += 1) {
      statuses.push((await deliverOne(world.db, ref, clock, down, 0)).status);
      clock = (await read(ref)).sendAt;
    }
    expect(statuses).toEqual(['retry', 'retry', 'retry', 'failed']);
  });

  it('does not push again when only the email failed', async () => {
    const ref = await write('shift.deleted', [crew.ada.memberId]);
    const noMail = deps({ sendEmail: () => Promise.reject(new Error('smtp')) });
    expect((await deliverOne(world.db, ref, NOW, noMail, 0)).status).toBe('retry');
    const later = (await read(ref)).sendAt;
    expect((await deliverOne(world.db, ref, later, deps(), 0)).status).toBe('sent');
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(1);
  });

  it('closes an entry whose runs kept dying before recording a result', async () => {
    const ref = await write('shift.deleted', [crew.ada.memberId]);
    await ref.update({ attempts: RETRY_DELAYS_MS.length + 1 });
    expect((await deliverOne(world.db, ref, NOW, deps(), 0)).status).toBe('failed');
    expect(await read(ref)).toMatchObject({ status: 'failed', lastError: 'abandoned' });
    expect(pushes).toHaveLength(0);
  });

  it('holds a stage-opened push until quiet time ends, emailing at once', async () => {
    // 23:30 in the org's zone (UTC+3 in May); the org's quiet time is 23:00–07:00.
    const night = Date.UTC(2030, 4, 10, 20, 30);
    const morning = Date.UTC(2030, 4, 11, 4);
    const params = { periodId: 'p1', stageId: 's1', date: '2030-05-12', time: '12:00' };
    const ref = await write('period.stageOpened', [crew.ada.memberId], params);
    expect((await deliverOne(world.db, ref, night, deps(), 0)).status).toBe('deferred');
    expect(pushes).toHaveLength(0);
    expect(emails).toHaveLength(1);
    expect(await read(ref)).toMatchObject({ status: 'pending', sendAt: morning, attempts: 0 });
    expect((await deliverOne(world.db, ref, morning, deps(), 0)).status).toBe('sent');
    expect(pushes).toHaveLength(1);
    expect(emails).toHaveLength(1);
  });

  it('gives up after the third retry', async () => {
    outcome = () => 'failed';
    const ref = await write('shift.cancelledByRuleChange', [crew.ada.memberId]);
    let clock = NOW;
    const statuses: string[] = [];
    for (let run = 0; run < 4; run += 1) {
      statuses.push((await deliverOne(world.db, ref, clock, deps(), 0)).status);
      clock = (await read(ref)).sendAt;
    }
    expect(statuses).toEqual(['retry', 'retry', 'retry', 'failed']);
    expect(await read(ref)).toMatchObject({ status: 'failed', attempts: 4 });
  });

  it('deletes a device whose installation is no longer registered', async () => {
    await addDevice(crew.cal.who, 'cal-old');
    outcome = () => 'unregistered';
    const ref = await write('shift.assignedByAdmin', [crew.cal.memberId]);
    expect((await deliverOne(world.db, ref, NOW, deps(), 0)).status).toBe('sent');
    const device = await world.db.doc(`users/${crew.cal.who.uid}/devices/cal-old`).get();
    expect(device.exists).toBe(false);
  });

  it('skips emails while the email sender is off, without retrying', async () => {
    const ref = await write('shift.assignedByAdmin', [crew.ada.memberId]);
    const result = await deliverOne(world.db, ref, NOW, deps({ sendEmail: null }), 0);
    expect(result).toEqual({ status: 'sent', emailsSent: 0 });
    expect(pushes).toHaveLength(1);
  });

  it('above the daily quota emails only shift changes and admin alerts', async () => {
    const reminder = await write('period.completeReminder', [crew.ada.memberId], {
      periodId: 'p1',
    });
    const change = await write('shift.deleted', [crew.ada.memberId]);
    await deliverOne(world.db, reminder, NOW, deps(), 400);
    expect(emails).toHaveLength(0);
    await deliverOne(world.db, change, NOW, deps(), 400);
    expect(emails).toHaveLength(1);
  });
});

describe('deliverOne checks each recipient again when sending', () => {
  it('sends an admin alert only to members who are still admins', async () => {
    const ref = await write('member.left', [org.adminMemberId, crew.ada.memberId], {
      memberId: crew.cal.memberId,
      removedShifts: 1,
    });
    await deliverOne(world.db, ref, NOW, deps(), 0);
    expect(pushes.map((push) => push.installationId)).toEqual(['fid-admin-phone']);
    expect(emails.map((item) => item.to)).toEqual([org.admin.email]);
    expect(pushes[0]?.body).not.toContain('cal');
  });

  it('sends nothing to a member who has left', async () => {
    const dan = await seedMember(world, org, 'dan');
    await addDevice(dan.who, 'dan-phone');
    await world.db.doc(`orgs/${org.orgId}/members/${dan.memberId}`).update({ status: 'left' });
    const ref = await write('shift.removedByAdmin', [dan.memberId]);
    expect((await deliverOne(world.db, ref, NOW, deps(), 0)).status).toBe('sent');
    expect(pushes).toHaveLength(0);
    expect(emails).toHaveLength(0);
  });

  it('closes the entries of a disabled org without sending them', async () => {
    const ref = await write(
      'period.recurringDraft',
      [other.adminMemberId],
      { periodId: 'p1' },
      other,
    );
    await world.db.doc(`orgs/${other.orgId}`).update({ status: 'disabled' });
    expect((await deliverOne(world.db, ref, NOW, deps(), 0)).status).toBe('failed');
    expect(await read(ref)).toMatchObject({ status: 'failed', lastError: 'orgDisabled' });
    expect(pushes).toHaveLength(0);
  });

  it('never sends one org entry to a member of another org', async () => {
    // A member ID from another org names no member here, so nothing is sent.
    const ref = await write('shift.deleted', [other.adminMemberId]);
    expect((await deliverOne(world.db, ref, NOW, deps(), 0)).status).toBe('sent');
    expect(pushes).toHaveLength(0);
    expect(emails).toHaveLength(0);
  });
});

describe('sendDue', () => {
  // Earlier than every other test file's clock, so only these entries are due in the shared emulator.
  const EARLY = Date.UTC(2025, 0, 2, 9);

  it('sends every due entry and counts the emails once for the batch', async () => {
    await world.db.doc(emailCounterPath(EARLY)).set({ v: 1, sent: 399 });
    const batch = world.db.batch();
    for (const template of ['shift.deleted', 'shift.moved'] as const) {
      addOutbox(batch, world.db, org.orgId, EARLY, {
        template,
        params: SHIFT,
        recipients: [crew.ada.memberId],
      });
    }
    await batch.commit();
    expect(await sendDue(world.db, EARLY, deps())).toEqual({ entries: 2, emailsSent: 2 });
    expect((await world.db.doc(emailCounterPath(EARLY)).get()).get('sent')).toBe(401);
    expect(await sendDue(world.db, EARLY, deps())).toEqual({ entries: 0, emailsSent: 0 });
    expect(pushes).toHaveLength(2);
  });
});
