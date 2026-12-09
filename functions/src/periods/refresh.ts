// Feasibility and the list of assignments that no longer fit read more than the period itself:
// the org's settings (the self-cancel cutoff), its members, their qualifications and restrictions, and the
// catalogue. After a change to any of those, every period that can still be published or picked is checked
// again, so the editor never shows a result that no longer holds.
import type { Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { parseOrg, type Org } from '@shift-grid/rules';
import { errorKind } from '../lib/error-kind.ts';
import { refreshDerived } from './violations.ts';

const OPEN_STATUSES = ['draft', 'scheduled', 'active'];
/** Periods of an org never overlap, so only a few are open at once; this bounds the read. */
const MAX_OPEN_PERIODS = 20;

/**
 * Safe to repeat, and never throws: it runs after the change is committed. `org` is the org as it
 * is after the change, or its ID to read it here.
 */
export async function refreshOpenPeriods(
  db: Firestore,
  org: Org | string,
  now: number,
): Promise<void> {
  const orgId = typeof org === 'string' ? org : org.orgId;
  try {
    const current = typeof org === 'string' ? await readOrg(db, org) : org;
    await refreshAll(db, orgId, current, now);
  } catch (error) {
    logger.error('open periods refresh failed', { orgId, error: errorKind(error) });
  }
}

async function readOrg(db: Firestore, orgId: string): Promise<Org> {
  return parseOrg((await db.doc(`orgs/${orgId}`).get()).data());
}

async function refreshAll(db: Firestore, orgId: string, org: Org, now: number): Promise<void> {
  const periods = await db
    .collection(`orgs/${orgId}/periods`)
    .where('status', 'in', OPEN_STATUSES)
    .limit(MAX_OPEN_PERIODS)
    .get();
  for (const periodDoc of periods.docs) {
    await refreshDerived(db, org, periodDoc.ref, now);
  }
}
