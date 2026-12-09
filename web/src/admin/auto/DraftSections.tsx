// The parts of an auto-assign draft (design: A02-AutoDraft): the summary, the new assignments by day
// (DraftChanges.tsx), the shifts left unassigned with their reasons, the members still incomplete (admins
// only), and after publishing the places that were skipped, each with its rule.
import type { DraftDoc } from '@shift-grid/rules';
import { Card } from '../../components/Card.tsx';
import { Notice } from '../../components/States.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { missingText, reasonText, skippedText, type DraftRow } from './autoDraft.ts';
import styles from './autoDraft.module.css';
import { ChangesCard } from './DraftChanges.tsx';
import { draftShiftLine, namesOf, type DraftNames } from './draftNames.ts';
import { SummaryCard, type OnSheet } from './StatusCards.tsx';
import type { AutoDraftData } from './useAutoDraft.ts';

type DraftProps = { data: AutoDraftData; draft: DraftDoc };
type Named = { data: AutoDraftData; names: DraftNames };
type Unassigned = DraftDoc['unassigned'][number];
type Reason = Unassigned['reasons'][number];
type Terms = ReturnType<typeof useOrg>['org']['terms'];
type Skipped = DraftDoc['skipped'][number];

const byShiftStart =
  (names: DraftNames) =>
  (a: Unassigned, b: Unassigned): number =>
    (names.shift(a.shiftId)?.startsAt ?? 0) - (names.shift(b.shiftId)?.startsAt ?? 0);

const reasonLine = (reason: Reason, terms: Terms): string =>
  t('autoDraft.reasonCount', {
    reason: reasonText(reason.code),
    count: reason.count,
    member: terms.member,
    members: terms.memberPlural,
  });

function ReasonList({ entry }: { entry: Unassigned }) {
  const { org } = useOrg();
  return (
    <ul className={styles.warnText}>
      {entry.reasons.map((reason) => (
        <li key={reason.code}>{reasonLine(reason, org.terms)}</li>
      ))}
    </ul>
  );
}

function UnassignedEntry({ entry, data, names }: Named & { entry: Unassigned }) {
  return (
    <li className={styles.warnBox}>
      <strong className={styles.warnTitle}>
        {draftShiftLine(names.shift(entry.shiftId), data)}
      </strong>
      <span className={styles.rowSub}>{t('overview.openPlaces', { count: entry.places })}</span>
      <ReasonList entry={entry} />
    </li>
  );
}

function UnassignedList({ entries, ...named }: Named & { entries: Unassigned[] }) {
  return (
    <ul className={styles.warnList}>
      {entries.map((entry) => (
        <UnassignedEntry key={entry.shiftId} entry={entry} {...named} />
      ))}
    </ul>
  );
}

export function UnassignedCard({ data, draft }: DraftProps): React.JSX.Element {
  const names = namesOf(data);
  const entries = [...draft.unassigned].sort(byShiftStart(names));
  return (
    <Card gap={12}>
      <h2 className={styles.cardTitle}>{t('autoDraft.unassigned', { count: entries.length })}</h2>
      {entries.length === 0 ? (
        <p className={styles.hint}>{t('autoDraft.allAssigned')}</p>
      ) : (
        <UnassignedList entries={entries} data={data} names={names} />
      )}
    </Card>
  );
}

type Incomplete = DraftDoc['incomplete'][number];

function IncompleteRow({ entry, data, names }: Named & { entry: Incomplete }) {
  return (
    <li className={styles.incompleteRow}>
      <strong>{names.member(entry.memberId)}</strong>
      <span className={styles.rowEnd}>{missingText(entry.missing, data.period.rules)}</span>
    </li>
  );
}

function IncompleteList({ data, draft }: DraftProps) {
  const names = namesOf(data);
  if (draft.incomplete.length === 0) {
    return <p className={styles.hint}>{t('autoDraft.allComplete')}</p>;
  }
  return (
    <ul className={styles.rows}>
      {draft.incomplete.map((entry) => (
        <IncompleteRow key={entry.memberId} entry={entry} data={data} names={names} />
      ))}
    </ul>
  );
}

export function IncompleteCard(props: DraftProps): React.JSX.Element {
  return (
    <Card gap={12}>
      <h2 className={styles.cardTitle}>
        {t('autoDraft.incomplete', { count: props.draft.incomplete.length })}
      </h2>
      <p className={styles.hint}>{t('overview.notCompletedHint')}</p>
      <IncompleteList {...props} />
    </Card>
  );
}

type BodyProps = {
  data: AutoDraftData;
  draft: Item<DraftDoc>;
  isEditable: boolean;
  canAct: boolean;
  canDiscard: boolean;
  isBusy: boolean;
  onSheet: OnSheet;
  onRemove: (row: DraftRow) => void;
};

function DraftHead({ data, draft, isEditable, canAct, canDiscard, onSheet }: BodyProps) {
  const summary = { draft: draft.data, canAct, canDiscard, onSheet };
  return (
    <>
      {isEditable && <SummaryCard {...summary} periodStatus={data.period.status} />}
      {!draft.data.optimal && (
        <Notice title={t('autoDraft.notOptimalTitle')} text={t('autoDraft.notOptimalText')} />
      )}
    </>
  );
}

function DraftColumns({ data, draft, isEditable, canAct, isBusy, onRemove }: BodyProps) {
  const parts = { data, draft: draft.data };
  return (
    <div className={styles.columns}>
      <ChangesCard {...parts} canEdit={isEditable && canAct} isBusy={isBusy} onRemove={onRemove} />
      <div className={styles.side}>
        <UnassignedCard {...parts} />
        <IncompleteCard {...parts} />
      </div>
    </div>
  );
}

/** The draft under review: the summary and actions (only while it can change), then its parts. */
export function DraftBody(props: BodyProps): React.JSX.Element {
  return (
    <>
      <DraftHead {...props} />
      <DraftColumns {...props} />
    </>
  );
}

function SkippedEntry({ entry, data, names }: Named & { entry: Skipped }) {
  return (
    <li className={styles.warnBox}>
      <strong className={styles.warnTitle}>
        {draftShiftLine(names.shift(entry.shiftId), data)}
      </strong>
      <span className={styles.rowSub}>{names.member(entry.memberId)}</span>
      <span className={styles.warnText}>
        {skippedText(entry, data.period.rules, names.category)}
      </span>
    </li>
  );
}

function SkippedList({ data, draft }: DraftProps) {
  const named = { data, names: namesOf(data) };
  return (
    <ul className={styles.warnList}>
      {draft.skipped.map((entry) => (
        <SkippedEntry key={`${entry.shiftId}/${entry.memberId}`} entry={entry} {...named} />
      ))}
    </ul>
  );
}

export function SkippedCard(props: DraftProps): React.JSX.Element | null {
  if (props.draft.skipped.length === 0) return null;
  return (
    <Card gap={12}>
      <h2 className={styles.cardTitle}>
        {t('autoDraft.skipped', { count: props.draft.skipped.length })}
      </h2>
      <p className={styles.hint}>{t('autoDraft.skippedHint')}</p>
      <SkippedList {...props} />
    </Card>
  );
}
