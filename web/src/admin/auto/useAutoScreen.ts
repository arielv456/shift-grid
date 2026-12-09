// The state and actions of the auto-assign draft screen. Run and publish can take up to about two
// minutes: their state lives outside the screen (longAction.ts), and the draft listener shows the result
// even if the call's answer is lost.
import type { DraftDoc } from '@shift-grid/rules';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { useSearchParams } from 'react-router';
import { call, type Answer } from '../../api/call.ts';
import { useAction, type Action } from '../../api/useAction.ts';
import { useToast } from '../../components/useToast.ts';
import type { Item } from '../../data/useFirestore.ts';
import { useOnline } from '../../data/useOnline.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import {
  notifiedMembers,
  SCOPE_PARAM,
  screenMode,
  visibleError,
  type DraftRow,
} from './autoDraft.ts';
import { SCOPES, type Scope } from './AutoSheets.tsx';
import { clearLongError, startLong, type LongState } from './longAction.ts';
import type { AutoDraftData } from './useAutoDraft.ts';

/** The solve is limited to 30 s, but reading and writing a large period comes on top. */
const LONG_CALL_MS = 180_000;
const CLOSED = new Set(['closed', 'archived']);

type RunAnswer = Answer<{ draftId: string }, 'NOT_FOUND' | 'PERIOD_CLOSED' | 'PUBLISHING'>;
type PublishAnswer = Answer<
  { published: number; skipped: number },
  'NOT_FOUND' | 'PERIOD_CLOSED' | 'NOT_DRAFT'
>;
type EditAnswer = Answer<object, 'NOT_FOUND' | 'PERIOD_CLOSED' | 'NOT_DRAFT' | 'PUBLISHING'>;
type Published = Extract<PublishAnswer, { ok: true }>;

export type ScreenProps = {
  periodId: string;
  data: AutoDraftData;
  longKey: string;
  long: LongState;
};

/** 'discarded': the discard was answered, and its sheet stays until the draft shows it. */
type SheetName = 'publish' | 'discard' | 'discarded' | 'run' | null;

const isScope = (value: string | null): value is Scope => SCOPES.some((scope) => scope === value);

const longCall = (orgId: string) => ({ orgId, timeout: LONG_CALL_MS });

function useScope(draft: Item<DraftDoc> | null) {
  const [params] = useSearchParams();
  const [chosenScope, setScope] = useState<Scope | null>(null);
  const requested = params.get(SCOPE_PARAM);
  const scope = chosenScope ?? (isScope(requested) ? requested : (draft?.data.scope ?? 'all'));
  return { scope, setScope };
}

function useFlags({ data, long }: ScreenProps, isBusy: boolean) {
  const isOnline = useOnline();
  const mode = screenMode(long.pending, data.draft);
  const isClosed = CLOSED.has(data.period.status);
  const isWaiting = mode === 'running' || long.pending !== null;
  const canDiscard = isOnline && !isWaiting && !isBusy;
  const canAct = canDiscard && !isClosed;
  const error = visibleError(long.error, data.draft);
  return { isOnline, mode, isClosed, canAct, canDiscard, error };
}

export type Screen = ScreenProps &
  ReturnType<typeof useFlags> & {
    orgId: string;
    overview: string;
    scope: Scope;
    setScope: (scope: Scope) => void;
    sheet: SheetName;
    setSheet: Dispatch<SetStateAction<SheetName>>;
    edit: Action;
    toast: string | null;
    showToast: (text: string) => void;
  };

export function useAutoScreen(props: ScreenProps): Screen {
  const { orgId } = useOrg();
  // A removal or discard stays busy until the draft shows it.
  const edit = useAction([props.data.draft]);
  const [toast, showToast] = useToast();
  const [sheet, setSheet] = useState<SheetName>(null);
  const shown = { ...useScope(props.data.draft), ...useFlags(props, edit.isBusy) };
  const overview = `/o/${orgId}/admin/periods/${props.periodId}`;
  return { ...props, ...shown, orgId, edit, toast, showToast, sheet, setSheet, overview };
}

export const openSheet = (screen: Screen, sheet: SheetName) => (): void => {
  screen.setSheet(sheet);
};

export const run = (screen: Screen) => (): void => {
  screen.setSheet(null);
  screen.edit.clearError();
  const input = { periodId: screen.periodId, scope: screen.scope };
  startLong(
    screen.longKey,
    { kind: 'run', fromDraftId: screen.data.draft?.id ?? null },
    () => call<RunAnswer>('runAutoAssign', input, longCall(screen.orgId)),
    (answer) => ({ draftId: answer.draftId }),
  );
};

function publishedToast(answer: Published, target: DraftDoc, screen: Screen): string {
  if (screen.data.period.status === 'draft') return t('autoDraft.published.toastDraft');
  // The draft read at the click has no skips yet: the member count holds only when none came. Only
  // members with an account are notified, so no-login members are not counted.
  const withAccount = new Set(
    screen.data.members.filter((item) => item.data.uid !== null).map((item) => item.id),
  );
  const notified = notifiedMembers(target, withAccount);
  if (answer.skipped === 0 && notified > 0) {
    return t('autoDraft.published.toast', { count: notified });
  }
  return t('autoDraft.published.toastCount', { count: answer.published });
}

export const publish = (screen: Screen, target: Item<DraftDoc>) => (): void => {
  screen.setSheet(null);
  const input = { periodId: screen.periodId, draftId: target.id };
  startLong(
    screen.longKey,
    { kind: 'publish', fromDraftId: target.id, followDraftId: target.id },
    () => call<PublishAnswer>('publishAutoDraft', input, longCall(screen.orgId)),
    (answer) => {
      screen.showToast(publishedToast(answer, target.data, screen));
      return { published: { published: answer.published, skipped: answer.skipped } };
    },
  );
};

export const retry = (screen: Screen) => (): void => {
  const { error, data } = screen;
  if (error?.kind === 'publish' && data.draft) publish(screen, data.draft)();
  else run(screen)();
};

export const dismissError = (screen: Screen) => (): void => {
  clearLongError(screen.longKey);
};

export const removeRow =
  (screen: Screen, target: Item<DraftDoc>) =>
  (row: DraftRow): void => {
    const { shiftId, memberId } = row;
    const input = { periodId: screen.periodId, draftId: target.id, shiftId, memberId };
    screen.edit.run(
      () => call<EditAnswer>('removeAutoDraftAssignment', input, { orgId: screen.orgId }),
      () => {
        screen.showToast(t('autoDraft.removed'));
      },
    );
  };

export const discard = (screen: Screen, target: Item<DraftDoc>) => (): void => {
  const input = { periodId: screen.periodId, draftId: target.id };
  screen.edit.run(
    () => call<EditAnswer>('discardAutoDraft', input, { orgId: screen.orgId }),
    () => {
      screen.setSheet((open) => (open === 'discard' ? 'discarded' : open));
      screen.showToast(t('autoDraft.discarded'));
    },
  );
};

export const closeDiscard = (screen: Screen) => (): void => {
  screen.edit.clearError();
  screen.setSheet(null);
};
