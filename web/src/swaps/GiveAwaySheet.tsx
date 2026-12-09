// M07 "give away": the member posts their shift to the open-shifts board. Until someone
// takes it (and an admin approves, when needed) it stays theirs. When giving it away would leave them
// short of a minimum, the sheet says what follows: blocked, or the take waits for an admin.
import type { ShiftDoc } from '@shift-grid/rules';
import { Sheet } from '../components/Sheet.tsx';
import type { Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { fullLine } from '../member/shiftText.ts';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';
import { ConfirmSheet, type Step } from './ConfirmSheet.tsx';
import { ProposeSwapOption } from './ProposeSwapOption.tsx';
import { giveawayVerdict, refusalText } from './swapCheck.ts';
import styles from './swaps.module.css';
import { useSwapActions, useSwapCall } from './useSwapActions.ts';

type Props = {
  item: Item<ShiftDoc>;
  data: MemberPeriodData;
  now: number;
  isOnline: boolean;
  onClose: () => void;
  onPosted: () => void;
};

export function GiveAwaySheet(props: Props): React.JSX.Element {
  const { org, membership } = useOrg();
  const verdict = giveawayVerdict(props.data, org, membership.memberId, props.item, props.now);
  const line = fullLine(props.item.data, props.data);
  if (!verdict.ok) {
    const text = refusalText(verdict, props.data, org.timezone).text;
    return <BlockedSheet {...props} line={line} text={text} code={verdict.code} />;
  }
  return <PostSheet {...props} line={line} needsAdmin={verdict.needsAdmin} />;
}

type BlockedProps = Props & { line: string; text: string; code: string };

function BlockedSheet({ item, line, text, code, onClose }: BlockedProps): React.JSX.Element {
  return (
    <Sheet
      opened
      onClose={onClose}
      title={t('swaps.giveAwayBlockedTitle')}
      line={line}
      text={text}
      secondary={{ label: t('swaps.back'), onClick: onClose }}
    >
      {/* An exchange keeps the member's count, so it stays open when a giveaway is blocked. */}
      {code === 'BELOW_MIN' && <ProposeSwapOption shiftId={item.id} />}
    </Sheet>
  );
}

type PostProps = Props & { line: string; needsAdmin: boolean };

function PostSheet(props: PostProps): React.JSX.Element {
  const step = usePosting(props);
  const { line, isOnline, onClose } = props;
  return (
    <ConfirmSheet name="giveAway" step={step} line={line} isOnline={isOnline} onClose={onClose}>
      {props.needsAdmin && <p className={styles.warnBox}>{t('swaps.giveAwayNeedsAdmin')}</p>}
    </ConfirmSheet>
  );
}

function usePosting({ item, data, onPosted }: PostProps): Step {
  const actions = useSwapActions();
  const call = useSwapCall(data);
  const run = (): void => {
    call.send(actions.post(data.periodId, item.id), onPosted);
  };
  return { isBusy: actions.busyId === item.id, error: call.error, run };
}
