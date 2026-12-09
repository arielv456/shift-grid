// A new org: its name, time zone and first admin. The server answers with the first admin's invite,
// shown once.
import { DEFAULT_TIMEZONE } from '@shift-grid/rules';
import { useState } from 'react';
import { call, type Answer } from '../api/call.ts';
import { ErrorLine } from '../api/ErrorLine.tsx';
import { useAction } from '../api/useAction.ts';
import { SelectField, TextField } from '../components/Field.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { t } from '../i18n/index.ts';
import styles from '../org/org.module.css';
import { AdminEmailField, joinLink } from './AdminEmailField.tsx';

type CreateAnswer = Answer<{ orgId: string; inviteToken: string | null }>;

/** A typed name's limit in the schema (`name`). */
const NAME_MAX = 80;

const TIMEZONES = Intl.supportedValuesOf('timeZone').map((zone) => ({
  value: zone,
  label: zone === DEFAULT_TIMEZONE ? t('settings.general.israel', { zone }) : zone,
}));

type NewOrgProps = {
  opened: boolean;
  onClose: () => void;
  onCreated: (link: string | null) => void;
};

function useNewOrg(onCreated: NewOrgProps['onCreated']) {
  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [email, setEmail] = useState('');
  const action = useAction();
  const send = () => call<CreateAnswer>('createOrg', { name, timezone, firstAdminEmail: email });
  const create = (): void => {
    action.run(send, (answer) => {
      setName('');
      setEmail('');
      onCreated(answer.inviteToken === null ? null : joinLink(answer.inviteToken));
    });
  };
  return { fields: { name, setName, timezone, setTimezone, email, setEmail }, action, create };
}

type Fields = ReturnType<typeof useNewOrg>['fields'];

export function NewOrgSheet({ opened, onClose, onCreated }: NewOrgProps): React.JSX.Element {
  const { fields, action, create } = useNewOrg(onCreated);
  const label = action.isBusy ? t('state.saving') : t('platform.new.create');
  return (
    <Sheet
      opened={opened}
      onClose={onClose}
      title={t('platform.new.title')}
      primary={{ label, disabled: action.isBusy, onClick: create }}
      secondary={{ label: t('action.back'), onClick: onClose }}
    >
      <NewOrgBody fields={fields} code={action.errorCode} />
    </Sheet>
  );
}

function NewOrgBody({ fields, code }: { fields: Fields; code: string | null }): React.JSX.Element {
  return (
    <>
      <NewOrgFields fields={fields} />
      <p className={styles.muted}>{t('platform.new.text')}</p>
      <ErrorLine code={code} texts={{ INVALID_INPUT: t('platform.new.invalid') }} />
    </>
  );
}

function NewOrgFields({ fields }: { fields: Fields }): React.JSX.Element {
  const { name, setName, timezone, setTimezone, email, setEmail } = fields;
  return (
    <>
      <TextField
        label={t('platform.new.name')}
        value={name}
        onChange={setName}
        maxLength={NAME_MAX}
      />
      <TimezoneField value={timezone} onChange={setTimezone} />
      <AdminEmailField value={email} onChange={setEmail} />
    </>
  );
}

function TimezoneField(props: { value: string; onChange: (zone: string) => void }) {
  return (
    <SelectField
      label={t('settings.general.timezone')}
      value={props.value}
      options={TIMEZONES}
      onChange={props.onChange}
    />
  );
}
