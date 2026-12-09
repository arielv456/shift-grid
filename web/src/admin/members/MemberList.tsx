// The members tab (design: A04-Members): the active members with search, one ruled list whose rows
// open the member (no initial circles), and "add member" for someone with no login yet.
import { formatInstantDate, type MemberDoc } from '@shift-grid/rules';
import { ChevronLeft, Plus, UserRoundSearch } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { Link } from 'react-router';
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { Chip } from '../../components/Card.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { EmptyState } from '../../components/States.tsx';
import { useOpen, type Opening } from '../../components/useOpen.ts';
import type { Item } from '../../data/useFirestore.ts';
import { LOCALE, t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import { NameField, PhoneField } from './memberFields.tsx';

type AddAnswer = Answer<{ memberId: string }>;
type OnToast = (text: string) => void;
type Members = Item<MemberDoc>[];

function useNewMember() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const clear = (): void => {
    setName('');
    setPhone('');
  };
  return { name, setName, phone, setPhone, clear };
}

type NewMember = ReturnType<typeof useNewMember>;

const addInput = ({ name, phone }: NewMember) => ({
  displayName: name,
  phone: phone.trim() === '' ? null : phone,
});

function useAddMember(list: unknown, onAdded: (name: string) => void) {
  const { orgId } = useOrg();
  const fields = useNewMember();
  const action = useAction([list]);
  const add = (): void => {
    action.run(
      () => call<AddAnswer>('addMember', addInput(fields), { orgId }),
      () => {
        onAdded(fields.name.trim());
        fields.clear();
      },
    );
  };
  return { ...fields, action, add };
}

type Adding = ReturnType<typeof useAddMember>;

const addSheet = ({ action, add }: Adding) => ({
  title: t('members.add.title'),
  text: t('members.add.text'),
  primary: {
    label: action.isBusy ? t('state.saving') : t('members.add.save'),
    busy: action.isBusy,
    onClick: add,
  },
});

const addErrors = () => ({ INVALID_INPUT: t('members.add.invalid') });

function NewMemberFields({ adding }: { adding: Adding }) {
  return (
    <>
      <NameField value={adding.name} onChange={adding.setName} />
      <PhoneField
        label={t('members.field.phoneOptional')}
        value={adding.phone}
        onChange={adding.setPhone}
      />
    </>
  );
}

type AddProps = {
  opened: boolean;
  list: unknown;
  onClose: () => void;
  onAdded: (name: string) => void;
};

function AddMemberSheet({ opened, list, onClose, onAdded }: AddProps) {
  const adding = useAddMember(list, onAdded);
  return (
    <Sheet
      opened={opened}
      onClose={onClose}
      {...addSheet(adding)}
      secondary={{ label: t('action.back'), onClick: onClose }}
    >
      <NewMemberFields adding={adding} />
      <ErrorLine code={adding.action.errorCode} texts={addErrors()} />
    </Sheet>
  );
}

type AddMemberProps = { adding: Opening; list: unknown; onToast: OnToast };

function AddMember({ adding, list, onToast }: AddMemberProps) {
  const added = (name: string): void => {
    adding.close();
    onToast(t('members.add.done', { name }));
  };
  return (
    <AddMemberSheet opened={adding.isOpen} list={list} onClose={adding.close} onAdded={added} />
  );
}

function SearchBox({ search, onSearch }: { search: string; onSearch: (search: string) => void }) {
  const change = (event: ChangeEvent<HTMLInputElement>): void => {
    onSearch(event.target.value);
  };
  return (
    <input
      type="search"
      className={styles.search}
      placeholder={t('members.search')}
      aria-label={t('members.search')}
      value={search}
      onChange={change}
    />
  );
}

function AddButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="compact" onClick={onClick}>
      <Plus size={SIZE.iconSmall} aria-hidden="true" />
      <span>{t('members.add.open')}</span>
    </Button>
  );
}

function MemberText({ member }: { member: MemberDoc }) {
  const { org } = useOrg();
  return (
    <span className={styles.memberText}>
      <strong>{member.displayName}</strong>
      <span className={styles.rowMeta}>
        {t('members.joined', { date: formatInstantDate(member.joinedAt, org.timezone) })}
      </span>
    </span>
  );
}

function MemberCard({ item }: { item: Item<MemberDoc> }) {
  const { orgId } = useOrg();
  const { id, data } = item;
  return (
    <Link to={`/o/${orgId}/admin/members/${id}`} className={styles.memberCard}>
      <MemberText member={data} />
      {data.role === 'admin' && <Chip tone="primarySoft">{t('members.role.admin')}</Chip>}
      {data.uid === null && <Chip tone="neutralMuted">{t('members.noLogin')}</Chip>}
      <ChevronLeft className={styles.chevron} size={SIZE.icon} aria-hidden="true" />
    </Link>
  );
}

function NoMatch() {
  return (
    <EmptyState
      icon={<UserRoundSearch size={SIZE.iconState} aria-hidden="true" />}
      title={t('members.noMatch.title')}
      text={t('members.noMatch.text')}
    />
  );
}

function MemberGrid({ shown }: { shown: Members }) {
  if (shown.length === 0) return <NoMatch />;
  return (
    <div className={styles.memberList}>
      {shown.map((item) => (
        <MemberCard key={item.id} item={item} />
      ))}
    </div>
  );
}

function matching(members: Members, search: string): Members {
  const wanted = search.trim().toLocaleLowerCase(LOCALE);
  return members.filter((item) => item.data.displayName.toLocaleLowerCase(LOCALE).includes(wanted));
}

type ListProps = {
  members: Members;
  /** The live members listener: the add sheet closes once the list shows the new member. */
  list: unknown;
  onToast: OnToast;
};

export function MemberList({ members, list, onToast }: ListProps): React.JSX.Element {
  const [search, setSearch] = useState('');
  const adding = useOpen();
  return (
    <>
      <div className={styles.actions}>
        <SearchBox search={search} onSearch={setSearch} />
        <AddButton onClick={adding.open} />
      </div>
      <MemberGrid shown={matching(members, search)} />
      <AddMember adding={adding} list={list} onToast={onToast} />
    </>
  );
}
