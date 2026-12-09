// Fills an org's holiday calendar for the current and the next year. Admin edits are never
// overwritten: a date that already has a document (manual, or an automatic one the admin disabled) is kept.
import type { Firestore } from 'firebase-admin/firestore';
import { israeliHolidays } from './israeli-holidays.ts';

/** The holiday documents an org should have for the two years, keyed by date. */
export function holidayDocs(orgId: string, year: number): HolidayDoc[] {
  const days = [...israeliHolidays(year), ...israeliHolidays(year + 1)];
  return days.map(({ date, name, kind }) => ({
    date,
    data: { v: 1, orgId, date, name, kind, source: 'auto', enabled: true },
  }));
}

type HolidayDoc = { date: string; data: Record<string, unknown> };

/** Adds the missing dates; returns how many were added. Safe to run again. */
export async function fillHolidays(db: Firestore, orgId: string, year: number): Promise<number> {
  const docs = holidayDocs(orgId, year);
  const refs = docs.map((item) => db.doc(`orgs/${orgId}/holidays/${item.date}`));
  const existing = await db.getAll(...refs);
  const missing = docs.flatMap((item, index) => {
    const ref = refs[index];
    return ref && existing[index]?.exists === false ? [{ ref, data: item.data }] : [];
  });
  if (missing.length === 0) return 0;
  const batch = db.batch();
  for (const { ref, data } of missing) batch.create(ref, data);
  await batch.commit();
  return missing.length;
}
