// The period board (design: M03-Board): every shift of the current period by day — a list on a phone,
// seven columns on a desktop — live from Firestore, so a place taken by someone else changes here within
// seconds. Filters: all, those the member can pick, and each quota the member still misses. A tap opens
// the shift's sheet; a pick is at most two taps away.
import { formatDayDate, pickingAt, selfCancelBlock } from '@shift-grid/rules';
import { CalendarClock } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorText } from '../api/errors.ts';
import { Button } from '../components/Button.tsx';
import { PillTabs } from '../components/PillTabs.tsx';
import { EmptyState } from '../components/States.tsx';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import { OrgScreen } from '../org/OrgScreen.tsx';
import { SIZE } from '../theme/tokens.ts';
import {
  ALL,
  AVAILABLE,
  boardRows,
  cancelRuleFor,
  filterTabs,
  visibleRows,
  windowLine,
  type BoardRow,
  type FilterTab,
} from './board.ts';
import { BoardShift, type OnOpen } from './BoardShift.tsx';
import { CancelSheet } from './CancelSheet.tsx';
import styles from './member.module.css';
import { MemberPeriodGate, useMemberShell, type ShowToast } from './MemberPeriodLayout.tsx';
import { NoPeriod } from './NoPeriod.tsx';
import { PickSheet } from './PickSheet.tsx';
import { rosterOf } from '../components/roster/roster.ts';
import { RosterBoard } from './RosterBoard.tsx';
import type { MemberPeriodData } from './useMemberPeriod.ts';
import { useShiftContext, type ShiftContext } from './useShiftActions.ts';

function useFilter(tabs: FilterTab[]) {
  const [params, setParams] = useSearchParams();
  const asked = params.get('filter') ?? ALL;
  const setFilter = (value: string): void => {
    setParams(value === ALL ? {} : { filter: value }, { replace: true });
  };
  return { filter: tabs.some((tab) => tab.value === asked) ? asked : ALL, setFilter };
}

function useBoardView(data: MemberPeriodData, now: number) {
  const { org, membership } = useOrg();
  const { memberId } = membership;
  const picking = pickingAt(data.period, org.timezone, now, { memberId, state: data.round });
  const tabs = filterTabs(data);
  const { filter, setFilter } = useFilter(tabs);
  const rows = boardRows(data, memberId, picking, now);
  const windowText = windowLine(data, picking, org.timezone);
  return { picking, tabs, filter, setFilter, rows, windowText };
}

type BoardView = ReturnType<typeof useBoardView>;

function Board({ data, now }: { data: MemberPeriodData; now: number }): React.JSX.Element {
  const view = useBoardView(data, now);
  const context = useShiftContext(data, now);
  const { shell, showToast } = useMemberShell(t('nav.board'), data);
  return (
    <OrgScreen {...shell}>
      <FilterTabs view={view} />
      <BoardHint windowText={view.windowText} />
      <BoardBody view={view} context={context} showToast={showToast} />
    </OrgScreen>
  );
}

/** The pick window and how to pick, each on its own line (no middle dots). */
function BoardHint({ windowText }: { windowText: string }): React.JSX.Element {
  return (
    <p className={styles.hint}>
      {[windowText, t('board.hint')].filter(Boolean).map((line) => (
        <span key={line} className={styles.hintLine}>
          {line}
        </span>
      ))}
    </p>
  );
}

function FilterTabs({ view }: { view: BoardView }): React.JSX.Element {
  return (
    <PillTabs
      id="board-filter"
      label={t('board.filterLabel')}
      value={view.filter}
      tabs={view.tabs}
      onChange={view.setFilter}
    />
  );
}

type Opened = { shiftId: string; isMine: boolean };
type BodyProps = { view: BoardView; context: ShiftContext; showToast: ShowToast };

function BoardBody(props: BodyProps): React.JSX.Element {
  const [open, setOpen] = useState<Opened | null>(null);
  const openShift: OnOpen = (shiftId, isMine) => {
    setOpen({ shiftId, isMine });
  };
  const close = (): void => {
    setOpen(null);
  };
  return (
    <>
      <BoardDays view={props.view} data={props.context.data} onOpen={openShift} />
      {open && <ShiftSheet {...props} open={open} onClose={close} />}
    </>
  );
}

type DaysProps = { view: BoardView; data: MemberPeriodData; onOpen: OnOpen };

/** The board: a roster sheet when the period's shifts fit one, otherwise the cards by day. */
function BoardDays({ view, data, onOpen }: DaysProps): React.JSX.Element {
  const visible = visibleRows(view.rows, view.filter, data);
  const roster = visible.length > 0 ? rosterOf(view.rows, visible) : null;
  const body = roster ? <RosterBoard roster={roster} data={data} onOpen={onOpen} /> : null;
  return (
    <>
      {visible.length === 0 && <NoShifts view={view} />}
      <div id="board-filter-panel" role="tabpanel">
        {body ?? <CardDays visible={visible} data={data} onOpen={onOpen} />}
      </div>
    </>
  );
}

type CardDaysProps = { visible: BoardRow[]; data: MemberPeriodData; onOpen: OnOpen };

function CardDays({ visible, data, onOpen }: CardDaysProps): React.JSX.Element {
  const dates = [...new Set(visible.map(({ item }) => item.data.date))];
  const rowsOf = (date: string) => visible.filter(({ item }) => item.data.date === date);
  return (
    <div className={styles.days}>
      {dates.map((date) => (
        <BoardDay key={date} date={date} rows={rowsOf(date)} data={data} onOpen={onOpen} />
      ))}
    </div>
  );
}

function NoShifts({ view }: { view: BoardView }): React.JSX.Element {
  const showAll = (): void => {
    view.setFilter(ALL);
  };
  return (
    <EmptyState
      icon={<CalendarClock size={SIZE.iconState} aria-hidden="true" />}
      title={t('board.emptyTitle')}
      text={t('board.emptyText')}
      action={view.filter === ALL ? undefined : <ShowAllButton onClick={showAll} />}
    />
  );
}

function ShowAllButton({ onClick }: { onClick: () => void }): React.JSX.Element {
  return (
    <Button variant="secondary" onClick={onClick}>
      {t('board.showAll')}
    </Button>
  );
}

type DayProps = { date: string; rows: BoardRow[]; data: MemberPeriodData; onOpen: OnOpen };

function BoardDay({ date, rows, data, onOpen }: DayProps): React.JSX.Element {
  return (
    <section className={styles.day} aria-labelledby={`day-${date}`}>
      <h2 id={`day-${date}`} className={styles.dayTitle}>
        {formatDayDate(date)}
      </h2>
      {rows.map(({ item, status }) => (
        <BoardShift key={item.id} item={item} status={status} data={data} onOpen={onOpen} />
      ))}
    </section>
  );
}

type SheetProps = BodyProps & { open: Opened; onClose: () => void };
type RowProps = SheetProps & { row: BoardRow };

function ShiftSheet(props: SheetProps): React.JSX.Element | null {
  const row = props.view.rows.find(({ item }) => item.id === props.open.shiftId);
  if (!row) return null;
  return props.open.isMine ? (
    <BoardCancel {...props} row={row} />
  ) : (
    <BoardPick {...props} row={row} />
  );
}

function BoardCancel({ row, context, showToast, onClose }: RowProps): React.JSX.Element {
  const cancelled = (): void => {
    showToast(t('shift.cancelled'));
  };
  return (
    <CancelSheet
      item={row.item}
      context={context}
      isWithCalendar
      onClose={onClose}
      onCancelled={cancelled}
    />
  );
}

/** Undo for 5 seconds is a normal cancel. */
const undoOf = (context: ShiftContext, shiftId: string, showToast: ShowToast) => (): void => {
  void context.actions.cancel(shiftId).then((answer) => {
    showToast(answer.ok ? t('board.undone') : errorText(answer.code));
  });
};

function usePickHandlers({ row, view, context, showToast, onClose }: RowProps) {
  const { org } = useOrg();
  const picked = (): void => {
    onClose();
    const rule = cancelRuleFor(row.item.data, context.data, org, context.now);
    const undo = { label: t('board.undo'), onClick: undoOf(context, row.item.id, showToast) };
    // The undo is offered only when the stage allows a cancel.
    showToast(t('board.saved'), selfCancelBlock(rule) === null ? undo : undefined);
  };
  const showAvailable = (): void => {
    onClose();
    view.setFilter(AVAILABLE);
  };
  return { picked, showAvailable };
}

function BoardPick(props: RowProps): React.JSX.Element {
  const { picked, showAvailable } = usePickHandlers(props);
  return (
    <PickSheet
      item={props.row.item}
      status={props.row.status}
      picking={props.view.picking}
      context={props.context}
      onClose={props.onClose}
      onPicked={picked}
      onShowAvailable={showAvailable}
    />
  );
}

const boardPage = (data: MemberPeriodData, now: number): React.JSX.Element => (
  <Board data={data} now={now} />
);

export function BoardScreen(): React.JSX.Element {
  const noPeriod = <NoPeriod title={t('nav.board')} screen="board" />;
  return <MemberPeriodGate title={t('nav.board')} noPeriod={noPeriod} page={boardPage} />;
}
