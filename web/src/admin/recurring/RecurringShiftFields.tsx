// The fields of a recurring shift, in the order an admin thinks of one: when it starts and ends,
// what kind it is (guessed from the hours), its name (the kind's, until one is typed), the weekdays and
// how many people. The post is asked only when the org has more than one.
import type { Category, Post } from '@shift-grid/rules';
import {
  Choice,
  FieldRow,
  SelectField,
  StepperField,
  TextField,
  ToggleChip,
} from '../../components/Field.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import shared from '../../org/org.module.css';
import {
  DAY_KEYS,
  DAYS,
  MAX_PEOPLE,
  nameOf,
  suggestedCategory,
  type RecurringShiftDraft,
} from './recurringShift.ts';

type Props = {
  draft: RecurringShiftDraft;
  timeCategories: Item<Category>[];
  /** Live posts only. */
  posts: Item<Post>[];
  onChange: (draft: RecurringShiftDraft) => void;
};

type Change = (part: Partial<RecurringShiftDraft>) => void;
type FieldProps = { draft: RecurringShiftDraft; change: Change; timeCategories: Item<Category>[] };

const fieldsOf = ({ draft, timeCategories, onChange }: Props): FieldProps => ({
  draft,
  timeCategories,
  change: (part) => {
    onChange({ ...draft, ...part });
  },
});

export function RecurringShiftFields(props: Props): React.JSX.Element {
  const fields = fieldsOf(props);
  const { posts } = props;
  return (
    <>
      <TimeFields {...fields} />
      <KindSection {...fields} />
      <NameField {...fields} />
      <DaysSection {...fields} />
      <HeadcountField {...fields} />
      {posts.length > 1 && <PostField posts={posts} {...fields} />}
    </>
  );
}

const nameOptions = (items: Item<{ name: string }>[]) =>
  items.map((item) => ({ value: item.id, label: item.data.name }));

/** A field's change handler that sets one part of the draft. */
function setPart<Key extends keyof RecurringShiftDraft>(change: Change, key: Key) {
  return (value: RecurringShiftDraft[Key]): void => {
    const part: Partial<RecurringShiftDraft> = {};
    part[key] = value;
    change(part);
  };
}

/** The start time; until a kind is chosen, it also suggests the kind from the hours. */
function startChange({ draft, change, timeCategories }: FieldProps) {
  return (startLocal: string): void => {
    const timeCategoryId = suggestedCategory(startLocal, timeCategories);
    change({ startLocal, ...(draft.isKindChosen ? {} : { timeCategoryId }) });
  };
}

const TIME_LABELS = {
  startLocal: 'settings.shiftTypes.start',
  endLocal: 'settings.shiftTypes.end',
} as const;

function TimeField({ part, fields }: { part: keyof typeof TIME_LABELS; fields: FieldProps }) {
  const onChange = part === 'startLocal' ? startChange(fields) : setPart(fields.change, part);
  const value = fields.draft[part];
  return <TextField label={t(TIME_LABELS[part])} type="time" value={value} onChange={onChange} />;
}

function TimeFields(fields: FieldProps) {
  const { endLocal, startLocal } = fields.draft;
  const isOvernight = endLocal !== '' && endLocal < startLocal;
  return (
    <>
      <FieldRow>
        <TimeField part="startLocal" fields={fields} />
        <TimeField part="endLocal" fields={fields} />
      </FieldRow>
      {isOvernight && <p className={shared.muted}>{t('recurring.overnight')}</p>}
    </>
  );
}

function KindSection(fields: FieldProps) {
  return (
    <>
      <span className={shared.subhead}>{t('recurring.kind')}</span>
      <KindChoice {...fields} />
      <p className={shared.muted}>{t('recurring.kindHint')}</p>
    </>
  );
}

function KindChoice({ draft, change, timeCategories }: FieldProps) {
  const choose = (timeCategoryId: string): void => {
    change({ timeCategoryId, isKindChosen: true });
  };
  return (
    <Choice
      label={t('recurring.kind')}
      value={draft.timeCategoryId}
      options={nameOptions(timeCategories)}
      onChange={choose}
    />
  );
}

function NameField({ draft, change, timeCategories }: FieldProps) {
  return (
    <TextField
      label={t('settings.catalogue.name')}
      hint={t('recurring.nameHint')}
      value={nameOf(draft, timeCategories)}
      maxLength={80}
      onChange={setPart(change, 'typedName')}
    />
  );
}

type Day = (typeof DAYS)[number];

const toggledDays = (days: number[], day: Day, isOn: boolean): number[] =>
  isOn ? [...days, day] : days.filter((item) => item !== day);

function DayChip({ day, draft, change }: FieldProps & { day: Day }) {
  const toggle = (isOn: boolean): void => {
    change({ daysOfWeek: toggledDays(draft.daysOfWeek, day, isOn) });
  };
  const isOn = draft.daysOfWeek.includes(day);
  return <ToggleChip label={t(DAY_KEYS[day])} pressed={isOn} onChange={toggle} />;
}

function NoDays() {
  return (
    <p role="alert" className={shared.muted}>
      {t('recurring.noDays')}
    </p>
  );
}

function DaysSection(fields: FieldProps) {
  return (
    <>
      <span className={shared.subhead}>{t('recurring.days')}</span>
      <div className={shared.chips}>
        {DAYS.map((day) => (
          <DayChip key={day} day={day} {...fields} />
        ))}
      </div>
      {fields.draft.daysOfWeek.length === 0 && <NoDays />}
    </>
  );
}

function HeadcountField({ draft, change }: FieldProps) {
  return (
    <StepperField
      label={t('settings.shiftTypes.headcount')}
      value={draft.headcount}
      min={1}
      max={MAX_PEOPLE}
      fewerLabel={t('recurring.fewer')}
      moreLabel={t('recurring.more')}
      onChange={setPart(change, 'headcount')}
    />
  );
}

function PostField({ draft, change, posts }: FieldProps & { posts: Item<Post>[] }) {
  return (
    <SelectField
      label={t('settings.shiftTypes.post')}
      value={draft.postId}
      options={nameOptions(posts)}
      onChange={setPart(change, 'postId')}
    />
  );
}
