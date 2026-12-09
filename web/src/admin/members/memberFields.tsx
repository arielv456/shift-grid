// The name and phone fields of a member, the same in "add member" and "edit member".
import { TextField } from '../../components/Field.tsx';
import { t } from '../../i18n/index.ts';

const NAME_MAX = 80;

type FieldProps = { value: string; onChange: (value: string) => void };

export function NameField({ value, onChange }: FieldProps): React.JSX.Element {
  return (
    <TextField
      label={t('members.field.name')}
      value={value}
      onChange={onChange}
      maxLength={NAME_MAX}
    />
  );
}

export function PhoneField({
  label,
  value,
  onChange,
}: FieldProps & { label: string }): React.JSX.Element {
  return <TextField label={label} type="tel" dir="ltr" value={value} onChange={onChange} />;
}
