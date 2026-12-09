// The turn's countdown on home ("your turn"). It shows the running clock left, so the quiet hours
// on the way do not count and inside them it stands still with "paused until". A screen reader hears
// the minutes left as words, updated once a minute, not a time of day.
import { pausedUntil, runningLeft, wallClock, type RoundsParams } from '@shift-grid/rules';
import { useEffect, useState } from 'react';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import styles from './member.module.css';

const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
/** setTimeout's largest delay; a turn's end is never this far, but a bad value must not fire at once. */
const MAX_DELAY_MS = 2_147_483_647;

/** The clock every second; only while the countdown is on screen. */
function useSeconds(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, SECOND_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now;
}

const delayUntil = (at: number): number => Math.min(Math.max(0, at - Date.now()), MAX_DELAY_MS);

/**
 * Whether `at` has passed, re-rendering at that very instant; `now` (the slower page clock) covers an
 * instant already past when the component mounts. Lets the turn card give way the moment the turn ends.
 */
export function useIsPast(at: number | null, now: number): boolean {
  const [passed, setPassed] = useState<number | null>(null);
  useEffect(() => {
    if (at === null) return undefined;
    const timer = window.setTimeout(() => {
      setPassed(at);
    }, delayUntil(at));
    return () => {
      window.clearTimeout(timer);
    };
  }, [at]);
  return at !== null && (passed === at || at <= now);
}

/** mm:ss, or h:mm:ss for a turn longer than an hour. */
function clockText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / SECOND_MS));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const two = (value: number): string => String(value).padStart(2, '0');
  return hours > 0
    ? `${String(hours)}:${two(minutes)}:${two(seconds)}`
    : `${two(minutes)}:${two(seconds)}`;
}

type CountdownProps = { endsAt: number; params: RoundsParams };
/** The running time left, and the time of day the clock stands still until (null while it runs). */
type TurnClock = { left: number; until: string | null };

function useTurnClock({ endsAt, params }: CountdownProps): TurnClock {
  const { org } = useOrg();
  const now = useSeconds();
  const left = runningLeft(now, endsAt, params.quietHours, org.timezone);
  const paused = pausedUntil(now, params.quietHours, org.timezone);
  return { left, until: paused === null ? null : wallClock(paused, org.timezone).time };
}

function timerLabel({ left, until }: TurnClock): string {
  const minutes = Math.ceil(left / MINUTE_MS);
  return until === null
    ? t('home.turn.leftMinutes', { minutes })
    : t('home.turn.leftMinutesPaused', { minutes, time: until });
}

export function Countdown(props: CountdownProps): React.JSX.Element {
  const clock = useTurnClock(props);
  const { until } = clock;
  return (
    <div className={styles.timer} role="timer" aria-label={timerLabel(clock)}>
      <span className={styles.timerValue} aria-hidden="true">
        {clockText(clock.left)}
      </span>
      <span aria-hidden="true">
        {until === null ? t('home.turn.left') : t('home.turn.leftPaused', { time: until })}
      </span>
    </div>
  );
}
