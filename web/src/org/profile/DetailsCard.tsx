// The member's name and phone in this org (M06, the details card). Each field is saved when it is left, if it
// changed; the phone is visible to admins and to a member in a swap with them only.
import type { MemberDoc, MemberPrivate } from '@shift-grid/rules';
import { useState } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { errorText } from '../../api/errors.ts';
import { useAction } from '../../api/useAction.ts';
import { Card } from '../../components/Card.tsx';
import { TextField } from '../../components/Field.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../OrgContext.ts';
import styles from '../org.module.css';

export type UpdateMyProfileAnswer = Answer<object, 'NOT_FOUND'>;
type Change = { displayName: string } | { phone: string | null };

/** The member's limit in the schema. */
const NAME_MAX = 80;

type Props = { member: MemberDoc; secret: MemberPrivate; onSaved: () => void };

export function DetailsCard({ member, secret, onSaved }: Props): React.JSX.Element {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('profile.details')}</h2>
      <NameField saved={member.displayName} onSaved={onSaved} />
      <PhoneField saved={secret.phone ?? null} onSaved={onSaved} />
    </Card>
  );
}

/** Saves one change to the member's own details. */
function useProfileSave(onSaved: () => void) {
  const { orgId } = useOrg();
  const action = useAction();
  const save = (change: Change): void => {
    action.run(() => call<UpdateMyProfileAnswer>('updateMyProfile', change, { orgId }), onSaved);
  };
  return { action, save };
}

const codeText = (code: string | null, invalid: string): string | undefined =>
  code === null ? undefined : code === 'INVALID_INPUT' ? invalid : errorText(code);

/** Saved when it is left, if it changed; an empty name is refused before it is sent. */
function useNameField(saved: string, onSaved: () => void) {
  const [name, setName] = useState(saved);
  const [isMissing, setIsMissing] = useState(false);
  const { action, save } = useProfileSave(onSaved);
  const onBlur = (): void => {
    const trimmed = name.trim();
    setIsMissing(trimmed === '');
    if (trimmed !== '' && trimmed !== saved) save({ displayName: trimmed });
  };
  const missing = t('profile.nameMissing');
  const error = isMissing ? missing : codeText(action.errorCode, missing);
  return { value: name, error, onChange: setName, onBlur };
}

function NameField({ saved, onSaved }: { saved: string; onSaved: () => void }): React.JSX.Element {
  const field = useNameField(saved, onSaved);
  return (
    <TextField label={t('profile.name')} maxLength={NAME_MAX} autoComplete="name" {...field} />
  );
}

/** Saved when it is left, if it changed; an empty phone removes it. */
function usePhoneField(saved: string | null, onSaved: () => void) {
  const [phone, setPhone] = useState(saved ?? '');
  const { action, save } = useProfileSave(onSaved);
  const onBlur = (): void => {
    const typed = phone.trim() === '' ? null : phone.trim();
    if (typed !== saved) save({ phone: typed });
  };
  const error = codeText(action.errorCode, t('profile.phoneInvalid'));
  return { value: phone, error, onChange: setPhone, onBlur };
}

type PhoneFieldProps = { saved: string | null; onSaved: () => void };

function PhoneField({ saved, onSaved }: PhoneFieldProps): React.JSX.Element {
  const field = usePhoneField(saved, onSaved);
  return (
    <TextField
      label={t('profile.phone')}
      type="tel"
      dir="ltr"
      autoComplete="tel"
      placeholder={t('profile.phonePlaceholder')}
      hint={t('profile.phoneHint')}
      {...field}
    />
  );
}
