// "my shifts" (design: M02-Home): the status card for the stage the period is in, and the member's
// shifts, each with "add to calendar" and its cancel (or the reason it can't be cancelled).
// Phone: the reminders banner under the status card. Desktop: two columns, the calendar link card
// under the status card (on a phone it lives in "more"), and no banner.
import { homeStage, type ShiftDoc } from '@shift-grid/rules';
import { Calendar } from 'lucide-react';
import { AddToCalendarSheet } from '../calendar/AddToCalendarSheet.tsx';
import { CalendarLinkCard } from '../calendar/CalendarLinkCard.tsx';
import { Button, ButtonLink, IconButton } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { MarkedShift, ShiftDate } from '../components/DatedShift.tsx';
import { RuledList, RuledRow } from '../components/RuledList.tsx';
import { Notice } from '../components/States.tsx';
import { useOpen, type Opening } from '../components/useOpen.ts';
import { type Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import { OrgScreen } from '../org/OrgScreen.tsx';
import { ReminderBanner } from '../push/ReminderBanner.tsx';
import { SIZE } from '../theme/tokens.ts';
import { CancelSheet } from './CancelSheet.tsx';
import styles from './member.module.css';
import { MemberPeriodGate, useMemberShell, type ShowToast } from './MemberPeriodLayout.tsx';
import { NoPeriod } from './NoPeriod.tsx';
import { ShiftDetail } from './ShiftDetail.tsx';
import { shiftText, type ShiftText } from './shiftText.ts';
import { StatusCard } from './StatusCard.tsx';
import type { MemberPeriodData } from './useMemberPeriod.ts';
import { useShiftContext, type ShiftContext } from './useShiftActions.ts';

/** While a period is open, admins are reminded of the rule the next one can't be published without. */
function SettingsNotice(): React.JSX.Element | null {
  const { orgId, org, membership } = useOrg();
  if (membership.role !== 'admin' || org.settings.selfCancelCutoffHours !== null) return null;
  return (
    <>
      <Notice title={t('settings.incomplete.title')} text={t('settings.incomplete.text')} />
      <ButtonLink to={`/o/${orgId}/admin/settings?section=swaps`} variant="secondary">
        {t('settings.incomplete.open')}
      </ButtonLink>
    </>
  );
}

function Home({ data, now }: { data: MemberPeriodData; now: number }): React.JSX.Element {
  const context = useShiftContext(data, now);
  const { shell, showToast } = useMemberShell(t('nav.myShifts'), data);
  return (
    <OrgScreen {...shell}>
      <SettingsNotice />
      <div className={styles.columns}>
        <HomeStatus context={context} showToast={showToast} />
        <MyShifts context={context} showToast={showToast} />
      </div>
    </OrgScreen>
  );
}

type ColumnProps = { context: ShiftContext; showToast: ShowToast };

function HomeStatus({ context, showToast }: ColumnProps): React.JSX.Element {
  const { org } = useOrg();
  const stage = homeStage(context.data.period, org.timezone, context.now);
  return (
    <div className={styles.stack}>
      <StatusCard data={context.data} stage={stage} onToast={showToast} />
      <ReminderBanner now={context.now} onToast={showToast} />
      <div className={styles.desktopOnly}>
        <CalendarLinkCard title={t('calendar.homeTitle')} text={t('calendar.homeText')} />
      </div>
    </div>
  );
}

function MyShiftsSection({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <section className={styles.list} aria-labelledby="my-shifts">
      <h2 id="my-shifts" className={styles.sectionTitle}>
        {t('nav.myShifts')}
      </h2>
      {children}
    </section>
  );
}

function NoShiftsCard(): React.JSX.Element {
  return (
    <Card tone="dashed" as="div">
      {t('home.myShiftsEmpty')}
    </Card>
  );
}

const myShiftsOf = (data: MemberPeriodData, memberId: string): Item<ShiftDoc>[] =>
  data.shifts
    .filter((item) => item.data.assignedMemberIds.includes(memberId))
    .sort((a, b) => a.data.startsAt - b.data.startsAt);

function MyShifts({ context, showToast }: ColumnProps): React.JSX.Element {
  const { membership } = useOrg();
  const mine = myShiftsOf(context.data, membership.memberId);
  return (
    <MyShiftsSection>
      {mine.length === 0 ? (
        <NoShiftsCard />
      ) : (
        <MyShiftList mine={mine} {...{ context, showToast }} />
      )}
    </MyShiftsSection>
  );
}

type ListProps = ColumnProps & { mine: Item<ShiftDoc>[] };

function MyShiftList({ mine, context, showToast }: ListProps): React.JSX.Element {
  const cancelled = (): void => {
    showToast(t('shift.cancelled'));
  };
  return (
    <RuledList>
      {mine.map((item) => (
        <MyShift key={item.id} item={item} context={context} onCancelled={cancelled} />
      ))}
    </RuledList>
  );
}

type RowProps = { item: Item<ShiftDoc>; context: ShiftContext; onCancelled: () => void };

/** One of the member's shifts, with its own calendar and cancel sheets. */
function MyShift(props: RowProps): React.JSX.Element {
  const cancelling = useOpen();
  const adding = useOpen();
  return (
    <>
      <MyShiftCard {...props} cancelling={cancelling} adding={adding} />
      <CalendarSheetFor {...props} adding={adding} />
      <CancelSheetFor {...props} cancelling={cancelling} />
    </>
  );
}

type OpeningProps = RowProps & { cancelling: Opening; adding: Opening };

function MyShiftCard({ item, context, cancelling, adding }: OpeningProps): React.JSX.Element {
  const text = shiftText(item.data, context.data);
  return (
    <RuledRow>
      <ShiftDate date={item.data.date} />
      <ShiftLines text={text} />
      <ShiftButtons shift={`${text.day} ${text.title}`} cancelling={cancelling} adding={adding} />
    </RuledRow>
  );
}

type ButtonsProps = { shift: string; cancelling: Opening; adding: Opening };

function ShiftButtons({ shift, cancelling, adding }: ButtonsProps): React.JSX.Element {
  const cancelLabel = t('shift.cancelNamed', { shift });
  return (
    <>
      <IconButton label={t('calendar.addNamed', { shift })} onClick={adding.open}>
        <Calendar size={SIZE.iconMedium} aria-hidden="true" />
      </IconButton>
      <Button variant="compact" aria-label={cancelLabel} onClick={cancelling.open}>
        {t('shift.cancel')}
      </Button>
    </>
  );
}

/** The row starts with its date, large, as on the roster; the day's name is said with it. */

/** The category and hours under the highlighter (your shift), then the post and tags. */
function ShiftLines({ text }: { text: ShiftText }): React.JSX.Element {
  return (
    <span className={styles.myShiftText}>
      <MarkedShift category={text.category} time={text.time} />
      <ShiftDetail text={text} className={styles.secondary} />
    </span>
  );
}

type CalendarProps = RowProps & { adding: Opening };

function CalendarSheetFor({ item, context, adding }: CalendarProps): React.JSX.Element | null {
  if (!adding.isOpen) return null;
  return (
    <AddToCalendarSheet item={item} data={context.data} now={context.now} onClose={adding.close} />
  );
}

type CancelProps = RowProps & { cancelling: Opening };

function CancelSheetFor({ item, context, cancelling, onCancelled }: CancelProps) {
  if (!cancelling.isOpen) return null;
  return (
    <CancelSheet
      item={item}
      context={context}
      onClose={cancelling.close}
      onCancelled={onCancelled}
    />
  );
}

const homePage = (data: MemberPeriodData, now: number): React.JSX.Element => (
  <Home data={data} now={now} />
);

export function HomeScreen(): React.JSX.Element {
  return <MemberPeriodGate title={t('nav.myShifts')} noPeriod={<NoPeriodHome />} page={homePage} />;
}

/**
 * No period yet: an admin sees only the next step, which the guide carries through the self-cancel
 * rule too; a member also sees the empty list of their shifts, as in M02 "no period".
 */
function NoPeriodHome(): React.JSX.Element {
  const { membership } = useOrg();
  return (
    <NoPeriod title={t('nav.myShifts')} screen="myShifts">
      {membership.role !== 'admin' && (
        <MyShiftsSection>
          <NoShiftsCard />
        </MyShiftsSection>
      )}
    </NoPeriod>
  );
}
