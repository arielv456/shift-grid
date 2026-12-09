// Keeping what is derived about a period up to date after a change: feasibility and places, and the
// list of assignments that no longer fit, which the editor shows to admins.
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { parsePeriod, type Org } from '@shift-grid/rules';
import { errorKind } from '../lib/error-kind.ts';
import { refreshFeasibility } from './feasibility.ts';
import { periodViolations } from './findings.ts';
import type { PeriodRefAt } from './store.ts';

/**
 * Recomputes everything derived about a period. Safe to repeat.
 * It runs after the change is committed, so it never fails the change: a failure is logged with IDs only
 * and the next change recomputes; publishing and resolving recompute before they act.
 */
export async function refreshDerived(
  db: Firestore,
  org: Org,
  periodRef: DocumentReference,
  now: number,
): Promise<void> {
  try {
    await recompute({ db, org, periodRef, now });
  } catch (error) {
    const ids = { orgId: org.orgId, periodId: periodRef.id };
    logger.error('derived refresh failed', { ...ids, error: errorKind(error) });
  }
}

async function recompute(at: PeriodRefAt): Promise<void> {
  const result = await refreshFeasibility(at);
  if (result === null) return;
  const snap = await at.periodRef.get();
  if (!snap.exists) return;
  const found = await periodViolations({ ...at, period: parsePeriod(snap.data()) });
  const doc = { v: 1, orgId: at.org.orgId, checkedAt: new Date(at.now), ...found };
  await at.periodRef.collection('admin').doc('violations').set(doc);
}
