// The pick load run, hosted by the Functions emulator only: it reaches real staging
// Firestore as the signed-in Firebase CLI login (never ADC, scripts/run-emulators.mjs) and
// is never part of a deploy (its own bundle, functions/lib-load, and its own firebase.load.json).
//   npm run build:load --workspace functions
//   node scripts/run-emulators.mjs emulators:exec --config firebase.load.json --only functions \
//     --project staging "curl -s http://127.0.0.1:5001/<staging project>/me-west1/pickLoad"
import '../../src/global-options.ts';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onRequest } from 'firebase-functions/v2/https';
import { MIN_CLIENT_BUILD } from '@shift-grid/rules';
import { FIRESTORE_DATABASE_ID, IS_APP_CHECK_ENFORCED } from '../../src/config.ts';
import { fakeMail } from '../fake-mail.ts';
import { auditPeriod } from './audit.ts';
import { atScale, onePlace, probe, type BurstReport } from './bursts.ts';
import { cleanUp, createLoadWorld } from './load-world.ts';
import { SEED_CLOCK, seedOrg } from './seed.ts';

const MEMBERS = 200;
const ROUNDS = 3;
const MINUTE = 60_000;

export const pickLoad = onRequest(
  { invoker: 'private', timeoutSeconds: 3600, memory: '1GiB' },
  async (_request, response) => {
    if (process.env.FUNCTIONS_EMULATOR !== 'true' || IS_APP_CHECK_ENFORCED) {
      response.status(404).end();
      return;
    }
    const db = getFirestore(getApps()[0] ?? initializeApp(), FIRESTORE_DATABASE_ID);
    const world = await createLoadWorld(
      db,
      {
        enforceAppCheck: false,
        minClientBuild: MIN_CLIENT_BUILD,
        deleteAuthUser: () => Promise.resolve(),
        sendPush: (messages) => Promise.resolve(messages.map(() => 'sent' as const)),
        wait: () => Promise.resolve(),
        mail: fakeMail(),
      },
      SEED_CLOCK,
    );
    const report: Record<string, unknown> = { runId: world.runId };
    try {
      const seedStarted = performance.now();
      const seeded = await seedOrg(world, MEMBERS);
      report.seedSeconds = Math.round((performance.now() - seedStarted) / 1000);
      world.setClock(seeded.pickClock - MINUTE);
      report.probe = await probe(world, seeded);
      const bursts: BurstReport[] = [];
      for (let round = 0; round < ROUNDS; round++) {
        world.setClock(seeded.pickClock + round * 2 * MINUTE);
        bursts.push(await onePlace(world, seeded, round));
        world.setClock(seeded.pickClock + (round * 2 + 1) * MINUTE);
        bursts.push(await atScale(world, seeded, round));
      }
      report.bursts = bursts;
      report.audit = await auditPeriod(db, seeded.orgId, seeded.periodId);
    } catch (error) {
      report.error = error instanceof Error ? error.message : String(error);
    } finally {
      report.cleanup = await cleanUp(db, world.created);
    }
    response.json(report);
  },
);
