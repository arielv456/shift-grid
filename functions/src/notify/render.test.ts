import { OUTBOX_TEMPLATES, TEMPLATE_RULES, type OutboxEntry } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { hasMessage } from '../i18n/messages.ts';
import { linkFor } from './context.ts';
import { renderEmail, renderPush, type RenderContext } from './render.ts';
import { buildPush } from './senders.ts';

const SITE = 'https://example.test';
const entry = (template: OutboxEntry['template'], params: OutboxEntry['params']): OutboxEntry => ({
  v: 1,
  orgId: 'org1',
  template,
  params,
  recipients: ['m1'],
  sendAt: 0,
  channels: ['push', 'email'],
  status: 'pending',
  attempts: 0,
  lastError: null,
  sentAt: null,
  done: [],
});
const CONTEXT: RenderContext = {
  orgName: 'Hill Watch',
  periodName: 'December',
  postName: 'Gate',
  memberName: 'Invented Person',
  link: `${SITE}/o/org1`,
};
const SHIFT = {
  periodId: 'p1',
  shiftId: 's1',
  postId: 'post1',
  date: '2030-12-12',
  startLocal: '22:00',
  endLocal: '06:00',
};
const SAMPLE_PARAMS: Record<string, OutboxEntry['params']> = {
  'period.recurrenceSkipped': { periodId: 'p1', startDate: '2030-12-06', endDate: '2030-12-12' },
  'member.left': { memberId: 'm9', removedShifts: 2 },
  'period.stageOpened': { periodId: 'p1', stageId: 's1', date: '2030-12-10', time: '12:00' },
  'period.stageClosing': { periodId: 'p1', stageId: 's1', date: '2030-12-10', time: '12:00' },
  'admin.understaffed': { periodId: 'p1', withinHours: 24, shifts: 2, missing: 3 },
  'member.joinRequest': { memberId: 'm9' },
};
const paramsOf = (template: OutboxEntry['template']): OutboxEntry['params'] =>
  SAMPLE_PARAMS[template] ?? SHIFT;

describe('notification copy', () => {
  it('has text for every template on every channel it is sent on', () => {
    const missing = OUTBOX_TEMPLATES.flatMap((template) =>
      TEMPLATE_RULES[template].channels.flatMap((channel) =>
        (channel === 'push' ? ['title', 'body'] : ['subject', 'body'])
          .map((part) => `notify.${template}.${channel}.${part}`)
          .filter((key) => !hasMessage(key)),
      ),
    );
    expect(missing).toEqual([]);
  });

  it('renders every template on each of its channels without a missing value', () => {
    const failures = OUTBOX_TEMPLATES.flatMap((template) => {
      const item = entry(template, paramsOf(template));
      const render = { push: renderPush, email: renderEmail };
      return TEMPLATE_RULES[template].channels
        .filter((channel) => {
          try {
            render[channel](item, CONTEXT);
            return false;
          } catch {
            return true;
          }
        })
        .map((channel) => `${template}.${channel}`);
    });
    expect(failures).toEqual([]);
  });

  it('never puts a member name in a push, which may show on a lock screen', () => {
    for (const template of OUTBOX_TEMPLATES) {
      const push = renderPush(entry(template, paramsOf(template)), CONTEXT);
      expect(`${push.title} ${push.body}`).not.toContain(CONTEXT.memberName);
    }
  });
});

describe('renderPush', () => {
  it('shows the org, day, hours and post of a shift', () => {
    const push = renderPush(entry('shift.assignedByAdmin', SHIFT), CONTEXT);
    expect(push.title.startsWith('Hill Watch:')).toBe(true);
    expect(push.body).toContain('12.12');
    expect(push.body).toContain('22:00–06:00');
    expect(push.body).toContain('Gate');
    expect(push.link).toBe(CONTEXT.link);
  });

  it('counts the reopened shifts of a member who left', () => {
    const push = renderPush(entry('member.left', { memberId: 'm9', removedShifts: 3 }), CONTEXT);
    expect(push.body).toContain('3');
  });
});

describe('renderPush for the dispatcher notices', () => {
  it('shows when a stage closes', () => {
    const params = SAMPLE_PARAMS['period.stageClosing'] ?? {};
    const push = renderPush(entry('period.stageClosing', params), CONTEXT);
    expect(push.body).toContain('10.12');
    expect(push.body).toContain('12:00');
  });

  it('counts the missing places and shifts of an under-staffed alert', () => {
    const params = SAMPLE_PARAMS['admin.understaffed'] ?? {};
    const push = renderPush(entry('admin.understaffed', params), CONTEXT);
    expect(push.body).toContain('3');
    expect(push.body).toContain('24');
  });
});

describe('renderEmail', () => {
  it('is right to left, with the link and the footer', () => {
    const email = renderEmail(entry('shift.deleted', SHIFT), CONTEXT);
    expect(email.html).toContain('dir="rtl"');
    expect(email.html).toContain(`href="${CONTEXT.link}"`);
    expect(email.text).toContain(CONTEXT.link);
    expect(email.subject).toContain('22:00–06:00');
  });

  it('names the member who left only in the admins email', () => {
    const email = renderEmail(entry('member.left', { memberId: 'm9', removedShifts: 0 }), CONTEXT);
    expect(email.text).toContain(CONTEXT.memberName);
  });

  it('escapes names in the html', () => {
    const context = { ...CONTEXT, orgName: '<b>Watch</b>', periodName: 'A & B' };
    const email = renderEmail(entry('period.yourShifts', { periodId: 'p1' }), context);
    expect(email.html).not.toContain('<b>Watch');
    expect(email.html).toContain('&#38;');
  });
});

describe('linkFor', () => {
  it('opens the member home for their own shifts and the admin screens for admin alerts', () => {
    expect(linkFor(SITE, entry('shift.moved', SHIFT))).toBe(`${SITE}/o/org1`);
    expect(linkFor(SITE, entry('period.recurringDraft', { periodId: 'p2' }))).toBe(
      `${SITE}/o/org1/admin/periods/p2`,
    );
    expect(linkFor(SITE, entry('period.recurrenceSkipped', {}))).toBe(
      `${SITE}/o/org1/admin/periods`,
    );
    expect(linkFor(SITE, entry('member.left', { memberId: 'm9' }))).toBe(`${SITE}/o/org1/admin`);
  });

  it('opens a period page for its empty shifts and the dashboard for requests', () => {
    expect(linkFor(SITE, entry('admin.understaffed', { periodId: 'p1' }))).toBe(
      `${SITE}/o/org1/admin/periods/p1`,
    );
    expect(linkFor(SITE, entry('member.joinRequest', { memberId: 'm9' }))).toBe(
      `${SITE}/o/org1/admin`,
    );
    expect(linkFor(SITE, entry('admin.swapPending', { swapId: 's1' }))).toBe(
      `${SITE}/o/org1/admin`,
    );
  });
});

describe('buildPush', () => {
  it('targets the installation and opens the link', () => {
    const message = buildPush({
      installationId: 'fid-1',
      title: 'T',
      body: 'B',
      link: CONTEXT.link,
    });
    expect(message).toMatchObject({
      fid: 'fid-1',
      notification: { title: 'T', body: 'B' },
      webpush: { fcmOptions: { link: CONTEXT.link } },
    });
  });
});
