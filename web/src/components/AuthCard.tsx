// The centred card of sign-in and joining (design: M01-Auth): the logo, one message, at most one main
// action and a quiet note. Every sign-in and join state is this card with different content.
import { LayoutGrid, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { SIZE } from '../theme/tokens.ts';
import styles from './AuthCard.module.css';

type AuthCardProps = {
  /** A state icon under the logo (pending, expired, no org) with the colour that goes with it. */
  icon?: { node: ReactNode; tone: StateTone };
  /** The small line above the title, for example "you were invited to". */
  eyebrow?: string;
  title: string;
  /** The product name is the one large title; state titles are a step smaller. */
  isLargeTitle?: boolean;
  text?: string;
  /** Buttons and alerts, between the text and the note. */
  children?: ReactNode;
  note?: string;
};

type StateTone = 'warn' | 'danger' | 'muted';

/** A state icon for the card, drawn at the state size. */
export function stateIcon(Icon: LucideIcon, tone: StateTone): { node: ReactNode; tone: StateTone } {
  return { node: <Icon size={SIZE.iconState} aria-hidden="true" />, tone };
}

function Logo(): React.JSX.Element {
  return (
    <span className={styles.logo}>
      <LayoutGrid size={SIZE.iconAuth} aria-hidden="true" />
    </span>
  );
}

function StateIcon({ icon }: { icon: NonNullable<AuthCardProps['icon']> }): React.JSX.Element {
  return <span className={`${styles.icon ?? ''} ${styles[icon.tone] ?? ''}`}>{icon.node}</span>;
}

type HeadingProps = { eyebrow: string | undefined; title: string; isLargeTitle: boolean };

function Heading({ eyebrow, title, isLargeTitle }: HeadingProps): React.JSX.Element {
  return (
    <>
      {eyebrow && <span className={styles.eyebrow}>{eyebrow}</span>}
      <h1 className={isLargeTitle ? styles.titleLarge : styles.title}>{title}</h1>
    </>
  );
}

export function AuthCard(props: AuthCardProps): React.JSX.Element {
  const { icon, eyebrow, title, isLargeTitle = false, text, children, note } = props;
  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <Logo />
        {icon && <StateIcon icon={icon} />}
        <Heading eyebrow={eyebrow} title={title} isLargeTitle={isLargeTitle} />
        {text && <p className={styles.text}>{text}</p>}
        {children}
        {note && <p className={styles.note}>{note}</p>}
      </section>
    </main>
  );
}
