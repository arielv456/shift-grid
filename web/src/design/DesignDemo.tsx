// Design demo: the theme and every base component on one page, laid out like the
// M02-Home "open" state.
// `?sheet=1` and `?toast=1` open the sheet and the toast, so the screenshot script can capture them.
// Staging and local only; removed when the real screens exist.
import {
  ArrowRightLeft,
  Bell,
  Calendar,
  CircleAlert,
  Clock,
  Copy,
  Ellipsis,
  Info,
  SquareCheckBig,
  X,
} from 'lucide-react';
import { useSearchParams } from 'react-router';
import { AppShell, type NavItem } from '../components/AppShell.tsx';
import { Button, IconButton } from '../components/Button.tsx';
import { Card, Chip, Toast } from '../components/Card.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { useOpen, type Opening } from '../components/useOpen.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { SIZE } from '../theme/tokens.ts';
import styles from './DesignDemo.module.css';

const icon = { size: SIZE.icon, 'aria-hidden': true } as const;
const NAV: NavItem[] = [
  { to: '/design', label: t('nav.myShifts'), icon: <SquareCheckBig {...icon} /> },
  { to: '/design/board', label: t('nav.board'), icon: <Calendar {...icon} /> },
  { to: '/design/swaps', label: t('nav.swaps'), icon: <ArrowRightLeft {...icon} /> },
  { to: '/design/more', label: t('nav.more'), icon: <Ellipsis {...icon} /> },
];
type Check = { label: MessageKey; rule: MessageKey; value: MessageKey; info?: boolean };
const CHECKS: Check[] = [
  { label: 'demo.checkEvening', rule: 'demo.checkEveningRule', value: 'demo.checkEveningValue' },
  { label: 'demo.checkTotal', rule: 'demo.checkTotalRule', value: 'demo.checkTotalValue' },
  { label: 'demo.checkDay', rule: 'demo.checkDayRule', value: 'demo.checkDayValue', info: true },
];

function StatusCard(): React.JSX.Element {
  return (
    <Card gap={14}>
      <Headline />
      <div className={styles.progress}>
        <div className={styles.progressBar} />
      </div>
      <Checks />
      <Button fullWidth>{t('demo.cta')}</Button>
      <ClosesLine />
    </Card>
  );
}

function Headline(): React.JSX.Element {
  return (
    <div className={styles.headlineRow}>
      <h2 className={styles.headline}>{t('demo.headline')}</h2>
      <span className={styles.count}>{t('demo.count')}</span>
    </div>
  );
}

function Checks(): React.JSX.Element {
  return (
    <ul className={styles.checks}>
      {CHECKS.map((check) => (
        <CheckItem key={check.label} check={check} />
      ))}
    </ul>
  );
}

function CheckItem({ check }: { check: Check }): React.JSX.Element {
  const markTone = check.info ? styles.markInfo : styles.markWarn;
  return (
    <li className={styles.check}>
      <span className={`${styles.mark ?? ''} ${markTone ?? ''}`}>
        {check.info ? <Info {...icon} /> : <CircleAlert {...icon} />}
      </span>
      <span className={styles.checkText}>
        <span className={styles.checkLabel}>{t(check.label)}</span>
        <span className={styles.secondaryText}>{t(check.rule)}</span>
      </span>
      <span className={styles.value}>{t(check.value)}</span>
    </li>
  );
}

function ClosesLine(): React.JSX.Element {
  return (
    <p className={styles.timeLine}>
      <Clock size={SIZE.iconSmall} aria-hidden />
      <span>{t('demo.closes')}</span>
    </p>
  );
}

/** Phone only: reminders need the app on the Home Screen. */
function ReminderBanner(): React.JSX.Element {
  return (
    <div className={styles.mobileOnly}>
      <Card tone="soft" as="aside">
        <div className={styles.banner}>
          <BannerIcon />
          <BannerBody />
          <IconButton label={t('demo.bannerClose')} plain>
            <X {...icon} />
          </IconButton>
        </div>
      </Card>
    </div>
  );
}

function BannerIcon(): React.JSX.Element {
  return (
    <span className={styles.bannerIcon}>
      <Bell {...icon} />
    </span>
  );
}

function BannerBody(): React.JSX.Element {
  return (
    <div className={styles.bannerBody}>
      <strong className={styles.bannerTitle}>{t('demo.bannerTitle')}</strong>
      <span className={styles.bannerText}>{t('demo.bannerText')}</span>
      <Button variant="compactPrimary">{t('demo.bannerAction')}</Button>
    </div>
  );
}

/** Desktop only: the calendar link card takes the banner's place. */
function CalendarCard(): React.JSX.Element {
  return (
    <div className={styles.desktopOnly}>
      <Card>
        <h2 className={styles.sectionTitle}>{t('demo.calendarTitle')}</h2>
        <p className={styles.secondaryParagraph}>{t('demo.calendarText')}</p>
        <div>
          <CopyButton />
        </div>
      </Card>
    </div>
  );
}

function CopyButton(): React.JSX.Element {
  return (
    <Button variant="compact">
      <Copy size={SIZE.iconMedium} aria-hidden />
      <span>{t('demo.calendarCopy')}</span>
    </Button>
  );
}

type SamplesProps = { onSheet: () => void; onToast: () => void };

function ComponentSamples({ onSheet, onToast }: SamplesProps): React.JSX.Element {
  return (
    <>
      <h2 className={styles.sectionTitle}>{t('demo.componentsTitle')}</h2>
      <ChipSamples />
      <Button variant="secondary" fullWidth>
        {t('demo.secondary')}
      </Button>
      <SampleActions onSheet={onSheet} onToast={onToast} />
    </>
  );
}

function SampleActions({ onSheet, onToast }: SamplesProps): React.JSX.Element {
  return (
    <div className={styles.rowGap}>
      <Button variant="compact" onClick={onSheet}>
        {t('demo.openSheet')}
      </Button>
      <Button variant="compact" onClick={onToast}>
        {t('demo.showToast')}
      </Button>
    </div>
  );
}

function ChipSamples(): React.JSX.Element {
  return (
    <div className={styles.rowGap}>
      <Chip tone="solid">{t('demo.chipSolid')}</Chip>
      <Chip tone="ok">{t('demo.chipOk')}</Chip>
      <Chip tone="warn">{t('demo.chipWarn')}</Chip>
      <Chip tone="primarySoft">{t('demo.chipPrimarySoft')}</Chip>
      <Chip tone="neutral">{t('demo.chipNeutral')}</Chip>
      <Chip tone="neutralMuted">{t('demo.chipNeutralMuted')}</Chip>
      <Chip tone="muted">{t('demo.chipMuted')}</Chip>
      <OutlineChip />
    </div>
  );
}

function OutlineChip(): React.JSX.Element {
  return (
    <Chip tone="outline" large>
      {t('demo.chipOutline')}
    </Chip>
  );
}

function ShiftSample(): React.JSX.Element {
  return (
    <Card row as="article">
      <div className={styles.shiftText}>
        <span className={styles.shiftTitle}>{t('demo.shiftTitle')}</span>
        <span className={styles.shiftSub}>{t('demo.shiftSub')}</span>
        <span className={styles.secondaryText}>{t('demo.shiftPost')}</span>
      </div>
      <IconButton label={t('demo.addToCalendar')}>
        <Calendar size={SIZE.iconMedium} aria-hidden />
      </IconButton>
      <Button variant="compact">{t('demo.cancel')}</Button>
    </Card>
  );
}

export function DesignDemo(): React.JSX.Element {
  const [params] = useSearchParams();
  const sheet = useOpen(params.has('sheet'));
  const toast = useOpen(params.has('toast'));
  return (
    <AppShell {...SHELL} toast={toast.isOpen && <DemoToast onUndo={toast.close} />}>
      <div className={styles.columns}>
        <StatusColumn />
        <ShiftList onSheet={sheet.open} onToast={toast.open} />
      </div>
      <DemoSheet sheet={sheet} />
    </AppShell>
  );
}

function StatusColumn(): React.JSX.Element {
  return (
    <div className={styles.stack}>
      <StatusCard />
      <ReminderBanner />
      <CalendarCard />
    </div>
  );
}

const SHELL = {
  navLabel: t('nav.label'),
  items: NAV,
  appName: t('app.name'),
  orgName: t('demo.org'),
  userName: t('demo.user'),
  context: t('demo.context'),
  title: t('nav.myShifts'),
};

function DemoToast({ onUndo }: { onUndo: () => void }): React.JSX.Element {
  return <Toast action={{ label: t('demo.undo'), onClick: onUndo }}>{t('demo.toast')}</Toast>;
}

function ShiftList(props: SamplesProps): React.JSX.Element {
  return (
    <div className={styles.list}>
      <h2 className={styles.sectionTitle}>{t('nav.myShifts')}</h2>
      <ShiftSample />
      <Card tone="dashed" as="div">
        {t('demo.empty')}
      </Card>
      <ComponentSamples {...props} />
    </div>
  );
}

function DemoSheet({ sheet }: { sheet: Opening }): React.JSX.Element {
  return (
    <Sheet
      opened={sheet.isOpen}
      onClose={sheet.close}
      title={t('demo.sheetTitle')}
      line={t('demo.sheetLine')}
      text={t('demo.sheetBody')}
      primary={{ label: t('demo.sheetConfirm'), onClick: sheet.close }}
      secondary={{ label: t('demo.sheetClose'), onClick: sheet.close }}
    />
  );
}
