// "Add a recurring shift": the period editor's shifts tab and the settings open this sheet. Inside
// a period the new recurring shift's shifts are added to that period at once.
import type { Category, Post } from '@shift-grid/rules';
import { useState } from 'react';
import { useAction, type Action } from '../../api/useAction.ts';
import { Sheet } from '../../components/Sheet.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { RecurringShiftFields } from './RecurringShiftFields.tsx';
import {
  addRecurringShift,
  isComplete,
  livePostsOf,
  nameOf,
  newDraft,
  timeCategoriesOf,
  type RecurringShiftDraft,
} from './recurringShift.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';

/** A first recurring shift most orgs have: a night, as in the template's example. */
const FIRST_HOURS = { startLocal: '22:00', endLocal: '06:00' };

type Props = {
  /** The period to add the shifts to, or null from the settings. */
  periodId: string | null;
  categories: Item<Category>[];
  posts: Item<Post>[];
  /** The live list that shows the new shift: the sheet stays open, saving, until it does. */
  list?: unknown;
  onSaved: (added: number) => void;
  onClose: () => void;
};

const sheetTexts = (periodId: string | null) => ({
  title: t('settings.shiftTypes.new'),
  text: t(periodId === null ? 'recurring.textSettings' : 'recurring.textPeriod'),
});

export function RecurringShiftSheet(props: Props): React.JSX.Element {
  const form = useRecurringForm(props);
  return (
    <Sheet
      opened
      onClose={props.onClose}
      {...sheetTexts(props.periodId)}
      primary={form.primary}
      secondary={{ label: t('action.back'), onClick: props.onClose }}
    >
      <RecurringShiftFields {...form.fields} />
      <ErrorLine code={form.errorCode} />
    </Sheet>
  );
}

function useSave(props: Props, draft: RecurringShiftDraft, name: string) {
  const { orgId } = useOrg();
  const action = useAction(props.list === undefined ? [] : [props.list]);
  const save = (): void => {
    action.run(
      () => addRecurringShift(orgId, draft, name, props.periodId),
      (answer) => {
        props.onSaved(answer.added);
        props.onClose();
      },
    );
  };
  return { action, save };
}

const saveButton = (action: Action, isDisabled: boolean, onClick: () => void) => ({
  label: action.isBusy ? t('state.saving') : t('recurring.save'),
  disabled: isDisabled,
  busy: action.isBusy,
  onClick,
});

function useRecurringForm(props: Props) {
  const timeCategories = timeCategoriesOf(props.categories);
  const posts = livePostsOf(props.posts);
  const [draft, setDraft] = useState(() => newDraft(timeCategories, posts, FIRST_HOURS));
  const name = nameOf(draft, timeCategories);
  const { action, save } = useSave(props, draft, name);
  const fields = { draft, timeCategories, posts, onChange: setDraft };
  const primary = saveButton(action, !isComplete(draft, name), save);
  return { primary, errorCode: action.errorCode, fields };
}
