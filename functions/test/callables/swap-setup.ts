// Shared setup for the swap tests: an org with a nightly shift and an evening shift that
// overlaps it, one place each, a published two-week period whose open stage is running, members with
// invented phones who pick their shifts the real way, and a second org for the "another org" cases. Each test file passes its own dates, away from the other
// files' periods (the emulator is shared).
import {
  instantOf,
  parseAudit,
  parseOrg,
  parseOutbox,
  parseShift,
  parseSwap,
  suggestedSettings,
  type OrgSettings,
} from '@shift-grid/rules';
import { createWorld, seedMember, seedOrg, type SeededOrg, type Who, type World } from './world.ts';

const TZ = 'Asia/Jerusalem';
export const CUTOFF_HOURS = 12;
/** Invented numbers: the n-th member's phone. */
export const phoneOf = (index: number): string => `050000000${String(index)}`;

export type Dates = {
  clock: string;
  stageStart: string;
  stageEnd: string;
  from: string;
  to: string;
};
export type AnyAnswer = { ok: boolean; code?: string } & Record<string, unknown>;
export type Person = { who: Who; memberId: string };

export type SwapOrg = {
  world: World;
  org: SeededOrg;
  other: SeededOrg;
  periodId: string;
  people: Record<string, Person>;
  /** The shift ID of the night starting on `date`. */
  shift: (date: string) => string;
  /** The shift ID of the evening of `date` (18:00–23:00), which overlaps that night. */
  evening: (date: string) => string;
  call: (name: Parameters<World['call']>[0], who: Who, input: object) => Promise<AnyAnswer>;
  /** Picks the night of `date`, or the shift with the ID given as `shiftId`. */
  pick: (person: Person, date: string, shiftId?: string) => Promise<void>;
  holders: (date: string) => Promise<string[]>;
  swap: (swapId: string) => Promise<ReturnType<typeof parseSwap>>;
  outbox: (template: string) => Promise<ReturnType<typeof parseOutbox>[]>;
  audit: (action: string) => Promise<ReturnType<typeof parseAudit>[]>;
  setSettings: (settings: Partial<OrgSettings>) => Promise<void>;
  /** Paths of swap, outbox and audit documents that hold any member's phone (only `private/contacts`). */
  phonesOutsideContacts: () => Promise<string[]>;
};

export async function setupSwapOrg(
  label: string,
  dates: Dates,
  labels: readonly string[],
): Promise<SwapOrg> {
  const at = (date: string, time: string): number => instantOf(date, time, TZ);
  const world = await createWorld();
  world.advance(at(dates.clock, '09:00') - world.deps.now());
  const org = await seedOrg(world, label);
  const other = await seedOrg(world, `${label}-other`);
  const asAdmin = async (
    name: Parameters<World['call']>[0],
    input: unknown,
  ): Promise<AnyAnswer> => {
    const answer = (await world.call(name, org.admin, { orgId: org.orgId, input })) as AnyAnswer;
    if (!answer.ok) throw new Error(`${name} failed: ${JSON.stringify(answer)}`);
    return answer;
  };
  const categories = await world.db.collection(`orgs/${org.orgId}/categories`).get();
  const nightCategoryId = categories.docs.find((doc) => doc.get('order') === 2)?.id ?? '';
  const postId = String(
    (
      await asAdmin('saveCatalogueItem', {
        type: 'posts',
        data: { name: 'Gate', requiredQualificationIds: [] },
      })
    ).id,
  );
  const typeId = String(
    (
      await asAdmin('saveCatalogueItem', {
        type: 'shiftTypes',
        data: {
          name: 'Night',
          postId,
          startLocal: '22:00',
          endLocal: '06:00',
          timeCategoryId: nightCategoryId,
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          headcount: 1,
        },
      })
    ).id,
  );
  const eveningTypeId = String(
    (
      await asAdmin('saveCatalogueItem', {
        type: 'shiftTypes',
        data: {
          name: 'Evening',
          postId,
          startLocal: '18:00',
          endLocal: '23:00',
          timeCategoryId: nightCategoryId,
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          headcount: 1,
        },
      })
    ).id,
  );
  const base = { ...suggestedSettings(), selfCancelCutoffHours: CUTOFF_HOURS };
  const setSettings = async (settings: Partial<OrgSettings>): Promise<void> => {
    await asAdmin('updateOrg', {
      settings: { ...base, giveawayBelowMin: 'allow', ...settings },
    });
  };
  await setSettings({});
  const stored = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
  const periodId = String(
    (
      await asAdmin('createPeriod', {
        name: 'Fortnight',
        startDate: dates.from,
        endDate: dates.to,
        copyStages: false,
      })
    ).periodId,
  );
  const stageStartsAt = at(dates.stageStart, '18:00');
  await asAdmin('updatePeriod', {
    periodId,
    stages: [
      {
        v: 1,
        id: 's1',
        method: 'open',
        startsAt: stageStartsAt,
        endsAt: at(dates.stageEnd, '20:00'),
        params: { perMemberCap: 10 },
      },
    ],
    // "below a minimum": everyone must hold at least one night.
    rules: {
      ...stored.defaultRules,
      total: { min: 1, max: 10 },
      quotas: [],
      noConsecutive: [],
      restHours: 0,
    },
  });
  const people: Record<string, Person> = {};
  for (const [index, name] of labels.entries()) {
    const seeded = await seedMember(world, org, `${label}-${name}`);
    people[name] = seeded;
    // The phone the member entered in their profile, straight into its document for the test.
    await world.db
      .doc(`orgs/${org.orgId}/memberPrivate/${seeded.memberId}`)
      .set({ phone: phoneOf(index + 1) }, { merge: true });
  }
  await asAdmin('publishPeriod', { periodId });
  world.advance(stageStartsAt - world.deps.now() + 1);
  const configVersion = Number(
    (await world.db.doc(`orgs/${org.orgId}/periods/${periodId}`).get()).get('configVersion'),
  );
  const shift = (date: string): string => `${typeId}_${date}`;
  const call: SwapOrg['call'] = async (name, who, input) =>
    await world.call(name, who, { orgId: org.orgId, input });
  const shiftDoc = (date: string): FirebaseFirestore.DocumentReference =>
    world.db.doc(`orgs/${org.orgId}/periods/${periodId}/shifts/${shift(date)}`);
  return {
    world,
    org,
    other,
    periodId,
    people,
    shift,
    evening: (date) => `${eveningTypeId}_${date}`,
    call,
    pick: async (person, date, shiftId) => {
      const answer = await call('pickShift', person.who, {
        periodId,
        shiftId: shiftId ?? shift(date),
        configVersion,
      });
      if (!answer.ok) throw new Error(`pick ${date} failed: ${JSON.stringify(answer)}`);
    },
    holders: async (date) => parseShift((await shiftDoc(date).get()).data()).assignedMemberIds,
    swap: async (swapId) =>
      parseSwap((await world.db.doc(`orgs/${org.orgId}/swaps/${swapId}`).get()).data()),
    outbox: async (template) =>
      (await world.db.collection(`orgs/${org.orgId}/outbox`).get()).docs
        .map((doc) => parseOutbox(doc.data()))
        .filter((entry) => entry.template === template),
    audit: async (action) =>
      (await world.db.collection(`orgs/${org.orgId}/audit`).get()).docs
        .map((doc) => parseAudit(doc.data()))
        .filter((entry) => entry.action === action),
    setSettings,
    phonesOutsideContacts: async () => {
      const phones = labels.map((_, index) => phoneOf(index + 1));
      const found: string[] = [];
      for (const name of ['swaps', 'outbox', 'audit']) {
        const snap = await world.db.collection(`orgs/${org.orgId}/${name}`).get();
        for (const doc of snap.docs) {
          const text = JSON.stringify(doc.data());
          if (phones.some((value) => text.includes(value))) found.push(doc.ref.path);
        }
      }
      return found;
    },
  };
}

/** The person by label, or a failed setup. */
export function person(setup: SwapOrg, name: string): Person {
  const found = setup.people[name];
  if (!found) throw new Error(`no person ${name}`);
  return found;
}
