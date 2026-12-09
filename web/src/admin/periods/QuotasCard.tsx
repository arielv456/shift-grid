// The quotas card of the rules editor (design: A03-Period, state "rules"): each quota is a name, the
// categories it counts and a min–max per member.
import type { Category, RuleSet } from '@shift-grid/rules';
import { Plus, Trash2 } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { Button, IconButton } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { TextField, ToggleChip } from '../../components/Field.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import shared from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import styles from './periods.module.css';
import { toggled, withNewQuota, withoutQuota, withQuota, type Quota } from './ruleEdits.ts';
import { LimitFields, type Limit } from './ruleFields.tsx';

const NAME_MAX = 80;

type SetRules = Dispatch<SetStateAction<RuleSet>>;
type Categories = Item<Category>[];
type QuotaProps = { quota: Quota; categories: Categories; setRules: SetRules };

function QuotaName({ quota, setRules }: Omit<QuotaProps, 'categories'>) {
  const rename = (label: string): void => {
    setRules((all) => withQuota(all, quota.id, { label }));
  };
  return (
    <TextField
      label={t('periods.rules.quotaName')}
      value={quota.label}
      maxLength={NAME_MAX}
      onChange={rename}
    />
  );
}

function QuotaHead({ quota, setRules }: Omit<QuotaProps, 'categories'>) {
  const remove = (): void => {
    setRules((all) => withoutQuota(all, quota.id));
  };
  return (
    <div className={styles.quotaHead}>
      <QuotaName quota={quota} setRules={setRules} />
      <IconButton label={t('periods.rules.removeQuota', { name: quota.label })} onClick={remove}>
        <Trash2 size={SIZE.iconSmall} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

type ChipProps = Omit<QuotaProps, 'categories'> & { category: Item<Category> };

function QuotaChip({ quota, category, setRules }: ChipProps) {
  const change = (isOn: boolean): void => {
    const selector = toggled(quota.selector, category.id, isOn);
    setRules((all) => withQuota(all, quota.id, { selector }));
  };
  return (
    <ToggleChip
      label={category.data.name}
      pressed={quota.selector.includes(category.id)}
      onChange={change}
    />
  );
}

function QuotaChips({ quota, categories, setRules }: QuotaProps) {
  return (
    <div className={shared.chips}>
      {categories.map((category) => (
        <QuotaChip key={category.id} quota={quota} category={category} setRules={setRules} />
      ))}
    </div>
  );
}

const quotaTitle = (quota: Quota): string =>
  quota.label === '' ? t('periods.rules.newQuota') : quota.label;

function QuotaFields(props: QuotaProps) {
  const { quota, setRules } = props;
  const limit = (change: Limit): void => {
    setRules((all) => withQuota(all, quota.id, change));
  };
  return (
    <fieldset className={styles.quota}>
      <legend className={styles.hidden}>{quotaTitle(quota)}</legend>
      <QuotaHead quota={quota} setRules={setRules} />
      <QuotaChips {...props} />
      <LimitFields min={quota.min} max={quota.max} onChange={limit} />
    </fieldset>
  );
}

function QuotasHead({ setRules }: { setRules: SetRules }) {
  const add = (): void => {
    setRules(withNewQuota);
  };
  return (
    <div className={shared.between}>
      <h2 className={shared.cardTitle}>{t('periods.rules.quotas')}</h2>
      <Button variant="compact" onClick={add}>
        <Plus size={SIZE.iconSmall} aria-hidden="true" />
        <span>{t('periods.rules.addQuota')}</span>
      </Button>
    </div>
  );
}

type CardProps = { rules: RuleSet; categories: Categories; note: string; setRules: SetRules };

export function QuotasCard({ rules, categories, note, setRules }: CardProps): React.JSX.Element {
  return (
    <Card>
      <QuotasHead setRules={setRules} />
      <p className={shared.muted}>{t('periods.rules.quotasHint')}</p>
      {rules.quotas.map((quota) => (
        <QuotaFields key={quota.id} quota={quota} categories={categories} setRules={setRules} />
      ))}
      <p className={shared.muted}>{note}</p>
    </Card>
  );
}
