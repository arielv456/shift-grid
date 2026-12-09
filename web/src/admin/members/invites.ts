// Making a join link: the org's link and a member's personal invite share the callable and the
// address. The token is never stored, so the address is whole only in the answer.
import { call, type Answer } from '../../api/call.ts';
import { SITE_ORIGIN } from '../../config.ts';

type CreateInviteAnswer = Answer<
  { inviteId: string; token: string },
  'NOT_FOUND' | 'ALREADY_LINKED'
>;

export const joinUrl = (token: string): string => `${SITE_ORIGIN}/join/${token}`;

export const createInvite = (input: object, orgId: string): Promise<CreateInviteAnswer> =>
  call<CreateInviteAnswer>('createOrgInvite', input, { orgId });
