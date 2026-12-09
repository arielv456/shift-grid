// Shift types on a phone (proposal 2026-12-roster/remaining.html): the table's seven columns
// don't fit 390px, so each shift type is one row of a ruled list — name, then post, days and people, with
// the hours in its part's colour and the category under them. A desktop keeps the table.
import { type Category, type Post, type ShiftType } from '@shift-grid/rules';
import { Pencil } from 'lucide-react';
import { IconButton } from '../../components/Button.tsx';
import { Chip } from '../../components/Card.tsx';
import { RuledList, RuledRow } from '../../components/RuledList.tsx';
import { ShiftHours } from '../../components/ShiftHours.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { isolate, t } from '../../i18n/index.ts';
import styles from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import { daysText } from '../recurring/recurringShift.ts';

type Names = { posts: Item<Post>[]; categories: Item<Category>[] };
type Edited = { id: string; data: ShiftType };
type Props = Names & { shiftTypes: Item<ShiftType>[]; edit: (edited: Edited) => () => void };

const nameIn = (items: Item<{ name: string }>[], id: string): string =>
  items.find((item) => item.id === id)?.data.name ?? '';

const detailOf = (shiftType: ShiftType, { posts }: Names): string =>
  [
    nameIn(posts, shiftType.postId),
    daysText(shiftType.daysOfWeek),
    t('periods.shifts.people', { count: shiftType.headcount }),
  ]
    .filter((part) => part !== '')
    .map(isolate)
    .join(', ');

function NameBlock({ shiftType, names }: { shiftType: ShiftType; names: Names }) {
  return (
    <span className={styles.rowName}>
      <strong>{shiftType.name}</strong>
      <span className={styles.rowMeta}>{detailOf(shiftType, names)}</span>
      {shiftType.archivedAt !== null && (
        <Chip tone="neutralMuted">{t('settings.catalogue.archived')}</Chip>
      )}
    </span>
  );
}

function HoursBlock({ shiftType, names }: { shiftType: ShiftType; names: Names }) {
  return (
    <span className={styles.rowEnd}>
      <ShiftHours startLocal={shiftType.startLocal} endLocal={shiftType.endLocal} />
      <span className={styles.rowMeta}>{nameIn(names.categories, shiftType.timeCategoryId)}</span>
    </span>
  );
}

function ShiftTypeItem({ item, names, edit }: { item: Edited; names: Names; edit: Props['edit'] }) {
  const { data } = item;
  return (
    <RuledRow partOf={data.startLocal} isMuted={data.archivedAt !== null}>
      <NameBlock shiftType={data} names={names} />
      <HoursBlock shiftType={data} names={names} />
      <IconButton label={t('settings.catalogue.edit', { name: data.name })} onClick={edit(item)}>
        <Pencil size={SIZE.iconSmall} aria-hidden="true" />
      </IconButton>
    </RuledRow>
  );
}

/** The shift types as rows, live ones first (the caller orders them). */
export function ShiftTypeList({ shiftTypes, edit, ...names }: Props): React.JSX.Element {
  return (
    <RuledList>
      {shiftTypes.map((item) => (
        <ShiftTypeItem key={item.id} item={item} names={names} edit={edit} />
      ))}
    </RuledList>
  );
}
