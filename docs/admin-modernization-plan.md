# Admin Modernization Plan

Status: Agreed direction. The finance track, results examples, and the Golf Genius API docs will refine details within slices.

Sources: [Administrative Inventory](admin-inventory.md), [glossary](../CONTEXT.md), [ADR 0001](adr/0001-django-retains-schema-and-auth.md), [ADR 0002](adr/0002-admin-ui-matches-public-site.md), [ADR 0003](adr/0003-admin-roles.md), [ADR 0005](adr/0005-admin-server-components-and-actions.md), [ADR 0006](adr/0006-api-oauth-for-agents.md).

## Direction

- **Replace Django admin; don't retire Django yet.** This plan delivers administration that never requires Django admin. Retiring Django is a separate follow-on project (see [Follow-on](#follow-on-django-retirement)). Until then Django owns the schema and auth, so new tables arrive through Django migrations ([ADR 0001](adr/0001-django-retains-schema-and-auth.md)).
- **Rebuild `apps/admin` in place, slice by slice.** Each slice replaces its old screens when it ships. Areas that already work (membership, club documents, photos, announcements, club player management) are re-skinned, not rewritten. New and touched screens use shadcn/Tailwind, matching the public site with a jade primary ([ADR 0002](adr/0002-admin-ui-matches-public-site.md)).
- **API first.** Business rules, permissions, validation, transactions, and audit history live in the NestJS API. The UI, the CLI, and the MCP server are clients of it.
- **The CLI is for agents acting on the operator's behalf.** It authenticates with the operator's own token. Commands that change data default to a dry-run preview and require `--apply`. The audit record notes when an action came from the CLI. CLI commands ship with each slice; nothing requires the CLI to operate the club.
- **The MCP server is the main agent channel.** `POST /mcp` on the API offers the CLI's operations to claude.ai (including the mobile apps) and Claude Code. Operators connect through the API's own OAuth server with their club password, without Django ([ADR 0006](adr/0006-api-oauth-for-agents.md)). Each user sees only the tools their roles allow, writes are dry runs unless `apply` is set, and changes are audited as `mcp`. New agent operations ship as an MCP tool and, where useful, a CLI command (conventions in `apps/api/src/mcp/README.md`).
- **Someone else can take over.** A capable club leader who is not the current admin, and not a developer, must be able to run a season. Manual steps are written into the workflows, rules about which steps apply to which event are encoded rather than remembered, and settings are editable in the admin.
- **Lock down as you go.** When a slice ships, the models it covers become read-only in Django admin.
- **Don't rebuild for parity.** Improve the workflows that cause friction; drop obsolete screens.

## Shared foundations (Release 1)

- **Roles:** **Event Admin** and **Club Admin**, stored as Django auth groups and enforced on every API endpoint. This replaces today's browser-only superuser check. Group membership is managed in club player management. One person may hold both roles. Superusers pass every role check. Both groups start empty ([ADR 0003](adr/0003-admin-roles.md)).
- **Audit record:** a single admin audit table (who, when, operation, event, client UI, CLI, or MCP, JSON diff), written in the same transaction as the change. It is not fire-and-forget. The diff holds before and after values of the changed fields only, and is kept indefinitely. Only new and touched write endpoints are audited; existing endpoints are not retrofitted. Entries (`core.AdminAuditEntry`) also name the changed entity (`entity_type`, `entity_id`), since many changes are not tied to an event. The CLI sends `X-Admin-Client: cli`; MCP tools record `mcp`; everything else is recorded as the UI. A request that changes nothing writes no entry.
- **Settings:** a database-backed Settings page for operational values: alert lead times, stale-state thresholds, and alert recipients. Stored as key/value rows (JSON value, updated by, updated at). Each key's type and default are defined in API code, so adding a setting needs no migration. Recipients are plain email addresses. Club Admin edits Settings.
- **Alerts:** a daily scheduled email job at 7am Central. It sends one digest per recipient covering all their findings, and sends nothing on days with no findings. Each alert is an `AlertSource` (`apps/api/src/alerts`) producing findings addressed to a role or an email address. Role alerts go to active members of that Django group only; superusers are not added automatically. `GET /alerts/preview` shows what the next run would send. There is no duplicate-send protection: a restart at 7am or a second API instance could send a digest twice.
- **CLI shell:** `apps/cli` signs in through Django's login endpoint, stores the operator's token locally, prints structured JSON, and follows the dry-run/`--apply` convention. It starts with `login`, `logout`, and `whoami` (backed by `GET /me`); each slice adds its own commands. Conventions are in `apps/cli/README.md`.
- New tables (audit, settings) are added through Django migrations in the `core` app.

## Step 0 — Finance Track (parallel, starting now)

The treasurer doubts the accuracy of the finance report.

- Collect two or three events with concrete discrepancies, and the treasurer's expected numbers for each.
- Deliverable: a written comparison of expected and actual numbers for each event, concluding whether the cause is a calculation bug or a presentation problem.
- If it is a bug, fix it ahead of slice 6. The full finance workspace waits for slice 6.
- **Backlog (after slice 7):** a Ready to Open Registration finding when an event's skins fee differs from the usual one for its kind of event. In 2026 every weeknight charged $10 except one shamble (event 682), set to $5 by mistake and paid out as if it were $10. The closeout skins check catches this only after play.
- **Backlog:** the registration review page shows a total 2–3¢ more than the amount then charged. Found locally on 2026-12-03 with the Stripe sandbox:
  - Review $26.06 vs charged $26.03 for $25.00 of fees.
  - $15.76 vs $15.74 for $15.00.
  - $10.61 vs $10.59 for $10.00.
  - The stored `transaction_fee` matches the charge, so the review page appears to compute the fee differently from the payment step.

## Release 1 — Season Setup and Registration Diagnostics (by mid-January)

Returning-member season registration opens in mid-January, so the Season Registration event must be rolled forward first.

### 1. Event Workspace

- Edit every event setting, the event's courses, its event fees, and its sessions in one workspace backed by NestJS. Event setup no longer calls Django.
- The workspace is tabbed: Event, Registration, Dates, Links, and Notes share one settings form; Courses and Slots appear when players choose a slot, Fees when the event has registration, and Sessions when players register for a session instead.
- **New event, copy from event (pull):** a new event starts blank, or "Copy from event" fills the new event form from an existing event chosen in a modal (defaulting to the current season). Its settings come over as they are, except the Golf Genius ID, portal and external URLs, and status (Scheduled); the season stays the one chosen on the events list. If an event date was entered first, the signup, priority, and payments-end dates move with it at the same club time; otherwise they start blank. Creating the event copies the source's courses, event fees, sessions, and session fees in the same transaction. This replaces Django's push-model Copy Event.
- Registration slots are explicit operations, never delete-and-recreate: create (only for an event with none), append a tee time, delete an empty group, and disable or re-enable a group. Create and delete are refused once registration opens (priority signup start, or signup start); append and disable are allowed during registration. Generated slots are all Available: the starter gap comes from the tee time calculator, not unavailable slots. The Slots tab shows a read-only tee sheet per course.
- **Locked down in Django:** the Event and Event Session admin screens (with their fees, courses, sessions, and fee overrides) are read-only, and the Django event API is read-only for create, update, and delete; its slot creation, tee-time append, and copy actions are removed. The photo tag (`default_tag`) moved to the workspace's Links tab. Fee types stay editable in Django until slice 9. Registration slots are read-only in Django since the Registration Inspector (slice 4).
- **Changes after registration opens** (priority signup start, else signup start) need an override: the API refuses them with a 409 listing what changed, and the admin offers "Save anyway". Overridden writes are audited as `<operation>.override`. Locked: how registration works (event type, season, registration type, whether players choose, start type, group and team sizes, signup group sizes, GHIN and age rules), the signup start and priority signup start, players' start times (event date, start time, tee time splits, starter gap), signup end or payments end moved into the past or removed, and every fee add, edit, or delete. Name, notes, links, status, photo tag, and a signup end or payments end that stays in the future are free. Slot rules are unchanged. Locking everything after an event is closed was deferred in slice 6.
- **Public site cache:** after any successful write to an event, its sessions, or its slots, the API clears the public site's cached events (tag `events`) and the event's open spots (`event-slots-<id>`) through the public site's `/api/revalidate`, using `PUBLIC_NEXT_URL`. It is best effort: a failure is logged, and the public cache still expires on its own within 5 minutes.
- Every write is transactional and audited. This fixes the defects in the Django code it replaces:
  - slot recreation deletes before it creates, outside a transaction
  - clone runs outside a transaction
  - slots are created with status `"A "` (trailing space)

### 2. Readiness: Ready to Open Registration

Readiness is a shared diagnostic. It produces **findings**, each stating what is wrong, why it matters, and how to fix it. It is exposed through the API, the UI, the CLI, and alerts. Checks come from mistakes that have actually happened:

| Check                                                                                         | Severity |
| --------------------------------------------------------------------------------------------- | -------- |
| Dates out of order (priority signup ≤ signup start < signup end ≤ payments end ≤ event start) | Blocking |
| Players choose tee times but the start time is not a time like "2:00 PM"                      | Blocking |
| Event status is Canceled                                                                      | Blocking |
| Players choose slots but no slots exist                                                       | Blocking |
| Event had sessions in the previous season but has none now, or session fees are missing       | Warning  |
| Fees required but none configured; courses missing for tee-time or shotgun events             | Blocking |
| Start time, weekday, or signup offsets differ from most events of the same type this season   | Warning  |
| An event fee differs from other events of the same type using the same fee type this season   | Warning  |

- **Date order is also event validity.** The workspace refuses to save an event whose dates are out of order (one shared rule, `dateOrderIssues` in `packages/domain`). Deadlines are compared with the event by club-local calendar date, because the start time is free text. Season Registration is exempt from the comparison with its event date, which is the day its registration opens. The same goes for the start time when players choose tee times: it is the tee sheet's first tee time, so it must read like "2:00 PM" (`startTimeIssue`); otherwise it stays free text such as "Morning Swing". The other blocking checks depend on fees, courses, slots, and sessions added after the event is created, so they are findings, not save errors.
- Session findings: a warning when the same event last season (same name, or the name with the year moved back) had sessions and this one has none, or when a session that had fee overrides last season has none now. A session with no overrides is otherwise normal. They are warnings, not blocking, because dropping sessions or overrides can be deliberate.
- Peer comparisons (start time, weekday, signup offsets, fees) need at least three other non-canceled events of the same type in the season, and a value more than half of them share.
- Warnings can be dismissed per event, for example a deliberate early start for the season opener. A dismissal names the check and its subject (for example the fee type), so dismissing one fee's warning does not hide another's. Dismissals (`core.ReadinessDismissal`) and restores are audited.
- **Readiness indicator:** the event header (every event page) and the events list show a dot computed from the findings, never stored: red for any blocking finding, yellow for warnings not dismissed, green for neither. It links to the findings page, where each finding links to the workspace tab that fixes it. It shows only while Ready to Open Registration applies: for events with registration, until registration opens (priority signup start, else signup start). It is Event Admin only; other admins see the pages without it.
- Daily alert: email Event Admins when an event's signup opens within the configured lead time (default 7 days) and the event has findings that are not dismissed. Alert findings name the event; they carry no link because the API has no admin URL setting.
- Golf Genius and document checks belong to **Ready to Play** (slice 5).
- Format errors in free-text notes are out of scope.

### 3. Season Roll-forward

Roll-forward replaces event cloning in Django for a whole season at once. Copying a single event is "Copy from event" on the new event form (slice 1).

- Choose a source season ("Roll forward" on the events list); the target is the next season. Each source event gets a proposed date 364 days later (same weekday), and its name with the source year moved to the target year ("2026 Season Registration" → "2027 Season Registration"). Signup, priority, and payments-end dates keep their offsets from the event date, at the same club time.
- Review in a preview grid: uncheck events to drop them, and edit names and dates. New events are added afterwards with New event, which can copy from any event.
- **Copied:** format and registration settings, courses, event fees, sessions, and session fees.
- **Reset:** status → Scheduled (canceled source events are included and selected by default, since they were usually rained out); Golf Genius ID, portal URL, and external URL cleared; season set to the target year.
- **Never copied:** registrations, results, documents, photos.
- **Created:** registration slots, for events where players choose slots.
- **Refused:** an event whose name already exists on its date (the same rule as New event; names repeat within a season, such as "Individual LG/LN"), two events in the roll-forward with the same name and date, settings that are not a valid event, and an event where players choose slots but there are no courses. The preview lists each event's issues (`POST /seasons/roll-forward/preview`).
- Everything is created in one transaction (`POST /seasons/roll-forward`): if any event is refused, nothing is created. Each new event is audited as `event.rollforward`, naming its source event.
- **Season Fee Change:** change one fee type from an old amount to a new amount across a season (for example weeknight cart $14 → $15), optionally limited to one event type. Every amount of that fee type equal to the old amount changes: event fee amounts, override amounts, and session fees (a $17 senior override changes only in its own $17 → $18 change). It is previewed before it applies (`POST /seasons/fee-change/preview`), and the admin applies only the change it previewed. Events with registrations, or whose registration has opened, are listed and left unchanged (their fees can still be changed in the workspace's Fees tab with "Save anyway"); the rest change in one transaction (`POST /seasons/fee-change`), audited per event fee as `event.fee.season-change`. It is its own page ("Change a fee" on the events list); after a roll-forward, run it on the new season, whose events have no registrations yet.

### 4. Registration Inspector

Diagnostics come first. Most real registration problems have so far meant working in the database directly.

- Look up a **player** (name, GHIN, or email) or an **event + group**.
- One view shows:
  - the registration and its group
  - slots and slot status, including when a pending hold expires
  - event fees charged
  - payments and refunds with their Stripe IDs
  - a **live Stripe status check** that flags any mismatch with the database
  - the registration change log
- Simplest repair: set a slot's status to Reserved, Available, or Unavailable, recorded in the audit history.
- More complex: add/remove fees from a player's registration.
- **Always for one event** ("Registration Inspector" on the event page). **Lookup** (`GET /registration-inspector/events/:eventId/registrations`, paged per [ADR 0008](adr/0008-admin-lists-paged-records-addressable.md)): the event's registrations, newest first, narrowed by `q` to the players matching a name, GHIN, or email (a player on a slot, or the user who registered).
- **The view** (`GET /registration-inspector/events/:eventId/registrations/:id`) lists the registration's payments and any other payment by the registering user for the event, so fees detached by a drop still show. The Stripe check compares each PaymentIntent's status and amount (payment plus transaction fee) and its refunded total with the database, and each refund's status and amount; a refund whose code is not a Stripe refund ID is flagged as never sent. Payments recorded outside Stripe are marked "Not Stripe". A pending hold that has expired while a slot is still Pending or Awaiting payment is flagged.
- **Slot status:** Reserved needs a player on the slot. Available and Unavailable free the slot (player, registration, and unpaid fees detached) and are refused for a slot with paid fees, and for events where players don't choose slots; drop the player in player management instead. They are also refused while a payment for the slot could still be collected, since confirming it would mark the detached fees paid with no slot for the player: a Stripe payment is accepted only once Stripe reports its PaymentIntent canceled (cancel it in the Stripe dashboard, or let it confirm), and a payment without a PaymentIntent only after the registration's hold expires. Audited as `registration.slot.status`.
- **Add a fee:** recorded as paid outside Stripe: a confirmed payment whose code says how it was paid (Cash, Check, Venmo, ...), at the player's amount for the fee (the session's fee, else the override when it applies). A waived fee is recorded at $0 with the code "Waived", so it adds nothing to the money collected. No charge, no email. Only for a Reserved slot of a registration with no Pending or Awaiting payment slots, since expiry cleanup deletes every payment of such a registration. Audited as `registration.fee.add`.
- **Remove a fee:** the fee is detached from its slot and stays on its payment, as a drop leaves it. A paid Stripe fee can be refunded through Stripe first (the admin chooses); fees paid outside Stripe are removed without a refund and settled directly. Audited as `registration.fee.remove`; a refund is also written to the registration change log.
- **Locked down in Django:** registration slots and their fees are read-only in Django admin.

### Release 1 CLI

`readiness`, `inspect registration`, `season roll-forward`, `fees change` — all with structured JSON output.

Completion: next season can be created, configured, given slots, and confirmed Ready to Open Registration without Django admin, and registration problems can be diagnosed without querying the database.

## Before the Season Starts (April)

### 5. Pre-event Preparation (done)

The official Golf Genius v2 API reference (`docs/Golf Genius API v2.json`) was checked against the club's real events and a test event cloned from the weeknight template. It can create events, rounds, divisions, and pairing groups, and remove roster members. Most of that doesn't fit how the club works:

- **Creating events:** the club clones events from Golf Genius templates, and the API can't clone. Cloning stays manual.
- **Tournaments, flights, courses, and tees:** there is no API for them. Setup in Golf Genius stays manual.
- **Pairing groups:** pushing groups from our slots lands players with no course or tee (the 27 holes need a rotation for each group and a tee for each player). They also don't appear until assigned a playing division, and they aren't sorted by course. That's more work than pairing in Golf Genius, so pairing stays there.
- **Divisions:** sending a player's course as a division is ignored for template divisions.
- **Flights** can't be read before play: flighted results are empty until scores exist. The flights reports stay downloads from Golf Genius.
- **Used:** removing roster members, round and tournament reads, and the tee sheet read.

**The operator's workflow.**

- The evening registration closes: Sync Roster, finish setup in Golf Genius, Import Tee Sheet, then post Golf Genius's tee sheet and flights PDFs.
- Late drops and skins sign-ups keep happening at bhmc.org.
- Shortly before play: Sync Roster again, then create skins groups and adjust the tee sheet in Golf Genius. That pass happens only in Golf Genius.

**Checklist and Ready to Play** (`GET /events/:id/preparation`; the admin's Pre-event Preparation page). Nothing is stored: each step's state is worked out from the event, the integration log, registrations, the imported pairings, and the documents.

1. Create in Golf Genius and link it (clone from the template, then Sync Event)
2. Sync Roster
3. Finish setup in Golf Genius (done once the tee sheet is imported)
4. Import Tee Sheet
5. Post the tee sheet and flights

- **Blocking findings:**
  - not linked;
  - roster never synced;
  - Golf Genius writes failed in the last sync;
  - tee sheet not imported;
  - groups with no tee time;
  - tee sheet not posted.
- **Warnings** (dismissible, because late changes are normal):
  - registration changes since the roster sync or the tee sheet import, counted as drops, moves or adds, and fee changes such as skins. A slot counts as new when its first payment was confirmed after the sync.
  - players the import couldn't place, such as hand-entered guests;
  - Golf Genius's tee sheet differs from the import, naming who moved, joined, or left. This check needs a live read of Golf Genius, so only the page runs it.
  - a posted tee sheet older than the last import;
  - no flights report;
  - a round without tournaments.
- **When it applies:** from registration opening through the last day of play, for weeknights, majors, and opens with a tee-time or shotgun start. Once registration opens, the event header shows Ready to Play.
- **Daily alert:** blocking findings for events played within the "Ready to Play alert lead time" setting (default 1 day). Warnings stay on the page.
- **Known gap:** imported pairings drive the scoring banner's links. A player moved to another group before play links to his old group until the tee sheet is imported again. The live comparison calls this out.

**Sync Roster** replaces Export Roster (still logged as "Export Roster"). It is previewed before anything is written.

- **Matching and plan:**
  - The plan matches each registered player to a Golf Genius member by player id (`bhmc_player_id`), then slot id, then GHIN. Each player then gets one of: add, update (naming the changed fields), unchanged, or remove.
  - Matching by player keeps a player who moved slots on Golf Genius's tee sheet.
  - Removing a member also takes him off that tee sheet.
- **Applying:**
  - Apply takes the preview's plan id, and is refused if anything changed since.
  - Writes go one at a time, because concurrent writes duplicated or dropped custom fields.
  - Unchanged players get no call, so a rerun with no changes writes nothing.
- **Failures:**
  - Nothing is written when Golf Genius's roster can't be read.
  - Creates retry only on a 429, because a create that timed out may have happened.
- The sync corrects slots' Golf Genius member ids, so a move or swap can't credit results to the wrong player.

**Jobs** (roster sync and the imports) run in the background.

- Starting one returns a run id. Its integration log row (`run_id`, `status`, `progress`, `finished_at`; migration `0023`) is written as running, kept current, and finished as complete or error.
- The admin follows a run by reading its row, and picks it back up after a reload.
- Rows left running by a restart are marked interrupted.
- One job runs per event.
- The admin, MCP, and the CLI start jobs through `GolfGeniusJobsService`.

**Documents** go to the Document Library, published (see [ADR 0007's amendment](adr/0007-document-library.md)).

- Event Admins drop Golf Genius's PDFs on the checklist, without the Board role.
- Each file is filed under Events / &lt;season&gt; / &lt;MM-DD event&gt;. Its type and public title come from its name. The same name again adds a version.
- The public event page lists them, through a route that redirects to a short-lived signed link. The bucket stays private.
- Published files show a "Public" badge in the library.

**Agents:**

- **MCP:** `get_event_preparation`, `sync_golf_genius_event`, `sync_golf_genius_roster` (the dry run returns the plan id; apply needs it), `import_golf_genius_tee_sheet`, and `get_golf_genius_run`.
- **CLI:** `bhmc prep`, `gg sync-event`, `gg roster`, `gg teesheet`, `gg run [--wait]`, and `documents post <eventId> <files or folder>`.

**Deployment:**

- Run migrations `0023` and `0024` before the API.
- Public links on the admin use `PUBLIC_NEXT_URL` (already the public address in production); locally `NEXT_PUBLIC_SITE_URL` overrides the Docker-internal one.
- `GOLF_GENIUS_CONCURRENCY_LIMIT` is no longer read.

The Golf Genius page, whose "Setup Tasks" phase duplicated the checklist, was replaced by the Results and Closeout page in slice 6.

### 6. Results and Closeout (done for weeknights)

Wrong results are fixed at the source: corrected in Golf Genius and imported again, or fixed in our code when an import has a bug. There are no screens or tools to edit imported results, points, low scores, or champions. They are checked through the admin's reports and through agents.

**Checklist** (`GET /events/:id/closeout`; the admin's Results and Closeout page, which replaced the Golf Genius Integration page). Nothing is stored: each step is worked out from the event, its tournaments, the integration log, and its results.

1. Import Scores: weeknights, except scrambles and shambles. No event field marks those; the name does ("4 Man Scramble", "3 of 5 Shamble").
2. Import Points: events with a points tournament.
3. Import Results: every event.
4. Import Low Scores: as Import Scores.
5. Import Champions: every event.
6. Close Event.

- Each step is done from its last completed run, judged by when the run finished (jobs log a start and a finish). It goes out of date when something it depends on was imported again: low scores after scores, champions after results, and the close when results are pending again. Imports can be run again at any time.
- Each step shows the errors its last run recorded (tournaments or players it couldn't import), and a failure since.
- Closeout applies from the first day of play, for events played in Golf Genius.
- Import Low Scores and Import Champions are logged by `GolfGeniusJobsService`, like Sync Event, so the admin, MCP, and the CLI log them the same way.

**Skins check.** The checklist warns loudly (above the steps, and again when closing) when skins pay out more than the skins fees collected: over 5% more on a weeknight, or about double for other events, which also take cash. It is on `import-results` and `close` as `warnings`, so MCP and the CLI show it too. Added after a 2026 shamble charged $5 for skins and paid out as if it were $10.

**Close Event** (`POST /events/:id/close`) makes the results final: the event's Pending payouts become Confirmed. Payouts already Confirmed, Posted, or Delivered are left alone (closing used to set every result to Confirmed, so closing again turned Paid back into Confirmed). It runs in one transaction, is audited as `event.close`, and is logged whether it works or not. Closing again after results are imported again confirms only the new ones. The challenge period is advisory: closing has no prerequisite guards.

**Alert: Results not closed.** Results were last imported more than the "Results not closed alert" setting's days ago (default 3) and the event isn't closed, or results were imported again after it was closed. It goes to the "Results not closed alert recipients" setting, a list of email addresses; when the list is empty, to Event Admins. Settings gained an email-list type for alert recipients.

**Agents:**

- **MCP:** `get_event_closeout`, `import_golf_genius_results` (scores, points, and results start jobs followed with `get_golf_genius_run`; low scores and champions run at once), `close_event` (the dry run says how many results it would confirm), and for checking the data: `get_event_results`, `get_event_points`, `list_low_scores`, and `list_champions`.
- **CLI:** `bhmc closeout`, `gg import <eventId> <import>`, `close`, `results`, `points`, `low-scores`, and `champions`.
- `GET /seasons/:season/low-scores` and `GET /champions?season=&eventId=` back the CLI's lists.

**Locked down in Django:** the champion, low score, tournament result, and tournament points endpoints and admin screens are read-only. The public site still reads them from Django.

**Results PDF** (weeknights, individual and team). Made from the imported results with pdfmake (`GET /events/:id/results-pdf` to preview, `POST` to post), a page per course, its name in the course's color and its headings in a light tint of it (green for a course without one): the course's scoring tournaments with gross beside net, each flight named on its first row with a gap before the next (team events: no Flight column when there are no flights, and a gap between teams), then its skins (gross beside net), then its proxies. Tournaments are matched to a course by name ("Gross LG/LN - East", "3 East Proxy", "3E Proxy") and gross paired with net by name; points and Overall are left out. Posting files it in the library under the event as "YYYY-MM-DD Results.pdf", published as the event's Results document; posting again adds a version. The checklist's "Post the results" step comes before Close Event, goes out of date when results are imported after posting, and appears only for events the PDF is made for. Scrambles and shambles, and majors (flighted by flight, not by course, such as the club championships) are still posted by hand. MCP `post_results_pdf` (the dry run lists each page's tournaments) and CLI `results-pdf [--out file] [--apply]`. The results report's Excel download stays for the treasurer.

## Then

### 7. Payouts and Finance

- Payout states are **Pending** (on import) → **Confirmed** (on close) → **Posted** for credit payouts or **Delivered** for cash (skins) payouts. "Paid" is retired.
- Marking stays all at once per event and payout type, guarded by Confirmed. Record who marked it and when.
- **Alerts:** credit payouts not Posted, and cash payouts not Delivered, within the configured number of days after close. Each has its own recipient list, so the pro shop liaison and the treasurer each get their own reminders without a third role.
- Apply the finance track's conclusions: explainable finance calculations reconciled against the treasurer's examples.

Built so far:

- **Finance report** (`apps/api/src/reports/finance-report.ts`). Every line carries the entries behind it, shown when the line is opened and on the Excel file's Detail sheet. It shows what was collected by fee and by how it was paid (Stripe, cash, other), then refunds, payouts, Stripe fees, pass-through fees, and the balance.
- **Refunds** are the amounts refunded at Stripe, not the fees marked unpaid, because a refund made in the Stripe dashboard leaves its fees marked paid. One covering the whole payment, or exactly the fees marked unpaid, is matched to those fees; anything left over is "Not matched to a fee".
- **Warnings** list what the report can't place: unmatched refunds, refunds without a Stripe refund ID (not counted), fees marked unpaid without a refund, payments that differ from their fees, and payouts that are neither credit nor cash.
- **Payouts** (`/payouts` in the admin, `apps/api/src/payouts`), for the new Payouts role and Event Admins. Credit is marked Posted and cash Delivered, all at once per event, from Confirmed only; players are then emailed. Who and when come from the audit history (`payouts.credit.post`, `payouts.cash.deliver`), so nothing new is stored. After more results are confirmed, marking again settles only those.
- **Settled is final.** Import Results keeps a tournament's results once any of its payouts are settled, and reports it as an error on the checklist. Only a superuser can reverse (`payouts.credit.reverse`, `payouts.cash.reverse`), with a reason.
- **Reminders** in the daily alert email ("Payouts to finish"): credit still Confirmed 3 days after the event was closed, and cash 7 days after, each with its own days and recipients in Settings (Event Admins when empty). Each links to the event's payouts page, sign-in required, using the API's `ADMIN_URL` (no link when unset). "Remind later" on that page puts one kind off for everyone for some days (`core_payoutsnooze`), cleared when the payouts are settled.
- **Agents:** MCP `list_payouts`, `get_event_payouts`, `settle_event_payouts`, and `snooze_payout_reminder`; CLI `payouts list|show|settle|snooze`. Neither can reverse.
- **Marking without emails:** a superuser can skip the players' emails (`notify: false`), for cleaning up old payouts.
- **Check-in** (`/check-in`, `apps/api/src/registration/check-in`), for the new Starter role and Event Admins. An event's groups in tee order from the imported tee sheet (players missing from it listed after, as they signed up), each player's fees, and "Record cash". A required fee, or one on a payment request, that isn't paid is owed; an online payment begun and not finished is shown as such.
  - Every paid fee is listed, read-only. Greens and cart fees are paid in the pro shop, never at the tee, so unpaid ones aren't shown or accepted (by name, `CourseFeeNames`, shared with the finance report).
  - Team skins are one payment for the team: once a player pays, they are paid for the teammates. Teams are players who signed up together, in sign-up order; partners who signed up separately are found on the tee sheet, when a group's leftover players make exactly one team.
  - Cash is a confirmed "Cash" payment (`payment_key` "check-in"), audited as `check-in.cash.record`, and shows as cash in the finance report. It can be undone there (`check-in.cash.undo`), which removes it.
  - Taking cash first closes the player's unfinished online payment: its PaymentIntent is canceled at Stripe (nothing is recorded if it was paid, or Stripe can't be reached) and the player's fees leave it. Others on that payment can still pay theirs.
  - A player held for payment is reserved when they pay. Expiry cleanup no longer deletes confirmed payments, and keeps the registration's user while any of its players are reserved.
- **Direct payments** (`/events/:id/direct-payments`, `apps/api/src/direct-payments`, Event Admin), the way out when normal procedures don't fit, such as a Venmo to someone's own account covering several players: how it was paid (Cash, Check, Venmo, Other), an amount, who paid, and what it was for, the last two in the admin's own words (`payments_directpayment`). It isn't tied to fees or players, changes no registration, and marks no fee paid. The finance report counts it as collected on its own line, as cash or as other, with a note that it isn't split by fee; the skins check mentions direct payments without counting them. Mistakes are voided with a reason and stay on the list. Audited as `direct-payment.record` and `direct-payment.void`. MCP `get_direct_payments`, `record_direct_payment`, `void_direct_payment`; CLI `direct-payments list|add|void`.
- **Payment report:** the refunded total leaves out refunds without a Stripe refund ID, dates are in club time, and the Excel file has Fees and Refunds sheets.

### 8. Registration Repairs and Event Player Management (done)

- Rebuild event player management, preserving its current workflows (add, drop, move, replace, swap, notes) with better UX and cleaner code.
- ~~Add named repair operations as real cases appear.~~ Not planned for now: the Registration Inspector's slot status and fee repairs cover the cases seen so far. Do not build a general table editor.

Built:

- **One service, two doors.** `EventPlayerService` does every change. Admins reach it at `/events/:eventId/…` (Event Admin); members manage the group they are in at `/events/:eventId/my-group`, where the server finds the group and decides refunds. The public site's manage pages (drop, move, replace) use the member endpoints.
- **Each change in one transaction.** A change locks what it touches (groups, then slots, then fees, by id), checks it again, writes, and records its audit entry (admins only) and change log entry in the same transaction. Stripe refunds run before it; emails and the live tee sheet broadcast after. A move claims only slots still Available, so two moves can't take the same start. A drop refunds first and refuses, nothing dropped, if a refund fails or a slot changed while it ran.
- **Refunds** lock their fees and record the refund before asking Stripe, with the refund's id as Stripe's idempotency key, so a fee can't be refunded twice; a refusal from Stripe undoes the record. Only fees paid through Stripe (and over $0) are refunded here; others are settled directly.
- **Adding players** (`/events/:eventId/players/new`) puts them in a new group, signed up by the admin and registered to the first player with an account. With payment requested, each player is emailed (the registered player's email has the payment link) and the spots are held; with payment waived, the spots are reserved. Before, a waived add on an event where players choose slots left the slots Awaiting payment, and the cleanup jobs removed the players when the hold expired.
- **Admin site:** the event's players (paged, searchable) open each player's group: its players and fees, start, and notes, with drop, move, replace, and swap pages. The Registration Inspector stays the place for payments, refunds, and slot repairs.
- **Agents:** MCP tools `list_event_players`, `get_event_group`, `list_open_spots`, `add_event_players`, `drop_players`, `move_players`, `replace_player`, `swap_players`, and `set_group_notes`, each change a dry run unless applied; CLI commands `event-players`, `group show|drop|move|replace|notes`, `swap`, and `open-spots`. Audit operations are `registration.players.add`, `.players.drop`, `.players.move`, `.player.replace`, `.players.swap`, and `registration.notes.update`.
- The old endpoints (`/registration/:eventId/drop-players`, `move-players`, `replace-player`, `swap-players`, `admin-registration`, `groups`, `update-notes`, `refund`, and `available-slots`) and the admin's client-side wizards are gone.

### 9. Club Content and Records (done)

- **Close the Django write gap.** Django's document, static document, document code, tag, photo, and page content endpoints use `IsAuthenticatedOrReadOnly`, so any signed-in member can write to them directly. The NestJS role guard ([ADR 0003](adr/0003-admin-roles.md)) never sees these calls. Require Club Admin for writes, either in Django or by moving the endpoints to NestJS.
- Simple maintenance screens for tags, aces, board members, Dam Cup, fee types, and policies.
- Page content and club document codes: edit content for records that already exist. Creating new records is development work coordinated with public-site code.
- Read-only access to contact messages.
- Remove the dead admin routes for the import-skins, import-proxies, and import-team-results endpoints, which were removed from the API in November 2025.

Completion: club maintenance no longer requires Django admin.

Delivered in four phases, all built to [ADR 0008](adr/0008-admin-lists-paged-records-addressable.md) (paged lists, a page for every record), each with MCP tools and CLI commands:

- **Writes moved to NestJS** for documents, static documents, club document codes (name and location only), photos, tags, aces, board members, Dam Cup, fee types, policies, and page content (title and text only). Each write is recorded in the audit history; for page content and policies the audit record replaces Django's simple-history tables, which stop growing. Each write clears the public site's cache tags (`documents`, `static-documents`, `photos`, `aces`, `board`, `dam-cup`, `policies`, `page-content`, `events`).
- **Contact messages** are read in the admin (`/club/contact-messages`). The public contact form still posts to Django's `POST /contact/`, which saves the message and emails the officers.
- **Locked down in Django:** these endpoints are read-only and their Django admin screens show records without allowing changes. The public site still reads them from Django.
- The page content editor keeps markdown tables (the course combination pages).
- Django's major champion, low score, and tournament result endpoints were locked down in slice 6.

### Document Library (club slice)

- A private library for board documents at `/library`, behind a new Board role, with folders, restricted folders, versions, tags, full-text search and Trash. See [the plan](document-library-plan.md) and [ADR 0007](adr/0007-document-library.md).
- Existing board documents are imported by script from the public bucket and a Box export.
- MCP tools for the library are a later phase.

## Design Boundaries

- Event configuration owns event validity. Roll-forward composes it across many events.
- Readiness is a shared diagnostic, tied to a milestone (Ready to Open Registration, Ready to Play), not a status screen. It is distinct from **event status** (Scheduled, Tentative, Canceled). The readiness indicator summarizes the current milestone's findings; it is never called a status.
- Pre-event preparation and closeout are separate workflows with different prerequisites and recovery needs.
- Troubleshooting exposes context and targeted repairs, not table editors.
- Local corrections are never silently overwritten by later imports.
- Consequential operations offer a preview. Retries must not duplicate external effects.
- Prefer state derived from existing data (integration log, documents, payouts) over new stored status fields.

## Removal Candidates

- **Season Long Points** (replaced by Tournament Points) and **Sites** (Django-only): no replacement.
- **Announcements and Players in Django admin:** already replaced.
- **Tokens:** this is the DRF login-token table that both admins use for every sign-in. Keep it until auth moves off Django.

## Follow-on: Django Retirement

Not part of this plan. Before retiring Django, verify that:

- Authentication no longer depends on Django tokens or its `/auth/users/me/` endpoint.
- The public site's reads have moved off Django. Slice 9 moved the admin's writes to NestJS, but the public site still reads documents, static documents, photos, tags, page content, policies, aces, board members, and Dam Cup results from Django, and posts contact messages there.
- Public-site behavior, jobs, integrations, and operational scripts no longer depend on Django.
- Schema migrations have a defined successor.
- Rare troubleshooting needs (imported tournament data, courses, tees, scorecards) have a supported inspection path.

## Remaining Inputs

- Finance discrepancies and expected numbers from the treasurer (Step 0).
