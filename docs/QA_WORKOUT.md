# LifeOS Workout QA

## Progress page (2026-12-24)

Design and calculation rules: [training-progress.md](specs/training-progress.md).
Automated: `tests/workout/trainingProgress.test.js` (calculations, expected values
worked out by hand) and `tests/ui/training-progress.spec.js` (every control and state,
eight sizes, Italian and English). Fixtures only, never real workouts.

- [ ] The headline counts match the groups. Each change matches the first and last
  sessions listed in the exercise, by the rules in "How this is calculated".
- [ ] The same weight with one rep more or less stays steady. `1 yr` and `All` judge the last
  12 weeks and show the longer change below it.
- [ ] Each row of the overview opens its page. Its count matches the exercises listed there.
- [ ] New bests shows a violet trophy and a green gain. How this is calculated has no period control.
- [ ] Less assistance reads as improving. Cardio, volume and weekly sets are never
  green or red. Warmups never count.
- [ ] 4 weeks, 12 weeks, 1 year and all time change the whole page. The current week
  is lighter and left out of the averages.
- [ ] Charts answer to mouse, touch and drag, arrow keys, Home, End and Escape. The
  page still scrolls when a swipe starts on a chart.
- [ ] Phone: scroll the overview, open a page, then an exercise. Back and the back gesture
  return one step at a time to the same place. Desktop: the overview stays on the left.
- [ ] A session opens its workout, and Back returns to Progress. Edits, deletions and
  sets waiting to sync show at once.
- [ ] No workouts, one workout, only old workouts, a slow or failed load, and a failed
  refresh with old data each say what is known.
- [ ] Physical iPhone: chart dragging, the back gesture and VoiceOver.

## Training reliability, progress and targets (2026-12-24)

Automated: `npm run test:workout`, `test:workout:push`, `test:social-training` and
`tests/ui/training-reliability.spec.js`. Local fixtures and PGlite only.

- [ ] Offline: log sets with no connection. They appear marked as waiting, survive
  a reload, and sync once, in order, when the connection returns. End is refused
  until they sync. A set the server rejects says so and can be edited or deleted.
- [ ] A save whose answer is lost is retried without creating a second set.
- [ ] A set saved while the page is refreshing stays visible.
- [ ] A blank weight is refused; 0 is accepted. 61.25 stays 61.25. A stray character
  does not clear the field.
- [ ] End Workout asks first and warns about an unsaved set. The completed screen
  can reopen the workout.
- [ ] A workout with no activity for 12 hours is not opened by itself. It is listed on
  the start screen with Continue and Finish. Finish uses its last activity time.
- [ ] After a working set, the next set repeats what was just done. After a warmup,
  it still uses last time.
- [ ] Last time finds an exercise older than the loaded history, or says that older
  workouts could not be checked.
- [ ] Templates: target sets, target reps, note and superset save, show in Live, and a
  superset moves to its partner after each set. Renaming to a used name shows an
  error and keeps the form usable.
- [ ] Rest: 15 seconds more or less, sound/vibration switch, and the finished
  countdown clears after a minute. An iPhone in silent mode plays no sound, and
  iOS does not support web vibration.
- [ ] End Workout is fully above the bottom bar in a new workout at 390x844.

Both migrations in the [deployment steps](QA_DEPLOYMENT.md) come before the frontend.

Keyboard usability follow-up: [mobile evidence](qa/mobile-bugfixes-2026-11-19.md).
While training, open Exercise → Choose another exercise and type. Search/filter/
Close must share a compact row; the results must occupy at least two thirds of a
360px visible viewport with 44px-or-larger selection targets. Check scrolling,
category selection, custom-name creation and one-tap selection with the keyboard
open. A visible search box alone does not pass this check. No schema rerun required.

Current local Manage editor revision and focused evidence:
[existing-template editing](qa/training-manage-apple-design.md). This supersedes
older Manage edit/save/control expectations below; the overall feedback-batch
validation remains deferred at the user's request.

## Modernization acceptance (local evidence 2026-11-08; released 2026-11-09)

Current branch review supersedes older UI expectations below. Verify:

- Barbell Curl uses only the existing EZ UUID in the picker. Owner-confirmed retired
  UUID/text records reconcile without changing performance fields; Last Time combines
  the confirmed history. Other curls remain separate. See release readiness report.
- Warmup is outside More options. Failed saves retain it; successful saves reset it
  OFF and prepare working numbering/targets. RPE/notes clear only on success.
- Completion uses saved appearance, a back arrow before Back to training, compact
  overview, read-only summary and explicit Save as template. No View history action.
  Duplicate taps are locked, failures retry the same partial template, and Back
  acknowledgement survives reload for the same user/workout.
- History All/Week/Template filters query bounded server pages, including older
  workouts beyond the first 25. Monday-based weeks preserve multiple sessions per
  date. Opening/editing a filtered older session must update its details immediately
  without changing the active Live session or its draft.
- PWA rest timer and notifications default OFF independently. Validate 15–300 seconds,
  deadline restoration, normal/amber/red thresholds, save-only start, replacement,
  cancellation and completed-workout isolation. No WhatsApp alert may be enqueued.
- Settings preference changes autosave; profile username saves explicitly; photo
  saves immediately. Test account changes, failed writes and keyboard restoration.
- Shared LifeOS confirmation dialogs cover deletion/discard. No native confirm/alert
  remains in application JSX. Normal browser unload protection remains permitted.
- Resume dock must not cover an available PWA update prompt. Actual A→B worker
  activation stays blocked during active Training and preserves storage/other tabs.

See `docs/audits/LIFEOS_UI_UX_MODERNIZATION.md` for exact commands, results and
screenshots. Tests use isolated fixtures, never production workout records.
The modernization and later rest coordinator are released; see [current source/deployment status](../PROJECT_CONTEXT.md). Oracle activation is recorded in [WORKOUT_WEB_PUSH.md](WORKOUT_WEB_PUSH.md); its current health was not rechecked here. Physical iPhone acceptance remains pending. No schema rerun required for the coordinator.

## History design review - approved for release

The local mockup-driven UI defaults to three compact collapsed exercise cards in
the visual fixture. Summaries expose only saved exercise identity/order and set
count. Read-only date is text, with no completion/Community/details controls.
Edit opens title/date in place without focusing the keyboard. Done editing alone
saves header corrections; there is no Save changes action. Name/date drafts
survive exercise switching and set saves. A dirty inline set requires Save set
or Cancel before continuing. Exercise context Back returns to workout editing,
not History, and preserves the workout draft.
The selected set form is immediately under that saved row; warmup is a checkbox,
RPE is a compact select retaining fractions, and notes remain optional. Exercise
deletion lives behind its overflow control and still invokes the atomic RPC.

Focused specs: training-history-design, training-history and workout-continuity.
Capture 390x844 read-only, workout edit, expanded exercise, Set 2 edit, Add set,
and long-detail bottom. Check 375/430 overflow, saved accent, native date field,
Save/Cancel clearance above the opaque dock, dirty/failure behavior and unchanged
completion/IDs. No database, catalog, auth, Community sync or portal changes.
Local fixtures only; owner approval received for the targeted release. No physical iPhone
acceptance is claimed.

## Unified edit session and completion review

Run training-edit-session.spec.js, training-completion.spec.js and the existing
History/design/continuity specs using the isolated UI QA server. No production
workout writes. Verify name/date -> set edit/save -> another exercise -> Done;
name/date remain unsaved until Done. Failed Done retains both values. Dirty
inline sets cannot be silently discarded by Done. Leaving History or the app
tab opens one custom Discard changes dialog: Keep editing/Escape preserve drafts,
Discard changes resumes the requested navigation. Hard reload/close protection
remains the browser's beforeunload prompt, which cannot be replaced safely.

Delete workout/set/exercise uses ConfirmationDialog: Cancel receives focus,
Escape cancels, backdrop never confirms, mutations lock repeated submissions,
and failures stay visible without closing the dialog. Existing atomic deletion,
ownership and concurrency APIs are unchanged.

End failure must keep the active logger with no success hero. Successful End
opens completion at scroll top. Check short/24-set summaries, warmups, recorded
RPE/notes, singular counts, Back to training without any creation, and View
history selecting the completed workout. Mixed/custom/bodyweight/per-implement
or machine-display sets omit aggregate volume; total_external bilateral loads
sum recorded weight * reps. Missing/invalid or >12h duration is omitted. A valid
duration is displayed in whole elapsed minutes. No gamification or rest timer.

Captures at 390x844 are under test-results/training-final-confirmations:
unified draft, discard/delete dialogs, short/long completion and bottom clearance.
375/430 overflow and seven WebKit cases also pass. Physical iPhone toolbar,
keyboard and installed-PWA acceptance remain pending. No schema rerun required.

## Corrective Recovery (2026-11-03)

See `TRAINING_CORRECTIVE_RECOVERY.md` for the requirement audit and release evidence.
History uses 25-session keyset pages and Load older workouts, never an unlimited
joined fetch. Check failed-page retry and edit access beyond 25, including a saved
active session outside page one. Loaded page depth survives in-app revalidation.
View in Community, tab navigation and browser Back must honor dirty History forms.
Exercise removal is one invoker/RLS RPC with expected timestamps and membership;
an injected deletion failure must roll back both private sets and projections.
Apply only the forward workout_history_atomic_delete migration before deploying.
No full schema rerun. Original set times and completion remain unchanged; new
historical sets use noon UTC on the recorded date. Do not use production workouts
as UI fixtures. Physical Safari/PWA cold launch and toolbar acceptance remain open.

## Active Training Reference (3 November)

See TRAINING_ACTIVE_RELEASE.md. Verify user-specific accent, session-only details,
confirmed deletion, separate End, selected-exercise draft isolation across reload,
template-plan/catalog sheets, collapsible full Last time, steppers, fractional/clear
RPE, optional set notes and selected-exercise sets. Manage starts with the library,
not every editor. Historical notes remain; rest UI/scheduling are retired, not hidden.
Use training-active.spec.js plus the adapted focused CRUD/History/continuity cases.

## Persisted Templates and Icon Artwork

- Live shows exactly the saved templates in loaded order: verify zero, one, three
  and ten. Mockup names must never appear unless the user saved those names.
- Zero templates: Create template opens Manage with a blank name. Save, rename,
  delete and reload: Live reflects real records. An incomplete plan opens Manage
  and creates no session. Never modify production templates just for visual QA.
- Inspect all twelve curved icons at 390px and larger widths; verify distinct
  front/back torso and legs, arms, calves/core, full body, gloves and dumbbell.
  Picker labels, selected borders and live color preview must work. Save/reload
  retains color_key/icon_key. No database migration or source-record rewrite.
- Focused coverage: training-live-manage, training-templates, training-history and
  workout-continuity Playwright specs. Preserve the approved layout and real PWA
  draft/rest lifecycle. Browser emulation does not prove physical iPhone behavior.

## Approved Training Visual Reference

Training start state must follow the attached iPhone reference: one column,
framed blue-icon/LIVE introduction, Templates heading, tinted icon tiles and
chevrons, and dark secondary empty-workout card. No two-column grid or invented
exercise counts. Suggested palette is red/blue/purple/amber/green, but valid saved
preferences win. See TRAINING_VISUAL_FIDELITY.md and training-live-manage.spec.js.
Compare actual screenshots at 390/768/1024/1440; passing tests alone is not fidelity.
Check the empty action remains reachable below the fixed mobile dock by scrolling.
No schema rerun required.

## Automatic Community publication

Completed History detail exposes only View in Community when globally shared.
No manual preview/publish/revoke controls remain. New accounts default sharing ON,
notes OFF. Authored public profiles are required. Settings explains historical
publication and the opt-out. OFF hides all shares, ON restores eligible history;
notes ON includes past notes, OFF removes them. Source edits refresh, reopen/delete
withdraw, completion republishes. Verify History/Live drafts, prefills, warmups
and rest timers remain intact. See docs/COMMUNITY.md for production role QA.

## Catalog V2 / Modal Picker (2026-10-30)

Verify 126 active entries, including the Glutes and Cardio filters added on
2026-12-24. Exercise opens a full-width mobile sheet or desktop dialog.
Search both languages and old unambiguous names; rows use current locale and
canonical IDs. Check Arrow/Enter/Escape, focus return, inner scrolling and Other.
Cancel must preserve the complete existing set draft. Explicitly null custom IDs
must not be inferred, and inactive recent IDs must not reappear as active choices.
Boxing saves without external load (zero) using the existing reps/set model.

Run `tests/ui/exercise-picker.spec.js` at its four scoped viewports, plus focused
Training History/prefill/rest/template/continuity and social-language cases.
`test:social-training` checks all 29 owner mappings, exact timestamp/field/snapshot
preservation, idempotency, SQL/JS alias parity, immutable IDs and other-user safety.
See EXERCISE_CATALOG_REVISION for the restricted backup and targeted rollout.
Production revision `20261030105557` passed owner mapping, checksum preservation
and rollback-only two-user RLS checks. Device keyboard/safe-area behavior and
physical WhatsApp rest delivery still require owner acceptance.

## Social Training Foundation (2026-10-29)

Catalog-first selection supports bilingual names, muscle filters, recent choices
and keyboard Enter/Tab/arrows/Escape. Other/Altro keeps custom movements private
with a null canonical ID. Legacy text stays unchanged; only exact unambiguous
aliases map. Last Time/grouping/prefills and timer numbering use canonical IDs
with conservative legacy fallback; warmups remain separate.

Run `npm run test:social-training` and `tests/ui/social-training.spec.js`, plus
targeted Training History, prefill/rest and session-switching cases. Check at
390x844: select a canonical exercise, edit load/RPE/notes, visit Settings, switch
Italian and back, return Live and reload. Preserve the entire draft and session.
History should localize known exercise labels, never authored workout names/notes.
Custom labels stay authored. Switch accounts: language and private data must not
cross users. Missing profile does not block Training. Sharing switches expose no
workouts yet. Rest/Companion owner-only APIs remain restricted to the configured
owner; this feature does not provision WhatsApp for other users.

Production schema has both targeted migrations:
identity `20261029211252`, catalog `20261029211303`. See
`SOCIAL_TRAINING_FOUNDATION.md` for exact rollout and privacy boundaries.
Production rollback-only role/fixture smoke passed separately from local browser
QA. No physical iPhone verification is claimed; see SOCIAL_TRAINING_DEPLOYMENT.

## Prefill / Rest Timer (2026-10-04)

Select a suggested exercise or press Enter/Tab after typing it. Only empty
weight/reps use the matching historical warmup/working set. Confirmed save
prepares the next historical set, or repeats the saved load/reps if absent.
Every save clears RPE and notes. Manual fields, reload and History remain intact.
Rest controls sit in Live: explicit opt-in (OFF default), 15–900 second duration,
cancel. Changing duration affects the next save only. Preferences are user-scoped
in Supabase, not semantic memory or browser credentials.

Apply `20261004134735_workout_rest_timer.sql` before deploying. Successful set
insertion attempts durable scheduling; timer failures cannot roll back the set.
Protected subtransactions also restore the prior timer on replacement failure;
local fault injection covers this. Failed set inserts cannot queue one. The PWA
countdown is timestamp-derived and never sends the alert. Bridge polling does;
60-second polling can add roughly a minute of normal delivery latency. Five-minute
expiry prevents long-offline gym alerts. Physical delivery is not exactly-once.
Cancel/OFF/end/delete cannot unsend a bubble already handed to WhatsApp.

Focused automation: `npm run test:workout:rest`, `npm run test:workout`,
`npx playwright test tests/ui/training-prefill-rest.spec.js tests/ui/training-history.spec.js`.
The new timer script executes actual migration/triggers on isolated PGlite, plus
outbox claim/ACK/provider mapping and non-ownership tests. Browser API fixtures
test UX only, not actual WhatsApp or Supabase authorization.

After deploy: enable 120 seconds, log a warmup/working set, lock/close LifeOS and
verify the WhatsApp bubble arrives. Save another set early: only the latest alert
should arrive. Change duration during rest: old due time stays fixed. Test OFF,
Cancel, End and Delete before expiry. Simulate bridge offline beyond five minutes:
alert expires, not delivered. Verify a pending Brain clarification retains ownership
after a rest alert. Confirm Live/History and iPhone draft recovery still work.

## Historical Workout Editing and Dock QA (2026-11-03)

Completed sessions remain completed while being corrected. Reopen is not part
of Training. History opens read-only and shows Edit workout/Delete workout;
exercise groups come only from saved sets. In edit mode, one control expands an
exercise's set edits, add-set and delete-exercise actions. Add exercise is an
explicit catalog choice and does not alter the template or snapshot. New sets
are timestamped at noon UTC on the workout's recorded date. Existing set IDs,
canonical identities, notes, fractional RPE and `ended_at` must be preserved.
Existing Community triggers refresh or withdraw the projection; notes visibility
continues to follow the user's separate notes-sharing preference.

The mobile nav/resume docks are portaled to body to escape transformed ancestors.
Automated dock tests inspect dock bounds against `visualViewport` at cold load,
scroll top/middle/bottom, viewport resize and a transformed-root fault injection.
History detail scroll is independent: each detail opens at top; Back restores the
list's previous offset. Manage exercise rows keep their number, name and options
button on one compact row.

Focused checks: `npm run test:workout`, `node scripts/tests/test-workout-history-db.js`,
`node scripts/tests/test-workout-mutation-guards.js`, and Playwright specs
`training-history.spec.js`, `workout-continuity.spec.js`, and
`dock-long-scroll.spec.js`. Run with Chromium and WebKit when installed. Browser
emulation does not prove iPhone Safari toolbar behavior or standalone cold launch.
No schema rerun required.

Manual after deployment: open a completed workout in History; correct its name,
date and a set; add/remove a set and an exercise; confirm `ended_at` and history
date remain unchanged. Check the public projection only for the owning test
account and verify private notes remain hidden. On iPhone, scroll History through
top/middle/bottom, change Safari toolbar state, open/close a sheet and keyboard,
and repeat in standalone PWA. Confirm dock stays at usable viewport bottom and
Home-indicator inset is clear. These iPhone checks require a physical device.

## Training Setup / Templates Checkpoint (2026-10-01)

Setup and template management use unframed rows, readable labels and 44px
controls. Exercise actions sit below the name instead of squeezing four buttons
alongside it. Existing service contracts and immutable session snapshots are
unchanged. Template saves disable other template controls and panel dismissal;
delete confirmation explicitly preserves workout snapshots. Failed session
starts now show an alert even when no active logger exists.

`tests/ui/training-templates.spec.js` adds twelve isolated browser cases covering
template start, warmup/working-set numbering, reload and snapshot preservation;
template/exercise CRUD, notes, reordering and compaction; failed creates/deletes;
failed exercise edits; delayed-save dismissal protection; failed/duplicate session
starts; and setup/management screenshots at the seven required sizes. Mobile
checks require Add exercise to scroll clear of bottom navigation.
Run `npm run test:ui` and `npm run test:workout`.

Manual checks still required: production template ordering under Supabase/RLS,
real iPhone keyboard/lock/background/process eviction, and PWA update delivery.
Browser fixtures do not substitute for those checks. No schema rerun required.

## Training interface (2026-10-01)

Training is the central mobile destination. Command, Projects and Companion stay
primary; Health, Calendar, Memos, Finances and sign-out live in More. Desktop uses
a labeled rail. A live workout has a Resume dock outside Training.

The active logger precedes template/history controls. Weight/reps are primary;
warmup is a checkbox and RPE/notes expand independently. Confirmed saves show the
last set and preserve the next draft. Previous performance remains available,
now showing full Last Time sets, warmups, RPE and notes instead of live analytics.

`npm run test:ui` checks seven mobile/desktop sizes, overflow, Resume navigation,
save/edit/delete/end and continuity. Screenshots are written under ignored
`test-results/training-layout-*/training.png`. The browser QA server uses an isolated
Vite cache so the SSR harness cannot invalidate its dependency graph.
Physical iPhone keyboard behavior and process eviction remain manual QA.

## Training continuity (2026-09-28)

`lifeos:training:v1:<user>:draft:<session>` stores a bounded, validated exercise,
weight, reps, RPE, warmup flag, notes and set number. Inputs are persisted
synchronously; records expire after 36 hours. The next set number is reconciled
with returned server sets. Confirmed saves retain exercise/weight, clear reps/notes,
and persist the next draft. Failed saves keep all input. This is not an offline
write queue and never automatically resubmits a set.

`lifeos:training:v1:<user>:workspace` remembers tab and selected session. A root
launch resumes Training only when it was the last workspace and the saved session
is still live in the authenticated server response. Explicit paths, browser back,
and navigation during loading win. End/delete clear that session's draft; sign-out
clears only that user's Training keys. Unavailable device storage is reported.
Same-user auth refresh retains the mounted UI. Visible resume (after 60 seconds)
and reconnect refresh sessions without discarding the current draft. A cold offline
launch still needs server session confirmation before rendering the logger.

Pull-to-refresh defers a service-worker update during active training, even after
a set was saved. It also retains the existing unsaved-work protection.

Run `npm run test:workout` for SSR/storage policy checks and `npm run test:ui`
for the real App/Provider browser journeys against isolated test services.
Install the pinned browser once with `npx playwright install chromium`.
The QA fixture API is only substituted by `scripts/serve-ui-qa.js`, not production.

Physical iPhone QA still required: select Barbell Curl, enter 25 x 8, save,
background/lock/reopen, enter another unsaved draft, force process eviction,
reopen, confirm context, then end the session. Browser page reload proves reload
recovery, not iOS storage retention or OS eviction behavior.

## Reliability Checks

Keep Workout open across Europe/Rome midnight: today's filter and an untouched new-session date should advance, not remain at module-import time or UTC yesterday. Existing edits remain attached to their session. In MCP, request a workout above the serializer cap and verify actual returned set counts and truncation flags. With null/empty or old sleep, intelligence must report unknown recovery rather than fake zero-hour sleep; a real logged zero remains valid data. Run `npm run test:mcp` and `npm run test:reliability`. See [release limitations](RELIABILITY_RELEASE.md) for live/browser QA not covered by those tests.

Run `npm run test:workout` after changing Workout rendering or local-day propagation. It renders the real lazy-loaded tab against empty, loading, stale-selection, active, ended, template, and historical-data fixtures. The Rome-local day returned by `useLocalDay()` must be passed into child controls; file-level Workout helpers must not read a removed module-global `today` value.

Run after verifying the required workout objects and signing in with a Supabase-backed account. Apply only an authorized missing forward migration; do not rerun baseline SQL on production.

## Session Flow

1. Open Workout with no active session and confirm `Start Workout` is the first visible card.
2. Confirm template starts are primary and `Start Empty Workout` remains available.
3. Start a workout and confirm the active command header shows the workout name, LIVE status, date, and visible End Workout button.
4. Confirm End Workout is visible without scrolling or opening another panel.
5. End the workout and confirm set logging/editing is blocked.
6. Confirm the active command header changes to complete and set logging is blocked.
7. Open History and confirm completed workout editing does not change completion.
8. Delete only from the explicit confirmation flow and confirm other history remains.

## Template Persistence

1. Create a template with at least three ordered exercises.
2. Start a workout from the template.
3. Confirm the new workout stores `template_id` and an ordered `template_snapshot`.
4. Confirm no `workout_sets` are created automatically.
5. Confirm Exercise Plan shows the snapshot exercises in template order.
6. Refresh `/workout` and confirm the same active workout and Exercise Plan return.
7. Background the iPhone/PWA for at least 10 minutes, reopen it, and confirm the plan still appears.
8. Edit or delete the original template and confirm the active workout snapshot remains stable.
9. Confirm old and empty workouts without a snapshot still load normally.

## Exercise Suggestions

1. Focus the Exercise field and type part of a template exercise name.
2. Confirm suggestions include current snapshot exercises.
3. Confirm suggestions also include exercises from other templates and prior logged sets.
4. Tap a suggestion and confirm it fills the Exercise field and recalculates the next set number.
5. Type a new exercise name and confirm it can still be saved.
6. Confirm the suggestion list has no horizontal overflow on iPhone.

## Normal Set CRUD

1. Log a working set with exercise, weight, reps, blank RPE, and optional notes.
2. Confirm no Date field is required and the set uses the current timestamp.
3. Confirm the row displays `Set 1` and `RPE --`, not `RPE 0`.
4. Log another working set for the same exercise and confirm it displays `Set 2`.
5. Edit weight, reps, RPE, warmup status, and notes; confirm blank RPE remains blank/null.
6. Delete a set and confirm the current session log updates.
7. Confirm only the current active workout's sets appear; `Other Sessions` is absent.

## Warmup Numbering

1. Enable Warmup and confirm the next-set display shows `W`.
2. Log two warmups for one exercise.
3. Disable Warmup and confirm the next-set display immediately becomes `Set 1`.
4. Log two working sets and confirm display order is `W`, `W`, `Set 1`, `Set 2`.
5. Toggle Warmup on and off repeatedly and confirm `1001`, `1002`, or other offset values never appear.
6. Edit a working set into a warmup and confirm it displays `W`.
7. Edit a warmup into a working set and confirm it receives a non-conflicting normal number.
8. If an old non-warmup row has `set_number >= 1000`, confirm it displays with a repaired normal set label.

## Active Workout Noise

1. Confirm legacy Start/Pause/Reset timer controls are gone; current rest settings/countdown remain in the session header.
2. Confirm PR flags such as `SET VOLUME`, `SESSION VOLUME`, `WEIGHT`, and `REPS` do not appear near active sets.
3. Confirm active workout set/volume summaries are absent.
4. Confirm exercise group subtitles such as `3 working / 1 warmup / 810 volume` are absent.
5. Confirm Previous is either absent or shows only compact Heaviest and Est 1RM values.
6. Confirm Exercise History/analysis is not shown in the active workout flow.

## Template Management

1. Open `Manage templates`.
2. Create, rename, and delete a template.
3. Add, edit, delete, and reorder template exercises.
4. Confirm blank names and duplicate names show clear validation errors.
5. Confirm deleting a template does not delete completed workout sessions or their snapshots.
6. Confirm another user cannot see the template or exercises.

## Mobile / iPhone

1. Open `/workout` on iPhone Safari or the installed PWA.
2. With a LIVE workout, confirm there is no blank space between the LifeOS shell header and Workout content.
3. Confirm the active workout command header stays in normal flow and does not overlap Exercise Plan or Set Logger.
4. Scroll up and down and confirm no Workout content is hidden behind the command header.
5. End the workout and confirm the completed header does not overlap Logged Sets.
6. Confirm End Workout is immediately visible and thumb-friendly when the Workout tab opens.
7. Confirm Exercise, Weight, Reps, RPE, Notes, and Save controls fit without horizontal scrolling.
8. Confirm inputs do not zoom when focused.
9. Confirm Save Set / Save Warmup remains above the bottom navigation.
10. Confirm logged set edit/delete controls remain tappable.
11. Refresh and background/reopen the app during a live template workout and confirm the active session and plan persist.

## Training History and Dock Regression (2026-11-03)

The `training-history.spec.js` suite checks previous-performance display and
completed History editing without changing completion time, plus failed session
deletion/retry. History selection is browse-only and never switches the active
Live workout. Session deletion remains confirmed and owner-scoped.

Exercise suggestions are ordinary labeled buttons, not a fake ARIA combobox.
From a focused Exercise input with matches, ArrowDown enters the first suggestion
and ArrowUp the last. Within suggestions, arrows/Home/End move focus; Enter/Space
selects and returns to input. Escape closes without changing text; leaving the
group closes it. Pointer selection still works. Rows and Performance detail use
44px targets. No delayed blur timer can dismiss a keyboard-focused suggestion.

`tests/ui/training-history.spec.js` verifies History browse/edit behavior,
completion preservation, and list/detail scroll independence. Run
`npm run test:ui -- tests/ui/training-history.spec.js` and `npm run test:workout`.
This is isolated browser evidence, not physical iPhone or production Supabase QA.

## Training Live / Manage Release

See TRAINING_PROFILE_RELEASE.md for focused QA and migration order. Live now has
five suggested setup cards plus persisted templates; examples cannot start until
their real exercises exist. Manage owns template CRUD/color/icon/order. Verify
Live -> Manage -> History -> Live preserves the active full draft and timer.
Run training-live-manage, training-templates, training-history,
training-prefill-rest and workout-continuity Playwright specs for this surface.
# Corrective Training / PWA QA (2026-11-03)

See `PWA_TRAINING_CORRECTIONS.md` for the focused commands and two-build update
harness. Check immediate new-template appearance; 1/2/5/10/20-exercise compact
sheets; repeated Close/Escape, reduced motion, keyboard/safe-area sizing and no
automatic focus on editable inputs. Tap different positions in Weight/Reps and
verify end caret without breaking keyboard selection. New RPE is only None and
integers 6-10; editing old 7.5 preserves it until an explicit change.

Untouched prefill is clean, manual edits survive per-exercise switches/reload,
and End Workout never asks to discard or saves a phantom set. Confirm updates
are blocked during a live workout, including on other app tabs; after ending,
Settings update changes the running build ID and retains user storage.
That corrective slice did not change rest-timer behavior or production records; the separate PWA rest timer is now implemented. Physical iPhone
Safari/installed PWA and installed desktop PWA still need device acceptance.

## Floating sheets and picker navigation

Run `training-navigation.spec.js` for first-shell/tab dock measurements at
375/390/430, floating outlines, 01 numbering, plan/catalog Back + scroll restore,
and name-only empty workout creation (Rome midnight, failure/cancel/double-submit).
See TRAINING_NAVIGATION_QA.md. Safari toolbar collapse and standalone cold launch
remain physical acceptance; synthetic viewport changes are not device proof.
# Rest-timer owner and lifetime guards

- Run `npm run test:workout:rest-adapter` for production and fixture expected-owner reads, captured bearer credentials, workout-specific cancellation, logout cancel-all compatibility, and notification effect-stage guards.
- Run `npx playwright test tests/ui/workout-push.spec.js tests/ui/workout-rest-lifetime.spec.js` for existing timer settings/countdown/reconnect and an account A → B → A notification action held across the switch. The old action must neither register nor persist consent after returning to A; the new view must remain free of old errors.
- Repeat with workout changes during permission/configuration/subscription waits. An already sent request can finish; the next effect stage must not start. Switching views alone does not cancel a persisted timer.
- Keep logout responsible for cancel-all and device detachment. Foreground timers, saved notification consent, absolute server deadlines and network-independent push display remain unchanged. Browser checks do not establish physical iPhone delivery. No schema rerun required.

## Rest-timer coordination

- Run `npm run test:workout:rest-coordinator` for initial failure/retry, immutable confirmed snapshots, strict preference validation, old-read invalidation, coalesced refreshes during save/cancel, busy mutations through readback, failed readback after acknowledged writes, disposal and A -> B -> A. Refresh errors retain confirmed facts; successful refresh does not erase a mutation failure.
- Run `npx playwright test tests/ui/workout-rest-coordination.spec.js` for neutral unknown preferences and saved-set/focus/online events during a held duration save. Exactly one fresh read follows; controls stay disabled until readback, then the saved-set countdown appears. Initial read and attachment must still work under React StrictMode effect replay.
- Notification permission stays in the direct control-handler path. No automatic write retry or reconnect is introduced. Setup-success/save-failure reconciliation is implemented; follow the notification partial-save recovery checklist and acceptance evidence below.

## Notification partial-save recovery

- Enable or reconnect notifications with setup succeeding but preference persistence failing. Keep the prior confirmed preference until one forced readback completes; show the notification-save failure throughout. Controls stay busy through readback.
- Lose the save response after persistence: readback may show notifications enabled while the save failure stays visible. A focus/online refresh clears only a read failure. Retry by explicitly enabling/reconnecting.
- Fail readback too: show separate save and read alerts, retain confirmed preferences/countdown, and leave the device registered. Confirm no permission prompt, rollback, reconnect or write retry occurs during recovery.
- Turn notifications off: foreground timer and current/other device registrations remain intact. Switch account/workout or end the workout during setup/save/readback: old lifetime cannot publish or start the next stage.
- Check both alerts and accessible retry controls at 360, 390, 430, 768, 1024 and 1440px; scroll within the sheet when necessary. See [acceptance evidence](qa/workout-rest-coordination.md).
