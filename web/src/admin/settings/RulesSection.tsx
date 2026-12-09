// Default rules for new periods (design: A05-Settings, state "default rules"): what every new period
// starts from. The editor is the same as the rules tab of the period editor; a change here
// affects periods created afterwards only.
import type { Category, RuleSet } from '@shift-grid/rules';
import { call, type Answer } from '../../api/call.ts';
import { useAction } from '../../api/useAction.ts';
import { liveCategoriesOf, RulesEditor } from '../periods/RulesEditor.tsx';
import { Card } from '../../components/Card.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from '../../org/org.module.css';

type RulesProps = { categories: Item<Category>[]; onSaved: () => void };

/** The editor's save: busy, refused, or saved as the org's default rules. */
function useSaveRules(onSaved: () => void) {
  const { orgId, org } = useOrg();
  const action = useAction([org]);
  const onSave = (defaultRules: RuleSet): void => {
    action.run(
      () => call<Answer<object, string>>('updateOrg', { defaultRules }, { orgId }),
      onSaved,
    );
  };
  return { isBusy: action.isBusy, errorCode: action.errorCode, onSave };
}

function RulesIntro() {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('settings.rules.title')}</h2>
      <p className={styles.muted}>{t('settings.rules.text')}</p>
    </Card>
  );
}

export function RulesSection({ categories, onSaved }: RulesProps): React.JSX.Element {
  const { org } = useOrg();
  const saving = useSaveRules(onSaved);
  return (
    <>
      <RulesIntro />
      <RulesEditor
        rules={org.defaultRules}
        categories={liveCategoriesOf(categories)}
        note={t('periods.rules.noteDraft')}
        {...saving}
      />
    </>
  );
}
