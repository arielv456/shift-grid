// "log and reports" is one admin section with two screens: the audit log and the reports.
// The pills are links, so each screen keeps its own address; switching replaces the history entry, so
// back leaves the section rather than stepping between its two screens.
import { NavLink } from 'react-router';
import pills from '../../components/PillTabs.module.css';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';

export function LogTabs({ value }: { value: 'log' | 'reports' }): React.JSX.Element {
  const { orgId } = useOrg();
  const base = `/o/${orgId}/admin/log`;
  const className = `${pills.tab ?? ''} ${pills.link ?? ''}`;
  return (
    <nav aria-label={t('nav.log')} className={pills.tabs}>
      <NavLink to={base} end replace={value === 'reports'} className={className}>
        {t('log.tabs.log')}
      </NavLink>
      <NavLink to={`${base}/reports`} replace={value === 'log'} className={className}>
        {t('log.tabs.reports')}
      </NavLink>
    </nav>
  );
}
