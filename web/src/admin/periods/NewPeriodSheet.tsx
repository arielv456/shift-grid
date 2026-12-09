// "new period": dates and name (PeriodDates), how many shifts the recurring shifts will make, and
// whether to copy the last period's stages. Saving creates a draft and goes straight to its editor.
import type { Period, ShiftType } from '@shift-grid/rules';
import { useState } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction } from '../../api/useAction.ts';
import { CheckField } from '../../components/Field.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { Notice } from '../../components/States.tsx';
import { useSheetNavigate } from '../../components/useSheetNavigate.ts';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import shared from '../../org/org.module.css';
import { shiftCountFor } from '../recurring/recurringShift.ts';
import { PeriodDatesFields, usePeriodDates, type PeriodDates } from './PeriodDates.tsx';

type CreateAnswer = Answer<{ periodId: string }, 'INVALID_DATES' | 'OVERLAP'>;
type CreateInput = { name: string; startDate: string; endDate: string; copyStages: boolean };
type Periods = Item<Period>[];
type ShiftTypes = Item<ShiftType>[];

const createRequest = (input: CreateInput, orgId: string) => () =>
  call<CreateAnswer>('createPeriod', input, { orgId });

function useCreateRequest() {
  const { orgId } = useOrg();
  const navigate = useSheetNavigate();
  const action = useAction();
  const send = (input: CreateInput): void => {
    action.run(createRequest(input, orgId), (answer) => {
      navigate(`/o/${orgId}/admin/periods/${answer.periodId}`);
    });
  };
  return { action, send };
}

function useNewPeriod(periods: Periods) {
  const { org } = useOrg();
  const request = useCreateRequest();
  const dates = usePeriodDates(
    periods.map((item) => item.data.endDate),
    org.timezone,
  );
  const [copyStages, setCopyStages] = useState(true);
  const create = (): void => {
    const { name, startDate, endDate } = dates;
    request.send({ name, startDate, endDate, copyStages: periods.length > 0 && copyStages });
  };
  return { action: request.action, dates, copyStages, setCopyStages, create };
}

type NewPeriod = ReturnType<typeof useNewPeriod>;

const sheetFrame = ({ action, dates, create }: NewPeriod, onClose: () => void) => ({
  onClose,
  title: t('periods.new'),
  primary: {
    label: action.isBusy ? t('state.saving') : t('periods.create.save'),
    onClick: create,
    disabled: action.isBusy || dates.name.trim() === '',
  },
  secondary: { label: t('action.back'), onClick: onClose },
});

const createErrors = () => ({
  OVERLAP: t('periods.create.OVERLAP'),
  INVALID_DATES: t('periods.create.INVALID_DATES'),
});

function ShiftsPreview({ shiftTypes, dates }: { shiftTypes: ShiftTypes; dates: PeriodDates }) {
  const count = shiftCountFor(shiftTypes, dates.startDate, dates.endDate);
  if (count > 0) return <p className={shared.muted}>{t('periods.create.preview', { count })}</p>;
  return (
    <Notice
      title={t('periods.create.noRecurringTitle')}
      text={t('periods.create.noRecurringText')}
    />
  );
}

function CopyStages({ creating }: { creating: NewPeriod }) {
  return (
    <CheckField
      label={t('periods.create.copyStages')}
      checked={creating.copyStages}
      onChange={creating.setCopyStages}
    />
  );
}

type SheetProps = { periods: Periods; shiftTypes: ShiftTypes; onClose: () => void };

export function NewPeriodSheet({ periods, shiftTypes, onClose }: SheetProps): React.JSX.Element {
  const creating = useNewPeriod(periods);
  return (
    <Sheet opened {...sheetFrame(creating, onClose)}>
      <PeriodDatesFields dates={creating.dates} />
      <ShiftsPreview shiftTypes={shiftTypes} dates={creating.dates} />
      {periods.length > 0 && <CopyStages creating={creating} />}
      <ErrorLine code={creating.action.errorCode} texts={createErrors()} />
    </Sheet>
  );
}
