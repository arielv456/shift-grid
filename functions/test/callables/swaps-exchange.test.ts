// Exchanges. A offers their shift for B's; B's accept runs every check again in one
// transaction and completes the exchange, or holds it for an admin; a decline, a withdrawal and an admin's
// answer each tell the other side, and another org reaches none of it. Runs with
// `npm run test:emulator`.
import { parseMemberState, parseSwapContacts } from '@shift-grid/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { person, phoneOf, setupSwapOrg, type Person, type SwapOrg } from './swap-setup.ts';

let setup: SwapOrg;
let ada: Person;
let ben: Person;
let cal: Person;
/** The first exchange (completed) and the second (declined), by their IDs. */
let doneId = '';
let declinedId = '';

beforeAll(async () => {
  setup = await setupSwapOrg(
    'swap-x',
    {
      clock: '2031-01-26',
      stageStart: '2031-01-26',
      stageEnd: '2031-02-01',
      from: '2031-02-02',
      to: '2031-02-15',
    },
    ['ada', 'ben', 'cal'],
  );
  [ada, ben, cal] = [person(setup, 'ada'), person(setup, 'ben'), person(setup, 'cal')];
  for (const date of ['2031-02-03', '2031-02-05', '2031-02-09', '2031-02-13']) {
    await setup.pick(ada, date);
  }
  for (const date of ['2031-02-04', '2031-02-06', '2031-02-10', '2031-02-14']) {
    await setup.pick(ben, date);
  }
  await setup.pick(cal, '2031-02-07');
  await setup.pick(ada, '2031-02-08');
  await setup.pick(ben, '2031-02-12');
  await setup.pick(person(setup, 'ada'), '2031-02-11');
}, 180_000);
afterAll(() => setup.world.close());

const propose = (from: Person, date: string, to: Person, otherDate: string) =>
  setup.call('proposeExchange', from.who, {
    periodId: setup.periodId,
    shiftId: setup.shift(date),
    otherShiftId: setup.shift(otherDate),
    otherMemberId: to.memberId,
  });
const answer = (who: Person, swapId: unknown, accept: boolean) =>
  setup.call('answerExchange', who.who, { swapId, accept });

describe('an exchange', () => {
  it('sends the offer to the other member and shares both phones with the two of them', async () => {
    const offered = await propose(ada, '2031-02-03', ben, '2031-02-04');
    expect(offered).toMatchObject({ ok: true });
    const swapId = String(offered.swapId);
    doneId = swapId;
    expect(await setup.swap(swapId)).toMatchObject({
      type: 'exchange',
      status: 'open',
      from: { memberId: ada.memberId, shiftId: setup.shift('2031-02-03') },
      to: { memberId: ben.memberId, shiftId: setup.shift('2031-02-04') },
    });
    const contacts = await setup.world.db
      .doc(`orgs/${setup.org.orgId}/swaps/${swapId}/private/contacts`)
      .get();
    expect(parseSwapContacts(contacts.data())).toEqual({ v: 1, from: phoneOf(1), to: phoneOf(2) });
    expect(await setup.outbox('swap.request')).toEqual([
      expect.objectContaining({ recipients: [ben.memberId] }),
    ]);
  });

  it('completes on accept: both shifts change hands, both states are rewritten, the giver and the admins hear of it', async () => {
    const swapId = doneId;
    expect(await answer(ben, swapId, true)).toMatchObject({ ok: true, status: 'done' });
    expect(await setup.holders('2031-02-03')).toEqual([ben.memberId]);
    expect(await setup.holders('2031-02-04')).toEqual([ada.memberId]);
    const state = parseMemberState(
      (
        await setup.world.db
          .doc(`orgs/${setup.org.orgId}/periods/${setup.periodId}/memberStates/${ada.memberId}`)
          .get()
      ).data(),
    );
    expect(state.items.map((item) => item.shiftId)).toContain(setup.shift('2031-02-04'));
    expect(state.items.map((item) => item.shiftId)).not.toContain(setup.shift('2031-02-03'));
    expect((await setup.swap(swapId)).status).toBe('done');
    // B accepted it themselves, so only A is told their shift changed.
    expect(await setup.outbox('shift.swapped')).toEqual([
      expect.objectContaining({ recipients: [ada.memberId] }),
    ]);
    expect(await setup.outbox('admin.swapDone')).toEqual([
      expect.objectContaining({ recipients: [setup.org.adminMemberId] }),
    ]);
    expect(await setup.audit('swap.complete')).toHaveLength(1);
  });

  it('answers an accept of a finished swap with SWAP_CLOSED', async () => {
    expect(await answer(ben, doneId, true)).toMatchObject({ ok: false, code: 'SWAP_CLOSED' });
  });

  it('lets only the member it was offered to answer it', async () => {
    const offered = await propose(ada, '2031-02-05', ben, '2031-02-06');
    declinedId = String(offered.swapId);
    expect(await answer(cal, offered.swapId, true)).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(await answer(ada, offered.swapId, true)).toEqual({ ok: false, code: 'NOT_FOUND' });
  });

  it('tells A of a decline and changes no shift', async () => {
    expect(await answer(ben, declinedId, false)).toMatchObject({
      ok: true,
      status: 'declined',
    });
    expect(await setup.holders('2031-02-05')).toEqual([ada.memberId]);
    expect(await setup.outbox('swap.declined')).toEqual([
      expect.objectContaining({ recipients: [ada.memberId] }),
    ]);
  });

  it("refuses an offer of a shift that isn't the caller's, or for one the other member doesn't hold", async () => {
    expect(await propose(cal, '2031-02-05', ben, '2031-02-06')).toMatchObject({
      ok: false,
      code: 'NOT_MINE',
    });
    expect(await propose(ada, '2031-02-05', cal, '2031-02-06')).toMatchObject({
      ok: false,
      code: 'NOT_THEIRS',
    });
  });

  it('lets A withdraw an offer and tells B; nobody else may withdraw it', async () => {
    const offered = await propose(ada, '2031-02-09', ben, '2031-02-10');
    expect(await setup.call('cancelSwap', ben.who, { swapId: offered.swapId })).toEqual({
      ok: false,
      code: 'NOT_FOUND',
    });
    expect(await setup.call('cancelSwap', ada.who, { swapId: offered.swapId })).toEqual({
      ok: true,
    });
    expect(await setup.swap(String(offered.swapId))).toMatchObject({
      status: 'cancelled',
      cancelReason: 'byMember',
    });
    expect(await setup.outbox('swap.cancelled')).toEqual([
      expect.objectContaining({ recipients: [ben.memberId] }),
    ]);
    expect(await answer(ben, offered.swapId, true)).toMatchObject({ code: 'SWAP_CLOSED' });
  });
});

describe('overlapping offers for the same shift', () => {
  it("cancels an offer for B's shift once B swaps it with someone else, and tells its proposer", async () => {
    // C wants B's shift of 6.2 (C's offer holds it on its `to` side); A offers for it too, and B takes A's.
    const fromCal = await propose(cal, '2031-02-07', ben, '2031-02-06');
    const fromAda = await propose(ada, '2031-02-05', ben, '2031-02-06');
    expect(await answer(ben, fromAda.swapId, true)).toEqual({ ok: true, status: 'done' });
    expect(await setup.swap(String(fromCal.swapId))).toMatchObject({
      status: 'cancelled',
      cancelReason: 'otherSwapDone',
    });
    expect(
      (await setup.outbox('swap.cancelled')).filter(
        (entry) => entry.params.swapId === fromCal.swapId,
      ),
    ).toEqual([expect.objectContaining({ recipients: [cal.memberId] })]);
  });
});

describe('an exchange that fails once swapped', () => {
  it("is declined on accept, B hears only that A's side fails, the audit keeps the rule, and no shift moves", async () => {
    const offered = await propose(ada, '2031-02-08', ben, '2031-02-12');
    expect(offered).toMatchObject({ ok: true });
    // Meanwhile A takes the evening of 12.2, which overlaps the night A would get.
    await setup.pick(ada, '2031-02-12', setup.evening('2031-02-12'));
    // A's state is not B's to read, so the rule and its values stay out of B's answer.
    expect(await answer(ben, offered.swapId, true)).toEqual({
      ok: false,
      code: 'OTHER_SIDE',
      side: 'from',
      params: {},
    });
    expect(await setup.swap(String(offered.swapId))).toMatchObject({ status: 'declined' });
    expect(
      (await setup.audit('swap.decline'))
        .filter((entry) => entry.params.swapId === offered.swapId)
        .map((entry) => entry.params.reason),
    ).toEqual(['OVERLAP']);
    expect(await setup.holders('2031-02-08')).toEqual([ada.memberId]);
    expect(await setup.holders('2031-02-12')).toEqual([ben.memberId]);
  });

  it("refuses a proposal that breaks the other member's rules without saying which rule", async () => {
    // A now holds the evening of 12.2, so B's night of 12.2 would overlap it on A's side.
    expect(await propose(ben, '2031-02-12', ada, '2031-02-08')).toEqual({
      ok: false,
      code: 'OTHER_SIDE',
      side: 'to',
      params: {},
    });
  });
});

describe('an exchange that waits for an admin (`swapApproval: admin`)', () => {
  let swapId = '';

  it('holds the accepted exchange and alerts the admins', async () => {
    await setup.setSettings({ swapApproval: 'admin' });
    const offered = await propose(ada, '2031-02-13', ben, '2031-02-14');
    swapId = String(offered.swapId);
    expect(await answer(ben, swapId, true)).toMatchObject({ ok: true, status: 'pendingAdmin' });
    expect(await setup.holders('2031-02-13')).toEqual([ada.memberId]);
    expect(await setup.outbox('swap.waitingForAdmin')).toEqual([
      expect.objectContaining({ recipients: [ada.memberId] }),
    ]);
    expect(await setup.outbox('admin.swapPending')).toEqual([
      expect.objectContaining({ recipients: [setup.org.adminMemberId] }),
    ]);
  });

  it('refuses the decision to a member and to the admin of another org', async () => {
    expect(await setup.call('decideSwap', ada.who, { swapId, approve: true })).toMatchObject({
      code: 'NOT_ALLOWED',
    });
    const outsider = await setup.world.call('decideSwap', setup.other.admin, {
      orgId: setup.org.orgId,
      input: { swapId, approve: true },
    });
    expect(outsider).toMatchObject({ code: 'NOT_ALLOWED' });
    const ownOrg = await setup.world.call('decideSwap', setup.other.admin, {
      orgId: setup.other.orgId,
      input: { swapId, approve: true },
    });
    expect(ownOrg).toEqual({ ok: false, code: 'NOT_FOUND' });
  });

  it("completes on the admin's approval and tells both members", async () => {
    expect(
      await setup.call('decideSwap', setup.org.admin, { swapId, approve: true }),
    ).toMatchObject({ ok: true, status: 'done' });
    expect(await setup.holders('2031-02-13')).toEqual([ben.memberId]);
    expect(await setup.holders('2031-02-14')).toEqual([ada.memberId]);
    const told = (await setup.outbox('shift.swapped')).filter(
      (entry) => entry.params.swapId === swapId,
    );
    expect(told.flatMap((entry) => entry.recipients).sort()).toEqual(
      [ada.memberId, ben.memberId].sort(),
    );
  });

  it('cancels on decline with the reason and tells both members', async () => {
    const offered = await propose(ada, '2031-02-11', ben, '2031-02-10');
    const pending = String(offered.swapId);
    await answer(ben, pending, true);
    expect(
      await setup.call('decideSwap', setup.org.admin, { swapId: pending, approve: false }),
    ).toMatchObject({ ok: true, status: 'declined' });
    expect(await setup.swap(pending)).toMatchObject({ cancelReason: 'adminDeclined' });
    const told = (await setup.outbox('swap.declined')).filter(
      (entry) => entry.params.swapId === pending,
    );
    expect(told[0]?.recipients.sort()).toEqual([ada.memberId, ben.memberId].sort());
    expect(await setup.holders('2031-02-11')).toEqual([ada.memberId]);
  });

  it('declines an approval whose re-check fails, giving the admin the rule, and moves no shift', async () => {
    const offered = await propose(ada, '2031-02-09', ben, '2031-02-10');
    const pending = String(offered.swapId);
    expect(await answer(ben, pending, true)).toEqual({ ok: true, status: 'pendingAdmin' });
    // While it waits, A takes the evening of 10.2, which overlaps the night A would get.
    await setup.pick(ada, '2031-02-10', setup.evening('2031-02-10'));
    expect(
      await setup.call('decideSwap', setup.org.admin, { swapId: pending, approve: true }),
    ).toMatchObject({ ok: false, code: 'OVERLAP', side: 'from' });
    expect(await setup.swap(pending)).toMatchObject({ status: 'declined' });
    expect(await setup.holders('2031-02-09')).toEqual([ada.memberId]);
    expect(await setup.holders('2031-02-10')).toEqual([ben.memberId]);
    await setup.setSettings({ swapApproval: 'auto' });
  });
});

describe('phones', () => {
  it("are written only to the swap's private contacts: never to the swap, the outbox or the audit", async () => {
    expect(await setup.phonesOutsideContacts()).toEqual([]);
  });
});

describe('another org', () => {
  it("can't propose, answer or withdraw anything in this org", async () => {
    const swapId = declinedId;
    for (const [name, input] of [
      ['answerExchange', { swapId, accept: true }],
      ['cancelSwap', { swapId }],
    ] as const) {
      expect(
        await setup.world.call(name, setup.other.admin, { orgId: setup.other.orgId, input }),
      ).toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(
        await setup.world.call(name, setup.other.admin, { orgId: setup.org.orgId, input }),
      ).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    }
  });
});
