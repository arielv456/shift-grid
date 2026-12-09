// The confirmations of the auto-assign draft: publishing tells every member it writes to (once the
// period is published), deleting the draft can't be undone, and running again replaces the draft.
import type { DraftDoc, PeriodStatus } from '@shift-grid/rules';
import { Choice } from '../../components/Field.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { InlineError } from '../../components/States.tsx';
import { t } from '../../i18n/index.ts';
import { affectedMembers } from './autoDraft.ts';

export type Scope = DraftDoc['scope'];
export const SCOPES: readonly Scope[] = ['empty', 'all'];

const scopeOptions = () =>
  SCOPES.map((value) => ({
    value,
    label: t(value === 'all' ? 'periods.stage.scopeAll' : 'periods.stage.scopeEmpty'),
  }));

type ScopeProps = { value: Scope; onChange: (scope: Scope) => void };

/** The admin's choice of what a run fills, worded as the stage editor words it. */
export function ScopeChoice({ value, onChange }: ScopeProps): React.JSX.Element {
  return (
    <Choice
      label={t('periods.stage.scope')}
      value={value}
      options={scopeOptions()}
      onChange={onChange}
    />
  );
}

type PublishProps = {
  draft: DraftDoc;
  periodStatus: PeriodStatus;
  disabled: boolean;
  onPublish: () => void;
  onClose: () => void;
};

const publishTexts = (draft: DraftDoc, periodStatus: PeriodStatus) => ({
  title: t('autoDraft.confirmPublish.title'),
  line: t('autoDraft.confirmPublish.line', {
    count: draft.assignments.length,
    members: affectedMembers(draft),
  }),
  text: t(
    periodStatus === 'draft'
      ? 'autoDraft.confirmPublish.textDraft'
      : 'autoDraft.confirmPublish.text',
  ),
});

export function PublishSheet(props: PublishProps): React.JSX.Element {
  const { draft, periodStatus, disabled, onPublish, onClose } = props;
  return (
    <Sheet
      opened
      onClose={onClose}
      {...publishTexts(draft, periodStatus)}
      primary={{ label: t('autoDraft.confirmPublish.go'), onClick: onPublish, disabled }}
      secondary={{ label: t('autoDraft.confirmPublish.back'), onClick: onClose }}
    />
  );
}

type DiscardProps = {
  disabled: boolean;
  /** The discard is on its way: the sheet stays open until the draft shows it. */
  busy: boolean;
  errorText: string | null;
  onDiscard: () => void;
  onClose: () => void;
};

const discardButton = ({ disabled, busy, onDiscard }: DiscardProps) => ({
  label: t('autoDraft.discard'),
  onClick: onDiscard,
  disabled,
  busy,
  danger: true,
});

export function DiscardSheet(props: DiscardProps): React.JSX.Element {
  const { errorText, onClose } = props;
  return (
    <Sheet
      opened
      onClose={onClose}
      title={t('autoDraft.confirmDiscard.title')}
      text={t('autoDraft.confirmDiscard.text')}
      primary={discardButton(props)}
      secondary={{ label: t('autoDraft.confirmDiscard.back'), onClick: onClose }}
    >
      {errorText !== null && <InlineError>{errorText}</InlineError>}
    </Sheet>
  );
}

type RunProps = {
  scope: Scope;
  hasDraft: boolean;
  disabled: boolean;
  onScope: (scope: Scope) => void;
  onRun: () => void;
  onClose: () => void;
};

const runTexts = (hasDraft: boolean) => ({
  title: hasDraft ? t('autoDraft.confirmRun.title') : t('autoDraft.run'),
  text: hasDraft ? t('autoDraft.confirmRun.text') : t('autoDraft.runHint'),
});

/** Running again: the scope, and — when a draft is open — that it will be replaced (one draft). */
export function RunSheet(props: RunProps): React.JSX.Element {
  const { scope, hasDraft, disabled, onScope, onRun, onClose } = props;
  return (
    <Sheet
      opened
      onClose={onClose}
      {...runTexts(hasDraft)}
      primary={{ label: t('autoDraft.confirmRun.go'), onClick: onRun, disabled }}
      secondary={{ label: t('autoDraft.confirmRun.back'), onClick: onClose }}
    >
      <ScopeChoice value={scope} onChange={onScope} />
    </Sheet>
  );
}
