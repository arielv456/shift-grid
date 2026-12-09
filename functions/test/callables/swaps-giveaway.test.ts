// Giveaways and settling live swaps. A posts a shift; anyone active may take
// it with the same check as a pick; two takers at once get one shift between them; a giveaway that
// leaves A below a minimum follows `giveawayBelowMin`; the other offers of a handed-over shift are
// cancelled, and so are offers whose shift or party changed, or whose window passed. Runs with
// `npm run test:emulator`.
import { instantOf, parseSwapContacts } from '@shift-grid/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { settleLiveSwaps, settleSwap } from '../../src/swaps/settle.ts';
import { person, phoneOf, setupSwapOrg, type Person, type SwapOrg } from './swap-setup.ts';

let setup: SwapOrg;
let ada: Person;
let ben: Person;
let cal: Person;
let dov: Person;
let eli: Person;

beforeAll(async () => {
  setup = await setupSwapOrg(
    'swap-g',
    {
      clock: '2031-03-02',
      stageStart: '2031-03-02',
      stageEnd: '2031-03-08',
      from: '2031-03-09',
      to: '2031-03-22',
    },
    ['ada', 'ben', 'cal', 'dov', 'eli'],
  );
  [ada, ben, cal, dov, eli] = ['ada', 'ben', 'cal', 'dov', 'eli'].map((name) =>
    person(setup, name),
  ) as [Person, Person, Person, Person, Person];
  for (const date of ['2031-03-09', '2031-03-10', '2031-03-11', '2031-03-12', '2031-03-20']) {
    await setup.pick(ada, date);
  }
  for (const date of ['2031-03-13', '2031-03-14', '2031-03-21']) await setup.pick(ben, date);
  await setup.pick(cal, '2031-03-15');
  await setup.pick(dov, '2031-03-16');
  await setup.pick(eli, '2031-03-17');
  await setup.pick(ben, '2031-03-18');
  await setup.pick(dov, '2031-03-18', setup.evening('2031-03-18'));
}, 180_000);
afterAll(() => setup.world.close());

const post = (who: Person, date: string) =>
  setup.call('postGiveaway', who.who, { periodId: setup.periodId, shiftId: setup.shift(date) });
const take = (who: Person, swapId: unknown) => setup.call('takeGiveaway', who.who, { swapId });
const contactsOf = async (swapId: string) =>
  parseSwapContacts(
    (
      await setup.world.db.doc(`orgs/${setup.org.orgId}/swaps/${swapId}/private/contacts`).get()
    ).data(),
  );

describe('a giveaway', () => {
  it('is posted once, and the taker gets the shift; A hears of it and the admins too', async () => {
    const posted = await post(ada, '2031-03-09');
    expect(posted).toMatchObject({ ok: true });
    expect(await post(ada, '2031-03-09')).toMatchObject({ ok: false, code: 'ALREADY_OFFERED' });
    const swapId = String(posted.swapId);
    // The giver's phone waits for a taker; every member sees the offer, nobody sees the phone.
    expect(await contactsOf(swapId)).toEqual({ v: 1, from: phoneOf(1), to: null });
    expect(await take(cal, swapId)).toEqual({ ok: true, status: 'done' });
    expect(await contactsOf(swapId)).toEqual({ v: 1, from: phoneOf(1), to: phoneOf(3) });
    expect(await setup.holders('2031-03-09')).toEqual([cal.memberId]);
    expect(await setup.swap(swapId)).toMatchObject({ status: 'done', takenBy: cal.memberId });
    expect(await setup.outbox('shift.swapped')).toEqual([
      expect.objectContaining({ recipients: [ada.memberId] }),
    ]);
    expect(await setup.outbox('admin.swapDone')).toHaveLength(1);
  });

  it("refuses a post of a shift that isn't the caller's, and a take of a closed giveaway", async () => {
    expect(await post(cal, '2031-03-10')).toMatchObject({ ok: false, code: 'NOT_MINE' });
    const [done] = await setup.audit('swap.post');
    expect(await take(dov, done?.params.swapId)).toMatchObject({ code: 'SWAP_CLOSED' });
  });

  it('refuses the giver taking their own giveaway, and leaves it open', async () => {
    const posted = await post(ada, '2031-03-10');
    // The giver still holds the shift, so the check refuses them as its taker.
    const refusal = await take(ada, posted.swapId);
    expect(refusal).toMatchObject({ ok: false, side: 'to' });
    expect(typeof refusal.code).toBe('string');
    expect((await setup.swap(String(posted.swapId))).status).toBe('open');
  });

  it('refuses a taker whose own shift overlaps it, naming the rule, and leaves it open', async () => {
    const posted = await post(ben, '2031-03-18');
    expect(await take(dov, posted.swapId)).toMatchObject({
      ok: false,
      code: 'OVERLAP',
      side: 'to',
    });
    expect(await setup.swap(String(posted.swapId))).toMatchObject({
      status: 'open',
      takenBy: null,
    });
    expect((await contactsOf(String(posted.swapId))).to).toBeNull();
  });

  it('gives the shift to one of two members taking it at once', async () => {
    const [open] = (await setup.audit('swap.post')).filter(
      (entry) => entry.shiftId === setup.shift('2031-03-10'),
    );
    const swapId = open?.params.swapId;
    // Not eli: the minimum tests below need eli holding exactly one shift, whoever wins this race.
    const answers = await Promise.all([take(dov, swapId), take(cal, swapId)]);
    expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
    expect(answers.filter((answer) => !answer.ok).map((answer) => answer.code)).toEqual([
      expect.stringMatching(/^(SWAP_CLOSED|BUSY)$/),
    ]);
    expect(await setup.holders('2031-03-10')).toHaveLength(1);
    expect(await setup.holders('2031-03-10')).not.toContain(ada.memberId);
  });

  it('cancels the other offers of the shift once one completes, and tells their members', async () => {
    const exchange = await setup.call('proposeExchange', ada.who, {
      periodId: setup.periodId,
      shiftId: setup.shift('2031-03-11'),
      otherShiftId: setup.shift('2031-03-13'),
      otherMemberId: ben.memberId,
    });
    const giveaway = await post(ada, '2031-03-11');
    expect(await take(cal, giveaway.swapId)).toMatchObject({ ok: true, status: 'done' });
    expect(await setup.swap(String(exchange.swapId))).toMatchObject({
      status: 'cancelled',
      cancelReason: 'otherSwapDone',
    });
    expect(
      (await setup.outbox('swap.cancelled')).filter(
        (entry) => entry.params.swapId === exchange.swapId,
      ),
    ).toEqual([expect.objectContaining({ recipients: [ben.memberId] })]);
    expect(
      await setup.call('answerExchange', ben.who, { swapId: exchange.swapId, accept: true }),
    ).toMatchObject({ code: 'SWAP_CLOSED' });
  });
});

describe('a giveaway that leaves A below a minimum (`giveawayBelowMin`)', () => {
  it('`block`: it cannot be posted, and the refusal names the rule', async () => {
    await setup.setSettings({ giveawayBelowMin: 'block' });
    const refusal = await post(eli, '2031-03-17');
    expect(refusal).toMatchObject({ ok: false, code: 'BELOW_MIN', side: 'from' });
    expect(typeof refusal.ruleId).toBe('string');
  });

  it('`admin`: the take waits for an admin, the taker sees the phones, and the approval completes it', async () => {
    await setup.setSettings({ giveawayBelowMin: 'admin' });
    const posted = await post(eli, '2031-03-17');
    const swapId = String(posted.swapId);
    expect(await take(ben, swapId)).toEqual({ ok: true, status: 'pendingAdmin' });
    expect(await setup.holders('2031-03-17')).toEqual([eli.memberId]);
    expect(await setup.swap(swapId)).toMatchObject({ takenBy: ben.memberId });
    expect(await contactsOf(swapId)).toEqual({ v: 1, from: phoneOf(5), to: phoneOf(2) });
    expect(
      await setup.call('decideSwap', setup.org.admin, { swapId, approve: true }),
    ).toMatchObject({ ok: true, status: 'done' });
    expect(await setup.holders('2031-03-17')).toEqual([ben.memberId]);
    const told = (await setup.outbox('shift.swapped')).filter(
      (entry) => entry.params.swapId === swapId,
    );
    expect(told[0]?.recipients.sort()).toEqual([eli.memberId, ben.memberId].sort());
  });

  it('`allow`: it goes ahead at once', async () => {
    await setup.setSettings({ giveawayBelowMin: 'allow' });
    const posted = await post(dov, '2031-03-16');
    expect(await take(ben, posted.swapId)).toEqual({ ok: true, status: 'done' });
  });
});

describe('settling live swaps', () => {
  it("cancels a giveaway at once when its giver cancels the shift, telling no one who didn't act", async () => {
    const posted = await post(ada, '2031-03-12');
    expect(
      await setup.call('cancelMyShift', ada.who, {
        periodId: setup.periodId,
        shiftId: setup.shift('2031-03-12'),
      }),
    ).toEqual({ ok: true });
    expect(await setup.swap(String(posted.swapId))).toMatchObject({
      status: 'cancelled',
      cancelReason: 'shiftChanged',
    });
  });

  it("cancels a member's offers when an admin removes them, and tells the other side", async () => {
    const offered = await setup.call('proposeExchange', cal.who, {
      periodId: setup.periodId,
      shiftId: setup.shift('2031-03-15'),
      otherShiftId: setup.shift('2031-03-14'),
      otherMemberId: ben.memberId,
    });
    expect(
      await setup.call('removeMember', setup.org.admin, { memberId: cal.memberId, mode: 'remove' }),
    ).toMatchObject({ ok: true });
    const swap = await setup.swap(String(offered.swapId));
    expect(swap.status).toBe('cancelled');
    expect(['shiftChanged', 'memberLeft']).toContain(swap.cancelReason);
    expect(
      (await setup.outbox('swap.cancelled')).filter(
        (entry) => entry.params.swapId === offered.swapId,
      ),
    ).toEqual([expect.objectContaining({ recipients: [ben.memberId] })]);
    // The removed member's phone leaves every swap's contacts, the ended ones too;
    // cal took a giveaway earlier, so a done swap held it.
    const swaps = await setup.world.db.collection(`orgs/${setup.org.orgId}/swaps`).get();
    const phones = await Promise.all(
      swaps.docs.map(async (doc) =>
        (await doc.ref.collection('private').doc('contacts').get()).data(),
      ),
    );
    expect(swaps.docs.length).toBeGreaterThan(1);
    expect(
      phones.filter((contacts) => contacts?.from === phoneOf(3) || contacts?.to === phoneOf(3)),
    ).toEqual([]);
    expect(
      phones.some((contacts) => contacts?.from === phoneOf(2) || contacts?.to === phoneOf(2)),
    ).toBe(true);
  });

  it('leaves a live swap alone until its window passes, then marks it expired and logs it', async () => {
    const posted = await post(ben, '2031-03-21');
    const swapId = String(posted.swapId);
    const ref = setup.world.db.doc(`orgs/${setup.org.orgId}/swaps/${swapId}`);
    const { expiresAt } = await setup.swap(swapId);
    // A sweep at a moment before every swap's window leaves it open. (A time before the other test
    // files' windows too, since the sweep reaches every org in the shared emulator.)
    await settleLiveSwaps(setup.world.db, instantOf('2031-01-01', '00:00', 'Asia/Jerusalem'));
    expect((await setup.swap(swapId)).status).toBe('open');
    // The cutoff itself is still inside the window.
    expect(await settleSwap(setup.world.db, setup.org.orgId, ref, expiresAt)).toBeNull();
    expect(await settleSwap(setup.world.db, setup.org.orgId, ref, expiresAt + 1)).toBe('expired');
    expect((await setup.swap(swapId)).status).toBe('expired');
    expect(
      (await setup.audit('swap.expire')).filter((entry) => entry.params.swapId === swapId),
    ).toHaveLength(1);
  });
});

describe('phones', () => {
  it("are written only to the swap's private contacts: never to the swap, the outbox or the audit", async () => {
    expect(await setup.phonesOutsideContacts()).toEqual([]);
  });
});

describe('another org', () => {
  it('leaves alone a swap stored under an org other than the one it names', async () => {
    const [anyPost] = await setup.audit('swap.post');
    const source = await setup.world.db
      .doc(`orgs/${setup.org.orgId}/swaps/${String(anyPost?.params.swapId)}`)
      .get();
    const stray = setup.world.db.doc(`orgs/${setup.other.orgId}/swaps/stray-swap`);
    await stray.set({ ...source.data(), status: 'open' });
    try {
      const later = instantOf('2031-12-31', '00:00', 'Asia/Jerusalem');
      expect(await settleSwap(setup.world.db, setup.other.orgId, stray, later)).toBeNull();
      expect((await stray.get()).get('status')).toBe('open');
    } finally {
      await stray.delete();
    }
  });

  it("can't post or take anything in this org", async () => {
    const [anyPost] = await setup.audit('swap.post');
    const swapId = anyPost?.params.swapId;
    expect(
      await setup.world.call('takeGiveaway', setup.other.admin, {
        orgId: setup.other.orgId,
        input: { swapId },
      }),
    ).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(
      await setup.world.call('takeGiveaway', setup.other.admin, {
        orgId: setup.org.orgId,
        input: { swapId },
      }),
    ).toMatchObject({ code: 'NOT_ALLOWED' });
    expect(
      await setup.world.call('postGiveaway', setup.other.admin, {
        orgId: setup.org.orgId,
        input: { periodId: setup.periodId, shiftId: setup.shift('2031-03-20') },
      }),
    ).toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
