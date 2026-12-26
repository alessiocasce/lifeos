# Community Rankings

Status: built locally, 2026-12-24, not deployed. Checks: [QA_RANKINGS.md](../QA_RANKINGS.md).

**Owner's rule: rank every member against the whole community.** There are no one-against-one comparisons. A first
version was built around them (a barbell, comparison pages, "you 12 weeks ago") and asked members to join; the
owner rejected it the same day and it was removed. Do not bring it back.

This also replaces the XP and league design in [plans/lifeos-rankings](../plans/lifeos-rankings/README.md).

## The page

`/rankings`, its own page, never a Community view. One row of tabs:

| Tab | Address | Shows |
| --- | --- | --- |
| Strength | `/rankings`, `#strength[.relative][.<muscle>]` | Every member; total or per bodyweight, any muscle |
| Consistency | `#consistency` | Every member |
| Improvement | `#progress` | Every member |
| Exercises | `#exercises` | Every exercise, with search, filters and your place |
| Records | `#records` | The best ever of each exercise |

`#lift.<slug>[.<measure>][.all]` is everybody who does one exercise. `#method` explains the formulas.

- The members table has all three results as columns from 768px; phones show the open one.
- Nobody disappears: a member without a result follows the ranked ones, with the reason.
- The title says your place ("You are 2nd of 14"). Your row is blue and stays reachable below 50 rows.
- A row opens that member's profile. Arrows compare with 28 days ago.
- No medals, podium, badges or stat cards.

## Who is included

All members, without joining. Results come only from workouts a member shares: with Workout Sharing off they are
listed without a place. Settings says that sharing also gives a place in Rankings.

## Formulas

All in `src/utils/rankings.js`, pure and deterministic. Counted: working sets of catalog exercises in shared,
completed workouts. **Current** means the last 84 days. Equal shown values share a place (1, 2, 2, 4).
A session above 1.8 times the median of the sessions around it (3 times for reps and holds) waits until another
one comes close. Over 500 kg, 100 reps or an hour never counts.

**Estimated max.** Epley, `weight × (1 + reps / 30)`; sets above 12 reps count as 12.
It only decides the order: weights are always shown as lifted, "32 kg × 8" (owner, 2026-12-24).

**Strength.** On every exercise done by two members or more, each member meets all the others who do it, by that
exercise's own board. `score = (wins + ties / 2 + 1) / (meetings + 2)`. The added win and loss keep one lucky result
from the top. Only the order counts, never the size of the gap. The row shows "ahead x of y times"; with a muscle
chosen it lists the exercises and the place in each, so every score can be checked by eye.

An earlier model (weighted least squares on the logarithm of the weights) was dropped on 2026-12-24 after a check on
real data: a leg press logged at 280 kg by one member and 70 kg by another, on machines with different scales, put
the best leg extension of the group last in quadriceps.

**Per bodyweight.** The same score on results divided by bodyweight. Needs a bodyweight from the last 26 weeks.

**Consistency.** Training days, at most four a week (owner, 2026-12-24), out of four for every full week since the member started, at most
12 weeks and at least 4. The row shows the two numbers that make the score. A training day has 4 working sets or
10 minutes of cardio. Ties go to the longer run of weeks with 2 days or more.

**Improvement.** Median change over exercises with weights, as Progress calculates it, each limited to ±50%. Needs one
exercise done 4 times over 4 weeks.

**Exercises.** Weight: estimated max, heaviest set, per bodyweight. Bodyweight: reps, added weight. Assisted: least
assistance. Hold: time. Cardio and custom exercises are not ranked.

## The price of including everyone

- A place from few meetings says little. The row shows how many there were.
- Who you meet matters: somebody who shares exercises only with weaker members scores higher.
- Machine scales differ between gyms, so a win on a machine can be the machine's.
- Beginners tend to lead Improvement.
- Results are logged by members, not verified; dates can be typed.

## Data

- `ranking_bodyweights`: the optional bodyweight only. Others can read it only while its owner shares workouts.
- `community_rankings` runs with the reader's own permissions, so it never returns more than Community shows. No
  formula lives in SQL. At most the 250 most recently active members.
- Without the migration a development build shows a read-only preview (`src/services/rankingsPreview.js`).
