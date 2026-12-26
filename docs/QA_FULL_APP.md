# LifeOS Full-App Manual QA

Current accumulated UI release evidence: [2026-11-19 checks](qa/ui-release-2026-11-19.md).

After `aa9cb18`, verify identical dock position on the installed iPhone across
Command/Companion/Community/Training, including cold launch and keyboard recovery.
The frame now uses measured visible height/top; browser coverage must separate
visual and layout viewport dimensions. See [current evidence](qa/mobile-bugfixes-2026-11-19.md).

Latest dock/motion check after `2ef0d8d`: compare actual navigation coordinates
across tabs and after a keyboard cycle. The lower shared frame and one effective
chat height replace independently animated height/padding. Verify no second up/
down movement on focus or blur; see [current mobile evidence](qa/mobile-bugfixes-2026-11-19.md).

Mobile bug follow-up: [tap, photo, dock and keyboard checks](qa/mobile-bugfixes-2026-11-19.md). The cross-tab Training banner is removed; use Training navigation to resume. Companion must fit above the native keyboard, and modal forms must remain reachable without app-wide zoom. This follow-up is local and awaits physical iPhone acceptance.

Reopened on iPhone after the first deployed fix: photo opening still magnifies the
page and Companion still jumps/compresses. Verify the full-viewport photo overlay
and permanently fixed Companion layout on-device. Safari's native arrows/tick
toolbar cannot be suppressed by this PWA; do not report it removed.

Further keyboard acceptance: Companion must remove redundant headers while
typing, retain usable message space, send on the first tap without keyboard
dismissal and restore its dock only when the viewport recovers. Exercise search
must provide a substantial results area, not merely fit its outer dialog above
the keyboard. See the after-`a1cd972` section in the mobile evidence.

Community redesign (2026-11-18): date-grouped inset Feed, segmented Feed/Members, hero profile, numbered exercise tables, A–Z members. No jump controls; no photo viewer. See [current Community evidence](qa/community-apple-design.md).

Local Community redesign: verify Feed date sections, Feed/Members segments, search clear/Escape/recovery, own/other profiles and open workout tables using [Community QA](qa/community-apple-design.md). Both nested journeys must restore search/pages/scroll and control focus; check all six widths, English/Italian and enlarged text. Local, uncommitted and undeployed. No schema rerun required.

Local Companion redesign: verify conversation navigation/retry, draft-only
starters and corrections, multiline composer, context Escape/focus, permissions
and memory recovery using [Companion QA](QA_COMPANION_UI.md). At 200% root text,
the composer must clear navigation; the cross-tab workout banner has been removed.
This local UI is uncommitted and undeployed. No schema rerun required.

Chat follow-up: verify Copy success/denial/retry, Save-to-Vault from the new
message footer, reading-position preservation during an incoming answer and
Latest messages returning to the end without opening the mobile keyboard.

## Reliability Release Gate

Follow [RELIABILITY_RELEASE.md](RELIABILITY_RELEASE.md) before deploying this version: targeted SQL is required and old frontend project increments must not coexist with the database trigger. Run `npm test`, function count, and build. Manual cross-interface checks: reply twice to one accountability prompt; complete a queued target in Health before delivery; cancel a pending action and inspect Open Loops; edit/delete a completed project session; leave date-sensitive tabs open through Rome midnight; verify MCP truncation. See [QA_PROJECTS.md](QA_PROJECTS.md) for progress semantics. Live smoke is preview-only unless separately authorized to mutate.

Run with the required objects/migrations already verified and safe frontend configuration set. For missing objects follow [the targeted deployment workflow](DEPLOYMENT.md); do not replay the full schema on production.

## Pre-Release Automated Checks

November 17 audit: targeted Brain/rest checks, build and 28 Command/Companion browser cases pass. The broader `npm test` is currently blocked by the attention-monitor fixed-clock/DB-clock constraint failure documented in [DOCUMENTATION_STATUS.md](audits/DOCUMENTATION_STATUS.md); do not call the full suite green.

For the reconstructed frontend, also run `npm run test:ui`. The cross-workspace
audit waits for the real lazy-loaded screen (not just the Shell heading) on each
of eight routes at all seven requested dimensions. It measures visible enabled
buttons/summaries at least 44px high, checks text-zinc-500/600 against composed
solid ancestor backgrounds at least 4.5:1, checks horizontal fit and records
runtime exceptions. This intentionally bounded contrast test is not a complete
accessibility audit; dialogs, failures and populated journeys have separate
feature tests. See archive/UI_RECONSTRUCTION_AUDIT.md for exact evidence boundaries.

1. Run `npm run test:brain`.
2. Confirm the Brain regression harness passes without live Gemini, WhatsApp, browser automation, or Supabase writes.
3. Run `npm run test:mcp`.
4. Run `npm run check:functions` and confirm the function count remains seven.
5. Run `npm run build`.
6. Run `git diff --check`.

## Auth Gate

### Reconstruction Cross-App Checks (2026-10-01)

`npx playwright test tests/ui/shell-continuity.spec.js` uses isolated services,
not production records. It verifies both keyboard focus/viewport event orders,
delayed reconnect reads plus same-user token refresh without losing visible
Training input, browser back/forward and explicit resume, and pull-to-refresh
deferral of a waiting worker during an empty live workout. The worker API is
simulated; this is not physical iOS keyboard/process-eviction or deployed service
worker activation proof. Shell focus-in and focus-out now update dock visibility;
focus-out uses its next target rather than the outgoing input.

On an iPhone, additionally open Exercise with the keyboard, switch input fields,
dismiss the keyboard and confirm navigation returns. Repeat in Companion and
with a native editor open. Background/lock/unlock during a populated draft,
reconnect, and verify the same session/exercise/draft remain. Offer a PWA update
while Training is live: pull refresh may reconcile data but must not reload.
End Training and explicitly pull again to apply. Physical QA remains outstanding.

### Sign-In Journey

1. Open the app while signed out.
2. Confirm the LifeOS shell and tabs are not visible.
3. Create a fresh account using an availability-checked username, or sign in with an existing account. Confirmed users missing a username must complete the existing profile gate; username races are resolved by the database, not auth metadata.
4. If email confirmation is required, confirm the sign-up message is clear.
5. After sign-in, confirm the shell and bottom mobile navigation render.

## Create Persisted Records

1. Open Health.
2. Create today's health log with Sleep Start, Wake Time, Coffee, ADC, Daily Habits, and optional notes.
3. Open Workout.
4. Start today's workout session.
5. Add one set with exercise, weight, reps, RPE, and date.
6. Open Finances.
7. Create one expense dated today.
8. Open Calendar.
9. Create one event dated today.
10. Confirm the event is created from the modal and appears in the selected-day agenda.
11. Open Memos.
12. Create one memo dated today.
13. Mark it done, reopen it, dismiss it, edit it, and delete it.
14. Open Projects/Ops.
15. Create one active project.
16. Start a project session, add target output, end it with Proof of Work, and confirm it appears in recent sessions.
17. Open Assistant.
18. Send an analysis prompt; open Companion context and confirm Recent Actions remains available as secondary history.

## Home Integration

1. Open Home.
2. Confirm the initial viewport has a clear signal-first hierarchy and only meaningful logged lanes.
3. Confirm Home does not show giant empty `No events planned today`, `No workout today`, `No memos due`, or `No project work logged today` panels.
4. Confirm Home does not show zero-value widgets such as `0`, `0m`, `0 sets`, `0 volume`, or `today 0m project work`.
5. Confirm the opening sentence follows active Training, active project session, next event or due memo; a quiet day has no metric strip.
6. Confirm Active work appears only for a live workout/project session and opens the corresponding workspace.
7. Confirm Today appears only when today's non-cancelled calendar events exist, with a link to all if more than five.
8. Confirm Open loops shows dated open overdue/today memos, not done/dismissed or undated notes.
9. Confirm Recorded today shows only logged sleep/habits or completed workout/project sessions. A recorded zero sleep is real data, not missing data.
10. Confirm Training remains available through the resume affordance without adding a volume dashboard to Command.
11. Confirm completed project blocks refer to recorded sessions, not invented progress.
12. Confirm an active project without a live session/completed block does not produce a missing-work nag.
13. Confirm Home does not show Money, Finance, Spend, expense totals, or category/vendor summaries.
14. Confirm Home does not show AI Recent Writes, Recent AI Activity, or Recent Actions.
15. Confirm top-right shell metric boxes and bottom-left mini stat boxes do not clutter Home.
16. Confirm mobile Home is readable and has no horizontal overflow.
17. Confirm no fake dashboard values are shown as real data.
18. Confirm Coming tomorrow is bounded to two non-cancelled events and links to Calendar.

## Refresh Persistence

1. Refresh the page.
2. Confirm auth restores.
3. Confirm Health, Workout, Finances, Calendar, Memos, Projects/Ops, Home, and AI Action History reload persisted records from Supabase.
4. Confirm loading states appear before empty states.
5. Confirm AI Action History logs survive refresh.

## PWA Pull To Refresh

1. Pull past the threshold from the page top; content moves while shell/docks stay fixed. Release below threshold snaps back without refreshing. Inputs/dialogs and concurrent pulls must not start another refresh.
2. Reload persisted records across workspaces without losing an active workout or genuine drafts. Data refresh and app activation are separate operations.
3. With workouts still loading, any active workout, or meaningful unsaved work, a waiting app update must remain blocked. This includes incomplete/clean logger forms while a workout is active and Training opened in another tab.
4. Saving one set must not release the active-workout guard. Finish the workout, save/discard remaining genuine drafts intentionally, then apply the offered update through the guarded flow.
5. Check failed/offline/update-ready feedback and touch/keyboard/safe-area behavior. Run `test:pwa` and the two-build harness in [PWA_TRAINING_CORRECTIONS.md](PWA_TRAINING_CORRECTIONS.md). Physical installed-device acceptance remains separate.

## Tab URL Routing

1. Navigate to Home and confirm the URL is `/`.
2. Navigate to Calendar, Memos, Projects/Ops, Health, Workout, Finances, and Assistant and confirm the URLs become `/calendar`, `/memos`, `/projects`, `/health`, `/workout`, `/finances`, and `/assistant`.
3. Refresh `/workout` and confirm Workout remains active.
4. Refresh `/projects` and confirm Projects/Ops remains active.
5. Refresh `/memos` and confirm Memos remains active.
6. Directly open `/money` and confirm Finances opens.
7. Directly open `/ai` and confirm Assistant opens.
8. Directly open `/ops` and confirm Projects opens.
9. Use browser back/forward and confirm the active tab follows the URL.
10. While signed out, directly open `/workout` and confirm the auth gate appears; after sign-in, confirm Workout opens.
11. Confirm PWA/Home Screen launch still opens normally.
12. Confirm mobile navigation still has no horizontal overflow.

## Background Sync Flicker

1. Load the app with existing Health, Workout, Finances, Calendar, Memos, Projects/Ops, and AI Action History records.
2. Switch between tabs several times.
3. Leave the browser tab and return after Supabase/auth has had time to refresh.
4. Confirm existing persisted data stays visible while modules show `SYNCING` or status badges.
5. Confirm large loading rows/cards only appear when a module has no data yet.
6. Sign out and sign in as another user, then confirm previous-user data still clears immediately.

## User Scope

1. Sign out.
2. Confirm the app returns to the auth screen.
3. Sign in as a different user.
4. Confirm the previous user's health logs, workouts, expenses, calendar events, memos, projects, project sessions, project money entries, daily reviews, AI action logs, Brain threads/messages, memories, insights, and Vault documents do not appear.
5. Create one record and one Brain conversation as the second user.
6. Sign out and sign back in as the first user.
7. Confirm the first user's records are still present and the second user's records and Brain context are hidden.

## Module QA References

Run the focused checklists after the full flow:

- `docs/QA_HEALTH.md`
- `docs/QA_FINANCES.md`
- `docs/QA_HOME.md`
- `docs/QA_CALENDAR.md`
- Memos checks in this file
- Projects/Ops checks in this file
- `docs/QA_WORKOUT.md`
- `docs/QA_PWA.md` after deployment over HTTPS

## Workout Warmup Sets

1. Verify required objects/migrations; apply only an authorized missing forward migration, not a full schema replay.
2. Start or select today's workout session.
3. Log two warmups, disable Warmup, and confirm the next working set immediately displays `Set 1`.
4. Log two working sets and confirm the current session log displays `W`, `W`, `Set 1`, `Set 2`.
5. Toggle Warmup on/off and confirm internal values such as `1001` or `1002` never appear.
6. Confirm old malformed non-warmup rows with high set numbers display with safe normal labels.
7. Edit between warmup/working status and confirm numbering remains non-conflicting.
8. Confirm edit and delete set behavior still works.

## Workout Live Logger

1. Start a workout from a template, refresh `/workout`, and confirm the exercise plan persists.
2. Background/reopen the app during the live workout and confirm the template snapshot still appears.
3. On iPhone/PWA with a LIVE workout, confirm no blank space appears between the LifeOS header and Workout content.
4. Confirm the active command header does not overlap Exercise Plan or Set Logger when opening or scrolling.
5. End the workout and confirm the ENDED/Reopen header does not overlap Logged Sets.
6. Confirm End Workout or Reopen is immediately visible when the Workout tab opens.
7. Confirm PR flags, active volume/count summaries, Date field, Other Sessions, and exercise history are absent; rest settings/countdown remain in the session header.
8. Leave RPE blank, save a set, and confirm it displays `RPE --`.
9. Type in Exercise and confirm suggestions appear from snapshots, templates, and prior sets.
10. Tap a suggestion and confirm it fills the field and recalculates the next set.
11. Confirm only current-session sets are shown, grouped by exercise.
12. Confirm mobile has no horizontal overflow and the bottom navigation does not cover Save Set.

## Mock Areas

1. Open Calendar.
2. Confirm Calendar uses persisted events only and no fake planning data is shown as real.
3. Confirm Calendar opens to the selected-day agenda, not a week board or always-open side form.
4. Open Workout.
5. Confirm the real Workout tab does not show the old mock workout archive.
6. Confirm Home, Health, Finances, Calendar, Workout, and Assistant do not show fake data as real persisted data.

## Brain

1. Verify the required Brain objects/migrations, then open Companion; do not replay the schema.
2. Confirm Brain opens to a unselected `New conversation` on initial page load.
3. Open the Companion context sheet and confirm saved app conversations are selectable; keep them out of the main composer area.
4. Confirm old threads/messages still persist in the backend/context after sending messages, and can be selected from the Companion context sheet.
5. Select a saved app conversation, leave Companion and return; confirm that selection remains. Only the explicit New Chat action clears it.
6. Confirm there is one explicit New Chat control, with the `New conversation` title only when no thread is selected.
7. Confirm the unselected empty state says `What's on your mind?` without canned write actions
8. Confirm Memory and Vault panels are hidden from the default Brain UI.
9. Confirm Recent Actions is available in the Companion context sheet on mobile and desktop; old errors remain behind the Errors toggle.
10. Confirm Daily Review is not rendered.
11. Confirm the main chat and composer are visually dominant on desktop and mobile.
12. On mobile, confirm the Assistant page itself does not become a long scroll just to see the widget/composer.
13. On mobile, confirm earlier messages scroll inside `brain-message-list`, not as a long page scroll.
14. Send `Hello` and confirm Brain gives a short greeting, not a full LifeOS status report.
15. Send `I haven't trained today` and confirm Brain stays conversational with no write action.
16. Send a normal analysis prompt and confirm Markdown/callouts still render.
17. Confirm deterministic thread title generation still happens in persisted backend thread data after the first message.
18. Add a durable preference with `Remember that...` and confirm it can be recalled or viewed from diagnostics.
19. Send `remember my name, Ale` and confirm it creates a name memory, not a memo.
20. If diagnostics are available, confirm Memory has a compact hidden-by-default state.
21. Edit and archive a memory through diagnostics or supported commands and confirm both operations persist.
22. Confirm simple habit/expense/calendar commands do not flood memory.
23. Send `I might need a nap tomorrow afternoon, don't schedule a memo` and confirm no memo/event/error action is created.
24. After a workout analysis answer, send `mettile in ordine cronologico` and confirm Brain transforms the previous answer instead of treating it as casual chat.
25. Send a Brain message in a long thread and confirm there is no duplicated optimistic/server message flicker.
26. Confirm Brain auto-scrolls the internal message list to the newest message, loading indicator, response, or error after sending.
27. Confirm a timed-out Brain request exits loading, restores the input, shows Retry, and does not leave an infinite spinner.
28. Confirm browser automation can target `brain-message-input`, `brain-send-button`, `brain-message-list`, `brain-loading-indicator`, and `brain-error`.
29. Pull to refresh and confirm threads, current messages, memories, insights, Vault documents, and Recent Actions reload without wiping typed Brain input.
30. In the Companion context sheet, confirm Recent Actions shows successes initially, hides errors behind the Errors toggle, and expands on either viewport.
31. Open a Recent Action and confirm its detail view still works.
32. Confirm assistant messages show a subtle selected skill badge such as Workout, Health, Calendar, Memo, Ops, Finance, Memory, Review, Product, or General.
33. Confirm skill badges do not overflow on mobile and do not make Brain less chat-first.
34. Confirm `hello` shows General behavior, `remember my name, Ale` shows Memory behavior, and `What should we build next in LifeOS?` shows Product behavior.
35. Confirm selected skill routing does not bypass existing negative write, workout-advice read-only, memory command, or follow-up transform guards.
36. Confirm AI-first `brain_route` metadata is present on new assistant messages but old messages without route metadata still render normally.
37. Confirm `yo, I just opened LifeOS` stays casual/general and `Be brutally honest: is LifeOS becoming too complicated?` routes Product/read-only.
38. Confirm ambiguous fragments such as `gym tomorrow 5` ask clarification and create no action.
39. Confirm `blocca domani un'ora per sistemare il Vault dopo pranzo` asks for exact time and creates no event.
40. Reply `14:30-15:30` and confirm Brain creates the stored Vault calendar block instead of asking the generic clarification again.
41. Send `Segna dentista 7/9/26 11.45am` and confirm Brain keeps `11:45`, not `23:45`.
42. Confirm Brain asks for duration/end time, then reply `durata 1 ora` or `fine 12:45` and confirm it creates `11:45-12:45`.
43. Send `oggi ho fatto un pisolino dalle 7.40 alle 10 di sera`, confirm Brain asks to save `Pisolino 19:40-22:00`, then reply `si` and confirm it saves to Health notes without touching sleep start/wake time/sleep hours.
44. Repeat the nap prompt and reply `si ma non segnarlo`; confirm no write occurs and the pending action is cancelled.
45. Send `antibiotico dopo cena`, confirm Brain asks for exact reminder date/time, then reply `stasera alle 21:30` and confirm a memo is created.
46. After a pending calendar clarification, send `comunque come sto andando con i workout?` and confirm Brain does not execute the pending action accidentally.
47. Confirm retrying a pending action confirmation does not create duplicate records.
48. Send `Segna che sto andando a dormire ora alle 3.41am`, then reply `si` if confirmation is asked; confirm sleep start saves and Brain never asks generic `Che dettaglio devo usare?`.
49. Create a sleep-start confirmation, leave it unanswered, then send `Ricordami di fare matematica tra 10 minuti`; confirm Brain handles the memo/reminder and does not repeat the old sleep confirmation.
50. After a sleep-start confirmation, send `oggi ho fatto un pisolino dalle 7.40 alle 10 di sera`; confirm Brain does not mutate the pending sleep-start time or question.
51. Confirm simple explicit writes such as Creatine or sleep-start logs skip Vault retrieval in trace.
52. After saving a nap/Health note, send `aggiungilo anche al calendario` and confirm Brain uses the same stored date/time without asking again.
53. Send `crea anche un memo con lo stesso orario` and confirm Brain uses the last operational subject's date/time or asks only for truly missing fields.
54. In a new empty chat, send `aggiungilo anche al calendario` and confirm Brain asks what should be added.
55. With two plausible recent subjects, confirm Brain asks a specific disambiguation question before writing.
54. Confirm Working Context metadata is not exposed in the normal Brain UI.
55. Confirm Italian command clarifications and completions stay in Italian.
56. Confirm Recent Actions remains clean when a route blocks writes, asks clarification, or stores a pending action.
57. On mobile, confirm chat messages and skill badges do not overflow horizontally.
58. Ask a long workout/product/project answer and confirm it auto-saves to Vault without a modal or prominent manual Save control.
59. If diagnostics are available, open the saved Vault document and confirm the full content renders safely with tags and metadata.
60. If embeddings are configured, ask a related future question and confirm Brain can reuse relevant saved reports as advisory context.
61. If embeddings are not configured, confirm saving still works and Brain does not crash.
62. Confirm `save this as a workout report` still saves the previous assistant answer to Vault and creates no memo/calendar row.
63. If diagnostics expose Vault `Re-embed`, confirm skipped/failed/pending or wrong-model chunks are repaired when Gemini embedding is available.
64. Confirm new assistant messages can store compact `metadata.brain_trace` in Supabase without changing visible Brain UI behavior.
65. Confirm enabling `x-lifeos-debug: true` returns debug JSON for API callers but does not render debug metadata in the app chat.

## WhatsApp Inbound Integration

1. With the deployed endpoint configured, send a valid WhatsApp bridge request to `/api/integrations/whatsapp/inbound`.
2. Confirm the response includes a concise `reply`, `thread_id`, and `source: whatsapp`.
3. Confirm WhatsApp messages persist in a backend Brain thread with `metadata.source = whatsapp`.
4. Confirm the app Brain still opens to a unselected `New conversation` on initial page load.
5. Confirm the normal Brain UI still exposes app conversation selection in the context sheet without automatically opening a WhatsApp backend thread.
6. Confirm Brain mobile internal-scroll layout remains intact after WhatsApp messages exist in the backend.
7. Confirm WhatsApp integration does not change Home UI, does not add Money/Finance, and does not add AI Recent Writes to Home.
8. Confirm app Brain chat still works normally through `/api/ai/chat`.
9. Confirm the WhatsApp flow supports pending-action and working-context behavior, such as nap -> `si` -> `aggiungilo anche al calendario`.
10. If `@lid` and `@c.us` ids both appear in bridge logs, configure `LIFEOS_WHATSAPP_SENDER_ALIASES` and confirm both ids map to the same backend Brain thread.
11. Send `Segna che sto andando a dormire ora alle 3.41am`, then `Sì` if confirmation is requested, and confirm sleep start is saved once without a repeated confirmation loop.
12. Confirm wrong bridge secret returns `401` and unallowed sender returns `403`.

## Proactive WhatsApp Memo Outbox

Before live QA, run `npm run test:brain` and confirm the outbox state machine, proactive reply resolver, and proactive candidate validator checks pass.

1. Confirm `brain_outbox_messages` and `brain_proactive_rules` exist with the required contracts. Apply only an authorized missing forward migration; do not replay the schema.
2. Create a timed open memo due soon.
3. Trigger `/api/integrations/whatsapp/outbox` with `action=evaluate`, then `action=poll`, then `action=ack` with valid secret and allowed recipient.
4. Confirm the outbox row moves through queued/claimed/sent without duplicate rows for the same memo due slot.
5. Confirm ack `sent` persists a proactive assistant message into the dedicated WhatsApp Brain thread.
6. Simulate bridge failure after poll without ack and confirm stale `claimed` rows recover after the claim timeout, or expire/fail safely.
7. Confirm ack `sent` is accepted for `claimed -> sent` and repeated `sent -> sent`, but queued/expired/failed/cancelled rows are not silently marked sent.
8. Confirm poll returns due messages by priority rank: high first, then normal, then low.
9. Confirm repeated sent ACK does not duplicate the proactive assistant message for the same outbox id.
10. Reply through WhatsApp inbound with `fatto`, `snooze 30`, `annulla`, and `?` across separate test memos.
11. Confirm stale or multiple recent proactive reminders ask for clarification before mutating any memo.
12. Confirm short replies to a recent proactive memo win over unrelated old pending actions.
13. Confirm memo status/snooze/explanation behavior is correct and no unrelated LifeOS writes occur.
14. Confirm Home UI remains signal-filtered and does not show outbox/admin/proactive widgets.
15. Confirm Brain UI still opens fresh New Chat by default and does not expose the WhatsApp thread selector.
16. Confirm mobile Brain internal-scroll layout remains intact after proactive WhatsApp thread messages exist in the backend.
17. Run `npm run check:functions` and confirm the Vercel API route count stays at or below the Hobby limit of 12.

## LifeOS MCP

1. Run `npm run test:mcp`.
2. Run `npm run smoke:mcp` against the deployed endpoint.
3. Run `npm run smoke:mcp:oauth` after the deployed OAuth rewrites are live.
4. Run `npm run check:functions` and confirm the Vercel API route count stays at or below 12.
5. Call `GET /api/mcp` and confirm it returns only safe capability metadata.
6. Call `POST /api/mcp` without a token and confirm it returns `401` with OAuth protected-resource metadata in `WWW-Authenticate`.
7. Call `initialize`, `tools/list`, `resources/list`, and `prompts/list` with `LIFEOS_MCP_TOKEN` and confirm valid JSON-RPC responses.
8. Confirm `tools/list` includes read-only OAuth security metadata with `lifeos.read`.
9. Call `get_brain_debug_context` and confirm it returns compact traces without secrets.
10. Call `get_whatsapp_proactive_debug` and `lifeos://whatsapp/proactive-debug`; confirm status counts and safe ACK/retry summaries are visible.
11. Call `get_recent_workouts` and `lifeos://workouts/recent`; confirm exact workout set rows are present in top-level `sets[]` and per-exercise `sets[]`.
12. Confirm workout responses include `sets_truncated`, `set_limit`, and `returned_set_count`.
13. Call `get_workout_intelligence` and `lifeos://workouts/intelligence`; confirm it returns latest session, per-exercise progression, next targets, and recovery status without writes.
14. Confirm warmup sets are not used as top working-set targets.
15. Confirm `GET /api/mcp?mcp_oauth=authorize` with missing params shows MCP authorization error HTML, not the SPA.
16. Confirm ChatGPT Connector linking reaches the LifeOS authorization page and accepts only the link secret.
17. Confirm OAuth metadata advertises `/api/mcp?mcp_oauth=authorize` and `/api/mcp?mcp_oauth=token`; root `/oauth/authorize` is compatibility only.
18. Confirm MCP does not change Home UI, Brain New Chat behavior, WhatsApp inbound/outbox behavior, or mobile Brain internal scrolling.
19. Confirm MCP tools are read-only and do not create LifeOS records or send WhatsApp messages.

## Consolidated Action API

1. Run `npm run check:functions` and confirm action consolidation keeps the function count below the Hobby limit.
2. Confirm `POST /api/actions?action=expense`, `health`, `wake`, `sleep-start`, `habit`, and `calendar` reach API behavior.
3. Confirm body-based routing such as `{ "action": "wake", "time": "08:37" }` works for trusted callers.
4. Confirm legacy paths such as `/api/actions/wake` rewrite to `/api/actions?action=wake` without separate route files.
5. Confirm missing/invalid `LIFEOS_ACTION_TOKEN` still returns `401`.
6. Confirm shortcut-created records still use `LIFEOS_ACTION_USER_ID` and do not leak across users.

## Workout Advice Write Boundary

1. Ask `Dumbbell bench press, dimmi prestazioni passate e come migliorare oggi`.
2. Confirm the response is analysis/advice only and no calendar event is created.
3. Ask `Analizza i workout degli ultimi giorni e dimmi cosa dovrei allenare oggi`.
4. Confirm no actions are created.
5. Ask `Programma petto oggi dalle 17 alle 18`.
6. Confirm explicit scheduling can still create a Calendar event.

## Calendar Polish

1. Create a Calendar event from the selected-day agenda.
2. Mark it done, skipped, cancelled, and planned from the event card quick actions.
3. Confirm the cancelled status button does not delete the event.
4. Confirm permanent delete still uses the Trash icon and confirmation prompt.
5. Confirm long event titles, notes, locations, and unknown categories stay inside the viewport.

## Memos

1. Open Memos on desktop and mobile.
2. Confirm the page opens as a Reminder Timeline, not an always-visible create form.
3. Confirm the mobile header and metrics are compact, with the timeline or empty state visible high on the page.
4. With no memos, confirm the tab shows one clean `Memory queue clear` empty state and no empty Floating Memos or Completed / Dismissed panels.
5. Confirm the Plus button opens the create editor and the X button closes it.
6. Confirm the create editor supports title, optional date, optional time, optional notes, Today/Tomorrow/Clear Date, +1h, Tonight, Clear Time, and Create.
7. Confirm the editor is full-screen and tap-stable on mobile, centered on desktop, and has no horizontal overflow.
8. Create a timed memo for today and confirm it appears in the unified timeline under Today with a time chip and timeline dot.
9. Create an overdue memo and confirm it appears before Today with subtle warning styling.
10. Create a date-only memo for tomorrow and confirm it appears under Tomorrow.
11. Create a future memo and confirm it appears under its date header in the same timeline board.
12. Create a no-date memo and confirm Floating Memos appears; delete/redate it and confirm Floating Memos hides when empty.
13. Edit a memo and confirm the same editor opens prefilled and changes persist after refresh.
14. Mark a memo done, dismiss another memo, and reopen each one.
15. Confirm Completed / Dismissed appears only when it has items, stays secondary/collapsed, and can reopen memos.
16. Delete a memo and confirm it disappears.
17. Confirm no tags/categories appear in the Memos UI.
18. Confirm the Memos tab appears in desktop sidebar and mobile bottom nav without horizontal overflow.
19. Confirm keyboard open/close does not break taps in the memo editor on iPhone/PWA.
20. Verify the required feature migration is already applied before live QA; never rerun the baseline schema for this test.

## Projects / Ops

1. Open Projects/Ops on desktop and mobile.
2. Confirm the Projects tab appears in the desktop sidebar and the mobile bottom nav uses the short `Ops` label without horizontal overflow.
3. Create an hour-goal project with a 400h target and confirm the create/edit modal does not ask for total cost.
4. Confirm the project card shows progress based on logged session hours, not `current_value`.
5. Confirm the project overview card does not show Total Hours, This Week, or Cost metric boxes.
6. Confirm the project overview card shows the sessions count.
7. Start a session, enter target output, refresh the page, and confirm the active session survives as resumable.
8. End the active session with Proof of Work and confirm `duration_minutes` is calculated.
9. Confirm the recent sessions timeline shows date/time, duration, target output, Proof of Work, and completed status.
10. Confirm the project progress bar fills from total logged session hours for the hour-goal project.
11. Create a non-hour project, for example `School Biology` with 12 chapters.
12. Confirm manual progress/current_value controls fill progress using `current_value / target_value`.
13. Start and end a non-hour project session with `progress_delta`, then confirm `current_value` increments.
14. Confirm Project Balance appears in project detail.
15. Add Expense and confirm Spent increases and net balance becomes negative/amber.
16. Add Revenue and confirm Revenue increases and net balance becomes positive/green if revenue exceeds expenses.
17. Confirm recent money entries show date, type, signed EUR amount, and description.
18. Edit and delete a money entry and confirm the balance recalculates.
19. Confirm there are no per-session money fields.
20. Confirm the UI prevents or clearly blocks starting a second active project session while one is already open.
21. Confirm edit/delete project flows work and deleting a project removes its sessions and money entries.
22. Confirm mobile create/edit uses a full-screen editor with visible X, 16px inputs, one scroll path, and no horizontal overflow.
23. Verify the required feature migration is already applied before live QA; never rerun the baseline schema for this test.

## Summary Consistency

1. Log a workout with warmups and working sets.
2. Confirm Training/analysis working-set summaries exclude warmups. Command only shows completed-session counts; it has no set/volume summary.

## Wake Time Action API

1. Call `POST /api/actions?action=wake` with a valid action token and `{"time":"8.37"}`.
2. Confirm the response and Health UI show wake time `08:37` for today's Europe/Rome date.
3. Repeat with `{"wake_time":"08:37"}` and confirm the alias works.
4. Send `{"time":"banana"}` and confirm a clear `400` response.
5. Confirm existing Energy, habits, coffee, water, ADC, and notes remain unchanged.
6. Call without Authorization and with an invalid token; confirm both return `401`.
7. Confirm the existing `/api/actions?action=health` action still accepts `wake_time`.
8. Set yesterday's sleep start to `01:30`, log today's wake time as `09:00`, and confirm today's persisted `sleep_hours` becomes `7.5`.

## Sleep-Start And Habit Action APIs

1. Call `/api/actions?action=sleep-start` with `{"time":"1.30"}` and confirm `01:30` is stored.
2. Confirm omitted `logged_on` assigns a before-noon sleep start to the previous Europe/Rome date.
3. Repeat with explicit `logged_on` and confirm the explicit date is respected.
4. Confirm next-day `sleep_hours` recalculates when a wake time exists.
5. Confirm invalid sleep-start time returns a clear `400`.
6. Call `/api/actions?action=habit` with `{"habit":"creatine","time":"9:37 AM"}` and confirm `09:37`.
7. Call it with `{"habit":"skin","time":"10:45 PM"}` and confirm `22:45`.
8. Use `doccia` and confirm Shower increments.
9. Confirm invalid habit/time requests return clear `400` responses.
10. Confirm both endpoints return `401` for missing and invalid tokens.
11. Confirm legacy numeric/boolean hygiene values still render safely.
12. Confirm Home displays compact habit count/time information.

## Health Sleep And Cleanup

1. Confirm Sleep Hours is display-only in Health.
2. Confirm Wake Time appears above Sleep Start.
3. Confirm Sleep Start says it affects the following morning.
4. Confirm the manual Save/Update Check-In button is absent.
5. Change Wake Time and blur; confirm autosave and calculated sleep refresh.
6. Change Sleep Start and blur; confirm autosave.
7. Set yesterday's Sleep Start to `01:30` and today's Wake Time to `09:00`; confirm today displays `7.5`.
8. Change today's Wake Time to `08:00`; confirm it recalculates to `6.5`.
9. Change yesterday's Sleep Start to `00:30`; confirm today recalculates to `7.5`.
10. Change today's Sleep Start and confirm it does not falsely change today's Sleep Hours.
11. Change Coffee/ADC and confirm immediate autosave.
12. Click Creatine and Skin; confirm immediate autosave and timestamps.
13. Confirm invalid partial time does not save and shows subtle unsaved/error feedback.
14. Change selected dates with pending edits and confirm no value writes to the wrong date.
15. Confirm Energy is not shown in Health or Home.
16. Confirm Brush and Journal are not shown in Health or Home.
17. Confirm Shower, Creatine, and Skin counts/times autosave and reload.
18. Confirm `/api/actions?action=health` defaults `logged_on` to the Europe/Rome date.

## iPhone Safari Basics

1. Open the app on iPhone Safari.
2. Confirm the mobile shell uses the bottom tab bar.
3. Confirm no horizontal scrolling on Home, Calendar, Memos, Projects/Ops, Health, Workout, Finances, or Assistant.
4. Confirm inputs do not zoom when focused.
5. Confirm bottom navigation does not cover primary save buttons.
6. Confirm Calendar status buttons wrap without horizontal overflow.
7. Confirm long labels truncate cleanly in ledger, review archive, and workout history rows.
8. If installed as a PWA, confirm the shell header sits below the iPhone status bar and does not overlap time, Wi-Fi, or battery.
9. Confirm Home cards stack cleanly in PWA/iPhone mode and the overview is visible near the top.
10. Confirm Home has no Recent AI Activity section.
11. Confirm Assistant message scrolling stays inside the chat widget and does not create a long page scroll.

## Desktop / Laptop Layout

1. Open the app on a laptop or desktop viewport.
2. Visit Home, Calendar, Memos, Projects/Ops, Health, Workout, Finances, and Assistant.
3. Confirm no page-level horizontal scrollbar appears on any tab.
4. Confirm any intentional internal scroll areas still work normally.

## Known Non-Failing Build Warning

The production build may warn that one JavaScript chunk is larger than 500 kB. This is currently expected and non-fatal; future tab-level code splitting can address it.

## Private Entry QA (2026-10-02)

- Signed out: LifeOS entry uses the neutral app palette without cyan/glow panels.
- Email/password inputs and both account commands are at least 44px high; tab
  order is email, password, submit, account switch. Focus remains visible.
- During sign-in, fields/account switch are disabled and duplicate submission
  cannot issue another request. A failure announces an alert and preserves input.
- Retry after a failed request enters the existing deep-linked workspace.
- Signup without a session announces email confirmation, returns to sign-in,
  retains email, clears password and does not pretend the user is authenticated.
- Inputs expose email/current-password/new-password autocomplete appropriately.
- Session restoration and lazy workspace loading expose announced status text;
  no new credentials, session tokens or production data are stored by this change.

Automated: `npm run test:ui -- tests/ui/auth.spec.js` (10 cases). Seven entry
captures under `test-results/auth-private-entry-fits-*/private-entry.png` cover
375x812, 390x844, 393x852, 430x932, 1280x800, 1440x900 and 1920x1080. Tests use
the isolated fixture service and abort external requests. They do not verify
production Supabase emails/authentication, password managers or physical iOS.
# Training rest-timer isolation

- Check `docs/QA_WORKOUT.md` owner/lifetime scenarios when changing Training or account routing: stale reads and cancellation must use the initiating account; pending notification setup must stop after account/workout changes, including A → B → A. Logout retains cancel-all/device-detachment ownership.
- Run the coordinator harness and `workout-rest-coordination` browser spec. Unknown initial preferences must stay neutral; saved-set and resume events during a mutation must appear after one readback, with no dropped countdown and no competing mutation until reconciliation settles. Read and mutation failures remain separate.

### Rest notification recovery

- Setup-success/save-failure performs one readback and retains a visible safe save error; a lost response can confirm persisted consent without hiding the failure. Readback failure appears separately. Explicit retry replaces the previous mutation failure.
- Recovery is read-only: no prompt, automatic retry, rollback or unregister. Notification opt-out retains enabled foreground timer and device registrations. Replaced/ended-workout lifetimes never advance another effect or update the new instance.
- Deterministic, real-adapter and browser-fixture evidence and limits: [rest coordination acceptance](qa/workout-rest-coordination.md). Physical iPhone delivery acceptance remains separate.


## Settings privacy, editing and accessibility

Local implementation evidence: [Settings verification](qa/settings-apple-design.md). Run `npx playwright test tests/ui/modern-settings.spec.js tests/ui/profile-photo.spec.js`.

- Fail settings reads: profile/language/switch values must remain unavailable until Retry succeeds; recovery must not write preferences. Switch accounts during Retry and verify isolation.
- Read privacy implications without opening help. Enable notes, turn workout sharing off/on, and confirm retained consent and the hidden-notes explanation. Sharing also gives a place in Rankings, and the text says so.
- Edit username with a keyboard: input gains focus; format and uniqueness failures retain the draft; successful save/cancel returns focus. Save a photo independently, cancel username changes, and confirm the saved photo remains.
- Delay/fail each write: local pending/error/confirmation feedback, rollback, repeated-submit exclusion and photo crop retry must remain correct.
- Check Italian/English at 360, 390, 430, 768, 1024 and 1440px; enlarge text to 200%, test browser zoom, dialog scrolling, press cancellation, reduced motion/transparency and increased contrast. Ensure controls scroll clear of the active-workout dock.
- Manually verify screen-reader error/status announcements and physical iPhone/PWA keyboard/safe-area behavior; fixture passes do not establish those gates.

No schema rerun required for these Settings changes.


Settings visual follow-up: verify the desktop profile column beside the preference groups at 1024/1440px, stacked inset groups on mobile/tablet, the viewer-only pencil that opens the native image picker, custom wrapping language row and full-width mobile privacy explanations. Compare current screenshots in [Settings evidence](qa/settings-apple-design.md); older flat-row screenshots describe the baseline UI.


Settings motion/native-picker follow-up:

- Username must dominate the quiet Edit action; Save/Cancel have short labels and equal proportions at 360px and enlarged text. The public-profile visibility paragraph is intentionally removed.
- The avatar opens an animated viewer. Only its pencil launches the native chooser directly. Cancel the OS chooser without changing the saved photo; select a file and verify crop Save/Cancel, upload failure/retry and confirmed removal. No camera shortcut or intermediate source-selection menu should appear. Test actual iPhone library/camera choices separately.
- The Settings language control is a custom two-option menu: check selection/checkmark, keyboard arrows/Home/End/type selection, Enter/Space, Escape, Tab, click-away, save rollback, reload persistence and viewport fit. Auth's language control remains separate.
- Inspect opening/closing motion and interruption; modal focus/body scrolling must restore after exit. With reduced motion, layout/translation motion should give way to short fades. See [current evidence](qa/settings-apple-design.md).


## Training reliability and Progress

Run the 2026-12-24 checklist in [QA_WORKOUT.md](QA_WORKOUT.md), including one real
offline workout on a phone. The Progress page has its own checklist at the top.

## Floating bottom navigation

See [current bottom-bar verification](qa/apple-bottom-bar.md). On mobile, verify the inset material, five equal destinations and spring-driven selected pill, More focus return, safe-area clearance, and workout resume/update notices above the bar. Test English/Italian, 200% text, reduced motion/transparency/contrast, cancelled navigation, keyboard dismissal and Companion composer clearance. At 768px and wider the existing desktop rail remains. Physical iPhone/PWA acceptance is separate. No schema rerun required.

## Member Progress in Community

- [ ] A profile opens on Workouts; Progress shows the verdicts, Declining included.
- [ ] Opening a page, an exercise and a logged session, then Back each time, returns to the same place.
- [ ] Back from Workouts or Progress leaves the profile in one step.
- [ ] With Workout Sharing off, another account sees neither workouts nor progress.
- [ ] Automated: `tests/ui/community-progress.spec.js`.

## Community Rankings

Follow [QA_RANKINGS.md](QA_RANKINGS.md) after any change to Community, workout sharing, the exercise catalog or
`src/utils/trainingProgress.js`, which Improvement reuses.
