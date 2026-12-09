// The auto-assign screen's pure parts: the draft's summary and changes by day, which draft is
// current, the screen's mode and error, and the publishing counts.
import { instantOf, type DraftDoc, type ShiftDoc } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import {
  affectedMembers,
  changesByDay,
  currentDraft,
  draftSummary,
  notifiedMembers,
  publishedResult,
  publishProgress,
  screenMode,
  visibleError,
  type Pending,
} from './autoDraft.ts';

const TZ = 'Asia/Jerusalem';

function shift(id: string, date: string, time = '22:00'): { id: string; data: ShiftDoc } {
  return {
    id,
    data: {
      v: 1,
      orgId: 'org-1',
      periodId: 'p-1',
      shiftTypeId: null,
      postId: 'post-gate',
      timeCategoryId: 'cat-night',
      date,
      startsAt: instantOf(date, time, TZ),
      endsAt: instantOf(date, '23:30', TZ),
      startLocal: time,
      endLocal: '23:30',
      headcount: 1,
      categoryIds: ['cat-night'],
      assignments: [],
      assignedMemberIds: [],
      note: null,
    },
  };
}

function draft(extra: Partial<DraftDoc> = {}): DraftDoc {
  return {
    v: 1,
    orgId: 'org-1',
    createdBy: 'uid-admin',
    createdAt: 1000,
    scope: 'all',
    status: 'draft',
    optimal: true,
    assignments: [],
    unassigned: [],
    incomplete: [],
    removed: [],
    publishedMemberIds: [],
    skipped: [],
    publishedAt: null,
    ...extra,
  };
}

const item = (id: string, data: DraftDoc): { id: string; data: DraftDoc } => ({ id, data });

describe('draftSummary', () => {
  it('counts drafted places out of every empty place in scope', () => {
    const summary = draftSummary(
      draft({
        assignments: [
          { shiftId: 's1', memberId: 'm1' },
          { shiftId: 's2', memberId: 'm2' },
        ],
        unassigned: [
          { shiftId: 's3', places: 2, reasons: [{ code: 'REST', count: 3 }] },
          { shiftId: 's4', places: 1, reasons: [] },
        ],
      }),
    );
    expect(summary).toEqual({ assigned: 2, total: 5 });
  });

  it('is zero of zero for a draft with nothing to fill', () => {
    expect(draftSummary(draft())).toEqual({ assigned: 0, total: 0 });
  });
});

describe('changesByDay', () => {
  const shifts = [
    shift('s-late', '2030-01-02', '22:00'),
    shift('s-early', '2030-01-02', '06:00'),
    shift('s-first', '2030-01-01'),
  ];

  it('groups drafted places by the shift date, days and shifts in time order', () => {
    const days = changesByDay(
      [
        { shiftId: 's-late', memberId: 'm1' },
        { shiftId: 's-first', memberId: 'm2' },
        { shiftId: 's-early', memberId: 'm3' },
      ],
      shifts,
    );
    expect(days.map((day) => day.date)).toEqual(['2030-01-01', '2030-01-02']);
    expect(days[1]?.rows.map((row) => row.shiftId)).toEqual(['s-early', 's-late']);
  });

  it('puts places whose shift was deleted in a last group with no date', () => {
    const days = changesByDay(
      [
        { shiftId: 'gone', memberId: 'm1' },
        { shiftId: 's-first', memberId: 'm2' },
      ],
      shifts,
    );
    expect(days.map((day) => day.date)).toEqual(['2030-01-01', null]);
    expect(days[1]?.rows[0]?.shift).toBeNull();
  });

  it('orders two members on one shift by member ID, so the list is stable', () => {
    const days = changesByDay(
      [
        { shiftId: 's-first', memberId: 'm9' },
        { shiftId: 's-first', memberId: 'm1' },
      ],
      shifts,
    );
    expect(days[0]?.rows.map((row) => row.memberId)).toEqual(['m1', 'm9']);
  });
});

describe('currentDraft', () => {
  it('shows a draft being published before a newer open draft', () => {
    const publishing = item('d-pub', draft({ status: 'publishing', createdAt: 1 }));
    const open = item('d-new', draft({ createdAt: 5 }));
    expect(currentDraft([open, publishing], null)?.id).toBe('d-pub');
  });

  it('shows the newest open draft', () => {
    const older = item('d-old', draft({ createdAt: 1 }));
    const newer = item('d-new', draft({ createdAt: 5 }));
    expect(currentDraft([newer, older], null)?.id).toBe('d-new');
  });

  it('falls back to the followed draft once it is published', () => {
    const published = item('d-1', draft({ status: 'published' }));
    expect(currentDraft([], published)?.id).toBe('d-1');
  });

  it('shows nothing for a followed draft that was discarded', () => {
    expect(currentDraft([], item('d-1', draft({ status: 'discarded' })))).toBeNull();
  });
});

describe('screenMode', () => {
  const open = item('d-1', draft());
  const run = (fromDraftId: string | null): Pending => ({ kind: 'run', startedAt: 0, fromDraftId });
  const publish: Pending = { kind: 'publish', startedAt: 0, fromDraftId: 'd-1' };

  it('is empty with no draft and nothing running', () => {
    expect(screenMode(null, null)).toBe('empty');
  });

  it('is running while a run waits, even over an older draft', () => {
    expect(screenMode(run(null), null)).toBe('running');
    expect(screenMode(run('d-1'), open)).toBe('running');
  });

  it('ends a run when a new draft shows, even before the answer', () => {
    expect(screenMode(run('d-0'), open)).toBe('draft');
  });

  it('keeps running when the old draft is discarded but no new one shows yet', () => {
    expect(screenMode(run('d-1'), null)).toBe('running');
  });

  it('is publishing while the call waits or the draft says so', () => {
    expect(screenMode(publish, open)).toBe('publishing');
    expect(screenMode(null, item('d-1', draft({ status: 'publishing' })))).toBe('publishing');
  });

  it('is published once the draft is, even if the answer was lost', () => {
    expect(screenMode(publish, item('d-1', draft({ status: 'published' })))).toBe('published');
  });

  it('is draft for an open draft', () => {
    expect(screenMode(null, open)).toBe('draft');
  });
});

describe('visibleError', () => {
  it('hides a lost answer once the run shows its draft', () => {
    const error = { kind: 'run' as const, code: 'NETWORK', fromDraftId: null };
    expect(visibleError(error, item('d-1', draft()))).toBeNull();
    expect(visibleError(error, null)).toEqual(error);
  });

  it('keeps a refusal even when a draft shows', () => {
    const error = { kind: 'run' as const, code: 'PUBLISHING', fromDraftId: null };
    expect(visibleError(error, item('d-1', draft()))).toEqual(error);
  });

  it('hides a lost publish answer once the draft is published', () => {
    const error = { kind: 'publish' as const, code: 'NETWORK', fromDraftId: 'd-1' };
    expect(visibleError(error, item('d-1', draft({ status: 'published' })))).toBeNull();
    expect(visibleError(error, item('d-1', draft({ status: 'publishing' })))).toEqual(error);
  });
});

describe('publishing counts', () => {
  const published = draft({
    status: 'published',
    assignments: [
      { shiftId: 's1', memberId: 'm1' },
      { shiftId: 's2', memberId: 'm1' },
      { shiftId: 's3', memberId: 'm2' },
    ],
    skipped: [{ shiftId: 's3', memberId: 'm2', code: 'REST' }],
    publishedMemberIds: ['m1', 'm2'],
  });

  it('counts written places and the members who got one', () => {
    expect(publishedResult(published)).toEqual({ published: 2, members: 1 });
  });

  it('counts as notified only written members who have an account', () => {
    const twoWritten = draft({
      status: 'published',
      assignments: [
        { shiftId: 's1', memberId: 'm1' },
        { shiftId: 's2', memberId: 'm2' },
      ],
    });
    expect(notifiedMembers(twoWritten, new Set(['m1']))).toBe(1);
    expect(notifiedMembers(twoWritten, new Set())).toBe(0);
    expect(notifiedMembers(published, new Set(['m1', 'm2']))).toBe(1);
  });

  it('counts the members the draft affects', () => {
    expect(affectedMembers(published)).toBe(2);
  });

  it('shows publishing progress by member', () => {
    expect(publishProgress(published)).toEqual({ done: 2, total: 2 });
    expect(publishProgress(draft({ assignments: [{ shiftId: 's', memberId: 'm' }] }))).toEqual({
      done: 0,
      total: 1,
    });
  });
});
