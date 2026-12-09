// The org's recurring shifts, shown above a period's shifts, so the admins see where the period's
// shifts come from and can add one in place. "Fill in" appears only while the period lacks some of their
// shifts. Editing stays in the settings: a change applies only to shifts made afterwards.
import type { ShiftType } from '@shift-grid/rules';
import { Plus, RefreshCw } from 'lucide-react';
import { Button, ButtonLink } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { RuledList, RuledRow } from '../../components/RuledList.tsx';
import { ShiftHours } from '../../components/ShiftHours.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { isolate, t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import shared from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import { daysText } from './recurringShift.ts';
import styles from './recurring.module.css';

type Props = {
  shiftTypes: Item<ShiftType>[];
  /** Shifts of the live recurring shifts that the period lacks. */
  missing: number;
  isBusy: boolean;
  /** The fill is on its way: its button shows it is working. */
  isFilling: boolean;
  canEdit: boolean;
  onAdd: () => void;
  onFill: () => void;
};

const daysAndPeople = (shift: ShiftType): string =>
  [
    isolate(daysText(shift.daysOfWeek)),
    t('periods.shifts.people', { count: shift.headcount }),
  ].join(', ');

export function RecurringShiftsCard(props: Props): React.JSX.Element {
  const live = props.shiftTypes.filter((item) => item.data.archivedAt === null);
  return (
    <Card gap={8}>
      <CardHead hasLive={live.length > 0} />
      <p className={shared.muted}>{t('recurring.explain')}</p>
      {live.length > 0 && <ShiftTypeList live={live} />}
      {props.canEdit && <CardActions {...props} />}
    </Card>
  );
}

function CardHead({ hasLive }: { hasLive: boolean }) {
  const { orgId } = useOrg();
  return (
    <div className={shared.between}>
      <h2 className={shared.cardTitle}>{t('recurring.title')}</h2>
      {hasLive && (
        <ButtonLink to={`/o/${orgId}/admin/settings?section=shiftTypes`} variant="quiet">
          {t('recurring.editInSettings')}
        </ButtonLink>
      )}
    </div>
  );
}

/** The live recurring shifts, each with its days and people, and its hours in its part's colour. */
export function ShiftTypeList({ live }: { live: Item<ShiftType>[] }): React.JSX.Element {
  return (
    <RuledList>
      {live.map(({ id, data }) => (
        <RuledRow key={id} partOf={data.startLocal}>
          <span className={styles.row}>
            <strong>{data.name}</strong>
            <span className={shared.muted}>{daysAndPeople(data)}</span>
          </span>
          <ShiftHours startLocal={data.startLocal} endLocal={data.endLocal} />
        </RuledRow>
      ))}
    </RuledList>
  );
}

function FillButton({ missing, isBusy, isFilling, onFill }: Props) {
  return (
    <Button variant="compact" disabled={isBusy} busy={isFilling} onClick={onFill}>
      <RefreshCw size={SIZE.iconSmall} aria-hidden="true" />
      <span>{t('recurring.fill', { count: missing })}</span>
    </Button>
  );
}

function CardActions(props: Props) {
  return (
    <div className={styles.actions}>
      <Button variant="compact" disabled={props.isBusy} onClick={props.onAdd}>
        <Plus size={SIZE.iconSmall} aria-hidden="true" />
        <span>{t('recurring.add')}</span>
      </Button>
      {props.missing > 0 && <FillButton {...props} />}
    </div>
  );
}
