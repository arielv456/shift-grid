// "add to calendar" for one of the member's own shifts (design: M07-MyShift, that state): a
// Google Calendar link, or an .ics file for iPhone and other calendars. The event is built by the same
// rules-package helper as the feed, with the same UID, so a shift added here and through the personal link
// shows once. The file is made on the device; nothing is sent anywhere.
import {
  buildIcs,
  calendarShiftName,
  googleCalendarUrl,
  memberShiftEvents,
  parseShiftType,
  type CalendarEvent,
  type ShiftDoc,
} from '@shift-grid/rules';
import { Calendar, Download, type LucideIcon } from 'lucide-react';
import { Button, ExternalButtonLink } from '../components/Button.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { ICS_UID_DOMAIN } from '../config.ts';
import { useDocument, type Item } from '../data/useFirestore.ts';
import { t, tPlain } from '../i18n/index.ts';
import { fullLine, nameOf } from '../member/shiftText.ts';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';
import { SIZE } from '../theme/tokens.ts';
import styles from './calendar.module.css';
import { downloadText } from '../data/download.ts';

type Props = {
  item: Item<ShiftDoc>;
  data: MemberPeriodData;
  now: number;
  onClose: () => void;
};

/** The shift type's name; undefined while it loads. */
function useTypeName(orgId: string, shiftTypeId: string | null): string | null | undefined {
  const path = shiftTypeId === null ? null : `orgs/${orgId}/shiftTypes/${shiftTypeId}`;
  const type = useDocument(path, parseShiftType);
  if (shiftTypeId !== null && type.status === 'loading') return undefined;
  return type.status === 'ready' ? (type.data?.name ?? null) : null;
}

type Names = { org: string; type: string | null };

/** The event's title and place: the org, the shift's name and the post. */
function eventText(shift: ShiftDoc, data: MemberPeriodData, names: Names) {
  const categoryName = nameOf(data.categories, shift.timeCategoryId) || null;
  const post = nameOf(data.posts, shift.postId);
  const name = calendarShiftName(shift, { typeName: names.type, categoryName });
  return { title: tPlain('calendar.eventTitle', { org: names.org, shift: name, post }), post };
}

/** The member's events on this shift; null while the shift type's name loads. */
function useShiftEvents(item: Item<ShiftDoc>, data: MemberPeriodData): CalendarEvent[] | null {
  const { orgId, org, membership } = useOrg();
  const typeName = useTypeName(orgId, item.data.shiftTypeId);
  if (typeName === undefined) return null;
  const { title, post } = eventText(item.data, data, { org: org.name, type: typeName });
  const ids = { orgId, shiftId: item.id, shift: item.data, memberId: membership.memberId };
  return memberShiftEvents({ ...ids, title, location: post, timeZone: org.timezone });
}

export function AddToCalendarSheet({ item, data, now, onClose }: Props): React.JSX.Element {
  return (
    <CalendarSheet
      title={t('calendar.add')}
      line={fullLine(item.data, data)}
      text={t('calendar.addText')}
      events={useShiftEvents(item, data)}
      fileName={`shift-${item.data.date}.ics`}
      now={now}
      onClose={onClose}
    >
      <p className={styles.hint}>{t('calendar.feedHint')}</p>
    </CalendarSheet>
  );
}

type SheetProps = {
  title: string;
  line?: string;
  text: string;
  /** Null while the event's text loads. */
  events: CalendarEvent[] | null;
  fileName: string;
  now: number;
  onClose: () => void;
  children?: React.ReactNode;
};

/** A Google Calendar link and an .ics file for some events, made on the device. */
export function CalendarSheet(props: SheetProps): React.JSX.Element {
  const { text, events, fileName, now, children } = props;
  return (
    <Sheet {...sheetOf(props)}>
      <p className={styles.hint}>{text}</p>
      <GoogleButton event={events?.[0]} />
      <FileButton events={events} fileName={fileName} now={now} />
      {children}
    </Sheet>
  );
}

const sheetOf = ({ title, line, onClose }: SheetProps) => ({
  opened: true,
  onClose,
  title,
  ...(line === undefined ? {} : { line }),
  secondary: { label: t('action.back'), onClick: onClose },
});

function GoogleButton({ event }: { event: CalendarEvent | undefined }): React.JSX.Element {
  const content = <OptionLabel Icon={Calendar} label={t('calendar.google')} />;
  return event ? (
    <ExternalButtonLink href={googleCalendarUrl(event)}>{content}</ExternalButtonLink>
  ) : (
    <Button variant="option" disabled>
      {content}
    </Button>
  );
}

type FileButtonProps = Pick<SheetProps, 'events' | 'fileName' | 'now'>;

function FileButton({ events, fileName, now }: FileButtonProps): React.JSX.Element {
  const saveFile = (): void => {
    if (events !== null) saveIcs(events, fileName, now);
  };
  return (
    <Button variant="option" disabled={events?.[0] === undefined} onClick={saveFile}>
      <OptionLabel Icon={Download} label={t('calendar.file')} />
    </Button>
  );
}

function OptionLabel({ Icon, label }: { Icon: LucideIcon; label: string }): React.JSX.Element {
  return (
    <>
      <Icon size={SIZE.iconMedium} aria-hidden="true" />
      <span>{label}</span>
    </>
  );
}

function saveIcs(events: CalendarEvent[], fileName: string, now: number): void {
  const calendarName = t('calendar.calendarName');
  const ics = buildIcs({ events, uidDomain: ICS_UID_DOMAIN, now, calendarName });
  downloadText(ics, fileName, 'text/calendar;charset=utf-8');
}
