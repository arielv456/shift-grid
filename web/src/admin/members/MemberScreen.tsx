// One member, for admins (design: A04-Members, states "edit member" and "remove member"): name,
// phone, role, qualifications and restrictions; a personal invite for a member with no login; removal.
// The phone, qualifications and restrictions live in `memberPrivate`, readable by admins and the member only.
import {
  parseCategory,
  parseMember,
  parseMemberPrivate,
  parseQualification,
} from '@shift-grid/rules';
import { Navigate, useParams } from 'react-router';
import { readyParts, useCollection, useDocument, type Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { StatusScreen } from '../../org/OrgScreen.tsx';
import { MemberForm, type FormProps } from './MemberForm.tsx';

function useMemberData(memberId: string) {
  const { orgId } = useOrg();
  return readyParts({
    member: useDocument(`orgs/${orgId}/members/${memberId}`, parseMember),
    secret: useDocument(`orgs/${orgId}/memberPrivate/${memberId}`, parseMemberPrivate),
    qualifications: useCollection(`orgs/${orgId}/qualifications`, parseQualification),
    categories: useCollection(`orgs/${orgId}/categories`, parseCategory),
  });
}

type MemberData = Exclude<ReturnType<typeof useMemberData>, 'loading' | 'error'>;

const live = <T extends { archivedAt: number | null }>(items: Item<T>[]): Item<T>[] =>
  items.filter((item) => item.data.archivedAt === null);

/** Removed, declined or never there: nothing to edit. */
function formOf(memberId: string, data: MemberData): FormProps | null {
  const { member, secret } = data;
  if (!member || !secret || member.status !== 'active') return null;
  const qualifications = live(data.qualifications);
  return { memberId, member, secret, qualifications, categories: live(data.categories) };
}

export function MemberScreen(): React.JSX.Element {
  const { orgId } = useOrg();
  const { memberId = '' } = useParams();
  const data = useMemberData(memberId);
  if (typeof data === 'string') {
    return <StatusScreen title={t('members.edit.title')} status={data} />;
  }
  const form = formOf(memberId, data);
  if (form === null) return <Navigate to={`/o/${orgId}/admin/members`} replace />;
  return <MemberForm key={memberId} {...form} />;
}
