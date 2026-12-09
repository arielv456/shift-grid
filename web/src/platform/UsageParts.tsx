// The parts of the usage screen: numbers only,
// never a name of a person. Org names come from the live org list the super-admin already sees.
import { DEFAULT_TIMEZONE, formatDate } from '@shift-grid/rules';
import { Card } from '../components/Card.tsx';
import { t } from '../i18n/index.ts';
import styles from './usage.module.css';
import { chartPoints, percent } from './usageView.ts';

const CHART_WIDTH = 1000;
const CHART_HEIGHT = 150;
/** The chart covers the last 90 days. */
export const CHART_DAYS = 90;
export const NONE = '—';

export const numberOr = (value: number | undefined): string =>
  value === undefined ? NONE : String(value);

/** The snapshot's time, in the platform's home zone (the super-admin's), for "updated to". */
export const SNAPSHOT_ZONE = DEFAULT_TIMEZONE;

export function Progress({ part, whole }: { part: number; whole: number }): React.JSX.Element {
  return (
    <div className={styles.progress} aria-hidden="true">
      <div
        className={styles.progressBar}
        style={{ inlineSize: `${String(percent(part, whole))}%` }}
      />
    </div>
  );
}

export type StatProps = { label: string; value: string; sub?: string | undefined };

export function Stat(props: StatProps): React.JSX.Element {
  return (
    <Card gap={4}>
      <span className={styles.label}>{props.label}</span>
      <strong className={styles.figure}>{props.value}</strong>
      {props.sub !== undefined && <span className={styles.label}>{props.sub}</span>}
    </Card>
  );
}

type Series = { date: string; count: number }[];

export function ActiveChart({ series }: { series: Series }): React.JSX.Element {
  return (
    <Card gap={8}>
      <h2 className={styles.cardTitle}>{t('usage.chartTitle')}</h2>
      <span className={styles.label}>{t('usage.chartSub', { count: CHART_DAYS })}</span>
      {series.length < 2 ? (
        <p className={styles.label}>{t('usage.chartFew')}</p>
      ) : (
        <Chart series={series} />
      )}
    </Card>
  );
}

function Chart({ series }: { series: Series }): React.JSX.Element {
  return (
    <div className={styles.chart}>
      <ChartLine counts={series.map((point) => point.count)} />
      <div className={styles.legend} aria-hidden="true">
        <span>{formatDate(series[0]?.date ?? '')}</span>
        <span>{formatDate(series.at(-1)?.date ?? '')}</span>
      </div>
    </div>
  );
}

const CHART_FRAME = {
  className: styles.chartSvg,
  viewBox: `0 0 ${String(CHART_WIDTH)} ${String(CHART_HEIGHT)}`,
  preserveAspectRatio: 'none',
} as const;

const BASE_LINE = (
  <line className={styles.chartBase} x1="0" y1={CHART_HEIGHT} x2={CHART_WIDTH} y2={CHART_HEIGHT} />
);

function ChartLine({ counts }: { counts: number[] }): React.JSX.Element {
  const label = t('usage.chartLabel', { last: counts.at(-1) ?? 0, max: Math.max(...counts) });
  const points = chartPoints(counts, CHART_WIDTH, CHART_HEIGHT);
  return (
    <svg {...CHART_FRAME} role="img" aria-label={label}>
      {BASE_LINE}
      <polyline className={styles.chartLine} points={points} />
    </svg>
  );
}
