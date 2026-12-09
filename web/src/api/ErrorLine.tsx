// An action's error code as the line under it, and a failed read as the panel in its place (every
// failure the user needs to know about is shown).
import { ErrorState, InlineError } from '../components/States.tsx';
import { t } from '../i18n/index.ts';
import { errorText } from './errors.ts';

type ErrorLineProps = {
  code: string | null | undefined;
  /** The screen's own words for some codes, instead of the general ones. */
  texts?: Partial<Record<string, string>>;
};

export function ErrorLine({ code, texts }: ErrorLineProps): React.JSX.Element | null {
  return code ? <InlineError>{texts?.[code] ?? errorText(code)}</InlineError> : null;
}

type ErrorPanelProps = { code: string; onRetry: () => void };

export function ErrorPanel({ code, onRetry }: ErrorPanelProps): React.JSX.Element {
  return (
    <ErrorState
      title={t('state.errorTitle')}
      text={errorText(code)}
      retryLabel={t('state.retry')}
      onRetry={onRetry}
    />
  );
}
