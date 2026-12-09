// One subscription to the member's period for home and the board: the layout route stays
// mounted while the member moves between the two, so a tab switch reads nothing again. Without it each
// screen opened its own listeners and every switch re-read every shift of the period.
import { createContext, useContext } from 'react';
import { Outlet } from 'react-router';
import { invariant } from '@shift-grid/rules';
import { Toast } from '../components/Card.tsx';
import { useToast } from '../components/useToast.ts';
import type { Loaded } from '../data/useFirestore.ts';
import { useNow } from '../data/useNow.ts';
import { useOrg } from '../org/OrgContext.ts';
import { OrgScreen } from '../org/OrgScreen.tsx';
import { periodContext } from './NoPeriod.tsx';
import { useMemberPeriod, type MemberPeriodData } from './useMemberPeriod.ts';

const MemberPeriodContext = createContext<Loaded<MemberPeriodData | null> | null>(null);

export function MemberPeriodLayout(): React.JSX.Element {
  const loaded = useMemberPeriod(useNow());
  return (
    <MemberPeriodContext value={loaded}>
      <Outlet />
    </MemberPeriodContext>
  );
}

/** The period data of the enclosing `MemberPeriodLayout`. */
export function useSharedMemberPeriod(): Loaded<MemberPeriodData | null> {
  const loaded = useContext(MemberPeriodContext);
  invariant(loaded !== null, 'useSharedMemberPeriod needs MemberPeriodLayout above it');
  return loaded;
}

type Page = (data: MemberPeriodData, now: number) => React.JSX.Element;
type GateProps = { title: string; noPeriod: React.JSX.Element; page: Page };

/** A member screen of the period: the loading or failed screen first, `noPeriod` when there is none. */
export function MemberPeriodGate({ title, noPeriod, page }: GateProps): React.JSX.Element {
  const now = useNow();
  const loaded = useSharedMemberPeriod();
  if (loaded.status !== 'ready') return <OrgScreen title={title} status={loaded.status} />;
  return loaded.data === null ? noPeriod : page(loaded.data, now);
}

export type ShowToast = ReturnType<typeof useToast>[1];

/** A member screen's shell in the period: its title, the org and period line, and its toast. */
type MemberShell = {
  shell: { title: string; context: string; toast: React.ReactNode };
  showToast: ShowToast;
};

export function useMemberShell(title: string, data: MemberPeriodData): MemberShell {
  const { org } = useOrg();
  const [text, showToast, action] = useToast();
  const toast = text && <Toast action={action}>{text}</Toast>;
  return { shell: { title, context: periodContext(org.name, data.period.name), toast }, showToast };
}
