// What is still missing before a period can be published, as a short list: each line says what,
// whether it is done (by icon and by words, never colour alone), and links to where it is fixed.
import { Circle, CircleCheck } from 'lucide-react';
import { ButtonLink } from '../../components/Button.tsx';
import { t } from '../../i18n/index.ts';
import { SIZE } from '../../theme/tokens.ts';
import styles from './setup.module.css';

export type ChecklistItem = {
  key: string;
  label: string;
  isDone: boolean;
  /** Where it is fixed; no link once it is done. */
  to: string;
  linkLabel: string;
};

function DoneIcon({ isDone }: { isDone: boolean }) {
  return isDone ? (
    <CircleCheck size={SIZE.icon} className={styles.done} aria-hidden="true" />
  ) : (
    <Circle size={SIZE.icon} className={styles.todo} aria-hidden="true" />
  );
}

function FixLink({ item }: { item: ChecklistItem }) {
  return (
    <ButtonLink to={item.to} variant="compact">
      {item.linkLabel}
    </ButtonLink>
  );
}

function ChecklistRow({ item }: { item: ChecklistItem }) {
  return (
    <li className={styles.item} data-done={item.isDone}>
      <DoneIcon isDone={item.isDone} />
      <span className={styles.itemText}>
        {item.label}
        <span className={styles.srOnly}> {t(item.isDone ? 'setup.done' : 'setup.missing')}</span>
      </span>
      {!item.isDone && <FixLink item={item} />}
    </li>
  );
}

export function Checklist(props: { title: string; items: ChecklistItem[] }): React.JSX.Element {
  return (
    <div className={styles.checklist}>
      <h2 className={styles.checklistTitle}>{props.title}</h2>
      <ul className={styles.items}>
        {props.items.map((item) => (
          <ChecklistRow key={item.key} item={item} />
        ))}
      </ul>
    </div>
  );
}
