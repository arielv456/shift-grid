// Guide step 1: the recurring shifts — what happens every week. An org with none starts from one
// suggested night shift the admins change or replace; more are added one card at a time. They stay in the
// guide's draft and are saved with everything else at the last step.
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button, IconButton } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { t } from '../../i18n/index.ts';
import shared from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import { RecurringShiftFields } from '../recurring/RecurringShiftFields.tsx';
import { ShiftTypeList } from '../recurring/RecurringShiftsCard.tsx';
import {
  isComplete,
  livePostsOf,
  nameOf,
  newDraft,
  summaryText,
  timeCategoriesOf,
  type RecurringShiftDraft,
} from '../recurring/recurringShift.ts';
import type { PendingShift } from './guideDraft.ts';
import type { GuideData, StepProps } from './GuideScreen.tsx';
import { StepFooter, StepHead } from './GuideParts.tsx';
import styles from './guide.module.css';

/** Suggestions in turn as cards are added: a night first, then a day and an evening (the template). */
const FIRST = { startLocal: '22:00', endLocal: '06:00' };
const SUGGESTED_HOURS = [
  FIRST,
  { startLocal: '06:00', endLocal: '14:00' },
  { startLocal: '14:00', endLocal: '22:00' },
];

const hoursAt = (index: number) => SUGGESTED_HOURS[index % SUGGESTED_HOURS.length] ?? FIRST;

function shiftOptions(data: GuideData) {
  const timeCategories = timeCategoriesOf(data.categories);
  const posts = livePostsOf(data.posts);
  const live = data.shiftTypes.filter((item) => item.data.archivedAt === null);
  const suggestion = (index: number): RecurringShiftDraft =>
    newDraft(timeCategories, posts, hoursAt(index));
  return { timeCategories, posts, live, suggestion };
}

type Options = ReturnType<typeof shiftOptions>;
type Change = (list: PendingShift[]) => PendingShift[];

function usePending({ draft, onChange }: StepProps, { live, suggestion }: Options) {
  // The first visit starts from a suggestion; from then on the draft holds the list.
  const pending: PendingShift[] =
    draft.shifts ?? (live.length === 0 ? [{ key: 0, draft: suggestion(0) }] : []);
  const [openKey, setOpenKey] = useState<number | null>(pending[0]?.key ?? null);
  const setPending = (change: Change): void => {
    onChange((current) => ({ ...current, shifts: change(pending) }));
  };
  return { pending, openKey, setOpenKey, setPending };
}

function useShifts(props: StepProps) {
  const options = shiftOptions(props.data);
  return { ...options, ...usePending(props, options) };
}

type Model = ReturnType<typeof useShifts>;
type CardProps = { item: PendingShift; model: Model };

function isReady({ live, pending, timeCategories }: Model): boolean {
  const isNamed = (item: PendingShift): boolean =>
    isComplete(item.draft, nameOf(item.draft, timeCategories));
  return (live.length > 0 || pending.length > 0) && pending.every(isNamed);
}

export function GuideShifts(props: StepProps): React.JSX.Element {
  const model = useShifts(props);
  return (
    <>
      <StepHead title={t('guide.shifts.title')} text={t('guide.shifts.text')} />
      {model.live.length > 0 && <ShiftTypeList live={model.live} />}
      {model.pending.map((item, index) => (
        <PendingCard key={item.key} item={item} index={index} model={model} />
      ))}
      <AddButton model={model} />
      <ShiftsFooter model={model} onNext={props.onNext} onBack={props.onBack} />
    </>
  );
}

function PendingCard({ item, index, model }: CardProps & { index: number }) {
  const name = nameOf(item.draft, model.timeCategories);
  const title = name === '' ? t('guide.shifts.newOne') : name;
  return (
    <Card tone="soft" gap={12}>
      <CardHead item={item} model={model} title={title} name={name || String(index + 1)} />
      {item.key === model.openKey ? (
        <ShiftFields item={item} model={model} />
      ) : (
        <ClosedCard item={item} model={model} title={title} />
      )}
    </Card>
  );
}

/** The card's title, and its remove button while another shift is left. */
function CardHead({ item, model, title, name }: CardProps & { title: string; name: string }) {
  const canRemove = model.pending.length > 1 || model.live.length > 0;
  return (
    <div className={styles.draftHead}>
      <h3 className={styles.draftTitle}>{title}</h3>
      {canRemove && <RemoveButton item={item} model={model} name={name} />}
    </div>
  );
}

function RemoveButton({ item, model, name }: CardProps & { name: string }) {
  const remove = (): void => {
    model.setPending((list) => list.filter((entry) => entry.key !== item.key));
  };
  return (
    <IconButton label={t('guide.shifts.remove', { name })} onClick={remove}>
      <Trash2 size={SIZE.iconSmall} aria-hidden="true" />
    </IconButton>
  );
}

function ShiftFields({ item, model }: CardProps) {
  const change = (draft: RecurringShiftDraft): void => {
    model.setPending((list) =>
      list.map((entry) => (entry.key === item.key ? { ...entry, draft } : entry)),
    );
  };
  const lists = { timeCategories: model.timeCategories, posts: model.posts };
  return <RecurringShiftFields draft={item.draft} {...lists} onChange={change} />;
}

/** One card is open at a time; the others say what they are and open with one tap. */
function ClosedCard({ item, model, title }: CardProps & { title: string }) {
  const open = (): void => {
    model.setOpenKey(item.key);
  };
  const label = t('guide.shifts.editNamed', { name: title });
  return (
    <div className={styles.draftHead}>
      <span className={shared.muted}>{summaryText(item.draft)}</span>
      <Button variant="compact" aria-label={label} onClick={open}>
        <Pencil size={SIZE.iconSmall} aria-hidden="true" />
        <span>{t('guide.shifts.edit')}</span>
      </Button>
    </div>
  );
}

function AddButton({ model }: { model: Model }) {
  const nextKey = Math.max(-1, ...model.pending.map((item) => item.key)) + 1;
  const add = (): void => {
    const draftAt = (count: number) => model.suggestion(model.live.length + count);
    model.setPending((list) => [...list, { key: nextKey, draft: draftAt(list.length) }]);
    model.setOpenKey(nextKey);
  };
  return (
    <Button variant="secondary" fullWidth onClick={add}>
      <Plus size={SIZE.icon} aria-hidden="true" />
      <span>{t('guide.shifts.addAnother')}</span>
    </Button>
  );
}

type FooterProps = { model: Model; onNext: () => void; onBack: StepProps['onBack'] };

function ShiftsFooter({ model, onNext, onBack }: FooterProps) {
  const next = (): void => {
    model.setPending((list) => list);
    onNext();
  };
  return <StepFooter onNext={next} isDisabled={!isReady(model)} onBack={onBack} />;
}
