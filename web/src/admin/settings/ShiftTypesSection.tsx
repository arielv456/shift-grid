// Recurring shifts — shift types in the data (design: A05-Settings, state "shift types"): a table
// of the shifts every period is made from. A new one is added with the same sheet as in the period editor
// edits apply to newly generated shifts only. On a phone the table is a list.
import { type Category, type Post, type ShiftType } from '@shift-grid/rules';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button, IconButton } from '../../components/Button.tsx';
import { ByScreen } from '../../components/ByScreen.tsx';
import { Card, Chip } from '../../components/Card.tsx';
import { ShiftHours } from '../../components/ShiftHours.tsx';
import { useOpen } from '../../components/useOpen.ts';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import styles from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import { RecurringShiftFields } from '../recurring/RecurringShiftFields.tsx';
import { RecurringShiftSheet } from '../recurring/RecurringShiftSheet.tsx';
import {
  daysText,
  livePostsOf,
  nameOf,
  timeCategoriesOf,
  draftOf,
  shiftTypeData,
} from '../recurring/recurringShift.ts';
import { ItemSheet, liveFirst } from './catalogue.tsx';
import { ShiftTypeList } from './ShiftTypeList.tsx';

type Posts = Item<Post>[];
type Categories = Item<Category>[];
type Edited = { id: string; data: ShiftType };

type FormProps = Edited & {
  posts: Posts;
  timeCategories: Categories;
  /** The live list of recurring shifts, for the sheet to close once it shows the change. */
  list: unknown;
  onClose: () => void;
  onSaved: () => void;
};

const editSheet = (id: string, shiftType: ShiftType) => ({
  type: 'shiftTypes' as const,
  title: t('settings.shiftTypes.edit'),
  id,
  isArchived: shiftType.archivedAt !== null,
});

/** Editing a recurring shift: the same fields as adding one, with archive and restore. */
function EditForm({ id, data, posts, timeCategories, ...sheet }: FormProps): React.JSX.Element {
  const [draft, setDraft] = useState(draftOf(data));
  const saved = shiftTypeData(draft, nameOf(draft, timeCategories), draft.postId);
  const fields = { draft, timeCategories, posts, onChange: setDraft };
  return (
    <ItemSheet {...editSheet(id, data)} canArchive data={saved} {...sheet}>
      <p className={styles.muted}>{t('settings.shiftTypes.editNote')}</p>
      <RecurringShiftFields {...fields} />
    </ItemSheet>
  );
}

type SectionProps = {
  shiftTypes: Item<ShiftType>[];
  posts: Posts;
  categories: Categories;
  onSaved: () => void;
};

const nameIn = (items: Item<{ name: string }>[], id: string): string =>
  items.find((item) => item.id === id)?.data.name ?? '';

type AddProps = { categories: Categories; onClick: () => void };

function AddShiftType({ categories, onClick }: AddProps) {
  const canAdd = timeCategoriesOf(categories).length > 0;
  return (
    <div className={styles.between}>
      <h2 className={styles.cardTitle}>{t('settings.section.shiftTypes')}</h2>
      <Button variant="compact" disabled={!canAdd} onClick={onClick}>
        <Plus size={SIZE.iconSmall} aria-hidden="true" />
        <span>{t('settings.shiftTypes.add')}</span>
      </Button>
    </div>
  );
}

const COLUMNS = [
  'settings.catalogue.name',
  'settings.shiftTypes.hours',
  'settings.shiftTypes.category',
  'settings.shiftTypes.post',
  'settings.shiftTypes.days',
  'settings.shiftTypes.people',
  'settings.shiftTypes.actions',
] as const;

function TableHead() {
  return (
    <thead>
      <tr>
        {COLUMNS.map((key) => (
          <th key={key} scope="col">
            {t(key)}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function NameCell({ shiftType }: { shiftType: ShiftType }) {
  return (
    <th scope="row">
      {shiftType.name}{' '}
      {shiftType.archivedAt !== null && (
        <Chip tone="neutralMuted">{t('settings.catalogue.archived')}</Chip>
      )}
    </th>
  );
}

function EditCell({ name, onEdit }: { name: string; onEdit: () => void }) {
  return (
    <td>
      <IconButton label={t('settings.catalogue.edit', { name })} onClick={onEdit}>
        <Pencil size={SIZE.iconSmall} aria-hidden="true" />
      </IconButton>
    </td>
  );
}

type RowProps = Pick<SectionProps, 'posts' | 'categories'> & {
  shiftType: ShiftType;
  onEdit: () => void;
};

function ShiftTypeRow({ shiftType, posts, categories, onEdit }: RowProps) {
  return (
    <tr className={shiftType.archivedAt === null ? undefined : styles.archived}>
      <NameCell shiftType={shiftType} />
      <td>
        <ShiftHours startLocal={shiftType.startLocal} endLocal={shiftType.endLocal} />
      </td>
      <td>{nameIn(categories, shiftType.timeCategoryId)}</td>
      <td>{nameIn(posts, shiftType.postId)}</td>
      <td>{daysText(shiftType.daysOfWeek)}</td>
      <td>{shiftType.headcount}</td>
      <EditCell name={shiftType.name} onEdit={onEdit} />
    </tr>
  );
}

type Edit = (edited: Edited) => () => void;
type TableProps = Pick<SectionProps, 'shiftTypes' | 'posts' | 'categories'> & { edit: Edit };

function NoShiftTypes() {
  return <p className={styles.muted}>{t('settings.shiftTypes.empty')}</p>;
}

function ShiftTypesTable({ shiftTypes, edit, ...names }: TableProps) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <TableHead />
        <tbody>
          {shiftTypes.map(({ id, data }) => (
            <ShiftTypeRow key={id} shiftType={data} {...names} onEdit={edit({ id, data })} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The table on a desktop; on a phone, where its columns don't fit, a ruled list. */
function ShiftTypes({ shiftTypes, ...rest }: TableProps) {
  if (shiftTypes.length === 0) return <NoShiftTypes />;
  const ordered = { shiftTypes: liveFirst(shiftTypes), ...rest };
  return (
    <ByScreen desktop={<ShiftTypesTable {...ordered} />} phone={<ShiftTypeList {...ordered} />} />
  );
}

function useShiftTypeSheets() {
  const adding = useOpen();
  const [editing, setEditing] = useState<Edited | null>(null);
  const edit: Edit = (edited) => (): void => {
    setEditing(edited);
  };
  const closeEdit = (): void => {
    setEditing(null);
  };
  return { adding, editing, edit, closeEdit };
}

type Sheets = ReturnType<typeof useShiftTypeSheets>;
type OpenProps = SectionProps & { sheets: Sheets };

function OpenAdd({ sheets, shiftTypes, posts, categories, onSaved }: OpenProps) {
  if (!sheets.adding.isOpen) return null;
  return (
    <RecurringShiftSheet
      periodId={null}
      categories={categories}
      posts={posts}
      list={shiftTypes}
      onSaved={onSaved}
      onClose={sheets.adding.close}
    />
  );
}

function OpenEdit({ sheets, shiftTypes, posts, categories, onSaved }: OpenProps) {
  const { editing } = sheets;
  if (!editing) return null;
  return (
    <EditForm
      key={editing.id}
      {...editing}
      posts={livePostsOf(posts)}
      timeCategories={timeCategoriesOf(categories)}
      list={shiftTypes}
      onClose={sheets.closeEdit}
      onSaved={onSaved}
    />
  );
}

export function ShiftTypesSection(props: SectionProps): React.JSX.Element {
  const sheets = useShiftTypeSheets();
  return (
    <Card>
      <AddShiftType categories={props.categories} onClick={sheets.adding.open} />
      <ShiftTypes {...props} edit={sheets.edit} />
      <p className={styles.muted}>{t('settings.shiftTypes.overnight')}</p>
      <OpenAdd {...props} sheets={sheets} />
      <OpenEdit {...props} sheets={sheets} />
    </Card>
  );
}
