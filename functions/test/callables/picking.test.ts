// A member picks and cancels their own shifts; a repeated request ID returns
// the first answer. Runs with `npm run test:emulator`.
import { parseMemberState, parseOutbox, parseShift, suggestedSettings } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { newRequestId, seedMember } from './world.ts';
import {
  STAGE,
  CUTOFF_HOURS,
  world,
  org,
  other,
  periodId,
  configVersion,
  members,
  call,
  asAdmin,
  shiftRef,
  shiftOn,
  pick,
  cancel,
  audit,
  usePickingOrg,
} from './picking-setup.ts';

usePickingOrg('picking');

describe('picking a shift', () => {
  it('takes a free place, records it on the shift and in the member state, and logs it', async () => {
    const [first] = members;
    if (!first) throw new Error('setup');
    const answer = await pick(first.who, shiftOn('2030-01-06'));
    expect(answer).toMatchObject({ ok: true, configChanged: false });
    const shift = parseShift((await shiftRef(shiftOn('2030-01-06')).get()).data());
    expect(shift.assignments).toEqual([
      expect.objectContaining({
        id: answer.assignmentId,
        memberId: first.memberId,
        source: 'pick',
        stageId: 's1',
      }),
    ]);
    const state = parseMemberState(
      (
        await world.db
          .doc(`orgs/${org.orgId}/periods/${periodId}/memberStates/${first.memberId}`)
          .get()
      ).data(),
    );
    expect(state.items.map((item) => item.shiftId)).toEqual([shiftOn('2030-01-06')]);
    expect(await audit('assignment.pick')).toEqual([
      expect.objectContaining({ memberIds: [first.memberId], shiftId: shiftOn('2030-01-06') }),
    ]);
  });

  it('answers FULL to the next member and ALREADY_MINE to the same one', async () => {
    const [first, second] = members;
    if (!first || !second) throw new Error('setup');
    expect(await pick(second.who, shiftOn('2030-01-06'))).toMatchObject({
      ok: false,
      code: 'FULL',
    });
    expect(await pick(first.who, shiftOn('2030-01-06'))).toMatchObject({
      ok: false,
      code: 'ALREADY_MINE',
    });
  });

  it('answers FULL on a full shift before any transaction, recording nothing', async () => {
    const [, second] = members;
    if (!second) throw new Error('setup');
    const requestId = newRequestId();
    expect(await pick(second.who, shiftOn('2030-01-06'), requestId)).toEqual({
      ok: false,
      configChanged: false,
      code: 'FULL',
      params: {},
    });
    expect((await world.db.doc(`orgs/${org.orgId}/requests/${requestId}`).get()).exists).toBe(
      false,
    );
  });

  it('returns the first answer for a repeated request ID and picks once', async () => {
    const [, second] = members;
    if (!second) throw new Error('setup');
    const requestId = newRequestId();
    const first = await pick(second.who, shiftOn('2030-01-07'), requestId);
    const again = await pick(second.who, shiftOn('2030-01-07'), requestId);
    expect(again).toEqual(first);
    const shift = parseShift((await shiftRef(shiftOn('2030-01-07')).get()).data());
    expect(shift.assignedMemberIds).toEqual([second.memberId]);
    // A request ID belongs to whoever used it first.
    const [, , third] = members;
    if (!third) throw new Error('setup');
    expect(await pick(third.who, shiftOn('2030-01-08'), requestId)).toEqual({
      ok: false,
      code: 'NOT_ALLOWED',
    });
  });

  it('blocks a pick over the stage cap, with the rule', async () => {
    const [first] = members;
    if (!first) throw new Error('setup');
    expect(await pick(first.who, shiftOn('2030-01-08'))).toMatchObject({ ok: true });
    expect(await pick(first.who, shiftOn('2030-01-09'))).toMatchObject({ ok: true });
    expect(await pick(first.who, shiftOn('2030-01-10'))).toMatchObject({
      ok: false,
      code: 'STAGE_CAP',
    });
  });

  it('says when the period changed since the client read it', async () => {
    const [, , third] = members;
    if (!third) throw new Error('setup');
    const answer = await call('pickShift', third.who, {
      periodId,
      shiftId: shiftOn('2030-01-11'),
      configVersion: configVersion - 1,
    });
    expect(answer).toMatchObject({ ok: true, configChanged: true });
  });

  it('answers NOT_FOUND for a shift of a draft and for an unknown shift', async () => {
    const [, , third] = members;
    if (!third) throw new Error('setup');
    const draft = String(
      (
        await asAdmin('createPeriod', {
          name: 'Draft',
          startDate: '2030-01-13',
          endDate: '2030-01-19',
          copyStages: false,
        })
      ).periodId,
    );
    const inDraft = await call('pickShift', third.who, {
      periodId: draft,
      shiftId: shiftOn('2030-01-13'),
      configVersion: 0,
    });
    expect(inDraft).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(await pick(third.who, 'no-such-shift')).toEqual({ ok: false, code: 'NOT_FOUND' });
  });

  it('refuses a member of another org and a pending member before reading anything', async () => {
    const pending = await seedMember(world, org, 'picker-pending', false);
    expect(await pick(pending.who, shiftOn('2030-01-12'))).toEqual({
      ok: false,
      code: 'NOT_ALLOWED',
    });
    expect(await pick(other.admin, shiftOn('2030-01-12'))).toEqual({
      ok: false,
      code: 'NOT_ALLOWED',
    });
  });
});

describe('cancelling my own shift', () => {
  it('frees the place and the member state, logs it, and tells nobody', async () => {
    const [, second] = members;
    if (!second) throw new Error('setup');
    const outboxBefore = (await world.db.collection(`orgs/${org.orgId}/outbox`).get()).size;
    expect(await cancel(second.who, shiftOn('2030-01-07'))).toEqual({ ok: true });
    const shift = parseShift((await shiftRef(shiftOn('2030-01-07')).get()).data());
    expect(shift.assignedMemberIds).toEqual([]);
    const state = parseMemberState(
      (
        await world.db
          .doc(`orgs/${org.orgId}/periods/${periodId}/memberStates/${second.memberId}`)
          .get()
      ).data(),
    );
    expect(state.items).toEqual([]);
    const removed = (await audit('assignment.remove')).at(-1);
    expect(removed).toMatchObject({ memberIds: [second.memberId], params: { reason: 'self' } });
    const outbox = await world.db.collection(`orgs/${org.orgId}/outbox`).get();
    expect(outbox.docs.map((doc) => parseOutbox(doc.data()))).toHaveLength(outboxBefore);
  });

  it('answers NOT_MINE for a shift the member does not hold', async () => {
    const [, second] = members;
    if (!second) throw new Error('setup');
    expect(await cancel(second.who, shiftOn('2030-01-06'))).toEqual({
      ok: false,
      code: 'NOT_MINE',
    });
  });

  it('blocks a cancel inside the cutoff and names the hours', async () => {
    const [first] = members;
    if (!first) throw new Error('setup');
    await asAdmin('updateOrg', {
      settings: { ...suggestedSettings(), selfCancelCutoffHours: 400 },
    });
    expect(await cancel(first.who, shiftOn('2030-01-08'))).toEqual({
      ok: false,
      code: 'CANCEL_CUTOFF',
      params: { hours: 400 },
    });
    await asAdmin('updateOrg', {
      settings: { ...suggestedSettings(), selfCancelCutoffHours: CUTOFF_HOURS },
    });
  });

  it('frees the shifts still ahead of a member who is removed, and tells the other admins', async () => {
    const [, second, third] = members;
    if (!second || !third) throw new Error('setup');
    await asAdmin('updateMember', { memberId: second.memberId, role: 'admin' });
    await asAdmin('removeMember', { memberId: third.memberId, mode: 'remove' });
    const shift = parseShift((await shiftRef(shiftOn('2030-01-11')).get()).data());
    expect(shift.assignedMemberIds).toEqual([]);
    const state = parseMemberState(
      (
        await world.db
          .doc(`orgs/${org.orgId}/periods/${periodId}/memberStates/${third.memberId}`)
          .get()
      ).data(),
    );
    expect(state.items).toEqual([]);
    const outbox = await world.db.collection(`orgs/${org.orgId}/outbox`).get();
    const left = outbox.docs
      .map((doc) => parseOutbox(doc.data()))
      .filter((entry) => entry.template === 'member.left');
    expect(left).toEqual([
      expect.objectContaining({
        recipients: [second.memberId],
        params: { memberId: third.memberId, removedShifts: 1 },
      }),
    ]);
  });

  it('closes picking and self-cancel when the stage ends', async () => {
    const [first, second] = members;
    if (!first || !second) throw new Error('setup');
    world.advance(STAGE.endsAt - world.deps.now() + 1);
    expect(await pick(second.who, shiftOn('2030-01-07'))).toMatchObject({
      ok: false,
      code: 'PERIOD_CLOSED',
    });
    expect(await cancel(first.who, shiftOn('2030-01-08'))).toMatchObject({
      ok: false,
      code: 'CANCEL_STAGE',
    });
  });
});
