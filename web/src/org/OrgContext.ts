// The org the current route is in (`/o/{orgId}/…`) and who the user is inside it.
import type { Membership, Org } from '@shift-grid/rules';
import type { User } from 'firebase/auth';
import { createContext, useContext } from 'react';
import { invariant } from '@shift-grid/rules';

export type OrgSession = {
  orgId: string;
  org: Org;
  /** The user's own membership. The role only decides what the UI offers; the server decides what is allowed. */
  membership: Membership;
  user: User;
  /** How many orgs the user is an active member of; more than one shows the org switcher. */
  orgCount: number;
  /** The orgs the user is an active member of, by ID and name (the profile's org list). */
  activeOrgs: { orgId: string; name: string }[];
};

export const OrgContext = createContext<OrgSession | null>(null);

export function useOrg(): OrgSession {
  const value = useContext(OrgContext);
  invariant(value !== null, 'useOrg is used outside an org route');
  return value;
}
