// The admin screens, in one place: the side menu's admin group on a desktop, the section rows on
// the dashboard on a phone and the back link above an admin screen all read this list.
import {
  CalendarDays,
  ClipboardList,
  LayoutGrid,
  Settings,
  Users,
  type LucideIcon,
} from 'lucide-react';

export type AdminSectionKey = 'dashboard' | 'periods' | 'members' | 'settings' | 'log';

export type AdminSection = {
  key: AdminSectionKey;
  /** The path below `/o/{orgId}/admin/`; '' is the dashboard itself. */
  path: string;
  Icon: LucideIcon;
  /** False = the section stays current on the screens below it (a period, a member). */
  end: boolean;
  /** Screens below the path that are the section's own, beside it rather than under it (reports). */
  siblings?: readonly string[];
};

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { key: 'dashboard', path: '', Icon: LayoutGrid, end: true },
  { key: 'periods', path: 'periods', Icon: CalendarDays, end: false },
  { key: 'members', path: 'members', Icon: Users, end: false },
  { key: 'settings', path: 'settings', Icon: Settings, end: true },
  { key: 'log', path: 'log', Icon: ClipboardList, end: false, siblings: ['reports'] },
];

type SectionRow = AdminSection & { key: Exclude<AdminSectionKey, 'dashboard'> };

/** The sections the dashboard lists as rows on a phone: every one but itself. */
export const SECTION_ROWS = ADMIN_SECTIONS.filter(
  (section): section is SectionRow => section.key !== 'dashboard',
);

/**
 * Where "back" leads from an admin screen on a phone: a section's own screen goes to the dashboard, a
 * screen below a section (a period, a member, the guide) to that section. The dashboard has none.
 */
export function adminParent(
  pathname: string,
  adminBase: string,
): { to: string; key: AdminSectionKey } | null {
  const path = pathname.replace(/\/$/, '');
  const section = SECTION_ROWS.find(
    (item) => path === `${adminBase}/${item.path}` || path.startsWith(`${adminBase}/${item.path}/`),
  );
  if (section === undefined) return null;
  const own = [section.path, ...(section.siblings ?? []).map((name) => `${section.path}/${name}`)];
  return own.some((item) => path === `${adminBase}/${item}`)
    ? { to: adminBase, key: 'dashboard' }
    : { to: `${adminBase}/${section.path}`, key: section.key };
}
