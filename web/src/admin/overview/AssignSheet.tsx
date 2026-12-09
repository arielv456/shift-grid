// The gap screen's assign sheet: "assign" asks once; "assign anyway" lists every rule it bends and
// takes an optional reason. The server checks again and, if a rule appeared meanwhile, the sheet
// shows it and asks again.
import type { Failure, ShiftDoc } from '@shift-grid/rules';
import { useState } from 'react';
import { call } from '../../api/call.ts';
import { errorText } from '../../api/errors.ts';
import { TextField } from '../../components/Field.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { InlineError } from '../../components/States.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { shiftLine } from '../shiftLine.ts';
import styles from './overview.module.css';
import type { AdminPeriodData } from './useAdminPeriod.ts';
import { whyText } from './whyText.ts';

type Warning = Pick<Failure, 'code' | 'ruleId' | 'params'>;
type AssignAnswer =
  | { ok: true; assignmentId: string }
  | { ok: false; code: 'NEEDS_CONFIRM'; warnings: Warning[] }
  | { ok: false; code: string };

/**
 * Which sheet is open: a plain confirm, or "assign anyway" with the rules it bends. `hasAccount` false =
 * a no-login member, who gets no notification, so the sheet and the toast must not promise one.
 */
export type Asking = {
  memberId: string;
  name: string;
  warnings: Warning[];
  isChanged: boolean;
  hasAccount: boolean;
};

const REASON_MAX = 200;

type Props = {
  data: AdminPeriodData;
  shift: Item<ShiftDoc>;
  asking: Asking;
  onClose: () => void;
  onAsked: (asking: Asking) => void;
  onDone: (asking: Asking) => void;
};

const isAnywayOf = (asking: Asking): boolean => asking.warnings.length > 0;

function assignInput({ data, shift, asking }: Props, reason: string) {
  const typed = reason.trim();
  return {
    periodId: data.periodId,
    shiftId: shift.id,
    memberId: asking.memberId,
    acceptedWarnings: asking.warnings.map(({ code, ruleId }) =>
      ruleId === undefined ? { code } : { code, ruleId },
    ),
    reason: isAnywayOf(asking) && typed !== '' ? typed : null,
  };
}

/** Done; or new rules to ask about again; or a refusal to show. */
function onAnswer(answer: AssignAnswer, props: Props, setErrorCode: (code: string) => void): void {
  const { asking } = props;
  if (answer.ok) props.onDone(asking);
  else if ('warnings' in answer)
    props.onAsked({ ...asking, warnings: answer.warnings, isChanged: true });
  else setErrorCode(answer.code);
}

function useAssign(props: Props) {
  const { orgId } = useOrg();
  const [reason, setReason] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const send = (): void => {
    setIsBusy(true);
    setErrorCode(null);
    void call<AssignAnswer>('assignShift', assignInput(props, reason), { orgId }).then((answer) => {
      setIsBusy(false);
      onAnswer(answer, props, setErrorCode);
    });
  };
  return { reason, setReason, isBusy, errorCode, send };
}

type Assign = ReturnType<typeof useAssign>;

function sheetText(asking: Asking, isDraft: boolean): string {
  const { name, hasAccount } = asking;
  if (isAnywayOf(asking) && asking.isChanged) return t('gap.anyway.changed');
  if (isAnywayOf(asking))
    return t(hasAccount ? 'gap.anyway.text' : 'gap.anyway.textNoLogin', { name });
  if (!hasAccount) return t('gap.confirm.textNoLogin', { name });
  return t(isDraft ? 'gap.confirm.textDraft' : 'gap.confirm.text');
}

function sheetOf({ data, shift, asking, onClose }: Props, assign: Assign) {
  const isAnyway = isAnywayOf(asking);
  return {
    title: t(isAnyway ? 'gap.anyway.title' : 'gap.confirm.title', { name: asking.name }),
    line: shiftLine(shift.data, data),
    text: sheetText(asking, data.period.status === 'draft'),
    // The answer leads back to the overview, which shows the assignment from its own listener.
    primary: {
      label: isAnyway ? t('gap.assignAnyway') : t('gap.assign'),
      onClick: assign.send,
      busy: assign.isBusy,
    },
    secondary: { label: t('gap.confirm.back'), onClick: onClose },
  };
}

export function AssignSheet(props: Props): React.JSX.Element {
  const assign = useAssign(props);
  return (
    <Sheet opened onClose={props.onClose} {...sheetOf(props, assign)}>
      {isAnywayOf(props.asking) && <AnywayFields {...props} assign={assign} />}
      {assign.errorCode !== null && <InlineError>{errorText(assign.errorCode)}</InlineError>}
    </Sheet>
  );
}

function AnywayFields({ data, shift, asking, assign }: Props & { assign: Assign }) {
  const { org } = useOrg();
  const about = { memberId: asking.memberId, postId: shift.data.postId };
  const why = (warning: Warning): string => whyText(warning, about, data, org.timezone);
  return (
    <>
      <ul className={styles.warnList}>
        {asking.warnings.map((warning) => (
          <li key={`${warning.code}:${warning.ruleId ?? ''}`}>{why(warning)}</li>
        ))}
      </ul>
      <ReasonField assign={assign} />
    </>
  );
}

function ReasonField({ assign }: { assign: Assign }) {
  return (
    <TextField
      label={t('gap.anyway.reason')}
      hint={t('gap.anyway.reasonHint')}
      value={assign.reason}
      maxLength={REASON_MAX}
      onChange={assign.setReason}
    />
  );
}
