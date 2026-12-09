// Step 1 of the period editor, the shifts (design: A03-Period, state "shifts"): the org's recurring
// shifts first, where the period's shifts come from, then the period's shifts day by day, each
// with its number of people in words and one "edit" button (admins found a +/− stepper on every
// row unclear). "Fill in recurring shifts" adds only what is missing; a shift on one date and any change
// go through the shift sheet. On a published period, lowering the number below the people assigned asks
// the admin who leaves.: one ruled list, a header per day, each row edged in its part
// of the day's colour.
import {
  formatTimeRange,
  type Category,
  type Period,
  type Post,
  type ShiftDoc,
  type ShiftType,
} from '@shift-grid/rules';
import { CalendarPlus, Pencil } from 'lucide-react';
import { useState } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction } from '../../api/useAction.ts';
import { Button, ButtonLink, IconButton } from '../../components/Button.tsx';
import { RuledDay, RuledList, RuledRow } from '../../components/RuledList.tsx';
import { ShiftHours } from '../../components/ShiftHours.tsx';
import { EmptyState } from '../../components/States.tsx';
import { useOpen } from '../../components/useOpen.ts';
import type { Item } from '../../data/useFirestore.ts';
import { isolate, isolateRtl, t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import shared from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import { RecurringShiftSheet } from '../recurring/RecurringShiftSheet.tsx';
import { RecurringShiftsCard } from '../recurring/RecurringShiftsCard.tsx';
import { livePostsOf, shiftCountFor } from '../recurring/recurringShift.ts';
import type { Decision } from './decisions.ts';
import styles from './periods.module.css';
import { ShiftSheet } from './ShiftSheet.tsx';

type Props = {
  periodId: string;
  period: Period;
  shifts: Item<ShiftDoc>[];
  posts: Item<Post>[];
  categories: Item<Category>[];
  shiftTypes: Item<ShiftType>[];
  decision: Decision;
  onSaved: (text: string) => void;
};
type Shift = Item<ShiftDoc>;

const nameIn = (items: Item<{ name: string }>[], id: string | null): string =>
  items.find((item) => item.id === id)?.data.name ?? '';

const liveTimeCategoriesOf = (categories: Item<Category>[]): Item<Category>[] =>
  categories.filter((item) => item.data.kind === 'time' && item.data.archivedAt === null);

/** Shifts of the live recurring shifts that the period lacks: what "fill in" would add. */
function missingOf({ shifts, shiftTypes, period }: Props): number {
  const liveTypeIds = new Set(
    shiftTypes.filter((item) => item.data.archivedAt === null).map((item) => item.id),
  );
  const fromRecurring = shifts.filter(
    (item) => item.data.shiftTypeId !== null && liveTypeIds.has(item.data.shiftTypeId),
  ).length;
  return Math.max(0, shiftCountFor(shiftTypes, period.startDate, period.endDate) - fromRecurring);
}

function useShiftSheets(decision: Decision) {
  const [editing, setEditing] = useState<{ shift: Shift | null } | null>(null);
  const adding = useOpen();
  const edit = (shift: Shift | null) => (): void => {
    decision.action.clearError();
    setEditing({ shift });
  };
  const closeEdit = (): void => {
    setEditing(null);
  };
  return { editing, edit, closeEdit, adding };
}

const regenerateRequest = (periodId: string, orgId: string) => () =>
  call<Answer<{ added: number }, string>>('regenerateShifts', { periodId }, { orgId });

function useRegenerate({ periodId, shifts, onSaved }: Props) {
  const { orgId } = useOrg();
  const generate = useAction([shifts]);
  const regenerate = (): void => {
    generate.run(regenerateRequest(periodId, orgId), (answer) => {
      onSaved(t('periods.shifts.added', { count: answer.added }));
    });
  };
  return { generate, regenerate };
}

type Tab = Props & {
  sheets: ReturnType<typeof useShiftSheets>;
  filling: ReturnType<typeof useRegenerate>;
  busy: boolean;
  isLocked: boolean;
};

function RecurringCard({ tab }: { tab: Tab }) {
  return (
    <RecurringShiftsCard
      shiftTypes={tab.shiftTypes}
      missing={missingOf(tab)}
      isBusy={tab.busy}
      isFilling={tab.filling.generate.isBusy}
      canEdit={!tab.isLocked}
      onAdd={tab.sheets.adding.open}
      onFill={tab.filling.regenerate}
    />
  );
}

function NeedsPost() {
  const { orgId } = useOrg();
  return (
    // The one-off shift is closed until there is a post to put it on; say so and where to add one.
    <div className={styles.toolbar}>
      <span className={shared.muted}>{t('periods.shifts.needsPost')}</span>
      <ButtonLink to={`/o/${orgId}/admin/settings?section=posts`}>
        {t('periods.shifts.toPosts')}
      </ButtonLink>
    </div>
  );
}

function OneOff({ tab }: { tab: Tab }) {
  const hasPosts = livePostsOf(tab.posts).length > 0;
  const canAdd = hasPosts && liveTimeCategoriesOf(tab.categories).length > 0;
  return (
    <>
      <div className={styles.toolbar}>
        <Button variant="compact" disabled={tab.busy || !canAdd} onClick={tab.sheets.edit(null)}>
          <CalendarPlus size={SIZE.iconSmall} aria-hidden="true" />
          <span>{t('periods.shifts.oneOff')}</span>
        </Button>
      </div>
      {!hasPosts && <NeedsPost />}
    </>
  );
}

type Names = { categories: Item<Category>[]; posts: Item<Post>[]; showsPost: boolean };

const calendarNames = (shift: ShiftDoc, categories: Item<Category>[]): string[] =>
  shift.categoryIds
    .filter((id) => id !== shift.timeCategoryId)
    .map((id) => nameIn(categories, id))
    .filter((name) => name !== '');

function shiftLine(shift: ShiftDoc, { categories, posts, showsPost }: Names): string {
  // Names are isolated, so a Latin post name can't reorder the line; the time range is pinned to the
  // page's direction, as in the design.
  const time = formatTimeRange(shift.startLocal, shift.endLocal);
  const post = showsPost ? nameIn(posts, shift.postId) : '';
  return [nameIn(categories, shift.timeCategoryId), time, post, ...calendarNames(shift, categories)]
    .filter((part) => part !== '')
    .map((part) => (part === time ? isolateRtl(part) : isolate(part)))
    .join(', ');
}

// With one post there is nothing to tell apart, so its name is left out of each line.
const namesOf = ({ categories, posts }: Tab): Names => ({
  categories,
  posts,
  showsPost: livePostsOf(posts).length > 1,
});

const peopleText = ({ assignments, headcount }: ShiftDoc): string =>
  assignments.length > 0
    ? t('periods.shifts.assigned', { taken: assignments.length, places: headcount })
    : t('periods.shifts.people', { count: headcount });

/** Post and calendar tags: what tells this shift apart from the day's others. */
function detailOf(shift: ShiftDoc, { categories, posts, showsPost }: Names): string {
  const post = showsPost ? nameIn(posts, shift.postId) : '';
  return [post, ...calendarNames(shift, categories)]
    .filter((part) => part !== '')
    .map(isolate)
    .join(', ');
}

// The category and the hours (in the part's colour) as the title; the rest a line each.
function ShiftText({ shift, names }: { shift: ShiftDoc; names: Names }) {
  const detail = detailOf(shift, names);
  return (
    <span className={styles.shiftText}>
      <span className={styles.shiftTitle}>
        <strong>{nameIn(names.categories, shift.timeCategoryId)}</strong>
        <ShiftHours startLocal={shift.startLocal} endLocal={shift.endLocal} />
      </span>
      {detail !== '' && <span className={shared.muted}>{detail}</span>}
      <span className={shared.muted}>{peopleText(shift)}</span>
      {shift.note !== null && <span className={shared.muted}>{shift.note}</span>}
    </span>
  );
}

type EditProps = { line: string; disabled: boolean; onClick: () => void };

function EditShift({ line, disabled, onClick }: EditProps) {
  return (
    <IconButton
      label={t('periods.shifts.editNamed', { shift: line })}
      disabled={disabled}
      onClick={onClick}
    >
      <Pencil size={SIZE.iconSmall} aria-hidden="true" />
    </IconButton>
  );
}

function ShiftRow({ item, tab }: { item: Shift; tab: Tab }) {
  const names = namesOf(tab);
  return (
    <RuledRow partOf={item.data.startLocal}>
      <ShiftText shift={item.data} names={names} />
      {!tab.isLocked && (
        <EditShift
          line={shiftLine(item.data, names)}
          disabled={tab.busy}
          onClick={tab.sheets.edit(item)}
        />
      )}
    </RuledRow>
  );
}

/** A day under its header (Shabbat or holiday tinted, by the day's calendar tags), then its shifts. */
function Day({ date, shifts, tab }: { date: string; shifts: Shift[]; tab: Tab }) {
  const day = shifts.filter((item) => item.data.date === date);
  const isHoly = day.some((item) => calendarNames(item.data, tab.categories).length > 0);
  return (
    <>
      <RuledDay date={date} isHoly={isHoly} />
      {day.map((item) => (
        <ShiftRow key={item.id} item={item} tab={tab} />
      ))}
    </>
  );
}

function NoShifts() {
  return (
    <EmptyState
      icon={<CalendarPlus size={SIZE.iconState} aria-hidden="true" />}
      title={t('periods.shifts.emptyTitle')}
      text={t('periods.shifts.emptyText')}
    />
  );
}

const byStart = (a: Shift, b: Shift): number =>
  a.data.startsAt - b.data.startsAt || a.id.localeCompare(b.id);

function ShiftDays({ tab }: { tab: Tab }) {
  const sorted = [...tab.shifts].sort(byStart);
  const dates = [...new Set(sorted.map((item) => item.data.date))];
  if (dates.length === 0) return <NoShifts />;
  return (
    <RuledList>
      {dates.map((date) => (
        <Day key={date} date={date} shifts={sorted} tab={tab} />
      ))}
    </RuledList>
  );
}

function OpenRecurring({ tab }: { tab: Tab }) {
  if (!tab.sheets.adding.isOpen) return null;
  const added = (count: number): void => {
    tab.onSaved(t('periods.shifts.added', { count }));
  };
  return (
    <RecurringShiftSheet
      periodId={tab.periodId}
      categories={tab.categories}
      posts={tab.posts}
      onSaved={added}
      onClose={tab.sheets.adding.close}
    />
  );
}

const sheetData = (tab: Tab) => ({
  firstDate: tab.period.startDate,
  posts: livePostsOf(tab.posts),
  timeCategories: liveTimeCategoriesOf(tab.categories),
  onSaved: (): void => {
    tab.onSaved(t('state.saved'));
  },
});

function OpenShift({ tab }: { tab: Tab }) {
  const { editing } = tab.sheets;
  if (!editing) return null;
  return (
    <ShiftSheet
      key={editing.shift?.id ?? 'new'}
      {...tab}
      {...sheetData(tab)}
      editing={editing.shift}
      onClose={tab.sheets.closeEdit}
    />
  );
}

function useTab(props: Props): Tab {
  const sheets = useShiftSheets(props.decision);
  const filling = useRegenerate(props);
  const busy = props.decision.action.isBusy || filling.generate.isBusy;
  return { ...props, sheets, filling, busy, isLocked: props.period.status === 'archived' };
}

export function ShiftsTab(props: Props): React.JSX.Element {
  const tab = useTab(props);
  return (
    <>
      <RecurringCard tab={tab} />
      {!tab.isLocked && <OneOff tab={tab} />}
      <ErrorLine code={tab.filling.generate.errorCode} />
      {tab.sheets.editing === null && <ErrorLine code={tab.decision.action.errorCode} />}
      <ShiftDays tab={tab} />
      <OpenRecurring tab={tab} />
      <OpenShift tab={tab} />
    </>
  );
}
