// An org's own Gmail account — connecting it (a login and a test email first, the password sealed),
// disconnecting it, and the dispatcher sending from it, falling back when Gmail refuses the login.
// Runs with `npm run test:emulator`.
import { parseMailSecret, parseMailSender, parseOutbox } from '@shift-grid/rules';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addOutbox } from '../../src/lib/outbox.ts';
import { deliverOne, type NotifyDeps } from '../../src/notify/deliver.ts';
import type { EmailText } from '../../src/notify/render.ts';
import { GOOD_APP_PASSWORD, type FakeMail } from '../fake-mail.ts';
import { createWorld, seedMember, seedOrg, type SeededOrg, type World } from './world.ts';

const ADDRESS = 'org-sender@example.test';
const SHIFT = {
  periodId: 'p1',
  shiftId: 's1',
  postId: 'post1',
  date: '2030-05-12',
  startLocal: '22:00',
  endLocal: '06:00',
};

let world: World;
let mail: FakeMail;
let org: SeededOrg;
let systemEmails: { to: string; email: EmailText }[];

const connect = (target: SeededOrg, appPassword = GOOD_APP_PASSWORD, who = target.admin) =>
  world.call('connectOrgMail', who, {
    orgId: target.orgId,
    input: { address: ADDRESS, appPassword },
  });
const senderDoc = (target: SeededOrg) =>
  world.db.doc(`orgs/${target.orgId}/mailSender/current`).get();
const secretDoc = (target: SeededOrg) =>
  world.db.doc(`orgs/${target.orgId}/mailSecret/current`).get();

const notifyDeps = (): NotifyDeps => ({
  sendPush: (messages) => Promise.resolve(messages.map(() => 'sent' as const)),
  sendEmail: (to, email) => {
    systemEmails.push({ to, email });
    return Promise.resolve();
  },
  mail,
  siteOrigin: 'https://example.test',
});

async function writeShiftNotice(target: SeededOrg, memberId: string) {
  const batch = world.db.batch();
  const now = world.deps.now();
  const [ref] = addOutbox(batch, world.db, target.orgId, now, {
    template: 'shift.assignedByAdmin',
    params: SHIFT,
    recipients: [memberId],
  });
  if (ref === undefined) throw new Error('no outbox entry');
  await batch.commit();
  return ref;
}

beforeAll(async () => {
  world = await createWorld();
  mail = world.deps.mail as FakeMail;
  org = await seedOrg(world, 'mail');
});

afterAll(() => world.close());

beforeEach(() => {
  mail.outcome = null;
  systemEmails = [];
});

describe('connectOrgMail', () => {
  it('logs in, sends the test email to the admin, and stores the password sealed', async () => {
    const sentBefore = mail.sent.length;
    expect(await connect(org, 'GOOD good GOOD good')).toEqual({ ok: true });
    expect(mail.sent.slice(sentBefore)).toEqual([
      expect.objectContaining({
        from: { name: 'Org mail', address: ADDRESS },
        to: org.admin.email,
      }),
    ]);
    expect(parseMailSender((await senderDoc(org)).data())).toMatchObject({
      address: ADDRESS,
      status: 'ok',
      failedAt: null,
    });
    const stored = JSON.stringify(parseMailSecret((await secretDoc(org)).data()));
    expect(stored).not.toContain(GOOD_APP_PASSWORD);
  });

  it('logs the connection without the address', async () => {
    const logged = await world.db
      .collection(`orgs/${org.orgId}/audit`)
      .where('action', '==', 'org.connectMail')
      .get();
    expect(logged.size).toBeGreaterThan(0);
    expect(JSON.stringify(logged.docs.map((doc) => doc.data()))).not.toContain(ADDRESS);
  });

  it('stores nothing when Gmail refuses the login', async () => {
    const other = await seedOrg(world, 'mail-refused');
    expect(await connect(other, 'wrongwrongwrongw')).toEqual({
      ok: false,
      code: 'MAIL_LOGIN_FAILED',
    });
    expect((await senderDoc(other)).exists).toBe(false);
    expect((await secretDoc(other)).exists).toBe(false);
  });

  it('stores nothing when the test email does not go out', async () => {
    const other = await seedOrg(world, 'mail-unsent');
    mail.outcome = 'failed';
    expect(await connect(other)).toEqual({ ok: false, code: 'MAIL_SEND_FAILED' });
    expect((await senderDoc(other)).exists).toBe(false);
  });

  it('refuses an App Password that is not 16 letters', async () => {
    expect(await connect(org, 'short')).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it('needs an admin whose Google email is verified, to send the test to', async () => {
    const unverified = { ...org.admin, emailVerified: false };
    expect(await connect(org, GOOD_APP_PASSWORD, unverified)).toEqual({
      ok: false,
      code: 'NO_VERIFIED_EMAIL',
    });
  });

  it('refuses a member who is not an admin, and an admin of another org', async () => {
    const member = await seedMember(world, org, 'mail-member');
    const stranger = await seedOrg(world, 'mail-stranger');
    expect(await connect(org, GOOD_APP_PASSWORD, member.who)).toMatchObject({
      code: 'NOT_ALLOWED',
    });
    expect(await connect(org, GOOD_APP_PASSWORD, stranger.admin)).toMatchObject({
      code: 'NOT_ALLOWED',
    });
  });

  it('allows five tries an hour, since bad logins can lock the account', async () => {
    const other = await seedOrg(world, 'mail-limit');
    for (let index = 0; index < 5; index += 1) await connect(other, 'wrongwrongwrongw');
    expect(await connect(other)).toMatchObject({ ok: false, code: 'RATE_LIMITED' });
  });
});

describe('sending from the org account', () => {
  it('sends a member email from the org account and counts it on the org, not the system', async () => {
    const ada = await seedMember(world, org, 'mail-ada');
    const sentBefore = mail.sent.length;
    const ref = await writeShiftNotice(org, ada.memberId);
    const result = await deliverOne(world.db, ref, world.deps.now(), notifyDeps(), 0);
    expect(result).toEqual({ status: 'sent', emailsSent: 0 });
    expect(mail.sent.slice(sentBefore)).toEqual([
      expect.objectContaining({ from: { name: 'Org mail', address: ADDRESS }, to: ada.who.email }),
    ]);
    expect(systemEmails).toEqual([]);
    const day = new Date(world.deps.now()).toISOString().slice(0, 10);
    const counter = await world.db.doc(`orgs/${org.orgId}/mailSecret/day-${day}`).get();
    expect(counter.get('sent')).toBe(1);
  });

  it('without the project key sends from the system and leaves the account connected', async () => {
    // An unbound function or a bad secret version is the platform's fault, not the org's: no alert.
    const cy = await seedMember(world, org, 'mail-cy');
    const ref = await writeShiftNotice(org, cy.memberId);
    const keyless = { ...notifyDeps(), mail: { ...mail, key: () => '' } };
    expect(await deliverOne(world.db, ref, world.deps.now(), keyless, 0)).toEqual({
      status: 'sent',
      emailsSent: 1,
    });
    expect(systemEmails.map((item) => item.to)).toEqual([cy.who.email]);
    expect(parseMailSender((await senderDoc(org)).data())).toMatchObject({ status: 'ok' });
  });

  it('on a refused login marks the account failed, alerts the admins once, and retries from the system', async () => {
    const ben = await seedMember(world, org, 'mail-ben');
    mail.outcome = 'auth';
    const first = await writeShiftNotice(org, ben.memberId);
    expect(await deliverOne(world.db, first, world.deps.now(), notifyDeps(), 0)).toMatchObject({
      status: 'retry',
    });
    expect(parseMailSender((await senderDoc(org)).data())).toMatchObject({ status: 'failed' });
    const alerts = await world.db
      .collection(`orgs/${org.orgId}/outbox`)
      .where('template', '==', 'admin.mailFailed')
      .get();
    expect(alerts.docs.map((doc) => parseOutbox(doc.data()).recipients)).toEqual([
      [org.adminMemberId],
    ]);
    // The retry finds the account failed and sends from the system account.
    const retryAt = parseOutbox((await first.get()).data()).sendAt;
    const retried = await deliverOne(world.db, first, retryAt, notifyDeps(), 0);
    expect(retried).toEqual({ status: 'sent', emailsSent: 1 });
    expect(systemEmails.map((item) => item.to)).toEqual([ben.who.email]);
  });

  it('forgets the account on disconnect', async () => {
    expect(
      await world.call('disconnectOrgMail', org.admin, {
        orgId: org.orgId,
        input: { confirm: true },
      }),
    ).toEqual({ ok: true });
    expect((await senderDoc(org)).exists).toBe(false);
    expect((await secretDoc(org)).exists).toBe(false);
  });
});
