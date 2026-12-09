// Posts and qualifications (design: A05-Settings): each post says which qualifications it needs.
import type { Post, Qualification } from '@shift-grid/rules';
import { useState } from 'react';
import { Card } from '../../components/Card.tsx';
import { ToggleChip } from '../../components/Field.tsx';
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

type Posts = Item<Post>[];
type Qualifications = Item<Qualification>[];
type Requirement = [string[], (change: (list: string[]) => string[]) => void];
type Required = { required: string[]; setRequired: Requirement[1] };

function RequiredChip({ item, required, setRequired }: Required & { item: Item<Qualification> }) {
  const change = (isOn: boolean): void => {
    setRequired((list) => (isOn ? [...list, item.id] : list.filter((id) => id !== item.id)));
  };
  return (
    <ToggleChip label={item.data.name} pressed={required.includes(item.id)} onChange={change} />
  );
}

type ChipsProps = { qualifications: Qualifications; requirement: Requirement };

function RequiredChips({ qualifications, requirement }: ChipsProps) {
  const offered = qualifications.filter((item) => item.data.archivedAt === null);
  const [required, setRequired] = requirement;
  if (offered.length === 0) return null;
  return (
    <>
      <span className={styles.subhead}>{t('settings.posts.requires')}</span>
      <div className={styles.chips}>
        {offered.map((item) => (
          <RequiredChip key={item.id} item={item} required={required} setRequired={setRequired} />
        ))}
      </div>
    </>
  );
}

type PostFormProps = SheetBase & {
  editing: NonNullable<Editing<Post>>;
  qualifications: Qualifications;
};

function PostForm({ editing, qualifications, ...sheet }: PostFormProps) {
  const [name, setName] = useState(editing.data?.name ?? '');
  const requirement = useState(editing.data?.requiredQualificationIds ?? []);
  return (
    <ItemSheet
      {...sheetOf('posts', editing)}
      canArchive
      data={{ name, requiredQualificationIds: requirement[0] }}
      {...sheet}
    >
      <ItemName value={name} onChange={setName} />
      <RequiredChips qualifications={qualifications} requirement={requirement} />
    </ItemSheet>
  );
}

type QualificationFormProps = SheetBase & { editing: NonNullable<Editing<Qualification>> };

function QualificationForm({ editing, ...sheet }: QualificationFormProps) {
  const [name, setName] = useState(editing.data?.name ?? '');
  return (
    <ItemSheet {...sheetOf('qualifications', editing)} canArchive data={{ name }} {...sheet}>
      <ItemName value={name} onChange={setName} />
    </ItemSheet>
  );
}

type Lists = { posts: Posts; qualifications: Qualifications };

function requirementsText(post: Post, qualifications: Qualifications): string {
  if (post.requiredQualificationIds.length === 0) return t('settings.posts.noRequirements');
  const nameOf = (id: string): string =>
    qualifications.find((item) => item.id === id)?.data.name ?? '';
  return t('settings.posts.requiresList', {
    list: post.requiredQualificationIds.map(nameOf).join(', '),
  });
}

function PostRows({ posts, qualifications, editor }: Lists & { editor: Editor<Post> }) {
  return (
    <ul className={styles.rows}>
      {liveFirst(posts).map(({ id, data }) => (
        <ItemRow
          key={id}
          name={data.name}
          meta={requirementsText(data, qualifications)}
          isArchived={data.archivedAt !== null}
          onEdit={editor.edit(id, data)}
        />
      ))}
    </ul>
  );
}

function PostsCard({ editor, ...lists }: Lists & { editor: Editor<Post> }) {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('settings.posts.title')}</h2>
      {lists.posts.length === 0 && <p className={styles.muted}>{t('settings.posts.empty')}</p>}
      <PostRows {...lists} editor={editor} />
      <AddButton label={t('settings.posts.add')} onClick={editor.add} />
    </Card>
  );
}

type QualificationsProps = { qualifications: Qualifications; editor: Editor<Qualification> };

function QualificationRows({ qualifications, editor }: QualificationsProps) {
  return (
    <ul className={styles.rows}>
      {liveFirst(qualifications).map(({ id, data }) => (
        <ItemRow
          key={id}
          name={data.name}
          isArchived={data.archivedAt !== null}
          onEdit={editor.edit(id, data)}
        />
      ))}
    </ul>
  );
}

function QualificationsCard({ qualifications, editor }: QualificationsProps) {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('settings.qualifications.title')}</h2>
      {qualifications.length === 0 && (
        <p className={styles.muted}>{t('settings.qualifications.empty')}</p>
      )}
      <QualificationRows qualifications={qualifications} editor={editor} />
      <AddButton label={t('settings.qualifications.add')} onClick={editor.add} />
    </Card>
  );
}

type OpenPostProps = Lists & { editor: Editor<Post>; onSaved: () => void };

function OpenPost({ editor, onSaved, posts, qualifications }: OpenPostProps) {
  const { editing } = editor;
  if (!editing) return null;
  return (
    <PostForm
      key={editing.id ?? 'new'}
      editing={editing}
      qualifications={qualifications}
      list={posts}
      onClose={editor.close}
      onSaved={onSaved}
    />
  );
}

type OpenQualificationProps = QualificationsProps & { onSaved: () => void };

function OpenQualification({ qualifications, editor, onSaved }: OpenQualificationProps) {
  const { editing } = editor;
  if (!editing) return null;
  return (
    <QualificationForm
      key={editing.id ?? 'new'}
      editing={editing}
      list={qualifications}
      onClose={editor.close}
      onSaved={onSaved}
    />
  );
}

type SectionProps = Lists & { onSaved: () => void };

export function PostsSection({ onSaved, ...lists }: SectionProps): React.JSX.Element {
  const post = useEditing<Post>();
  const qualification = useEditing<Qualification>();
  const { qualifications } = lists;
  return (
    <div className={styles.grid2}>
      <PostsCard {...lists} editor={post} />
      <QualificationsCard qualifications={qualifications} editor={qualification} />
      <OpenPost {...lists} editor={post} onSaved={onSaved} />
      <OpenQualification qualifications={qualifications} editor={qualification} onSaved={onSaved} />
    </div>
  );
}
