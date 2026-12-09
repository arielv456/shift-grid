// The first admin's email, where an org is created and where its first invite is made again.
import { TextField } from '../components/Field.tsx';
import { SITE_ORIGIN } from '../config.ts';
import { t } from '../i18n/index.ts';

type Props = { value: string; onChange: (value: string) => void };

export function AdminEmailField({ value, onChange }: Props): React.JSX.Element {
  return (
    <TextField
      label={t('platform.new.email')}
      type="email"
      dir="ltr"
      autoComplete="off"
      value={value}
      onChange={onChange}
    />
  );
}

/** The join link of an invite, shown once. */
export const joinLink = (inviteToken: string): string => `${SITE_ORIGIN}/join/${inviteToken}`;
