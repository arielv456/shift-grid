// Categories (design: A05-Settings): time categories and calendar ones, in the org's order; the
// system category (Shabbat/holiday) can be renamed but not archived.
import type { Category } from '@shift-grid/rules';
import { useState } from 'react';
import { Card } from '../../components/Card.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import styles from '../../org/org.module.css';
import {
  AddButton,
  ItemName,
  ItemRow,
  ItemSheet,
  liveFirst,
  sheetOf,
  useEditing,
  type Editing,
  type Editor,
  type SheetBase,
} from './catalogue.tsx';

type Categories = Item<Category>[];

type FormProps = SheetBase & { editing: NonNullable<Editing<Category>>; nextOrder: number };

function CategoryForm({ editing, nextOrder, ...sheet }: FormProps) {
  const [name, setName] = useState(editing.data?.name ?? '');
  return (
    <ItemSheet
      {...sheetOf('categories', editing)}
      canArchive={editing.data?.system === null}
      data={{ name, order: editing.data?.order ?? nextOrder }}
      {...sheet}
    >
      <ItemName value={name} onChange={setName} />
    </ItemSheet>
  );
}

const kindText = (category: Category): string =>
  t(category.kind === 'time' ? 'settings.categories.time' : 'settings.categories.calendar');

type RowsProps = { categories: Categories; editor: Editor<Category> };

const orderedOf = (categories: Categories): Categories =>
  liveFirst([...categories].sort((a, b) => a.data.order - b.data.order));

function CategoryRows({ categories, editor }: RowsProps) {
  return (
    <ul className={styles.rows}>
      {orderedOf(categories).map(({ id, data }) => (
        <ItemRow
          key={id}
          name={data.name}
          chip={kindText(data)}
          isArchived={data.archivedAt !== null}
          onEdit={editor.edit(id, data)}
        />
      ))}
    </ul>
  );
}

type SectionProps = { categories: Categories; onSaved: () => void };

const nextOrderOf = (categories: Categories): number =>
  Math.max(0, ...categories.map((item) => item.data.order)) + 1;

function OpenCategory({ categories, onSaved, editor }: RowsProps & { onSaved: () => void }) {
  const { editing } = editor;
  if (!editing) return null;
  return (
    <CategoryForm
      key={editing.id ?? 'new'}
      editing={editing}
      nextOrder={nextOrderOf(categories)}
      list={categories}
      onClose={editor.close}
      onSaved={onSaved}
    />
  );
}

export function CategoriesSection(props: SectionProps): React.JSX.Element {
  const editor = useEditing<Category>();
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('settings.section.categories')}</h2>
      <p className={styles.muted}>{t('settings.categories.text')}</p>
      <CategoryRows categories={props.categories} editor={editor} />
      <AddButton label={t('settings.categories.add')} onClick={editor.add} />
      <OpenCategory {...props} editor={editor} />
    </Card>
  );
}
