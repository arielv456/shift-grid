// The access table of as data. One row per document path, with who may read it.
// The Rules tests walk every row × every persona. A row starts closed (all Rules start closed); the
// change that opens its read rule lists the row's name in RULES_OPEN, and the harness then also requires the
// allowed personas to succeed. Denials are enforced from day one, so no rule can open wider than this table.

import { ROWS } from './matrix-rows.ts';

/** Who the test acts as. `A` is the org under test, `B` another org. */
export const PERSONAS = [
  'anon', // not signed in
  'stranger', // signed in, member of no org
  'forgedClaims', // member of no org, with a token that claims to be an admin: claims grant nothing
  'pendingA', // asked to join org A, not approved yet
  'leftA', // left org A
  'pendingAdminA', // access says role admin but status pending: must read nothing
  'leftAdminA', // access says role admin but status left: must read nothing
  'memberA', // active member of org A — "the member themself" for per-member documents
  'memberA2', // another active member of org A; the other party of the swaps
  'demotedAdminA', // access says member, though the members document still says admin: reads as a member
  'adminA', // admin of org A
  'memberB', // active member of org B
  'adminB', // admin of org B
  'adminBMemberA', // admin of org B and a plain active member of org A: reads A as a member only
  'adminBLeftA', // admin of org B who left org A: reads nothing of A
  'superAdmin', // platform super-admin, member of no org
] as const;
export type Persona = (typeof PERSONAS)[number];

/** The reader groups of the access table. */
export type Readers =
  | 'nobody' // functions only
  | 'superAdmin'
  | 'self' // users/{uid}/… — the user themself (memberA's own user document)
  | 'activeMembers'
  | 'adminsAndTheMember' // the member = memberA
  | 'admins'
  | 'adminsAndSwapParties'; // the parties = memberA (from) and memberA2 (to / takenBy)

const ALLOWED: Record<Readers, readonly Persona[]> = {
  nobody: [],
  superAdmin: ['superAdmin'],
  self: ['memberA'],
  activeMembers: ['memberA', 'memberA2', 'demotedAdminA', 'adminA', 'adminBMemberA'],
  adminsAndTheMember: ['memberA', 'adminA'],
  admins: ['adminA'],
  adminsAndSwapParties: ['memberA', 'memberA2', 'adminA'],
};

/** A reader group, or the exact personas a row names (the swap rows list each party). */
export type ReaderList = Readers | readonly Persona[];

export function mayRead(readers: ReaderList, persona: Persona): boolean {
  return (typeof readers === 'string' ? ALLOWED[readers] : readers).includes(persona);
}

/** IDs of one seeded world; unique per test run so runs never collide. */
export type Ids = {
  orgA: string;
  orgB: string;
  uid: Record<Exclude<Persona, 'anon'>, string>;
  /** Member IDs inside org A. */
  memberA: string;
  memberA2: string;
  memberLeft: string;
  memberPending: string;
};

export type Data = (ids: Ids) => Record<string, unknown>;
export type Row = {
  name: string;
  path: (ids: Ids) => string;
  readers: ReaderList;
  data: Data;
  /** True for the org document and everything under it: closed to everyone when the org is disabled. */
  inOrg: boolean;
  /**
   * Who may list the row's whole collection once its rule is open. Never wider than `readers`; narrower
   * where a reader may only fetch their own document. Defaults to `nobody` until the row says otherwise.
   */
  list: Readers;
};

/** Names of the rows whose read rule has been opened. */
export const RULES_OPEN: ReadonlySet<string> = new Set<string>([
  // Platform, the user's own documents, the org, members, the catalogue, invites, audit.
  'platformAdmins',
  'platform/migrations/runs',
  'platform/counters/emailDaily',
  'platform/stats/daily',
  'users/{uid}',
  'users/{uid}/memberships',
  'orgs/{orgId}',
  'members',
  'members (left)',
  'members (pending)',
  'members (no status)',
  'memberPrivate',
  'memberPrivate of a member who left',
  'memberPrivate of a pending member',
  'memberAdminNotes',
  'categories',
  'qualifications',
  'posts',
  'shiftTypes',
  'holidays',
  'invites',
  'audit',
  // The org's own Gmail account status (its sealed password, `mailSecret`, stays closed).
  'mailSender',
  // Periods, their shifts, member states, overrides and the admins' documents.
  'periods (scheduled)',
  'periods (active)',
  'periods (closed)',
  'periods (archived)',
  'periods (draft)',
  'periods (no status)',
  'periods/admin/feasibility',
  'periods/overrides',
  'periods/admin/violations',
  'overrides of a member who left',
  'shifts',
  'shifts/admin/overrides',
  'memberStates',
  'memberStates of a member who left',
  'draft period: shifts',
  'draft period: memberStates',
  'draft period: overrides',
  'draft period: admin/feasibility',
  'draft period: admin/violations',
  'draft period: shifts/admin/overrides',
  // A turns stage's state, public in a published period.
  'rounds',
  'draft period: rounds',
  // A member's marks are theirs and the admins'; auto-assign drafts are the admins'.
  'preferences',
  'draft period: preferences',
  'drafts',
  // Whether the user has a calendar link, so making one never silently replaces it.
  'users/{uid}/calendarFeed',
  // Swaps and their phones.
  'swaps (exchange between two members)',
  'swaps/private/contacts',
  'swaps (exchange offered to the member)',
  'swaps (open giveaway)',
  'swaps/private/contacts of an open giveaway',
  'swaps (giveaway already taken)',
  'swaps (giveaway taken by the member, waiting for an admin)',
  'swaps/private/contacts of a taken giveaway',
  'swaps (between two other members)',
  'swaps/private/contacts between two other members',
  // Audit: rows for documents whose rules were open without a row, and the withdrawn swap.
  'platform/dispatcher',
  'periods/admin/notices',
  'swaps (exchange the member withdrew)',
  'swaps/private/contacts of a withdrawn exchange',
]);

/** Who may list each open row's collection, by row name (decided with each rule). */
const LISTS: Record<string, ReaderList> = {
  platformAdmins: 'superAdmin',
  'platform/migrations/runs': 'superAdmin',
  'platform/counters/emailDaily': 'superAdmin',
  // The usage screen reads the last 90 nightly snapshots as one query.
  'platform/stats/daily': 'superAdmin',
  // One user document and one org at a time: neither collection can be listed.
  'users/{uid}': 'nobody',
  'orgs/{orgId}': 'nobody',
  'users/{uid}/memberships': 'self',
  // One document, fetched by its path.
  'users/{uid}/calendarFeed': 'nobody',
  // The whole collection holds join requests, so only admins list it; a member's query names the
  // statuses (rules-isolation.test.ts has that case).
  members: 'admins',
  'members (left)': 'admins',
  'members (pending)': 'admins',
  'members (no status)': 'admins',
  // A member fetches their own private document; only admins see the collection.
  memberPrivate: 'admins',
  'memberPrivate of a member who left': 'admins',
  'memberPrivate of a pending member': 'admins',
  memberAdminNotes: 'admins',
  categories: 'activeMembers',
  qualifications: 'activeMembers',
  posts: 'activeMembers',
  shiftTypes: 'activeMembers',
  holidays: 'activeMembers',
  invites: 'admins',
  mailSender: 'admins',
  audit: 'admins',
  // The collection holds drafts, so only admins list all of it; a member's query names the published
  // statuses (rules-isolation.test.ts has that case). Shifts of a published period are everyone's.
  'periods (scheduled)': 'admins',
  'periods (active)': 'admins',
  'periods (closed)': 'admins',
  'periods (archived)': 'admins',
  'periods (draft)': 'admins',
  'periods (no status)': 'admins',
  'periods/admin/feasibility': 'admins',
  'periods/overrides': 'admins',
  'periods/admin/violations': 'admins',
  'overrides of a member who left': 'admins',
  shifts: 'activeMembers',
  'shifts/admin/overrides': 'admins',
  memberStates: 'admins',
  'memberStates of a member who left': 'admins',
  'draft period: shifts': 'admins',
  'draft period: memberStates': 'admins',
  'draft period: overrides': 'admins',
  'draft period: admin/feasibility': 'admins',
  'draft period: admin/violations': 'admins',
  'draft period: shifts/admin/overrides': 'admins',
  rounds: 'activeMembers',
  'draft period: rounds': 'admins',
  preferences: 'admins',
  'draft period: preferences': 'admins',
  drafts: 'admins',
  // The swaps collection mixes everyone's swaps: only admins list all of it. A member's query names
  // their side or asks for open giveaways (rules-isolation.test.ts has those cases). Phones are fetched
  // one swap at a time.
  'swaps (exchange between two members)': 'admins',
  'swaps (exchange offered to the member)': 'admins',
  'swaps (open giveaway)': 'admins',
  'swaps (giveaway already taken)': 'admins',
  'swaps (giveaway taken by the member, waiting for an admin)': 'admins',
  'swaps (between two other members)': 'admins',
  'swaps/private/contacts': 'nobody',
  'swaps/private/contacts of an open giveaway': 'nobody',
  'swaps/private/contacts of a taken giveaway': 'nobody',
  'swaps/private/contacts between two other members': 'nobody',
  'swaps (exchange the member withdrew)': 'admins',
  'swaps/private/contacts of a withdrawn exchange': 'nobody',
  'platform/dispatcher': 'superAdmin',
  'periods/admin/notices': 'admins',
};

/** True when the persona may list the row's collection: the rule is open and the list is theirs. */
export function mayList(row: Row, persona: Persona): boolean {
  return RULES_OPEN.has(row.name) && mayRead(LISTS[row.name] ?? 'nobody', persona);
}

export function isAllowed(row: Row, persona: Persona): boolean {
  return RULES_OPEN.has(row.name) && mayRead(row.readers, persona);
}

/** Paths no rule should ever match: nothing may be readable or writable outside the table. */
export function unknownPaths(ids: Ids): string[] {
  return [
    'unknown/x',
    `orgs/${ids.orgA}/unknown/x`,
    `orgs/${ids.orgA}/members/${ids.memberA}/extra/x`,
    `users/${ids.uid.memberA}/unknown/x`,
  ];
}

/** `orgs/x/members/m` → `orgs/x/members`. */
export function parentCollection(path: string): string {
  return path.split('/').slice(0, -1).join('/');
}

/**
 * Every collection ID in the table. A client must never be able to query any of them across orgs
 * (the collection-group queries belong to functions).
 */
export function collectionGroups(ids: Ids): string[] {
  const groups = ROWS.map((r) => parentCollection(r.path(ids)).split('/').at(-1) ?? '');
  return [...new Set([...groups, 'access'])].sort();
}
