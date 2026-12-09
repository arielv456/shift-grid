// Cloud Functions entry point. Every export is one entry of CALLABLES (callables.ts), deployed through
// `deploy`, so each runs the same checks: sign-in, App Check, the client build, the rate limit and
// who the caller is (lib/callable.ts). A test fails when the two lists differ.
// global-options.ts stays the first import: options apply only to functions defined after it runs.
//
// `dispatcher` is the one export that is not a callable: Cloud Scheduler runs it, nobody calls it.
//
// Not exported: the test notification (spike/push.ts) and the test email (email/test-email.ts).
// Each is wired here, for staging builds only, when a real-device check needs it.
import './global-options.ts';
import type { App } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import {
  onCall,
  onRequest,
  type CallableFunction,
  type CallableOptions,
} from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { MIN_CLIENT_BUILD } from '@shift-grid/rules';
import { getAuth } from 'firebase-admin/auth';
import { logFeedError, serveFeed } from './calendar/feed.ts';
import { CALLABLES } from './callables.ts';
import { FIRESTORE_DATABASE_ID, IS_APP_CHECK_ENFORCED } from './config.ts';
import { MAIL_ENCRYPTION_KEY, mailDeps } from './email/mail-deps.ts';
import { adminApp } from './lib/admin-app.ts';
import type { Callable, Deps } from './lib/callable.ts';
import { notifyDeps } from './notify/senders.ts';
import { runDispatcher } from './periods/dispatcher.ts';

/** Below CLAIM_LEASE_MS (notify/deliver.ts) with room to spare; see the dispatcher below. */
const DISPATCHER_TIMEOUT_SECONDS = 300;

let cached: Deps | undefined;
/** Built on the first call, so loading this module (deploy analysis, tests) opens no connection. */
function deps(): Deps {
  const app = adminApp();
  cached ??= {
    db: getFirestore(app, FIRESTORE_DATABASE_ID),
    now: () => Date.now(),
    enforceAppCheck: IS_APP_CHECK_ENFORCED,
    minClientBuild: MIN_CLIENT_BUILD,
    deleteAuthUser: (uid) => deleteAuthUser(app, uid),
    sendPush: notifyDeps().sendPush,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    mail: mailDeps(),
  };
  return cached;
}

/** Deletes the sign-in account; one already gone is fine. */
async function deleteAuthUser(app: App, uid: string): Promise<void> {
  try {
    await getAuth(app).deleteUser(uid);
  } catch (error) {
    if ((error as { code?: unknown }).code !== 'auth/user-not-found') throw error;
  }
}

type InstanceOptions = Pick<
  CallableOptions,
  'concurrency' | 'memory' | 'cpu' | 'maxInstances' | 'timeoutSeconds' | 'secrets'
>;

/** Only what reads an org's sealed App Password is bound to the key. */
const MAIL_KEY_BOUND: InstanceOptions = { secrets: [MAIL_ENCRYPTION_KEY] };

function deploy(
  callable: Callable,
  instance: InstanceOptions = {},
): CallableFunction<unknown, Promise<unknown>> {
  return onCall({ enforceAppCheck: IS_APP_CHECK_ENFORCED, ...instance }, (request) =>
    callable.run({ auth: request.auth, app: request.app, data: request.data }, deps()),
  );
}

/**
 * 200 picks inside one 1-vCPU instance reached p95 3 s in a load test, 50 stayed near 2 s. At most
 * 40 picks share an instance, and 10 instances take 400 at once; the memory is for the queue.
 */
const PICK_INSTANCE: InstanceOptions = { concurrency: 40, cpu: 1, memory: '512MiB' };

/**
 * One solve per instance, which peaked near 1 GiB at 200 members × 500 shifts and
 * took up to 21 s under a 30 s solver limit; the timeout leaves room for reading the period and writing the
 * draft, and stays under the web client's 180 s wait. Two at once is plenty: one draft per period.
 */
const AUTO_INSTANCE: InstanceOptions = {
  concurrency: 1,
  cpu: 1,
  memory: '2GiB',
  maxInstances: 2,
  timeoutSeconds: 150,
};
/** One transaction per member, 8 at a time; a large period takes tens of seconds. */
const PUBLISH_DRAFT_INSTANCE: InstanceOptions = { timeoutSeconds: 150 };
/** One transaction per renamed shift across every org of the user: more than the default minute. */
const DELETE_ACCOUNT_INSTANCE: InstanceOptions = { timeoutSeconds: 300 };

export const createOrg = deploy(CALLABLES.createOrg);
export const inviteFirstAdmin = deploy(CALLABLES.inviteFirstAdmin);
export const setOrgStatus = deploy(CALLABLES.setOrgStatus);
export const listOrgs = deploy(CALLABLES.listOrgs);
export const syncProfile = deploy(CALLABLES.syncProfile);
export const registerDevice = deploy(CALLABLES.registerDevice);
export const unregisterDevice = deploy(CALLABLES.unregisterDevice);
export const sendTestPush = deploy(CALLABLES.sendTestPush);
export const previewInvite = deploy(CALLABLES.previewInvite);
export const redeemInvite = deploy(CALLABLES.redeemInvite);
export const deleteMyAccount = deploy(CALLABLES.deleteMyAccount, DELETE_ACCOUNT_INSTANCE);
export const updateMyProfile = deploy(CALLABLES.updateMyProfile);
export const leaveOrg = deploy(CALLABLES.leaveOrg);
export const decideJoinRequest = deploy(CALLABLES.decideJoinRequest);
export const addMember = deploy(CALLABLES.addMember);
export const updateMember = deploy(CALLABLES.updateMember);
export const removeMember = deploy(CALLABLES.removeMember);
export const createOrgInvite = deploy(CALLABLES.createOrgInvite);
export const revokeInvite = deploy(CALLABLES.revokeInvite);
export const updateOrg = deploy(CALLABLES.updateOrg);
export const connectOrgMail = deploy(CALLABLES.connectOrgMail, MAIL_KEY_BOUND);
export const disconnectOrgMail = deploy(CALLABLES.disconnectOrgMail);
export const saveCatalogueItem = deploy(CALLABLES.saveCatalogueItem);
export const archiveCatalogueItem = deploy(CALLABLES.archiveCatalogueItem);
export const saveHoliday = deploy(CALLABLES.saveHoliday);
export const createPeriod = deploy(CALLABLES.createPeriod);
export const updatePeriod = deploy(CALLABLES.updatePeriod);
export const publishPeriod = deploy(CALLABLES.publishPeriod);
export const deletePeriod = deploy(CALLABLES.deletePeriod);
export const saveShift = deploy(CALLABLES.saveShift);
export const deleteShift = deploy(CALLABLES.deleteShift);
export const regenerateShifts = deploy(CALLABLES.regenerateShifts);
export const setOverride = deploy(CALLABLES.setOverride);
export const resolveViolations = deploy(CALLABLES.resolveViolations);
export const pickShift = deploy(CALLABLES.pickShift, PICK_INSTANCE);
export const cancelMyShift = deploy(CALLABLES.cancelMyShift);
export const giveUpTurn = deploy(CALLABLES.giveUpTurn);
export const assignShift = deploy(CALLABLES.assignShift);
export const sendReminder = deploy(CALLABLES.sendReminder);
export const proposeExchange = deploy(CALLABLES.proposeExchange);
export const answerExchange = deploy(CALLABLES.answerExchange);
export const postGiveaway = deploy(CALLABLES.postGiveaway);
export const takeGiveaway = deploy(CALLABLES.takeGiveaway);
export const cancelSwap = deploy(CALLABLES.cancelSwap);
export const decideSwap = deploy(CALLABLES.decideSwap);
export const createCalendarLink = deploy(CALLABLES.createCalendarLink);
export const savePreference = deploy(CALLABLES.savePreference);
export const runAutoAssign = deploy(CALLABLES.runAutoAssign, AUTO_INSTANCE);
export const publishAutoDraft = deploy(CALLABLES.publishAutoDraft, PUBLISH_DRAFT_INSTANCE);
export const removeAutoDraftAssignment = deploy(CALLABLES.removeAutoDraftAssignment);
export const discardAutoDraft = deploy(CALLABLES.discardAutoDraft);

/**
 * The calendar feed, served at `/cal/{token}.ics` through a Hosting rewrite (firebase.json). Public:
 * calendar apps fetch it with no sign-in; the token is the key.
 */
export const calendarFeed = onRequest(
  { invoker: 'public', concurrency: 40 },
  async (request, response) => {
    try {
      const answer = await serveFeed(deps().db, request.path, Date.now());
      response.status(answer.status).set(answer.headers).send(answer.body);
    } catch (error) {
      logFeedError(error);
      response.status(500).set('Cache-Control', 'no-store').send('');
    }
  },
);

/** Every 5 minutes. One instance: two runs at once would only repeat each other's work. */
// The timeout is set, not left to the default, because the outbox lease (CLAIM_LEASE_MS, 10 minutes)
// must outlast a run: an entry claimed by a run that dies is only retried after that run has stopped.
export const dispatcher = onSchedule(
  {
    schedule: 'every 5 minutes',
    maxInstances: 1,
    timeoutSeconds: DISPATCHER_TIMEOUT_SECONDS,
    secrets: [MAIL_ENCRYPTION_KEY],
  },
  async () => {
    const { db, now } = deps();
    await runDispatcher(db, now(), notifyDeps());
  },
);
