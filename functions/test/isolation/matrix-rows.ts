// The rows of the access table, one per document path, with who may read it. The
// table's personas, reader groups and the rules opened so far are in matrix.ts.
import type { Data, Ids, ReaderList, Row } from './matrix.ts';

const plain: Data = () => ({ v: 1 });
const row = (name: string, path: Row['path'], readers: ReaderList, data: Data = plain): Row => ({
  name,
  path,
  readers,
  data,
  inOrg: false,
  list: 'nobody',
});
/** A row under org A. */
const org = (
  name: string,
  suffix: (ids: Ids) => string,
  readers: ReaderList,
  data?: Data,
): Row => ({
  ...row(name, (i) => `orgs/${i.orgA}/${suffix(i)}`, readers, data),
  inOrg: true,
});
const status =
  (value: string): Data =>
  () => ({ v: 1, status: value });
const swap =
  (fields: (ids: Ids) => Record<string, unknown>): Data =>
  (i) => ({ v: 1, from: { memberId: i.memberA }, to: null, takenBy: null, ...fields(i) });

const open = 'periods/p-active';
const draft = 'periods/p-draft';

export const ROWS: Row[] = [
  // Platform level
  row('platformAdmins', (i) => `platformAdmins/${i.uid.superAdmin}`, 'superAdmin'),
  row('platform/migrations/runs', () => 'platform/migrations/runs/m1', 'superAdmin'),
  row('platform/dispatcher', () => 'platform/dispatcher', 'superAdmin'),
  row(
    'platform/counters/emailDaily',
    () => 'platform/counters/emailDaily/2026-12-03',
    'superAdmin',
  ),
  // The usage snapshot: the super-admin only.
  row('platform/stats/daily', () => 'platform/stats/daily/2026-12-03', 'superAdmin'),
  row('users/{uid}', (i) => `users/${i.uid.memberA}`, 'self'),
  row('users/{uid}/devices', (i) => `users/${i.uid.memberA}/devices/d1`, 'self'),
  row('users/{uid}/memberships', (i) => `users/${i.uid.memberA}/memberships/${i.orgA}`, 'self'),
  row('users/{uid}/calendarFeed', (i) => `users/${i.uid.memberA}/calendarFeed/current`, 'self'),
  row('users/{uid}/rateLimits', (i) => `users/${i.uid.memberA}/rateLimits/pick`, 'nobody'),
  row('calTokens', (i) => `calTokens/hash-${i.orgA}`, 'nobody'),
  row('inviteTokens', (i) => `inviteTokens/hash-${i.orgA}`, 'nobody'),
  // Organization
  {
    ...row('orgs/{orgId}', (i) => `orgs/${i.orgA}`, 'activeMembers', status('active')),
    inOrg: true,
  },
  org(
    'access',
    (i) => `access/${i.uid.memberA}`,
    'nobody',
    (i) => ({
      v: 1,
      memberId: i.memberA,
      role: 'member',
      status: 'active',
    }),
  ),
  org('requests', () => 'requests/r1', 'nobody'),
  // The org's own Gmail account: the status for admins, the sealed password and counters for nobody
  org('mailSender', () => 'mailSender/current', 'admins'),
  org('mailSecret', () => 'mailSecret/current', 'nobody'),
  org('mailSecret day counter', () => 'mailSecret/day-2026-12-06', 'nobody'),
  // Members
  org('members', (i) => `members/${i.memberA}`, 'activeMembers', status('active')),
  org('members (left)', (i) => `members/${i.memberLeft}`, 'activeMembers', status('left')),
  // A join request shows a stranger's name: admins only.
  org('members (pending)', (i) => `members/${i.memberPending}`, 'admins', status('pending')),
  org('members (no status)', () => 'members/m-nostatus', 'admins'),
  org('memberPrivate', (i) => `memberPrivate/${i.memberA}`, 'adminsAndTheMember'),
  org('memberPrivate of a member who left', (i) => `memberPrivate/${i.memberLeft}`, 'admins'),
  org('memberPrivate of a pending member', (i) => `memberPrivate/${i.memberPending}`, 'admins'),
  org('memberAdminNotes', (i) => `memberAdminNotes/${i.memberA}`, 'admins'),
  // Shift setup
  org('categories', () => 'categories/c1', 'activeMembers'),
  org('qualifications', () => 'qualifications/q1', 'activeMembers'),
  org('posts', () => 'posts/post1', 'activeMembers'),
  org('shiftTypes', () => 'shiftTypes/t1', 'activeMembers'),
  org('holidays', () => 'holidays/2026-12-25', 'activeMembers'),
  org('invites', () => 'invites/inv1', 'admins'),
  // Periods: readable by members only in a published status; anything else is admins only
  org('periods (scheduled)', () => 'periods/p-scheduled', 'activeMembers', status('scheduled')),
  org('periods (active)', () => open, 'activeMembers', status('active')),
  org('periods (closed)', () => 'periods/p-closed', 'activeMembers', status('closed')),
  org('periods (archived)', () => 'periods/p-archived', 'activeMembers', status('archived')),
  org('periods (draft)', () => draft, 'admins', status('draft')),
  org('periods (no status)', () => 'periods/p-nostatus', 'admins'),
  org('periods/admin/feasibility', () => `${open}/admin/feasibility`, 'admins'),
  org('periods/overrides', (i) => `${open}/overrides/${i.memberA}`, 'adminsAndTheMember'),
  org('periods/admin/violations', () => `${open}/admin/violations`, 'admins'),
  org('overrides of a member who left', (i) => `${open}/overrides/${i.memberLeft}`, 'admins'),
  // Shifts and allocation
  org('shifts', () => `${open}/shifts/s1`, 'activeMembers'),
  org('shifts/admin/overrides', () => `${open}/shifts/s1/admin/overrides`, 'admins'),
  org('memberStates', (i) => `${open}/memberStates/${i.memberA}`, 'adminsAndTheMember'),
  org('memberStates of a member who left', (i) => `${open}/memberStates/${i.memberLeft}`, 'admins'),
  org('preferences', (i) => `${open}/preferences/${i.memberA}`, 'adminsAndTheMember'),
  org('drafts', () => `${open}/drafts/d1`, 'admins'),
  org('rounds', () => `${open}/rounds/stage1`, 'activeMembers'),
  // Everything under a draft period is admins only
  org('draft period: shifts', () => `${draft}/shifts/s1`, 'admins'),
  org('draft period: rounds', () => `${draft}/rounds/stage1`, 'admins'),
  org('draft period: memberStates', (i) => `${draft}/memberStates/${i.memberA}`, 'admins'),
  org('draft period: preferences', (i) => `${draft}/preferences/${i.memberA}`, 'admins'),
  org('draft period: overrides', (i) => `${draft}/overrides/${i.memberA}`, 'admins'),
  org('draft period: admin/feasibility', () => `${draft}/admin/feasibility`, 'admins'),
  org('draft period: admin/violations', () => `${draft}/admin/violations`, 'admins'),
  org('draft period: shifts/admin/overrides', () => `${draft}/shifts/s1/admin/overrides`, 'admins'),
  // Written only by the dispatcher; like every period admin document, the admins may read it.
  org('periods/admin/notices', () => `${open}/admin/notices`, 'admins'),
  // Swaps: admins and the members named in from / to / takenBy; an open giveaway is for every active
  // member, its phones never are. Each row lists its readers by persona, with the side they read by.
  org(
    'swaps (exchange between two members)',
    () => 'swaps/sw-exchange',
    ['memberA' /* from */, 'memberA2' /* to */, 'adminA'],
    swap((i) => ({ type: 'exchange', status: 'pendingAdmin', to: { memberId: i.memberA2 } })),
  ),
  org('swaps/private/contacts', () => 'swaps/sw-exchange/private/contacts', [
    'memberA' /* from */,
    'memberA2' /* to */,
    'adminA',
  ]),
  org(
    'swaps (exchange offered to the member)',
    () => 'swaps/sw-incoming',
    ['memberA2' /* from */, 'memberA' /* to */, 'adminA'],
    swap((i) => ({
      type: 'exchange',
      status: 'open',
      from: { memberId: i.memberA2 },
      to: { memberId: i.memberA },
    })),
  ),
  org(
    'swaps (open giveaway)',
    () => 'swaps/sw-open',
    'activeMembers',
    swap(() => ({ type: 'giveaway', status: 'open' })),
  ),
  org('swaps/private/contacts of an open giveaway', () => 'swaps/sw-open/private/contacts', [
    'memberA' /* from; nobody has taken it */,
    'adminA',
  ]),
  org(
    'swaps (giveaway already taken)',
    () => 'swaps/sw-taken',
    ['memberA' /* from */, 'memberA2' /* takenBy */, 'adminA'],
    swap((i) => ({ type: 'giveaway', status: 'done', takenBy: i.memberA2 })),
  ),
  org(
    'swaps (giveaway taken by the member, waiting for an admin)',
    () => 'swaps/sw-pending-take',
    ['memberA2' /* from */, 'memberA' /* takenBy */, 'adminA'],
    swap((i) => ({
      type: 'giveaway',
      status: 'pendingAdmin',
      from: { memberId: i.memberA2 },
      takenBy: i.memberA,
    })),
  ),
  org(
    'swaps/private/contacts of a taken giveaway',
    () => 'swaps/sw-pending-take/private/contacts',
    ['memberA2' /* from */, 'memberA' /* takenBy */, 'adminA'],
  ),
  org(
    'swaps (between two other members)',
    () => 'swaps/sw-others',
    ['adminA' /* memberA and memberA2 are not parties */],
    swap((i) => ({
      type: 'exchange',
      status: 'open',
      from: { memberId: i.memberLeft },
      to: { memberId: 'm-someone-else' },
    })),
  ),
  org(
    'swaps/private/contacts between two other members',
    () => 'swaps/sw-others/private/contacts',
    ['adminA'],
  ),
  // Once an exchange is withdrawn its sides keep the swap, not each other's phones.
  org(
    'swaps (exchange the member withdrew)',
    () => 'swaps/sw-cancelled',
    ['memberA' /* from */, 'memberA2' /* to */, 'adminA'],
    swap((i) => ({ type: 'exchange', status: 'cancelled', to: { memberId: i.memberA2 } })),
  ),
  org(
    'swaps/private/contacts of a withdrawn exchange',
    () => 'swaps/sw-cancelled/private/contacts',
    ['adminA'],
  ),
  // Audit and notifications
  org('audit', () => 'audit/e1', 'admins'),
  org('outbox', () => 'outbox/o1', 'admins'),
];
