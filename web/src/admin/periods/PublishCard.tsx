// Step 4 of the period editor: "publish", under the check that decides it. Closed while the
// check has an error, which the check lists above with a link to each fix. The button stays busy
// until the period shows it is published.
import type { Period } from '@shift-grid/rules';
import { call, type Answer } from '../../api/call.ts';
import { useAction } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';

type Props = { periodId: string; period: Period; onPublished: () => void };

function usePublish({ periodId, period, onPublished }: Props) {
  const { orgId } = useOrg();
  const action = useAction([period]);
  const publish = (): void => {
    action.run(
      () => call<Answer<object, string>>('publishPeriod', { periodId }, { orgId }),
      onPublished,
    );
  };
  return {
    action,
    button: { disabled: !period.feasibilityOk, busy: action.isBusy, onClick: publish },
  };
}

export function PublishCard(props: Props): React.JSX.Element {
  const { action, button } = usePublish(props);
  return (
    <Card gap={12}>
      <Button fullWidth {...button}>
        {action.isBusy ? t('state.saving') : t('periods.header.publish')}
      </Button>
      <ErrorLine code={action.errorCode} />
    </Card>
  );
}
