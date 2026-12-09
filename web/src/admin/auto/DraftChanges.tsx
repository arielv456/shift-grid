// The new assignments of an auto-assign draft by day (design: A02-AutoDraft), each with "remove from the
// draft" while the draft can still change.
import { formatDayDate, type DraftDoc } from '@shift-grid/rules';
import { X } from 'lucide-react';
import { IconButton } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { t } from '../../i18n/index.ts';
import { SIZE } from '../../theme/tokens.ts';
import { shiftSub } from '../shiftLine.ts';
import { changesByDay, type DayGroup, type DraftRow } from './autoDraft.ts';
import styles from './autoDraft.module.css';
import { namesOf, type DraftNames } from './draftNames.ts';
import type { AutoDraftData } from './useAutoDraft.ts';

type Editing = {
  /** Remove buttons are offered only on a draft that can still change, online, with nothing running. */
  canEdit: boolean;
  /** A removal is on its way: the buttons wait for its answer. */
  isBusy: boolean;
  onRemove: (row: DraftRow) => void;
};

type ChangesProps = Editing & { data: AutoDraftData; draft: DraftDoc };
type Named = Editing & { data: AutoDraftData; names: DraftNames };

function RemoveButton({ row, name, isBusy, onRemove }: Editing & { row: DraftRow; name: string }) {
  const remove = (): void => {
    onRemove(row);
  };
  return (
    <IconButton plain label={t('autoDraft.remove', { name })} disabled={isBusy} onClick={remove}>
      <X size={SIZE.iconMedium} aria-hidden="true" />
    </IconButton>
  );
}

function ChangeRow({ row, data, names, ...editing }: Named & { row: DraftRow }) {
  const name = names.member(row.memberId);
  return (
    <li className={styles.row}>
      <span className={styles.rowText}>
        <strong className={styles.rowTitle}>
          {row.shift === null ? t('autoDraft.removedShift') : shiftSub(row.shift, data)}
        </strong>
      </span>
      <span className={styles.who}>{name}</span>
      {editing.canEdit && <RemoveButton row={row} name={name} {...editing} />}
    </li>
  );
}

function ChangeDay({ day, ...named }: Named & { day: DayGroup }) {
  return (
    <div>
      <h3 className={styles.dayTitle}>
        {day.date === null ? t('autoDraft.removedDay') : formatDayDate(day.date)}
      </h3>
      <ul className={styles.rows}>
        {day.rows.map((row) => (
          <ChangeRow key={`${row.shiftId}/${row.memberId}`} row={row} {...named} />
        ))}
      </ul>
    </div>
  );
}

function DayList({ days, ...editing }: Editing & { days: DayGroup[]; data: AutoDraftData }) {
  const names = namesOf(editing.data);
  return (
    <div className={styles.days}>
      {days.map((day) => (
        <ChangeDay key={day.date ?? 'gone'} day={day} names={names} {...editing} />
      ))}
    </div>
  );
}

export function ChangesCard({ draft, ...editing }: ChangesProps): React.JSX.Element {
  const days = changesByDay(draft.assignments, editing.data.shifts);
  return (
    <Card gap={12}>
      <h2 className={styles.cardTitle}>
        {t('autoDraft.assigned', { count: draft.assignments.length })}
      </h2>
      {days.length === 0 && <p className={styles.hint}>{t('autoDraft.noAssigned')}</p>}
      <DayList days={days} {...editing} />
    </Card>
  );
}
