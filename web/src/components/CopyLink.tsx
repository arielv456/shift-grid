// A link shown once, with a button that copies it: a join link or a calendar link.
// Neither is stored, so this is the only moment it can be passed on.
import { Copy } from 'lucide-react';
import { useState } from 'react';
import { t } from '../i18n/index.ts';
import { SIZE } from '../theme/tokens.ts';
import { Button } from './Button.tsx';
import styles from './CopyLink.module.css';

type CopyLinkProps = {
  url: string;
  /** For the end-to-end tests that read the link. */
  testId?: string;
};

type CopyResult = 'copied' | 'failed' | null;

/** Copies the text and keeps whether the browser allowed it. */
function useCopy(text: string): [result: CopyResult, copy: () => void] {
  const [result, setResult] = useState<CopyResult>(null);
  const copy = (): void => {
    navigator.clipboard.writeText(text).then(
      () => {
        setResult('copied');
      },
      () => {
        setResult('failed');
      },
    );
  };
  return [result, copy];
}

function CopyButton({ label, onClick }: { label: string; onClick: () => void }): React.JSX.Element {
  return (
    <Button variant="compact" onClick={onClick}>
      <Copy size={SIZE.iconSmall} aria-hidden="true" />
      <span>{label}</span>
    </Button>
  );
}

export function CopyLink(props: CopyLinkProps): React.JSX.Element {
  const { url, testId = 'join-link' } = props;
  const [result, copy] = useCopy(url);
  return (
    <div className={styles.box}>
      <div className={styles.link} data-testid={testId}>
        {url}
      </div>
      <CopyButton label={t('action.copy')} onClick={copy} />
      <span role="status" className={styles.result}>
        {result && { copied: t('action.copied'), failed: t('action.copyFailed') }[result]}
      </span>
    </div>
  );
}
