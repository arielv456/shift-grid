// A row of pills that switches between views of one screen (A04-Members: members, pending, invites).
// Arrow keys, Home and End move between the tabs, as the tab pattern expects; the screen wraps its content
// in `TabPanel` with the same `id`, so a screen reader knows what each tab shows.
import type { KeyboardEvent, ReactNode } from 'react';
import styles from './PillTabs.module.css';

type Tab<Value extends string> = { value: Value; label: string };
type PillTabsProps<Value extends string> = {
  /** Shared with the `TabPanel`. */
  id: string;
  label: string;
  value: Value;
  tabs: readonly Tab<Value>[];
  onChange: (value: Value) => void;
};

/** The tab a key moves to; in a right-to-left page the next tab is to the left. */
function targetOf<Value extends string>(key: string, tabs: readonly Tab<Value>[], value: Value) {
  const current = tabs.findIndex((tab) => tab.value === value);
  const target = { ArrowLeft: current + 1, ArrowRight: current - 1, Home: 0, End: tabs.length - 1 }[
    key
  ];
  return target === undefined ? undefined : tabs[(target + tabs.length) % tabs.length];
}

/** Arrow keys, Home and End choose a tab and move the focus to it. */
function moveByKey<Value extends string>(
  event: KeyboardEvent<HTMLDivElement>,
  { tabs, value, onChange }: PillTabsProps<Value>,
): void {
  const next = targetOf(event.key, tabs, value);
  if (!next) return;
  event.preventDefault();
  onChange(next.value);
  const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  buttons[tabs.indexOf(next)]?.focus();
}

export function PillTabs<Value extends string>(props: PillTabsProps<Value>): React.JSX.Element {
  const { id, label, value, tabs, onChange } = props;
  const handleKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    moveByKey(event, props);
  };
  return (
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- the tabs inside take the focus; the list only routes arrow keys
    <div role="tablist" aria-label={label} className={styles.tabs} onKeyDown={handleKey}>
      {tabs.map((tab) => (
        <PillTab key={tab.value} id={id} tab={tab} value={value} onChange={onChange} />
      ))}
    </div>
  );
}

type PillTabProps<Value extends string> = {
  id: string;
  tab: Tab<Value>;
  value: Value;
  onChange: (value: Value) => void;
};

function PillTab<Value extends string>(props: PillTabProps<Value>): React.JSX.Element {
  return (
    <button type="button" role="tab" {...tabAttributes(props)}>
      {props.tab.label}
    </button>
  );
}

/** Only the selected tab is in the tab order; the arrow keys reach the others. */
function tabAttributes<Value extends string>({ id, tab, value, onChange }: PillTabProps<Value>) {
  const isSelected = tab.value === value;
  return {
    id: `${id}-tab-${tab.value}`,
    'aria-controls': `${id}-panel`,
    'aria-selected': isSelected,
    tabIndex: isSelected ? 0 : -1,
    className: styles.tab,
    onClick: (): void => {
      onChange(tab.value);
    },
  };
}

type TabPanelProps = { id: string; value: string; children: ReactNode };

/** The content of the chosen tab. */
export function TabPanel(props: TabPanelProps): React.JSX.Element {
  return (
    <div
      role="tabpanel"
      id={`${props.id}-panel`}
      aria-labelledby={`${props.id}-tab-${props.value}`}
      className={styles.panel}
    >
      {props.children}
    </div>
  );
}
