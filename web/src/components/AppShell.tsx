// The page shell: the same navigation items as a bottom bar on a phone and as a side menu on
// a desktop (design: M02-Home, mobile and desktop). CSS switches between them at the desktop width.
import { ChevronRight, LayoutGrid, UserRound } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { SIZE } from '../theme/tokens.ts';
import styles from './AppShell.module.css';
import { BACK_STATE } from './scrollMemory.ts';

export type NavItem = {
  to: string;
  label: string;
  /** The bottom bar's one-word label, so no tab wraps on a phone; the side menu keeps `label`. */
  shortLabel?: string;
  icon: ReactNode;
  /** False = also current on every route below `to` (the admin tab of the bottom bar). */
  end?: boolean;
  /** Sub-pages that belong to this item though they sit beside its siblings (home's preferences, M04). */
  alsoCurrentOn?: string[];
  /** A count waiting behind the item, with its words for a screen reader; none at 0. */
  badge?: { count: number; label: string } | undefined;
};

function Badge({ badge }: { badge: NavItem['badge'] }): ReactNode {
  if (badge === undefined || badge.count === 0) return null;
  return (
    <span className={styles.badge}>
      <span aria-hidden="true">{badge.count}</span>
      {/* The comma keeps the label and the count apart where a reader joins inline text without a space. */}
      <span className={styles.srOnly}>{`, ${badge.label}`}</span>
    </span>
  );
}

/**
 * Admins get an admin group in the side menu and a fifth tab on a phone, whose home lists the admin
 * screens; an admin screen on a phone shows a link back up.
 */
export type AdminNav = {
  label: string;
  tab: NavItem;
  items: NavItem[];
  back: { to: string; label: string } | null;
};

type Group = { label: string; items: NavItem[] };

type AppShellProps = {
  /** Accessible name of the navigation landmark. */
  navLabel: string;
  items: NavItem[];
  admin?: AdminNav | undefined;
  /** More groups for the side menu only, after the admin group: the super-admin's. */
  groups?: Group[] | undefined;
  appName: string;
  orgName: string;
  userName: string;
  /** The line above the title, for example the org and the period. */
  context?: string;
  title: string;
  /** A blocking notice above the content, for example "a new version is available". */
  banner?: ReactNode;
  /** A toast shown above the navigation. */
  toast?: ReactNode;
  children: ReactNode;
};

type LinksProps = { items: NavItem[]; className: string | undefined; isShort?: boolean };

function Links({ items, className, isShort = false }: LinksProps): ReactNode {
  const { pathname } = useLocation();
  return items.map((item) => (
    <NavItemLink
      key={item.to}
      item={item}
      className={className ?? ''}
      isShort={isShort}
      isAlsoCurrent={item.alsoCurrentOn?.some((path) => pathname.startsWith(path)) === true}
    />
  ));
}

function ItemContent({ item, isShort }: { item: NavItem; isShort: boolean }): React.JSX.Element {
  return (
    <>
      <span className={styles.navIcon}>{item.icon}</span>
      <span>{isShort ? (item.shortLabel ?? item.label) : item.label}</span>
      <Badge badge={item.badge} />
    </>
  );
}

type NavItemLinkProps = {
  item: NavItem;
  className: string;
  isAlsoCurrent: boolean;
  isShort: boolean;
};

function NavItemLink(props: NavItemLinkProps): React.JSX.Element {
  const { item, className, isAlsoCurrent, isShort } = props;
  const content = <ItemContent item={item} isShort={isShort} />;
  return isAlsoCurrent ? (
    <Link to={item.to} aria-current="page" className={className}>
      {content}
    </Link>
  ) : (
    <NavLink to={item.to} end={item.end ?? true} className={className}>
      {content}
    </NavLink>
  );
}

export function AppShell(props: AppShellProps): React.JSX.Element {
  return (
    <div className={styles.shell}>
      <SideMenu {...props} />
      <Main {...props} />
      <BottomNav {...props} />
    </div>
  );
}

function BottomNav({ navLabel, items, admin }: AppShellProps): React.JSX.Element {
  const all = admin ? [...items, admin.tab] : items;
  return (
    <nav aria-label={navLabel} className={styles.bottomNav}>
      <Links items={all} className={styles.bottomItem} isShort />
    </nav>
  );
}

/** One navigation landmark holds the brand, the links and the account, so nothing sits outside a landmark. */
function SideMenu(props: AppShellProps): React.JSX.Element {
  return (
    <nav aria-label={props.navLabel} className={styles.sideMenu}>
      <Brand appName={props.appName} orgName={props.orgName} />
      <MenuNav items={props.items} admin={props.admin} groups={props.groups} />
      <Account userName={props.userName} />
    </nav>
  );
}

function Brand({ appName, orgName }: { appName: string; orgName: string }): React.JSX.Element {
  return (
    <div className={styles.brand}>
      <span className={styles.logo}>
        <LayoutGrid size={SIZE.icon} aria-hidden="true" />
      </span>
      <span className={styles.brandText}>
        <span className={styles.brandName}>{appName}</span>
        <span className={styles.brandOrg}>{orgName}</span>
      </span>
    </div>
  );
}

type MenuNavProps = Pick<AppShellProps, 'items' | 'admin' | 'groups'>;

function MenuNav({ items, admin, groups }: MenuNavProps): React.JSX.Element {
  const all = [...(admin ? [{ label: admin.label, items: admin.items }] : []), ...(groups ?? [])];
  return (
    <div className={styles.menuNav}>
      <Links items={items} className={styles.menuItem} />
      {all.map((group) => (
        <Fragment key={group.label}>
          <span className={styles.menuGroup}>{group.label}</span>
          <Links items={group.items} className={styles.menuItem} />
        </Fragment>
      ))}
    </div>
  );
}

function Account({ userName }: { userName: string }): React.JSX.Element {
  return (
    <div className={styles.account}>
      <span className={styles.avatar}>
        <UserRound size={SIZE.icon} aria-hidden="true" />
      </span>
      <span>{userName}</span>
    </div>
  );
}

function Main(props: AppShellProps): React.JSX.Element {
  const { admin, context, title, banner, toast, children } = props;
  return (
    <main className={styles.main}>
      <Header context={context} title={title} />
      {admin?.back && <BackLink back={admin.back} />}
      <div className={styles.content}>
        {banner}
        {children}
      </div>
      <ToastSlot toast={toast} />
    </main>
  );
}

function Header(props: { context: string | undefined; title: string }): React.JSX.Element {
  const { context, title } = props;
  return (
    <header className={styles.header}>
      {context && <span className={styles.context}>{context}</span>}
      <h1 className={styles.title}>{title}</h1>
    </header>
  );
}

/** Always present: a live region announces only what appears inside it after it exists. */
function ToastSlot({ toast }: { toast: ReactNode }): React.JSX.Element {
  return (
    <div role="status" className={styles.toastSlot}>
      {toast}
    </div>
  );
}

function BackLink({ back }: { back: NonNullable<AdminNav['back']> }): React.JSX.Element {
  return (
    // The screen above opens where it was left.
    <Link to={back.to} state={BACK_STATE} className={styles.back}>
      <ChevronRight size={SIZE.icon} aria-hidden="true" />
      <span>{back.label}</span>
    </Link>
  );
}
