// Everything the auto-assign draft screen reads, live: the period, its shifts, every
// member (a skipped place may name one who has left since), the catalogue names, the period's open drafts,
// and the draft this screen follows after it is published. Admins only: the Rules refuse drafts to members.
import {
  parseCategory,
  parseDraft,
  parseMember,
  parsePeriod,
  parsePost,
  parseShift,
  type Category,
  type DraftDoc,
  type MemberDoc,
  type Period,
  type Post,
  type ShiftDoc,
} from '@shift-grid/rules';
import { where } from 'firebase/firestore';
import {
  readyParts,
  useCollection,
  useDocument,
  type Item,
  type Loaded,
} from '../../data/useFirestore.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { currentDraft } from './autoDraft.ts';

export type AutoDraftData = {
  period: Period;
  shifts: Item<ShiftDoc>[];
  members: Item<MemberDoc>[];
  categories: Item<Category>[];
  posts: Item<Post>[];
  /** The draft shown, or null when there is none to review. */
  draft: Item<DraftDoc> | null;
};

/** At most one open draft per period, so no ordering — and so no composite index — is needed. */
const OPEN_STATUSES = ['draft', 'publishing'];

const OPEN = [where('status', 'in', OPEN_STATUSES)];

function useDraftParts(orgPath: string, base: string) {
  return {
    period: useDocument(base, parsePeriod),
    shifts: useCollection(`${base}/shifts`, parseShift),
    members: useCollection(`${orgPath}/members`, parseMember),
    categories: useCollection(`${orgPath}/categories`, parseCategory),
    posts: useCollection(`${orgPath}/posts`, parsePost),
    open: useCollection(`${base}/drafts`, parseDraft, OPEN, 'open'),
  };
}

/** The followed draft only adds a published result; while it loads, the open drafts are enough. */
function useFollowed(base: string, draftId: string | null): Item<DraftDoc> | null {
  const followed = useDocument(draftId === null ? null : `${base}/drafts/${draftId}`, parseDraft);
  return draftId !== null && followed.status === 'ready' && followed.data !== null
    ? { id: draftId, data: followed.data }
    : null;
}

/** `data` is null when the period does not exist. */
export function useAutoDraft(
  periodId: string,
  followedDraftId: string | null,
): Loaded<AutoDraftData | null> {
  const { orgId } = useOrg();
  const base = `orgs/${orgId}/periods/${periodId}`;
  const ready = readyParts(useDraftParts(`orgs/${orgId}`, base));
  const followed = useFollowed(base, followedDraftId);
  if (ready === 'error' || ready === 'loading') return { status: ready };
  const { period, open, ...rest } = ready;
  if (period === null) return { status: 'ready', data: null };
  return { status: 'ready', data: { ...rest, period, draft: currentDraft(open, followed) } };
}
