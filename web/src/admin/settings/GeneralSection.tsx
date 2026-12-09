// "general": the org's name, its time zone (locked once a period is published) and the words
// the org uses for its members.
import { DEFAULT_TIMEZONE } from '@shift-grid/rules';
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction } from '../../api/useAction.ts';
import { Card } from '../../components/Card.tsx';
import { FieldRow, SelectField, TextField } from '../../components/Field.tsx';
import { SaveButton } from '../../components/SaveButton.tsx';
import { useFields, type Bind } from '../../components/useFields.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from '../../org/org.module.css';

export type UpdateOrgAnswer = Answer<object, 'TIMEZONE_LOCKED' | 'UNKNOWN_ID' | 'NOTHING_TO_SAVE'>;

const TIMEZONES = Intl.supportedValuesOf('timeZone').map((zone) => ({
  value: zone,
  label: zone === DEFAULT_TIMEZONE ? t('settings.general.israel', { zone }) : zone,
}));

const TEXT_MAX = 80;
const ZONE_HINTS = {
  locked: 'settings.general.timezoneLocked',
  open: 'settings.general.timezoneHint',
} as const;

type Setter = (value: string) => void;
type TextProps = { label: string; value: string; onChange: Setter };

function useGeneralFields() {
  const { org } = useOrg();
  return useFields(() => ({
    name: org.name,
    timezone: org.timezone,
    member: org.terms.member,
    memberPlural: org.terms.memberPlural,
  }));
}

type Fields = ReturnType<typeof useGeneralFields>['fields'];
type Field = Bind<Fields>;

const generalInput = (fields: Fields, savedZone: string) => ({
  name: fields.name,
  terms: { member: fields.member, memberPlural: fields.memberPlural },
  // An unchanged zone is not sent, so a locked zone never blocks saving the rest.
  ...(fields.timezone === savedZone ? {} : { timezone: fields.timezone }),
});

function useGeneral(onSaved: () => void) {
  const { orgId, org } = useOrg();
  const { fields, field } = useGeneralFields();
  const action = useAction([org]);
  const save = (): void => {
    const input = generalInput(fields, org.timezone);
    action.run(() => call<UpdateOrgAnswer>('updateOrg', input, { orgId }), onSaved);
  };
  return { field, action, save };
}

function ShortField(props: TextProps) {
  return <TextField {...props} maxLength={TEXT_MAX} />;
}

function ZoneField({ value, onChange }: { value: string; onChange: Setter }) {
  const { org } = useOrg();
  return (
    <SelectField
      label={t('settings.general.timezone')}
      hint={t(org.timezoneLocked ? ZONE_HINTS.locked : ZONE_HINTS.open)}
      value={value}
      options={TIMEZONES}
      disabled={org.timezoneLocked}
      onChange={onChange}
    />
  );
}

function GeneralFields({ field }: { field: Field }) {
  return (
    <>
      <ShortField label={t('settings.general.name')} {...field('name')} />
      <ZoneField {...field('timezone')} />
      <FieldRow>
        <ShortField label={t('settings.general.term')} {...field('member')} />
        <ShortField label={t('settings.general.termPlural')} {...field('memberPlural')} />
      </FieldRow>
      <p className={styles.muted}>{t('settings.general.termHint')}</p>
    </>
  );
}

export function GeneralSection({ onSaved }: { onSaved: () => void }): React.JSX.Element {
  const { field, action, save } = useGeneral(onSaved);
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('settings.section.general')}</h2>
      <GeneralFields field={field} />
      <ErrorLine code={action.errorCode} texts={{ INVALID_INPUT: t('settings.general.invalid') }} />
      <div className={styles.actions}>
        <SaveButton isBusy={action.isBusy} onClick={save} />
      </div>
    </Card>
  );
}
