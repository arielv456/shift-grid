// The theme choice and the user's orgs (M06, the display and orgs cards). The theme is kept on this
// device by Mantine's colour-scheme store; "by the device" follows the system setting.
import { useMantineColorScheme, type MantineColorScheme } from '@mantine/core';
import { ButtonLink } from '../../components/Button.tsx';
import { Card, Chip } from '../../components/Card.tsx';
import { Choice } from '../../components/Field.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../OrgContext.ts';
import styles from '../org.module.css';
import profile from './profile.module.css';

const THEME_OPTIONS: readonly { value: MantineColorScheme; label: string }[] = [
  { value: 'auto', label: t('profile.themeSystem') },
  { value: 'light', label: t('profile.themeLight') },
  { value: 'dark', label: t('profile.themeDark') },
];

export function ThemeCard(): React.JSX.Element {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('profile.theme')}</h2>
      <Choice
        label={t('profile.themeLabel')}
        value={colorScheme}
        options={THEME_OPTIONS}
        isEven
        onChange={setColorScheme}
      />
    </Card>
  );
}

export function OrgsCard(): React.JSX.Element {
  const { orgId, activeOrgs } = useOrg();
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('profile.orgs')}</h2>
      <ul className={styles.rules}>
        {activeOrgs.map((item) => (
          <OrgRow key={item.orgId} item={item} isCurrent={item.orgId === orgId} />
        ))}
      </ul>
    </Card>
  );
}

type OrgRowProps = { item: { orgId: string; name: string }; isCurrent: boolean };

function OrgRow({ item, isCurrent }: OrgRowProps): React.JSX.Element {
  return (
    <li className={profile.orgRow}>
      <span>{item.name}</span>
      {isCurrent ? (
        <Chip tone="ok">{t('profile.activeNow')}</Chip>
      ) : (
        <ButtonLink to={`/o/${item.orgId}`}>{t('profile.switch')}</ButtonLink>
      )}
    </li>
  );
}
