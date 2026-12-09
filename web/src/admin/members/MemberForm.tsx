// The member form (design: A04-Members, "edit member"): name, phone, role, qualifications and
// restrictions, saved together; the personal invite and the override cards beside it.
import type { Category, MemberDoc, MemberPrivate, Qualification, Role } from '@shift-grid/rules';
import { useState } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { Card, Toast } from '../../components/Card.tsx';
import { Choice, ToggleChip } from '../../components/Field.tsx';
import { useOpen } from '../../components/useOpen.ts';
import { useToast } from '../../components/useToast.ts';
import type { Item } from '../../data/useFirestore.ts';
import { SaveButton } from '../../components/SaveButton.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { OrgScreen } from '../../org/OrgScreen.tsx';
import styles from '../../org/org.module.css';
import { NameField, PhoneField } from './memberFields.tsx';
import { MemberRemoval } from './MemberRemoval.tsx';
import { OverrideCard } from './OverrideCard.tsx';
import { PersonalInvite } from './PersonalInvite.tsx';

type UpdateAnswer = Answer<object, 'NOT_FOUND' | 'LAST_ADMIN' | 'UNKNOWN_ID'>;

const ROLE_OPTIONS: readonly { value: Role; label: string }[] = [
  { value: 'member', label: t('members.role.member') },
  { value: 'admin', label: t('members.role.admin') },
];

export type FormProps = {
  memberId: string;
  member: MemberDoc;
  secret: MemberPrivate;
  qualifications: Item<Qualification>[];
  categories: Item<Category>[];
};

type Fields = {
  displayName: string;
  phone: string;
  role: Role;
  qualificationIds: string[];
  restrictionCategoryIds: string[];
};
type ListKey = 'qualificationIds' | 'restrictionCategoryIds';

const fieldsOf = (member: MemberDoc, secret: MemberPrivate): Fields => ({
  displayName: member.displayName,
  phone: secret.phone ?? '',
  role: member.role,
  qualificationIds: secret.qualificationIds,
  restrictionCategoryIds: secret.restrictionCategoryIds,
});

function withPart<Key extends keyof Fields>(fields: Fields, key: Key, value: Fields[Key]): Fields {
  const part: Partial<Fields> = {};
  part[key] = value;
  return { ...fields, ...part };
}

function withToggled(fields: Fields, key: ListKey, id: string, isOn: boolean): Fields {
  const list = fields[key];
  return withPart(fields, key, isOn ? [...list, id] : list.filter((item) => item !== id));
}

function useFields(member: MemberDoc, secret: MemberPrivate) {
  const [fields, setFields] = useState(() => fieldsOf(member, secret));
  const setPart =
    <Key extends keyof Fields>(key: Key) =>
    (value: Fields[Key]): void => {
      setFields((current) => withPart(current, key, value));
    };
  const toggle =
    (key: ListKey, id: string) =>
    (isOn: boolean): void => {
      setFields((current) => withToggled(current, key, id, isOn));
    };
  return { fields, setPart, toggle };
}

const updateInput = (memberId: string, fields: Fields) => ({
  ...fields,
  memberId,
  phone: fields.phone.trim() === '' ? null : fields.phone,
});

function useMemberForm({ memberId, member, secret }: FormProps) {
  const { orgId } = useOrg();
  const form = useFields(member, secret);
  const [toast, setToast] = useToast();
  const save = useAction([member, secret]);
  const handleSave = (): void => {
    save.run(
      () => call<UpdateAnswer>('updateMember', updateInput(memberId, form.fields), { orgId }),
      () => {
        setToast(t('state.saved'));
      },
    );
  };
  return { ...form, toast, setToast, save, handleSave };
}

type Form = ReturnType<typeof useMemberForm>;
type FormView = { form: Form };

function RoleField({ member, form }: FormView & { member: MemberDoc }) {
  if (member.uid === null) return <p className={styles.muted}>{t('members.edit.noAccountRole')}</p>;
  return (
    <Choice
      label={t('members.field.role')}
      value={form.fields.role}
      options={ROLE_OPTIONS}
      onChange={form.setPart('role')}
    />
  );
}

function DetailsCard({ member, form }: FormView & { member: MemberDoc }) {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{member.displayName}</h2>
      <NameField value={form.fields.displayName} onChange={form.setPart('displayName')} />
      <PhoneField
        label={t('members.field.phone')}
        value={form.fields.phone}
        onChange={form.setPart('phone')}
      />
      <RoleField member={member} form={form} />
    </Card>
  );
}

type Named = Item<{ name: string }>;
type ChipsProps = FormView & { listKey: ListKey };

function ListChip({ item, listKey, form }: ChipsProps & { item: Named }) {
  return (
    <ToggleChip
      label={item.data.name}
      tone={listKey === 'restrictionCategoryIds' ? 'warn' : 'ok'}
      pressed={form.fields[listKey].includes(item.id)}
      onChange={form.toggle(listKey, item.id)}
    />
  );
}

function ToggleChips({ items, ...chips }: ChipsProps & { items: Named[] }) {
  return (
    <div className={styles.chips}>
      {items.map((item) => (
        <ListChip key={item.id} item={item} {...chips} />
      ))}
    </div>
  );
}

function Qualifications({ qualifications, form }: FormView & { qualifications: Named[] }) {
  if (qualifications.length === 0) {
    return <p className={styles.muted}>{t('members.edit.noQualifications')}</p>;
  }
  return <ToggleChips items={qualifications} listKey="qualificationIds" form={form} />;
}

/** Removing is kept apart from saving, at the foot of the page, so it is never tapped by mistake. */
function RemoveRow({ onRemove }: { onRemove: () => void }) {
  return (
    <div className={styles.actions}>
      <Button variant="secondary" danger onClick={onRemove}>
        {t('members.remove.open')}
      </Button>
    </div>
  );
}

function SaveRow({ form }: FormView) {
  return (
    <div className={styles.actions}>
      <SaveButton isBusy={form.save.isBusy} onClick={form.handleSave} />
    </div>
  );
}

type CardsProps = FormView & { props: FormProps };

function LimitsCard({ props, form }: CardsProps) {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('members.edit.limitsTitle')}</h2>
      <p className={styles.muted}>{t('members.edit.limitsNote')}</p>
      <span className={styles.subhead}>{t('members.edit.qualifications')}</span>
      <Qualifications qualifications={props.qualifications} form={form} />
      <span className={styles.subhead}>{t('members.edit.restrictions')}</span>
      <ToggleChips items={props.categories} listKey="restrictionCategoryIds" form={form} />
      <ErrorLine code={form.save.errorCode} texts={{ INVALID_INPUT: t('members.edit.invalid') }} />
      <SaveRow form={form} />
    </Card>
  );
}

function MemberCards(cards: CardsProps) {
  const { props, form } = cards;
  return (
    <div className={styles.grid2}>
      <DetailsCard member={props.member} form={form} />
      <LimitsCard {...cards} />
      {props.member.uid === null && <PersonalInvite memberId={props.memberId} />}
      <OverrideCard memberId={props.memberId} onSaved={form.setToast} />
    </div>
  );
}

export function MemberForm(props: FormProps): React.JSX.Element {
  const form = useMemberForm(props);
  const removing = useOpen();
  const toast = form.toast && <Toast>{form.toast}</Toast>;
  const removal = { memberId: props.memberId, name: props.member.displayName };
  return (
    <OrgScreen title={t('members.edit.title')} isAdminScreen toast={toast}>
      <MemberCards props={props} form={form} />
      <RemoveRow onRemove={removing.open} />
      <MemberRemoval {...removal} removing={removing} />
    </OrgScreen>
  );
}
