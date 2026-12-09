// One shift in a sheet: a one-off shift, or a change to an existing one (hours, post, category,
// people, note), and deleting it. Deleting a shift people hold needs a second, explicit confirmation, and
// they are told.
import { localTime, type Category, type Post, type ShiftDoc } from '@shift-grid/rules';
import { useState } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { FieldRow, SelectField, TextField } from '../../components/Field.tsx';
import { saveLabel } from '../../components/SaveButton.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { Notice } from '../../components/States.tsx';
import { useFields, type Bind } from '../../components/useFields.ts';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import type { Decision } from './decisions.ts';

const MAX_PEOPLE = 99;
const NOTE_MAX = 200;

type Props = {
  periodId: string;
  /** Null for a new one-off shift. */
  editing: Item<ShiftDoc> | null;
  firstDate: string;
  posts: Item<Post>[];
  timeCategories: Item<Category>[];
  decision: Decision;
  onSaved: () => void;
  onClose: () => void;
};

type Fields = {
  date: string;
  startLocal: string;
  endLocal: string;
  postId: string;
  timeCategoryId: string;
  headcount: string;
  note: string;
};
type Field = Bind<Fields>;

const fieldsOf = ({ editing, firstDate, posts, timeCategories }: Props): Fields => ({
  date: editing?.data.date ?? firstDate,
  startLocal: editing?.data.startLocal ?? '08:00',
  endLocal: editing?.data.endLocal ?? '12:00',
  postId: editing?.data.postId ?? posts[0]?.id ?? '',
  timeCategoryId: editing?.data.timeCategoryId ?? timeCategories[0]?.id ?? '',
  headcount: String(editing?.data.headcount ?? 1),
  note: editing?.data.note ?? '',
});

const peopleOf = (headcount: string): number =>
  Math.min(Math.max(Number.parseInt(headcount, 10) || 1, 1), MAX_PEOPLE);

const isValidOf = ({ startLocal, endLocal, postId, timeCategoryId }: Fields): boolean =>
  localTime.safeParse(startLocal).success &&
  localTime.safeParse(endLocal).success &&
  postId !== '' &&
  timeCategoryId !== '';

const shiftInputOf = (periodId: string, editing: Item<ShiftDoc> | null, fields: Fields) => {
  const { headcount, note, ...rest } = fields;
  const trimmed = note.trim();
  return {
    periodId,
    ...(editing ? { shiftId: editing.id } : {}),
    ...rest,
    headcount: peopleOf(headcount),
    note: trimmed === '' ? null : trimmed,
  };
};

const closing =
  ({ onSaved, onClose }: Props) =>
  (): void => {
    onSaved();
    onClose();
  };

function useSave(props: Props, fields: Fields) {
  const { orgId } = useOrg();
  return (): void => {
    const input = shiftInputOf(props.periodId, props.editing, fields);
    props.decision.save(
      (resolutions) =>
        call('saveShift', { ...input, ...(resolutions ? { resolutions } : {}) }, { orgId }),
      closing(props),
    );
  };
}

const deleteRequest =
  (periodId: string, shiftId: string, isConfirmed: boolean, orgId: string) => () =>
    call<Answer<object, string>>('deleteShift', { periodId, shiftId, isConfirmed }, { orgId });

/** Deleting a shift people hold asks once more, and they are told. */
function useRemoval(props: Props) {
  const { orgId } = useOrg();
  const removal = useAction();
  const [isConfirming, setIsConfirming] = useState(false);
  const held = props.editing?.data.assignments.length ?? 0;
  const run = (shiftId: string): void => {
    removal.run(deleteRequest(props.periodId, shiftId, held > 0, orgId), closing(props));
  };
  const remove = (): void => {
    if (!props.editing) return;
    if (held > 0 && !isConfirming) setIsConfirming(true);
    else run(props.editing.id);
  };
  return { removal, isConfirming, held, remove };
}

type Removing = ReturnType<typeof useRemoval>;

function DeleteButton({ removing, busy }: { removing: Removing; busy: boolean }) {
  const { removal, isConfirming, remove } = removing;
  return (
    <Button
      variant="quiet"
      fullWidth
      danger={isConfirming}
      disabled={busy}
      busy={removal.isBusy}
      onClick={remove}
    >
      {isConfirming ? t('periods.shift.deleteAnyway') : t('periods.shift.delete')}
    </Button>
  );
}

function TimeField(props: { label: string; value: string; onChange: (value: string) => void }) {
  return <TextField type="time" {...props} />;
}

function ShiftWhen({ field }: { field: Field }) {
  return (
    <>
      <TextField label={t('periods.shift.date')} type="date" {...field('date')} />
      <FieldRow>
        <TimeField label={t('settings.shiftTypes.start')} {...field('startLocal')} />
        <TimeField label={t('settings.shiftTypes.end')} {...field('endLocal')} />
      </FieldRow>
    </>
  );
}

const optionsOf = (items: Item<{ name: string }>[]) =>
  items.map((item) => ({ value: item.id, label: item.data.name }));

function PeopleField({ field }: { field: Field }) {
  return (
    <TextField
      label={t('settings.shiftTypes.headcount')}
      type="number"
      inputMode="numeric"
      min={1}
      max={MAX_PEOPLE}
      {...field('headcount')}
    />
  );
}

type WhatProps = Pick<Props, 'posts' | 'timeCategories'> & { field: Field };

function CategorySelect({ field, timeCategories }: WhatProps) {
  return (
    <SelectField
      label={t('settings.shiftTypes.category')}
      options={optionsOf(timeCategories)}
      {...field('timeCategoryId')}
    />
  );
}

function PostSelect({ field, posts }: WhatProps) {
  return (
    <SelectField
      label={t('settings.shiftTypes.post')}
      options={optionsOf(posts)}
      {...field('postId')}
    />
  );
}

function SheetNotes({ removing, errorCode }: { removing: Removing; errorCode: string | null }) {
  return (
    <>
      {removing.isConfirming && (
        <Notice
          title={t('periods.shift.confirmTitle')}
          text={t('periods.shift.confirmText', { count: removing.held })}
        />
      )}
      <ErrorLine code={errorCode} />
    </>
  );
}

type Saving = { busy: boolean; isValid: boolean; save: () => void };

const sheetFrame = ({ editing, decision, onClose }: Props, { busy, isValid, save }: Saving) => ({
  onClose,
  title: t(editing ? 'periods.shift.edit' : 'periods.shift.add'),
  primary: {
    label: saveLabel(busy),
    onClick: save,
    disabled: !isValid || busy,
    busy: decision.action.isBusy,
  },
  secondary: { label: t('action.back'), onClick: onClose },
});

function useShiftSheet(props: Props) {
  const { fields, field } = useFields(() => fieldsOf(props));
  const save = useSave(props, fields);
  const removing = useRemoval(props);
  const busy = props.decision.action.isBusy || removing.removal.isBusy;
  const frame = sheetFrame(props, { busy, isValid: isValidOf(fields), save });
  const footer = props.editing && <DeleteButton removing={removing} busy={busy} />;
  return { field, removing, frame, footer };
}

export function ShiftSheet(props: Props): React.JSX.Element {
  const { field, removing, frame, footer } = useShiftSheet(props);
  const errorCode = removing.removal.errorCode ?? props.decision.action.errorCode;
  return (
    <Sheet opened {...frame} footer={footer}>
      <ShiftWhen field={field} />
      <CategorySelect field={field} {...props} />
      <PostSelect field={field} {...props} />
      <PeopleField field={field} />
      <TextField label={t('periods.shift.note')} maxLength={NOTE_MAX} {...field('note')} />
      <SheetNotes removing={removing} errorCode={errorCode} />
    </Sheet>
  );
}
