// What a notification shows, read when it is sent: the period and post names as they are now,
// and the screen the notification opens. A name that is gone renders empty rather than blocking the send.
import type { Firestore } from 'firebase-admin/firestore';
import { TEMPLATE_RULES, type Org, type OutboxEntry } from '@shift-grid/rules';
import type { RenderContext } from './render.ts';

const param = (entry: OutboxEntry, key: string): string | null => {
  const value = entry.params[key];
  return typeof value === 'string' && value !== '' ? value : null;
};

/** A screen of the org's site, from the org's own address and the entry's period. */
type LinkRule = (org: string, periodId: string | null) => string;

const periodsList: LinkRule = (org) => `${org}/admin/periods`;
const periodAdmin: LinkRule = (org, periodId) =>
  periodId === null ? `${org}/admin/periods` : `${org}/admin/periods/${periodId}`;
const autoPage: LinkRule = (org, periodId) =>
  periodId === null ? `${org}/admin/periods` : `${org}/admin/periods/${periodId}/auto`;
// The period's page, with its empty shifts; without a period, the dashboard.
const periodPage: LinkRule = (org, periodId) =>
  periodId === null ? `${org}/admin` : `${org}/admin/periods/${periodId}`;
// "waiting for you" on the dashboard.
const dashboard: LinkRule = (org) => `${org}/admin`;
const swaps: LinkRule = (org) => `${org}/swaps`;
// The org settings' email section, where the account is connected again.
const mailSettings: LinkRule = (org) => `${org}/admin/settings?section=mail`;

/** The screen each event is about, where it is not the default below. */
const LINKS: Partial<Record<OutboxEntry['template'], LinkRule>> = {
  'period.recurringDraft': periodAdmin,
  'period.autoPublishFailed': periodAdmin,
  'period.recurrenceSkipped': periodsList,
  'admin.autoNotRun': autoPage,
  'admin.mailFailed': mailSettings,
  'member.left': periodPage,
  'admin.understaffed': periodPage,
  'member.joinRequest': dashboard,
  'admin.swapPending': dashboard,
  'swap.request': swaps,
  'swap.declined': swaps,
  'swap.waitingForAdmin': swaps,
  'swap.cancelled': swaps,
};

/** The screen each event is about; a member's own shifts are on their home screen. */
export function linkFor(siteOrigin: string, entry: OutboxEntry): string {
  const org = `${siteOrigin}/o/${entry.orgId}`;
  const rule = LINKS[entry.template];
  if (rule) return rule(org, param(entry, 'periodId'));
  return TEMPLATE_RULES[entry.template].group === 'admin' ? `${org}/admin` : org;
}

async function nameAt(db: Firestore, path: string | null, field: string): Promise<string | null> {
  if (path === null) return null;
  const snap = await db.doc(path).get();
  const value: unknown = snap.get(field);
  return typeof value === 'string' ? value : null;
}

const pathIn = (entry: OutboxEntry, collection: string, id: string | null): string | null =>
  id === null ? null : `orgs/${entry.orgId}/${collection}/${id}`;

export async function loadRenderContext(
  db: Firestore,
  org: Org,
  entry: OutboxEntry,
  link: string,
): Promise<RenderContext> {
  // Only `member.left` names a member, and only its email to the admins shows it; a join request
  // carries the pending person's member ID too, but its name is never loaded.
  const memberId = entry.template === 'member.left' ? param(entry, 'memberId') : null;
  const [periodName, postName, memberName] = await Promise.all([
    nameAt(db, pathIn(entry, 'periods', param(entry, 'periodId')), 'name'),
    nameAt(db, pathIn(entry, 'posts', param(entry, 'postId')), 'name'),
    nameAt(db, pathIn(entry, 'members', memberId), 'displayName'),
  ]);
  return { orgName: org.name, periodName, postName, memberName, link };
}
