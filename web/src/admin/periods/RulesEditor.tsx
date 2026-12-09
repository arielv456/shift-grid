// The rules editor (design: A03-Period, state "rules"): the total per member, rest and consecutive
// days, and quotas by category. Used for a period's rules and for the org's default rules.
// An empty field means "no limit". Each card says what it is for, and a line under it puts the numbers
// typed into words (admins could not tell what "total per member" counted).
import type { Category, RuleSet } from '@shift-grid/rules';
import { Trash2 } from 'lucide-react';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { Button, IconButton } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { FieldRow, TextField, ToggleChip } from '../../components/Field.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import shared from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import { QuotasCard } from './QuotasCard.tsx';
import { isComplete, isSingle, trimmed, withConsecutive, withoutConsecutive } from './ruleEdits.ts';
import { LimitFields, Says, toLimit, type Limit } from './ruleFields.tsx';
import { totalText } from './ruleText.ts';

const MAX_REST_HOURS = 168;

type SetRules = Dispatch<SetStateAction<RuleSet>>;
type Categories = Item<Category>[];
type Editing = { rules: RuleSet; setRules: SetRules };

/** The categories the editor offers: not archived, time categories first, then in the org's order. */
export const liveCategoriesOf = (categories: Categories): Categories =>
  categories
    .filter((item) => item.data.archivedAt === null)
    .sort(
      (a, b) =>
        Number(a.data.kind !== 'time') - Number(b.data.kind !== 'time') ||
        a.data.order - b.data.order,
    );

function TotalCard({ rules, setRules }: Editing) {
  const change = (total: Limit): void => {
    setRules((all) => ({ ...all, total }));
  };
  return (
    <Card>
      <h2 className={shared.cardTitle}>{t('periods.rules.total')}</h2>
      <p className={shared.muted}>{t('periods.rules.totalHint')}</p>
      <LimitFields min={rules.total.min} max={rules.total.max} onChange={change} />
      <Says>{totalText(rules.total)}</Says>
    </Card>
  );
}

const restBinding = ({ rules, setRules }: Editing) => ({
  value: String(rules.restHours),
  onChange: (text: string): void => {
    setRules((all) => ({ ...all, restHours: toLimit(text, MAX_REST_HOURS) ?? 0 }));
  },
});

function RestField(editing: Editing) {
  return (
    <FieldRow isCompact>
      <TextField
        label={t('periods.rules.restHours')}
        type="number"
        inputMode="numeric"
        min={0}
        max={MAX_REST_HOURS}
        {...restBinding(editing)}
      />
    </FieldRow>
  );
}

type CategoryProps = Editing & { category: Item<Category> };

function ConsecutiveChip({ category, rules, setRules }: CategoryProps) {
  const change = (isOn: boolean): void => {
    setRules((all) => withConsecutive(all, category.id, isOn));
  };
  const isOn = rules.noConsecutive.some((rule) => isSingle(rule, category.id));
  return <ToggleChip label={category.data.name} pressed={isOn} onChange={change} />;
}

type Rule = RuleSet['noConsecutive'][number];
type RuleProps = { rule: Rule; categories: Categories; setRules: SetRules };

const namesText = (ids: string[], categories: Categories): string =>
  ids.map((id) => categories.find((item) => item.id === id)?.data.name ?? '').join(', ');

/** A rule over several categories (made elsewhere): shown in words, and removable. */
function CombinedRule({ rule, categories, setRules }: RuleProps) {
  const remove = (): void => {
    setRules((all) => withoutConsecutive(all, rule.id));
  };
  return (
    <div className={shared.between}>
      <span className={shared.muted}>
        {t('periods.rules.noConsecutiveOf', { list: namesText(rule.selector, categories) })}
      </span>
      <IconButton label={t('periods.rules.removeRule')} onClick={remove}>
        <Trash2 size={SIZE.iconSmall} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

type RestProps = Editing & { categories: Categories };

function ConsecutiveChips({ categories, ...editing }: RestProps) {
  return (
    <>
      <span className={shared.subhead}>{t('periods.rules.noConsecutive')}</span>
      <div className={shared.chips}>
        {categories.map((category) => (
          <ConsecutiveChip key={category.id} category={category} {...editing} />
        ))}
      </div>
    </>
  );
}

function CombinedRules({ rules, categories, setRules }: RestProps) {
  return rules.noConsecutive
    .filter((rule) => rule.selector.length > 1)
    .map((rule) => (
      <CombinedRule key={rule.id} rule={rule} categories={categories} setRules={setRules} />
    ));
}

function RestSays({ rules, categories }: { rules: RuleSet; categories: Categories }) {
  const single = categories
    .filter((category) => rules.noConsecutive.some((rule) => isSingle(rule, category.id)))
    .map((category) => category.data.name);
  return (
    <>
      <Says>{t('periods.rules.restSays', { hours: rules.restHours })}</Says>
      {single.length > 0 && (
        <Says>{t('periods.rules.consecutiveSays', { list: single.join(', ') })}</Says>
      )}
    </>
  );
}

function RestCard(props: RestProps) {
  return (
    <Card>
      <h2 className={shared.cardTitle}>{t('periods.rules.restTitle')}</h2>
      <p className={shared.muted}>{t('periods.rules.restHint')}</p>
      <RestField {...props} />
      <ConsecutiveChips {...props} />
      <CombinedRules {...props} />
      <RestSays rules={props.rules} categories={props.categories} />
    </Card>
  );
}

type Props = {
  rules: RuleSet;
  /** Live categories of the org, time categories first. */
  categories: Categories;
  isBusy: boolean;
  errorCode: string | null;
  note: string;
  onSave: (rules: RuleSet) => void;
};

function SaveRules({ rules, isBusy, errorCode, onSave }: Omit<Props, 'categories' | 'note'>) {
  const isValid = isComplete(rules);
  const save = (): void => {
    onSave(trimmed(rules));
  };
  return (
    <>
      {!isValid && <p className={shared.muted}>{t('periods.rules.incomplete')}</p>}
      <ErrorLine code={errorCode} />
      <Button disabled={!isValid} busy={isBusy} onClick={save}>
        {isBusy ? t('state.saving') : t('periods.rules.save')}
      </Button>
    </>
  );
}

export function RulesEditor(props: Props): React.JSX.Element {
  const [rules, setRules] = useState(props.rules);
  const editing = { rules, setRules, categories: props.categories };
  return (
    <>
      <div className={shared.grid2}>
        <TotalCard {...editing} />
        <RestCard {...editing} />
      </div>
      <QuotasCard {...editing} note={props.note} />
      <SaveRules {...props} rules={rules} />
    </>
  );
}
