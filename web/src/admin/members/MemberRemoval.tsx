// Removing a member (design: A04-Members, "remove member"): a removal or a full deletion, each
// confirmed here; either way the screen goes back to the list.
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction, type Action } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import type { Opening } from '../../components/useOpen.ts';
import { useSheetNavigate } from '../../components/useSheetNavigate.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';

type RemoveAnswer = Answer<object, 'NOT_FOUND' | 'LAST_ADMIN'>;
type RemoveMode = 'remove' | 'fullDeletion';

function useLeave(): () => void {
  const { orgId } = useOrg();
  const navigate = useSheetNavigate();
  return () => {
    navigate(`/o/${orgId}/admin/members`, { replace: true });
  };
}

function useRemoval(memberId: string, removing: Opening) {
  const { orgId } = useOrg();
  const leave = useLeave();
  const removal = useAction();
  const remove = (mode: RemoveMode) => (): void => {
    removal.run(() => call<RemoveAnswer>('removeMember', { memberId, mode }, { orgId }), leave);
  };
  const close = (): void => {
    removing.close();
    removal.clearError();
  };
  return { removal, remove, close };
}

const removeButtons = (removal: Action, remove: (mode: RemoveMode) => () => void) => ({
  primary: {
    label: t('members.remove.remove'),
    danger: true,
    busy: removal.isBusy,
    onClick: remove('remove'),
  },
  secondary: {
    label: t('members.remove.fullDeletion'),
    danger: true,
    disabled: removal.isBusy,
    onClick: remove('fullDeletion'),
  },
});

function QuietBack({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="quiet" fullWidth onClick={onClick}>
      {t('action.back')}
    </Button>
  );
}

type RemovalProps = { memberId: string; name: string; removing: Opening };

export function MemberRemoval({ memberId, name, removing }: RemovalProps): React.JSX.Element {
  const { removal, remove, close } = useRemoval(memberId, removing);
  return (
    <Sheet
      opened={removing.isOpen}
      onClose={close}
      title={t('members.remove.title', { name })}
      text={t('members.remove.text')}
      {...removeButtons(removal, remove)}
      footer={<QuietBack onClick={close} />}
    >
      <ErrorLine code={removal.errorCode} />
    </Sheet>
  );
}
