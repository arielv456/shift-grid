// The audit log (design: A06-Approvals, state "log"), the first tab of "log and reports":
// 50 entries a page, filtered by period, member and action, names resolved on read.
// Approvals moved to the dashboard. Admins only: the Rules refuse the audit log to everyone else.
import { AUDIT_ACTIONS, parseMember, type AuditEntry, type MemberDoc } from '@shift-grid/rules';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { Chip } from '../../components/Card.tsx';
import { RuledDay } from '../../components/RuledList.tsx';
import { SelectField } from '../../components/Field.tsx';
import { LoadError } from '../../components/States.tsx';
import { useCollection, type Item } from '../../data/useFirestore.ts';
import { usePeriods } from '../../data/usePeriods.ts';
import { LOCALE, t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { OrgScreen } from '../../org/OrgScreen.tsx';
import { actionLabel, auditLine, type AuditLine } from './auditText.ts';
import styles from './log.module.css';
import { LogTabs } from './LogTabs.tsx';
import { useAuditLog, type AuditFilter } from './useAuditLog.ts';

const ALL = '';
const NO_FILTER: AuditFilter = { periodId: null, memberId: null, action: null };

type Names = Map<string, string>;
type Option = { value: string; label: string };
type Log = ReturnType<typeof useAuditLog>;

const FILTER_TEXT = {
  periodId: { label: 'log.filter.period', all: 'log.filter.allPeriods' },
  memberId: { label: 'log.filter.member', all: 'log.filter.allMembers' },
  action: { label: 'log.filter.action', all: 'log.filter.allActions' },
} as const;

type FilterProps = {
  field: keyof AuditFilter;
  options: Option[];
  filter: AuditFilter;
  onChange: (filter: AuditFilter) => void;
};

/** One filter: "all" first, then the choices; choosing "all" clears it. */
function FilterSelect({ field, options, filter, onChange }: FilterProps) {
  const text = FILTER_TEXT[field];
  return (
    <div className={styles.filter}>
      <SelectField
        label={t(text.label)}
        value={filter[field] ?? ALL}
        options={[{ value: ALL, label: t(text.all) }, ...options]}
        onChange={(value) => {
          onChange({ ...filter, [field]: value === ALL ? null : value });
        }}
      />
    </div>
  );
}

function usePeriodOptions(): Option[] {
  const { orgId } = useOrg();
  const periods = usePeriods(orgId);
  const list = periods.status === 'ready' ? periods.data : [];
  return list.map((item) => ({ value: item.id, label: item.data.name }));
}

type FiltersProps = Omit<FilterProps, 'field' | 'options'> & { members: Item<MemberDoc>[] };

function Filters({ members, ...shared }: FiltersProps) {
  const periods = usePeriodOptions();
  const people = members.map((item) => ({ value: item.id, label: item.data.displayName }));
  const actions = AUDIT_ACTIONS.map((action) => ({ value: action, label: actionLabel(action) }));
  return (
    <div className={styles.filters}>
      <FilterSelect field="periodId" options={periods} {...shared} />
      <FilterSelect field="memberId" options={people} {...shared} />
      <FilterSelect field="action" options={actions} {...shared} />
    </div>
  );
}

// The time in its own column, who did it in bold, what they did, and whom it was about below.
function Entry({ line }: { line: AuditLine }) {
  return (
    <li className={styles.entry}>
      <span className={styles.when}>{line.time}</span>
      <span className={styles.what}>
        <span>
          <strong>{line.actor}</strong> {line.action}
        </span>
        {line.members.length > 0 && <span className={styles.who}>{line.members.join(', ')}</span>}
      </span>
      {line.isOverridden && <Chip tone="warn">{t('log.overridden')}</Chip>}
    </li>
  );
}

type Day = { date: string; lines: (AuditLine & { id: string })[] };

/** The entries, newest first, under a header per day in the org's zone. */
function daysOf(entries: Item<AuditEntry>[], names: Names, timeZone: string): Day[] {
  const days: Day[] = [];
  for (const item of entries) {
    const line = { ...auditLine(item.data, names, timeZone), id: item.id };
    const last = days.at(-1);
    if (last?.date === line.date) last.lines.push(line);
    else days.push({ date: line.date, lines: [line] });
  }
  return days;
}

function DaySection({ day }: { day: Day }) {
  return (
    <section className={styles.day}>
      <RuledDay date={day.date} level={2} />
      <ul className={styles.list}>
        {day.lines.map((line) => (
          <Entry key={line.id} line={line} />
        ))}
      </ul>
    </section>
  );
}

function EntryDays({ entries, names }: { entries: Item<AuditEntry>[]; names: Names }) {
  const { org } = useOrg();
  return (
    <div className={styles.days}>
      {daysOf(entries, names, org.timezone).map((day) => (
        <DaySection key={day.date} day={day} />
      ))}
    </div>
  );
}

function LoadingLine() {
  return (
    <p className={styles.empty} role="status">
      {t('state.loading')}
    </p>
  );
}

function Entries({ log, names }: { log: Log; names: Names }) {
  const entries = log.data?.pages.flatMap((page) => page.entries) ?? [];
  if (log.status === 'pending') return <LoadingLine />;
  if (entries.length === 0) return <p className={styles.empty}>{t('log.empty')}</p>;
  return <EntryDays entries={entries} names={names} />;
}

function MoreButton({ log }: { log: Log }) {
  const more = (): void => {
    void log.fetchNextPage();
  };
  return (
    <Button variant="compact" disabled={log.isFetchingNextPage} onClick={more}>
      {t('log.more')}
    </Button>
  );
}

function LogBody({ log, names }: { log: Log; names: Names }) {
  const retry = (): void => {
    void log.refetch();
  };
  if (log.status === 'error') return <LoadError onRetry={retry} />;
  return (
    <>
      <Entries log={log} names={names} />
      {log.hasNextPage && <MoreButton log={log} />}
    </>
  );
}

function Log({ names, members }: { names: Names; members: Item<MemberDoc>[] }) {
  const { orgId } = useOrg();
  const [filter, setFilter] = useState<AuditFilter>(NO_FILTER);
  const log = useAuditLog(orgId, filter);
  return (
    <div className={styles.page}>
      <Filters filter={filter} onChange={setFilter} members={members} />
      <LogBody log={log} names={names} />
    </div>
  );
}

export function LogScreen(): React.JSX.Element {
  const { orgId } = useOrg();
  const members = useCollection(`orgs/${orgId}/members`, parseMember);
  const all = members.status === 'ready' ? members.data : [];
  const names = new Map(all.map((item) => [item.id, item.data.displayName]));
  const listed = all
    .filter((item) => item.data.status !== 'pending')
    .sort((a, b) => a.data.displayName.localeCompare(b.data.displayName, LOCALE));
  return (
    <OrgScreen title={t('nav.log')} isAdminScreen status={members.status}>
      <LogTabs value="log" />
      <Log names={names} members={listed} />
    </OrgScreen>
  );
}
