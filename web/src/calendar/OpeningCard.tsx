// The "scheduled" state of home (design: M02-Home, before): when the picking opens, with "add the
// opening to the calendar". The event is a short reminder at the opening instant, made on the
// device like a shift's; its UID is stable, so adding it twice updates one event.
import type { CalendarEvent } from '@shift-grid/rules';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { useOpen } from '../components/useOpen.ts';
import { useNow } from '../data/useNow.ts';
import { t, tPlain } from '../i18n/index.ts';
import statusStyles from '../member/member.module.css';
import { useOrg } from '../org/OrgContext.ts';
import { CalendarSheet } from './AddToCalendarSheet.tsx';

/** How long the opening reminder lasts in the calendar. */
const OPENING_EVENT_MS = 15 * 60 * 1000;

type Props = { title: string; periodId: string; periodName: string; opensAt: number };

export function OpeningCard(props: Props): React.JSX.Element {
  const sheet = useOpen();
  return (
    <Card>
      <h2 className={statusStyles.headline}>{props.title}</h2>
      <p className={statusStyles.secondary}>{t('home.beforeSub')}</p>
      <Button variant="secondary" onClick={sheet.open}>
        {t('calendar.opening')}
      </Button>
      {sheet.isOpen && <OpeningSheet {...props} onClose={sheet.close} />}
    </Card>
  );
}

function OpeningSheet(props: Props & { onClose: () => void }): React.JSX.Element {
  const now = useNow();
  return (
    <CalendarSheet
      title={t('calendar.opening')}
      text={t('calendar.openingText')}
      events={[useOpeningEvent(props)]}
      fileName={`opening-${props.periodId}.ics`}
      now={now}
      onClose={props.onClose}
    />
  );
}

function useOpeningEvent({ periodId, periodName, opensAt }: Props): CalendarEvent {
  const { orgId, org } = useOrg();
  return {
    uid: `${orgId}.${periodId}.opening`,
    startsAt: opensAt,
    endsAt: opensAt + OPENING_EVENT_MS,
    title: tPlain('calendar.openingTitle', { org: org.name, period: periodName }),
    location: '',
    timeZone: org.timezone,
  };
}
