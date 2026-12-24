# Exercise list update: handoff (2026-12-24)

**Status: migration applied to production and code released from `main` on 2026-12-24. Three names wait for answers.**

- Migration: `supabase/migrations/20261224200000_exercise_typed_names.sql`. It adds 4 exercises, reactivates 3 and
  converts 13 typed names for every member. Applied and recorded in the
  ledger as `20261224200000` after a scoped backup outside Git: 113 sets converted, 19 left, nothing else changed.
  Never edit this file again; use a new forward migration.
- Catalog: 238 entries, 125 active. Test: `scripts/tests/test-typed-exercises.js` (part of `test:community`).
- The full inventory (sets, templates, snapshots, unshared workouts) found no names beyond the table below.
- **Waiting for members' answers:** fly, Leg Curl, and whether the shrugs weight is one dumbbell or both. These stay
  as typed. When answers arrive, write a new migration.
  Leg Curl is also in one template and five workout snapshots. Halving weights needs its own yes from the owner.

## What the owner asked

> "add every exercise typed by hand to the standard exercises list. cause most of them are part of my friend's
> schedule. if there is an exercise that is clearly an exercise from the list (like deadlift) then update all
> "deadlift" entries and make them the standard exercise entry."

So: (1) a typed name that clearly is a standard exercise is converted everywhere, for every member; (2) every other
typed exercise gets a new standard entry and is converted to it. This replaces, for this task, the rule in
[EXERCISE_CATALOG_REVISION.md](../EXERCISE_CATALOG_REVISION.md) against rewriting other members' history. It is not yet a
yes to write to production: ask right before that step. (Given and done for the first 13 names.)

## Names found so far

From **shared** workouts only, 2026-12-24. Templates, template snapshots and unshared workouts were not read.

| Typed name | Sets | Proposed target | Sure? |
|---|---|---|---|
| deadlift | 21 | `barbell_deadlift` | Yes, named by the owner |
| adductor | 21 | `machine_hip_adduction` | Yes |
| leg curl seduto / Seated Leg Curl | 20 / 3 | `seated_leg_curl` | Yes |
| lat machine grip pulley | 3 | `pulley_grip_lat_machine` | Yes |
| leg press monogamba | 4 | `single_leg_press` | Yes; inactive today, must be reactivated |
| russian twist | 3 | new `russian_twist`, bodyweight | Yes: the sets have no weight |
| reverse curl cable | 15 | new, cable, biceps | Yes, no cable version exists |
| Fireman Carry | 9 | `farmers_carry` (dumbbells) | Yes, owner; weight typed is one dumbbell; inactive today, must be reactivated |
| schrugs | 9 | `dumbbell_shrug` | Yes, owner; still finding out if the weight typed is one dumbbell or both |
| fly | 7 | pec deck, cable or dumbbell | Owner is finding out |
| dips | 4 | `chest_dip` | Yes, owner |
| piegamenti rialzati | 4 | `decline_push_up` | Yes, owner: feet raised; must be reactivated |
| Leg Curl | 3 | seated or lying | Owner is finding out |
| Partial Pull over | 3 | new, cable, its own exercise | Yes, owner |
| Incline Pistol Pulley | 3 | new, cable, unilateral, weight is the stack number: "Kneeling One-Arm Incline Pulldown" / "Pulldown inclinato a un braccio in ginocchio" | Yes, owner; "Incline Pistol Pulley" must be an alias, so search finds it |

Before this work the catalog had 234 entries, 118 active. Inactive then among the targets above: `single_leg_press`, `triceps_dip`,
`decline_push_up`, `machine_pullover`, `farmers_carry`. Reactivate the ones that are chosen, or the picker will not show them.

The load type matters: it decides how weights are compared in Rankings. Never guess it.

## Traps

- "deadlift" already resolves to Barbell Deadlift by name, yet these sets do not count. The picker saves a typed
  exercise with an explicit **null** `exercise_id`, and `isAuthoredCustomExercise` then keeps it custom on purpose. Adding an
  alias alone fixes nothing: the rows must be updated.
- The identity lives in `workout_sets`, `workout_template_exercises`, `workouts.template_snapshot` (JSON) and
  `community_workout_shares.sets` (JSON). Check that the Community triggers rebuild the shares; do not edit them by hand.
- Converting can put two groups of the same exercise in one workout, with duplicate set numbers. Detect and stop.
- Two members may mean different exercises by one word. Map per member where the answers differ, and make a word a
  global alias only when it is unambiguous.
- The catalog has three generated copies: `src/data/exerciseCatalog.json`, `api/_utils/exerciseCatalogData.js` and
  the SQL. JavaScript and SQL resolution are tested for parity. IDs and slugs never change; applied catalog SQL is
  sealed. Name the new file like `..._exercise_catalog_expansion.sql`, not `..._exercise_catalog_revision.sql`.
- The repository is public: no member names, user IDs or production rows in files, tests or commits.

## Plan

1. **Answers** to the "Ask" rows above.
2. **Inventory**, read-only: all distinct typed names, with set counts and whether weights are zero, over the four
   places above. The owner's permission of 2026-12-24 to use the service key covered only the Rankings check: ask again.
3. **Catalog**: new entries, reactivated entries and aliases in `src/data/exerciseCatalogSource.js` and
   `exerciseCatalogRevision.js`, then the generators in `scripts/tools/`. English and Italian names for each.
4. **Migration**, forward only, one transaction, safe to run twice: catalog rows, aliases, then the conversion. Model:
   `20261109033551_curl_catalog_identity.sql` (locks, pauses only the `updated_at` triggers, restores them).
   Change only `exercise` and `exercise_id`. Stop on any unexpected name, count or conflict.
5. **Picker**: when a typed name matches one standard exercise, offer it first. "Your own" stays possible.
6. **Tests**: parity, conversion on PGlite with invented rows (null IDs, templates, snapshots, shares, duplicates,
   second run), picker browser tests, `test:social-training`, `test:workout`, `test:community`, `test:brain`, build.
7. **Rehearsal** on a scoped backup kept outside Git, as `scripts/tools/prepare-exercise-revision-rollout.js` did.
8. **Production**, only after a clear yes: migration first, then the frontend. Compare set counts and a hash of
   weights, reps, dates and notes before and after. Then check Rankings: the converted exercises must appear.

## Relation to Rankings

[Rankings](rankings-handoff.md) is finished locally and also uncommitted. The two migrations do not depend on each
other. Rankings and Progress count only catalog exercises, so this update changes places: say so to the owner.
