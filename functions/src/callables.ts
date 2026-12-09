// Every callable of the app, by its exported name. `index.ts` turns each into a deployed function, and the
// isolation tests walk this same table with every kind of caller — so a callable that is not
// listed here cannot be deployed, and one that is listed cannot escape the tests.
import { discardAutoDraft, removeAutoDraftAssignment } from './auto/edit.ts';
import { savePreference } from './auto/preferences.ts';
import { publishAutoDraft } from './auto/publish.ts';
import { runAutoAssign } from './auto/run.ts';
import { createCalendarLink } from './calendar/link.ts';
import { connectOrgMail, disconnectOrgMail } from './email/connect.ts';
import { saveHoliday } from './holidays/save-holiday.ts';
import { createOrgInvite, revokeInvite } from './invites/manage.ts';
import { previewInvite } from './invites/preview.ts';
import { redeemInvite } from './invites/redeem.ts';
import type { Callable } from './lib/callable.ts';
import { decideJoinRequest } from './members/join-requests.ts';
import { addMember, removeMember, updateMember } from './members/manage.ts';
import { leaveOrg, updateMyProfile } from './members/self.ts';
import { resolveViolations, updatePeriod } from './periods/edit.ts';
import { createPeriod, deletePeriod, publishPeriod } from './periods/manage.ts';
import { setOverride } from './periods/overrides.ts';
import { sendReminder } from './periods/remind.ts';
import { saveShift } from './periods/save-shift.ts';
import { deleteShift, regenerateShifts } from './periods/shifts.ts';
import { createOrg, inviteFirstAdmin, listOrgs, setOrgStatus } from './orgs/platform.ts';
import { assignShift } from './picking/assign.ts';
import { cancelMyShift } from './picking/cancel.ts';
import { giveUpTurn } from './rounds/give-up.ts';
import { pickShift } from './picking/pick.ts';
import { archiveCatalogueItem, saveCatalogueItem } from './settings/catalogue.ts';
import { answerExchange } from './swaps/answer.ts';
import { decideSwap } from './swaps/decide.ts';
import { proposeExchange } from './swaps/exchange.ts';
import { postGiveaway, takeGiveaway } from './swaps/giveaway.ts';
import { cancelSwap } from './swaps/manage.ts';
import { updateOrg } from './settings/org-settings.ts';
import { registerDevice, unregisterDevice } from './users/devices.ts';
import { deleteMyAccount } from './users/delete-account.ts';
import { syncProfile } from './users/profile.ts';
import { sendTestPush } from './users/test-push.ts';

export const CALLABLES = {
  // Super-admin
  createOrg,
  inviteFirstAdmin,
  setOrgStatus,
  listOrgs,
  // Any signed-in user
  syncProfile,
  registerDevice,
  unregisterDevice,
  sendTestPush,
  createCalendarLink,
  previewInvite,
  redeemInvite,
  deleteMyAccount,
  // A member's own page
  updateMyProfile,
  leaveOrg,
  // Admins of an org
  decideJoinRequest,
  addMember,
  updateMember,
  removeMember,
  createOrgInvite,
  revokeInvite,
  updateOrg,
  connectOrgMail,
  disconnectOrgMail,
  saveCatalogueItem,
  archiveCatalogueItem,
  saveHoliday,
  // Periods and shifts
  createPeriod,
  updatePeriod,
  publishPeriod,
  deletePeriod,
  saveShift,
  deleteShift,
  regenerateShifts,
  setOverride,
  resolveViolations,
  // Picking
  pickShift,
  cancelMyShift,
  // Turns
  giveUpTurn,
  // The admin's overview and gap filling
  assignShift,
  sendReminder,
  // Swaps and giveaways
  proposeExchange,
  answerExchange,
  postGiveaway,
  takeGiveaway,
  cancelSwap,
  decideSwap,
  // Preferences and auto-assign
  savePreference,
  runAutoAssign,
  publishAutoDraft,
  removeAutoDraftAssignment,
  discardAutoDraft,
} as const;

export type CallableName = keyof typeof CALLABLES;

/** The table as a list, for code that walks it without caring about each answer type. */
export const CALLABLE_LIST = Object.entries(CALLABLES) as [CallableName, Callable][];
