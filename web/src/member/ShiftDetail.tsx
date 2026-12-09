// A shift card's second line: the post as text and each calendar tag (Shabbat/holiday) as a small purple
// chip with a sparkle. The tag's own word carries the meaning; the colour and icon only support it.
import { Sparkles } from 'lucide-react';
import { SIZE } from '../theme/tokens.ts';
import styles from './member.module.css';
import type { ShiftText } from './shiftText.ts';

type Props = { text: ShiftText; className: string | undefined };

export function ShiftDetail({ text, className }: Props): React.JSX.Element | null {
  if (text.post === '' && text.tags.length === 0) return null;
  return (
    <span className={`${className ?? ''} ${styles.detailLine ?? ''}`}>
      {text.post !== '' && <span>{text.post}</span>}
      {text.tags.map((tag) => (
        <span key={tag} className={styles.holyTag}>
          <Sparkles size={SIZE.iconChip} aria-hidden="true" />
          {tag}
        </span>
      ))}
    </span>
  );
}
