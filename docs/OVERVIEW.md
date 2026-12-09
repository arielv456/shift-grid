# How shift-grid works

A short description of the app as it is. The code is the full reference; this page is the map.

## Principles
When two goals clash, the earlier one wins:
1. **The rotation never fails silently.** An empty shift, a cancellation or a change reaches the admins, and the member it affects, while there is still time to act.
2. **Fairness you can see.** The same rules apply to everyone; exceptions come only from an exemption or a qualification the admin recorded. A blocked action always shows the rule and what to do instead.
3. **The most frequent action is the closest.** Opening the app shows "my shifts and what I still need"; picking a shift takes at most two taps.
4. **Phone and older users first.** It works on a 360px screen, with body text ≥ 16px, touch targets ≥ 44px, no jargon, and never colour alone.
5. **The system suggests, the admin decides.** Auto-assign produces a draft; nothing takes effect until an admin publishes it.
6. **Generic.** Categories, posts, hours, period length and allocation method are all organization settings. Nothing assumes guard duty.
7. **Cheap to run.** Everything fits Firebase's free quotas for a small organization.

The app must never:
- show one organization's data to a user of another;
- put more people on a shift than it has places, or one person on two overlapping shifts, however many requests arrive at once;
- change a member's shift without telling them and recording it in the audit log;
- let a shift start under-staffed without warning the admins in advance;
- show a regular member who hasn't completed their quota, or another member's exemption;
- show a member's phone number outside a swap between the two people involved;
- show a wrong time for a shift that crosses midnight or a daylight-saving change;
- block an action without saying which rule blocked it.

## Concepts
- **Platform admin:** creates organizations and invites each one's first admin. Sees usage numbers but no organization content.
- **Organization:** the isolation unit. It has a name, a time zone (default `Asia/Jerusalem`) and settings. One Google account can belong to several organizations.
- **Member:** a person in an organization, with the role `admin` or `member` and the status `pending` → `active` → `left`. A member can also be "no-login": a record the admin manages and assigns.
- **Category:** a label rules act on. Each shift has one *time* category (suggested: day, evening, night) and may get *calendar* categories by date (suggested: Shabbat/holiday, from an admin-set window and the Israeli holiday calendar).
- **Post:** a place or role, such as a gate. A post may require qualifications.
- **Qualification and restriction:** a qualification is something a member has, such as a driving licence. A restriction is a category a member can't work, such as nights. Only admins and the member see restrictions.
- **Recurring shift:** a template with a post, local start and end times, days of the week and a headcount. A shift can also be created for a single date.
- **Period:** a date range (up to 92 days) with its own rules and allocation stages. Status runs `draft` → `scheduled` → `active` → `closed` → `archived`; a scheduled dispatcher moves it along. Periods of one organization never overlap. A period can recur, so the next one is created (and optionally published) automatically.
- **Shift and assignment:** a shift is one dated instance with UTC start and end times. Its date is the local date it starts. An assignment records who works it and how they got it: `pick`, `admin`, `auto` or `swap`.

## Rules
Each period has a rule set:
- the total shifts per member, as a minimum and a maximum;
- quotas per category selector, for example "at most one day shift" or "at least one evening or night shift";
- minimum rest hours between two shifts of the same member;
- "no two in a row" for a selector, for example nights.

The admin can override the limits for one member in one period; `{0, 0}` exempts them.

`checkAssignment` in `packages/rules` runs the checks in a fixed order and stops at the first one that fails. The failure comes back as a code with numeric parameters (`FULL`, `REST`, `NOT_QUALIFIED`, `QUOTA_MAX`, …), which the UI turns into Hebrew. The same engine also:
- shows a member what they still need;
- checks before publishing that the period can be filled at all;
- keeps room for members who still need a category, so others can't use it up first;
- supplies the solver's constraints.

## Allocation stages
A period runs one or more stages in order. Nobody can pick between stages.

| Method | What happens |
|---|---|
| `open` | First come, first served, within the rules and an optional cap per member. |
| `rounds` | Rounds with a cap that grows each round, either all at once or as timed turns. The turn order is a reproducible seeded lottery, or the previous period's order reversed. |
| `preferences` | Members mark shifts as prefer, can or cannot. Nobody is assigned. |
| `auto` | The admin runs auto-assign (a MILP solved by HiGHS in a Cloud Function), reviews the draft, edits it and publishes it. |
| `manual` | The admin assigns; members only watch. |

A typical chain is `preferences → auto → open → manual`. Members can cancel their own picks only in `open` and `rounds` stages, and only as the organization's settings allow.

**Swaps:**
- **Exchange:** two members swap shifts. The rules are checked again for both of them, as things would stand after the swap.
- **Giveaway:** a member posts a shift for anyone to take. The member stays responsible until someone takes it.

The organization can require an admin's approval for swaps. Both kinds close a set number of hours before the shift starts.

## Architecture
- **Writes:** the client never writes to Firestore. Every change is a callable Cloud Function wrapped in `withMember(role)`, `withUser()` or `withPlatformAdmin()`. The wrapper checks:
  - App Check;
  - the client build;
  - a per-user rate limit;
  - zod validation of the input.

  Actions are idempotent through a client request ID. A pick runs in a transaction that locks the shift and the member's state, never the period document.
- **Reads:** the client reads directly from Firestore with listeners, under Security Rules. Everything lives under `orgs/{orgId}/…`. A field with a narrower audience than its document lives in a document of its own. The table of who may read which path is executable: `functions/test/isolation/matrix.ts` drives a test of every path for every kind of user, and a test of every callable for every caller it must refuse.
- **Time:** times are stored as UTC instants plus the organization's time zone and the local times. All date math goes through `packages/rules/src/time/` and never uses the device's time zone. Midnight-crossing and daylight-saving cases are tested.
- **Dispatcher:** a scheduled function runs every 5 minutes. It handles:
  - stage and period transitions and turns;
  - reminders and under-staffing alerts;
  - recurring periods;
  - the holiday calendar;
  - the outbox;
  - a nightly integrity check.
- **Notifications:** they go out through an outbox, by Web Push (FCM) and email (Gmail SMTP, from the system account or the organization's own). Non-urgent messages wait out quiet hours.
- **Calendar:** each member has a personal ICS feed behind a secret link, and every shift has "add to calendar".
- **Sharing and reports:** admins can share a period as text, print the board and export reports as CSV. An audit log records every change to an assignment.
- **Leaving and deletion:** when a member leaves, their contact details, open swaps and future assignments are removed (the admins are alerted to the new gaps), and their name stays on past shifts. A full deletion replaces the name with "former member". Deleting an account does this in every organization and removes the user's own records. The audit log stores IDs, never names or contact details.

## Design
- **Language:** Hebrew and right to left, using logical CSS properties only. All copy is in `web/src/i18n/he.json`. Copy is gender-neutral (plural imperative or verbal noun), and `check:copy` enforces it.
- **Look:** a "roster sheet" style, with a warm paper palette, deep green, Rubik for the text and figures, and a highlighter mark on your own shift. The board is a table of days by time categories. Values come only from `web/src/theme/tokens.ts`. Light and dark themes are supported.
- **Screen codes** name the screens in tests and screenshots:
  - member screens: M01 sign-in, M02 home, M03 board, M04 preferences, M05 swaps, M06 profile, M07 my shift;
  - admin screens: A01 overview, A02 auto-assign, A03 period, A04 members, A05 settings, A06 approvals, A07 reports, A08 periods;
  - platform: P01 organizations;
  - S01 is for shared states.

## Permanent choices
These are expensive or impossible to change once data exists:
- the Firestore and Functions region (`me-west1` in config);
- the site origin;
- the database ID;
- the `orgs/{orgId}/…` data layout;
- the public URL paths, invite token format and ICS UIDs;
- the PWA manifest's `id` and scope;
- the Web Push (VAPID) keys.

## Not built
- **Left out on purpose:**
  - native apps;
  - self-service sign-up for organizations;
  - payments;
  - WhatsApp messages;
  - attendance check-in;
  - sign-in other than Google;
  - a custom domain.
- **Could come later:**
  - a balance carried between periods;
  - a shared quota for a household;
  - no-show tracking;
  - more languages.

  The data model already leaves room for each of these.
