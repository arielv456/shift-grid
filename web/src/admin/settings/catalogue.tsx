// What every catalogue list shares (categories, posts, qualifications, shift types; design:
// A05-Settings). Items are archived, never deleted: an archived item stays in past data and can be
// brought back from the same sheet.
import { Pencil, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction, type Action } from '../../api/useAction.ts';
import { Button, IconButton } from '../../components/Button.tsx';
import { Chip } from '../../components/Card.tsx';
import { TextField } from '../../components/Field.tsx';
import { saveLabel } from '../../components/SaveButton.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t, type MessageKey } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';

export type CatalogueType = 'categories' | 'qualifications' | 'posts' | 'shiftTypes';
type SaveAnswer = Answer<{ id: string }, 'NOT_FOUND' | 'UNKNOWN_ID'>;
type ArchiveAnswer = Answer<object, 'NOT_FOUND' | 'SYSTEM_ITEM'>;
type Pressed = 'save' | 'archive';

const NAME_MAX = 80;

/** `null` = the sheet is closed; an `id` of null = a new item. */
export type Editing<T> = { id: string | null; data: T | null } | null;

export type Editor<T> = {
  editing: Editing<T>;
  edit: (id: string, data: T) => () => void;
  add: () => void;
  close: () => void;
};

/** Which item of a list is open in its sheet. */
export function useEditing<T>(): Editor<T> {
  const [editing, setEditing] = useState<Editing<T>>(null);
  return {
    editing,
    edit: (id, data) => (): void => {
      setEditing({ id, data });
    },
    add: (): void => {
      setEditing({ id: null, data: null });
    },
    close: (): void => {
      setEditing(null);
    },
  };
}

type Archivable = NonNullable<Editing<{ archivedAt: number | null }>>;
type Titled = Exclude<CatalogueType, 'shiftTypes'>;

/** Each list's sheet titles: a new item, an item being edited. */
const TITLES: Record<Titled, readonly [MessageKey, MessageKey]> = {
  categories: ['settings.categories.new', 'settings.categories.edit'],
  qualifications: ['settings.qualifications.new', 'settings.qualifications.edit'],
  posts: ['settings.posts.new', 'settings.posts.edit'],
};

type SheetOf = { type: Titled; title: string; id: string | null; isArchived: boolean };

/** The sheet's type, title, `id` and `isArchived` for the item being edited. */
export const sheetOf = (type: Titled, editing: Archivable): SheetOf => ({
  type,
  title: t(TITLES[type][editing.id === null ? 0 : 1]),
  id: editing.id,
  isArchived: (editing.data?.archivedAt ?? null) !== null,
});

/** What a section hands its open sheet. */
export type SheetBase = { list: unknown; onClose: () => void; onSaved: () => void };

type ItemSheetProps = {
  type: CatalogueType;
  title: string;
  /** The item being edited, or null for a new one. */
  id: string | null;
  isArchived: boolean;
  /** A system item (the Shabbat/holiday category) can be renamed but not archived. */
  canArchive: boolean;
  /** The `data` of `saveCatalogueItem` for this type, built from the sheet's fields. */
  data: object;
  /** The section's live list: the sheet stays open, saving, until the list shows the change. */
  list?: unknown;
  onClose: () => void;
  onSaved: () => void;
  children: ReactNode;
};

const saveRequest =
  ({ type, id, data }: ItemSheetProps, orgId: string) =>
  () =>
    call<SaveAnswer>(
      'saveCatalogueItem',
      { type, data, ...(id === null ? {} : { id }) },
      { orgId },
    );

const archiveRequest =
  ({ type, id, isArchived }: ItemSheetProps, orgId: string) =>
  () =>
    call<ArchiveAnswer>('archiveCatalogueItem', { type, id, archived: !isArchived }, { orgId });

const closing =
  ({ onSaved, onClose }: ItemSheetProps) =>
  (): void => {
    onSaved();
    onClose();
  };

function useItemActions(props: ItemSheetProps) {
  const { orgId } = useOrg();
  const action = useAction(props.list === undefined ? [] : [props.list]);
  const [pressed, setPressed] = useState<Pressed>('save');
  const run = (which: Pressed, send: () => Promise<Answer<object, string>>) => (): void => {
    setPressed(which);
    action.run(send, closing(props));
  };
  const save = run('save', saveRequest(props, orgId));
  const archive = run('archive', archiveRequest(props, orgId));
  return { action, pressed, save, archive };
}

type ItemActions = ReturnType<typeof useItemActions>;
type ArchiveProps = { isArchived: boolean; actions: ItemActions };

function ArchiveButton({ isArchived, actions }: ArchiveProps) {
  const { action, pressed } = actions;
  return (
    <Button
      variant="quiet"
      fullWidth
      danger={!isArchived}
      disabled={action.isBusy}
      busy={action.isBusy && pressed === 'archive'}
      onClick={actions.archive}
    >
      {t(isArchived ? 'settings.catalogue.restore' : 'settings.catalogue.archive')}
    </Button>
  );
}

const saveButton = ({ action, pressed, save }: ItemActions) => ({
  label: saveLabel(action.isBusy && pressed === 'save'),
  busy: action.isBusy && pressed === 'save',
  disabled: action.isBusy,
  onClick: save,
});

type NotesProps = { canArchiveNow: boolean; action: Action };

function SheetNotes({ canArchiveNow, action }: NotesProps) {
  return (
    <>
      {canArchiveNow && <p className={styles.muted}>{t('settings.catalogue.archiveHint')}</p>}
      <ErrorLine
        code={action.errorCode}
        texts={{ INVALID_INPUT: t('settings.catalogue.invalid') }}
      />
    </>
  );
}

const sheetFrame = (actions: ItemActions, { title, onClose }: ItemSheetProps) => ({
  title,
  onClose,
  primary: saveButton(actions),
  secondary: { label: t('action.back'), onClick: onClose },
});

/** The sheet every catalogue item is edited in: its fields, save, and archive or restore. */
export function ItemSheet(props: ItemSheetProps): React.JSX.Element {
  const actions = useItemActions(props);
  const canArchive = props.id !== null && props.canArchive;
  return (
    <Sheet
      opened
      {...sheetFrame(actions, props)}
      footer={canArchive && <ArchiveButton isArchived={props.isArchived} actions={actions} />}
    >
      {props.children}
      <SheetNotes canArchiveNow={canArchive && !props.isArchived} action={actions.action} />
    </Sheet>
  );
}

type NameProps = { value: string; onChange: (value: string) => void };

/** The name field of a catalogue item. */
export function ItemName({ value, onChange }: NameProps): React.JSX.Element {
  return (
    <TextField
      label={t('settings.catalogue.name')}
      value={value}
      onChange={onChange}
      maxLength={NAME_MAX}
    />
  );
}

type RowProps = {
  name: string;
  meta?: string;
  chip?: string;
  isArchived: boolean;
  onEdit: () => void;
};

/** One line of a catalogue list: the name, what is known about it, and an edit button named after it. */
export function ItemRow({ name, meta, chip, isArchived, onEdit }: RowProps): React.JSX.Element {
  return (
    <li className={`${styles.rowItem ?? ''} ${isArchived ? (styles.archived ?? '') : ''}`}>
      <span className={styles.rowName}>
        <strong>{name}</strong>
        {meta && <span className={styles.rowMeta}>{meta}</span>}
      </span>
      {isArchived && <Chip tone="neutralMuted">{t('settings.catalogue.archived')}</Chip>}
      {chip && <Chip tone="neutral">{chip}</Chip>}
      <IconButton label={t('settings.catalogue.edit', { name })} onClick={onEdit}>
        <Pencil size={SIZE.iconSmall} aria-hidden="true" />
      </IconButton>
    </li>
  );
}

type AddProps = { label: string; onClick: () => void };

export function AddButton({ label, onClick }: AddProps): React.JSX.Element {
  return (
    <div className={styles.actions}>
      <Button variant="compact" onClick={onClick}>
        <Plus size={SIZE.iconSmall} aria-hidden="true" />
        <span>{label}</span>
      </Button>
    </div>
  );
}

/** Live items first, in the order given; archived ones after them. */
export function liveFirst<T extends { archivedAt: number | null }>(items: Item<T>[]): Item<T>[] {
  return [
    ...items.filter((item) => item.data.archivedAt === null),
    ...items.filter((item) => item.data.archivedAt !== null),
  ];
}
