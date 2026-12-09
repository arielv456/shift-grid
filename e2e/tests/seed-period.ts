// Seeds a published period with an open stage running now, straight into the Firestore emulator, for the
// member flows. Publishing through the editor would refuse a stage that has already started
// (STAGE_IN_PAST), and an open window has to be running for a member to pick. The org's own rules
// and categories are read back first, so the period is the one an admin of this org would get.
import { expect, type APIRequestContext } from '@playwright/test';

const PROJECT = 'demo-shift-grid';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
/** The emulators accept this token as the project owner; it exists nowhere else. */
const OWNER = { Authorization: 'Bearer owner' };
const TZ = 'Asia/Jerusalem';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Value = Record<string, unknown>;

/** A plain value as a Firestore REST value; a Date becomes a timestamp. */
function valueOf(value: unknown): Value {
  if (value === null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(valueOf) } };
  if (typeof value === 'object' && 'mapValue' in value) return value;
  return { mapValue: { fields: fieldsOf(value as Record<string, unknown>) } };
}

function fieldsOf(data: Record<string, unknown>): Record<string, Value> {
  return Object.fromEntries(Object.entries(data).map(([key, item]) => [key, valueOf(item)]));
}

/** The org's local date of an instant, 'YYYY-MM-DD'. */
function localDate(instant: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(instant));
}

/** The instant of a local date and time in the org's zone (the offset is read for that very day). */
function instantAt(date: string, time: string): number {
  const guess = Date.parse(`${date}T${time}:00Z`);
  const offset = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' })
    .formatToParts(new Date(guess))
    .find((part) => part.type === 'timeZoneName')?.value;
  const [, sign = '+', hours = '0', minutes = '0'] =
    /GMT([+-])(\d+):?(\d+)?/.exec(offset ?? '') ?? [];
  const shift = (Number(hours) * 60 + Number(minutes)) * 60_000;
  return sign === '+' ? guess - shift : guess + shift;
}

async function write(request: APIRequestContext, path: string, data: Record<string, unknown>) {
  const response = await request.patch(`${FIRESTORE}/${path}`, {
    headers: OWNER,
    data: { fields: fieldsOf(data) },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

async function read(request: APIRequestContext, path: string): Promise<unknown> {
  const response = await request.get(`${FIRESTORE}/${path}`, { headers: OWNER });
  expect(response.ok()).toBe(true);
  return response.json();
}

type Doc = { name: string; fields: Record<string, Value & { integerValue?: string }> };

export type SeededShift = { id: string; date: string; kind: 'day' | 'evening' | 'night' };
export type Seeded = { periodId: string; shifts: SeededShift[] };

const KINDS = [
  { kind: 'day', start: '06:00', end: '14:00' },
  { kind: 'evening', start: '14:00', end: '22:00' },
  { kind: 'night', start: '22:00', end: '06:00' },
] as const;

const takenAssignment = (id: string, memberId: string, now: number) => ({
  id,
  memberId,
  displayName: 'רשום אחר',
  source: 'admin',
  stageId: null,
  round: null,
  at: new Date(now),
  by: 'e2e',
});

/**
 * A 7-day period starting two days from now, published, with an open stage that started an hour ago and
 * ends in a day; three one-place shifts a day on one post. With `takenBy`, another member holds every
 * place (more members than places).
 */
export async function seedOpenPeriod(
  request: APIRequestContext,
  orgId: string,
  periodName: string,
  takenBy: string | null = null,
): Promise<Seeded> {
  const org = (await read(request, `orgs/${orgId}`)) as Doc;
  const listed = (await read(request, `orgs/${orgId}/categories`)) as { documents: Doc[] };
  // The template categories in their order: day, evening, night, Shabbat/holiday.
  const byOrder = new Map(
    listed.documents.map((doc) => [
      Number(doc.fields.order?.integerValue),
      doc.name.split('/').at(-1) ?? '',
    ]),
  );
  const categoryOf = (kind: (typeof KINDS)[number]['kind']): string =>
    byOrder.get(KINDS.findIndex((item) => item.kind === kind)) ?? '';
  const now = Date.now();
  const startDate = localDate(now + 2 * DAY);
  const dates = Array.from({ length: 7 }, (_, index) => localDate(now + (2 + index) * DAY));
  const endDate = dates.at(-1) ?? startDate;
  const periodId = `e2e-${String(now)}`;
  const postId = 'e2e-gate';
  await write(request, `orgs/${orgId}/posts/${postId}`, {
    v: 1,
    orgId,
    name: 'שער',
    requiredQualificationIds: [],
    archivedAt: null,
  });
  await write(request, `orgs/${orgId}/periods/${periodId}`, {
    v: 1,
    orgId,
    name: periodName,
    startDate,
    endDate,
    status: 'active',
    createdAt: new Date(now),
    createdBy: 'e2e',
    publishedAt: new Date(now),
    closedAt: null,
    rules: org.fields.defaultRules,
    stages: [
      {
        v: 1,
        id: 'open',
        method: 'open',
        startsAt: new Date(now - HOUR),
        endsAt: new Date(now + DAY),
        params: { perMemberCap: null },
      },
    ],
    configVersion: 0,
    feasibilityOk: true,
    recurrence: null,
    recurredAt: null,
    nextTransitionAt: null,
    nextPeriodId: null,
    prevPeriodId: null,
    places: dates.length * KINDS.length,
    taken: 0,
  });
  const shifts: SeededShift[] = [];
  for (const date of dates) {
    for (const { kind, start, end } of KINDS) {
      const id = `${date}-${kind}`;
      const startsAt = instantAt(date, start);
      const endDay = end <= start ? localDate(startsAt + DAY) : date;
      await write(request, `orgs/${orgId}/periods/${periodId}/shifts/${id}`, {
        v: 1,
        orgId,
        periodId,
        shiftTypeId: null,
        postId,
        timeCategoryId: categoryOf(kind),
        date,
        startsAt: new Date(startsAt),
        endsAt: new Date(instantAt(endDay, end)),
        startLocal: start,
        endLocal: end,
        headcount: 1,
        categoryIds: [categoryOf(kind)],
        assignments: takenBy === null ? [] : [takenAssignment(`${id}-a`, takenBy, now)],
        assignedMemberIds: takenBy === null ? [] : [takenBy],
        note: null,
      });
      shifts.push({ id, date, kind });
    }
  }
  return { periodId, shifts };
}

/** A shift the client can't read (no times, no places), for the S01 error state. */
export async function writeUnreadableShift(
  request: APIRequestContext,
  orgId: string,
  periodId: string,
): Promise<void> {
  await write(request, `orgs/${orgId}/periods/${periodId}/shifts/unreadable`, { v: 1, orgId });
}

/** Sets one field of the org's settings, as an admin would in settings; the client updates live. */
export async function setOrgSetting(
  request: APIRequestContext,
  orgId: string,
  field: string,
  value: unknown,
): Promise<void> {
  const response = await request.patch(
    `${FIRESTORE}/orgs/${orgId}?updateMask.fieldPaths=settings.${field}`,
    { headers: OWNER, data: { fields: fieldsOf({ settings: { [field]: value } }) } },
  );
  expect(response.ok(), await response.text()).toBe(true);
}

export type StageVariant = {
  method: 'open' | 'manual' | 'preferences' | 'auto';
  /** Hours from now; negative is in the past. */
  fromHours: number;
  toHours: number;
  perMemberCap?: number;
};

/** Replaces the period's one stage, so home can be seen in each stage. The client updates live. */
export async function setStage(
  request: APIRequestContext,
  orgId: string,
  periodId: string,
  variant: StageVariant,
): Promise<void> {
  const now = Date.now();
  const stage = {
    v: 1,
    id: 'open',
    method: variant.method,
    startsAt: new Date(now + variant.fromHours * HOUR),
    endsAt: new Date(now + variant.toHours * HOUR),
    params:
      variant.method === 'open'
        ? { perMemberCap: variant.perMemberCap ?? null }
        : variant.method === 'auto'
          ? { scope: 'all' }
          : {},
  };
  const response = await request.patch(
    `${FIRESTORE}/orgs/${orgId}/periods/${periodId}?updateMask.fieldPaths=stages`,
    { headers: OWNER, data: { fields: fieldsOf({ stages: [stage] }) } },
  );
  expect(response.ok(), await response.text()).toBe(true);
}

/** The active members of the org with their display names, read straight from the emulator. */
export async function activeMembers(
  request: APIRequestContext,
  orgId: string,
): Promise<{ id: string; name: string }[]> {
  const listed = (await read(request, `orgs/${orgId}/members`)) as { documents: Doc[] };
  return listed.documents
    .filter((doc) => (doc.fields.status as { stringValue?: string }).stringValue === 'active')
    .map((doc) => ({
      id: doc.name.split('/').at(-1) ?? '',
      name: (doc.fields.displayName as { stringValue?: string }).stringValue ?? '',
    }));
}

const TURN_MINUTES = 30;

/**
 * Replaces the period's one stage with a turns stage that started an hour ago, with the order already
 * drawn as `order` and the first member's turn running since now — the state the dispatcher leaves after the
 * draw, which the emulators never run on a schedule. The client updates live.
 */
export async function setTurns(
  request: APIRequestContext,
  orgId: string,
  periodId: string,
  order: string[],
): Promise<void> {
  const now = Date.now();
  const stage = {
    v: 1,
    id: 'turns',
    method: 'rounds',
    startsAt: new Date(now - HOUR),
    endsAt: new Date(now + DAY),
    params: {
      rounds: 2,
      picksPerRound: 1,
      mode: 'turns',
      turnMinutes: TURN_MINUTES,
      quietHours: { from: '23:00', to: '07:00' },
      order: 'lottery',
      orderBetweenRounds: 'reversed',
    },
  };
  const response = await request.patch(
    `${FIRESTORE}/orgs/${orgId}/periods/${periodId}?updateMask.fieldPaths=stages`,
    { headers: OWNER, data: { fields: fieldsOf({ stages: [stage] }) } },
  );
  expect(response.ok(), await response.text()).toBe(true);
  await write(request, `orgs/${orgId}/periods/${periodId}/rounds/turns`, {
    v: 1,
    orgId,
    stageId: 'turns',
    seed: '9f86d081884c7d659a2feaa0c55ad015',
    inputMemberIds: [...order].sort(),
    order,
    round: 1,
    index: 0,
    turnStartedAt: new Date(now),
    turnEndsAt: new Date(now + TURN_MINUTES * 60_000),
    picksThisTurn: 0,
    turnAllowance: 1,
  });
}
