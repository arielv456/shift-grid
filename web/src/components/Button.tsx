import { Ellipsis, LoaderCircle } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router';
import { SIZE } from '../theme/tokens.ts';
import styles from './Button.module.css';
import { classNames } from './classNames.ts';

type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'quiet'
  | 'compact'
  | 'compactPrimary'
  /** One of several choices in a sheet (M07 "add to calendar"): secondary, full width, icon and label at the start. */
  | 'option';

function classes(variant: ButtonVariant, fullWidth: boolean, danger = false, busy = false): string {
  return classNames(
    styles.button,
    styles[variant],
    danger && styles.danger,
    fullWidth && styles.fullWidth,
    busy && styles.busy,
  );
}

/** A busy button is disabled and says so to screen readers. */
const busyState = (busy: boolean, disabled: boolean | undefined) => ({
  disabled: busy || disabled,
  'aria-busy': busy || undefined,
});

/** The working sign of a busy button: a turning circle, or three still dots under reduced motion. */
function BusyIcon(): React.JSX.Element {
  return (
    <>
      <LoaderCircle size={SIZE.iconSmall} className={styles.spinner} aria-hidden="true" />
      <Ellipsis size={SIZE.iconSmall} className={styles.still} aria-hidden="true" />
    </>
  );
}

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> & {
  variant?: ButtonVariant;
  fullWidth?: boolean;
  /** For the main button of a sheet that removes something. The label says what happens; the colour only supports it. */
  danger?: boolean;
  /** The change it made is on its way: disabled, marked busy for screen readers, a loader at its start. */
  busy?: boolean;
  children: ReactNode;
};

/** A text button. `primary` is the one main action of a card or sheet (52px high). */
export function Button(props: ButtonProps): React.JSX.Element {
  const { variant = 'primary', fullWidth = false, danger = false, busy = false, ...rest } = props;
  const { type = 'button', disabled, children, ...attributes } = rest;
  return (
    <button
      type={type}
      className={classes(variant, fullWidth, danger, busy)}
      {...busyState(busy, disabled)}
      {...attributes}
    >
      {busy && <BusyIcon />}
      {children}
    </button>
  );
}

type ButtonLinkProps = {
  to: string;
  variant?: ButtonVariant;
  fullWidth?: boolean;
  /** A fuller name when several links read the same ("fill" on each empty shift). */
  'aria-label'?: string;
  children: ReactNode;
};

type ExternalButtonLinkProps = {
  href: string;
  variant?: ButtonVariant;
  children: ReactNode;
};

/** A link that leaves the site (for example to Google Calendar), in a new tab, sending no referrer. */
export function ExternalButtonLink(props: ExternalButtonLinkProps): React.JSX.Element {
  const { href, variant = 'option', children } = props;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={classes(variant, false)}>
      {children}
    </a>
  );
}

/** A link to another screen that looks like a button. Navigation is a link, never a button. */
export function ButtonLink(props: ButtonLinkProps): React.JSX.Element {
  const { to, variant = 'compact', fullWidth = false, 'aria-label': label, children } = props;
  return (
    <Link to={to} className={classes(variant, fullWidth)} aria-label={label}>
      {children}
    </Link>
  );
}

type IconButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'className' | 'aria-label' | 'children'
> & {
  /** Read by screen readers; an icon-only button always has one. */
  label: string;
  /** `plain` has no border (for example a close button inside a banner). */
  plain?: boolean;
  /** As `Button`'s `busy`; the loader takes the icon's place. */
  busy?: boolean;
  children: ReactNode;
};

const iconClasses = (plain: boolean, busy: boolean): string =>
  classNames(styles.button, styles.icon, plain && styles.iconPlain, busy && styles.busy);

/** A 44×44 icon-only button. */
export function IconButton(props: IconButtonProps): React.JSX.Element {
  const { label, plain = false, busy = false, type = 'button', disabled, ...rest } = props;
  const { children, ...attributes } = rest;
  return (
    <button
      type={type}
      className={iconClasses(plain, busy)}
      aria-label={label}
      {...busyState(busy, disabled)}
      {...attributes}
    >
      {busy ? <BusyIcon /> : children}
    </button>
  );
}
