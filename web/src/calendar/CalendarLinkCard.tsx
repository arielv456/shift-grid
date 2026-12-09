// The personal calendar link (designs: M02-Home desktop card, M06-Profile calendar section). Only the
// token's hash is stored, so the link is shown once, right after it is made. A user who
// already has one sees its shape and when it was made; "replace" asks first, as the old link stops at once.
import { formatInstantDayDate, parseCalendarFeed } from '@shift-grid/rules';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { call, type Answer } from '../api/call.ts';
import { useAction } from '../api/useAction.ts';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { CopyLink } from '../components/CopyLink.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { InlineError } from '../components/States.tsx';
import { SITE_ORIGIN } from '../config.ts';
import { useOpen } from '../components/useOpen.ts';
import { useDocument } from '../data/useFirestore.ts';
import { useOnline } from '../data/useOnline.ts';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import { SIZE } from '../theme/tokens.ts';
import styles from './calendar.module.css';
import { ErrorLine } from '../api/ErrorLine.tsx';

type LinkAnswer = Answer<{ url: string }>;

/** The shape of a link that is no longer shown. */
const MASKED = `${SITE_ORIGIN}/cal/••••••••.ics`;

type Props = { title: string; text: string };

export function CalendarLinkCard({ title, text }: Props): React.JSX.Element {
  const link = useCalendarLink();
  return (
    <Card>
      <h2 className={styles.title}>{title}</h2>
      <p className={styles.hint}>{text}</p>
      <LinkShown link={link} />
      {link.feed.status === 'error' && <InlineError>{t('state.errorTitle')}</InlineError>}
      {link.feed.status !== 'loading' && <LinkActions link={link} />}
      <ErrorLine code={link.action.errorCode} />
      <ReplaceSheet link={link} />
    </Card>
  );
}

/** Making a link: the new link is kept here, as it is shown only this once. */
function useLinkMaker(feed: unknown) {
  const action = useAction([feed]);
  const [url, setUrl] = useState<string | null>(null);
  const confirming = useOpen();
  const create = (): void => {
    confirming.close();
    action.run(
      () => call<LinkAnswer>('createCalendarLink', {}),
      (answer) => {
        setUrl(answer.url);
      },
    );
  };
  return { action, url, confirming, create };
}

function useCalendarLink() {
  const { user } = useOrg();
  const feed = useDocument(`users/${user.uid}/calendarFeed/current`, parseCalendarFeed);
  const isOnline = useOnline();
  const maker = useLinkMaker(feed);
  // Unknown (still loading, or unreadable) counts as "has one": making a link must never replace one unasked.
  const hasNone = feed.status === 'ready' && feed.data === null;
  const canAct = isOnline && !maker.action.isBusy && feed.status !== 'loading';
  return { feed, ...maker, hasNone, canAct };
}

type CalendarLink = ReturnType<typeof useCalendarLink>;

function LinkShown({ link }: { link: CalendarLink }): React.JSX.Element | null {
  const existing = link.feed.status === 'ready' ? link.feed.data : null;
  if (link.url !== null) return <NewLink url={link.url} />;
  return existing === null ? null : <OldLink createdAt={existing.createdAt} />;
}

function NewLink({ url }: { url: string }): React.JSX.Element {
  return (
    <>
      <p className={styles.hint}>{t('calendar.shownOnce')}</p>
      <CopyLink url={url} testId="calendar-link" />
    </>
  );
}

function OldLink({ createdAt }: { createdAt: number }): React.JSX.Element {
  const { org } = useOrg();
  return (
    <>
      <div className={styles.masked} aria-hidden="true">
        {MASKED}
      </div>
      <p className={styles.hint}>
        {t('calendar.exists', { day: formatInstantDayDate(createdAt, org.timezone) })}
      </p>
    </>
  );
}

function LinkActions({ link }: { link: CalendarLink }): React.JSX.Element {
  return (
    <div className={styles.actions}>
      {link.url === null && link.hasNone ? (
        <Button variant="compact" disabled={!link.canAct} onClick={link.create}>
          {link.action.isBusy ? t('state.saving') : t('calendar.create')}
        </Button>
      ) : (
        <ReplaceButton link={link} />
      )}
    </div>
  );
}

function ReplaceButton({ link }: { link: CalendarLink }): React.JSX.Element {
  return (
    <Button variant="compact" disabled={!link.canAct} onClick={link.confirming.open}>
      <RefreshCw size={SIZE.iconMedium} aria-hidden="true" />
      <span>{link.action.isBusy ? t('state.saving') : t('calendar.replace')}</span>
    </Button>
  );
}

function ReplaceSheet({ link }: { link: CalendarLink }): React.JSX.Element {
  const { confirming, create, canAct } = link;
  return (
    <Sheet
      opened={confirming.isOpen}
      onClose={confirming.close}
      title={t('calendar.replaceTitle')}
      text={t('calendar.replaceText')}
      primary={{ label: t('calendar.replaceConfirm'), onClick: create, disabled: !canAct }}
      secondary={{ label: t('action.back'), onClick: confirming.close }}
    />
  );
}
