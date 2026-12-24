# Training Progress page

Status: implemented, 2026-12-24. It replaces the first Progress view released in `dcbbf75`.
Checks: [QA_WORKOUT.md](../QA_WORKOUT.md).

## Purpose

After a workout, answer in this order:

1. Am I getting stronger, and on which exercises?
2. What does one exercise look like over time, and what is my best?
3. Am I training as often, and as much, as before?
4. Where do my sets go?

Everything else is left out. See [Left out on purpose](#left-out-on-purpose).

## Directions considered

| Direction | Good | Bad | Decision |
| --- | --- | --- | --- |
| Card dashboard: totals, chart and tiles | Familiar | Every number has equal weight; kilos of different exercises get added together | No |
| One exercise at a time, chosen from a menu | Big chart | Hides whether training works overall; one more tap per exercise | No |
| **Exercise ledger**: every exercise with its own small chart and change, opening into detail | Answers question 1 at a glance; compares without mixing units | Needs a careful row | **Yes** |

## Data

- Source: the signed-in user's `workout_sets` joined to `workouts`, through `workoutSetApi.history()` and existing row-level security. Newest 20,000 sets. No new table, column, endpoint or migration.
- Workouts already loaded in `LifeOSContext` replace their rows, so edits and sets waiting to sync show at once.
- Counted: working sets with a positive number of reps, a finite weight, an exercise name and a date up to today (Europe/Rome).
- Not counted: warmups. They are preparation.
- One **session** is one exercise on one calendar day. Two workouts on the same day are one session.
- Exercise identity and load type come from `exerciseResolver.js` and `trainingMetrics.js`. There is no second set of rules.

## Period

`4 weeks`, `12 weeks` (default), `1 year` (52 weeks), `All`. A period is that many **complete Monday to Sunday weeks plus the current week**. One control applies to the whole page. Narrow screens use the short names `4 wk`, `12 wk`, `1 yr`, `All`. The choice is kept for the browser session.

The current week is never averaged. It is incomplete, so it would always look like a drop.

## What each exercise measures

`reps` stores minutes for cardio and seconds for holds.

| Kind | Main measure | Better | Also shown |
| --- | --- | --- | --- |
| Weight | Estimated 1RM of the best set | Higher | Top weight; volume |
| Bodyweight | Most reps in a set | Higher | Total reps |
| Bodyweight with added weight | Added weight | Higher | Reps on the top set |
| Assisted | Assistance | **Lower** | Reps on the top set |
| Hold | Longest hold | Higher | Total time |
| Cardio | Minutes in the day | No judgement | None |

- **Estimated 1RM** is Epley, `weight × (1 + reps / 30)`. A single rep counts as its own weight, because it is already a one-rep max. Above 12 reps the estimate is rough, and the page says so under the chart.
- **Volume** is `weight × reps` summed for one exercise in one session. It is never summed across exercises: a dumbbell is logged per hand, a machine shows its own scale and assistance is subtracted. Volume has no good or bad colour, because more is not better by itself.
- An exercise in the weight group whose sets are all 0 kg is measured in reps.
- A bodyweight exercise is measured by added weight when any of its last 3 sessions had some. Otherwise it is measured in reps, and older weighted sets are left out because fewer reps with more weight is not a decline.

## Improving, steady or declining

Compare the **start** and the **end** of the period, not two single days:

- 6 or more sessions: the median of the first 3 against the median of the last 3.
- 4 or 5 sessions: the mean of the first 2 against the mean of the last 2.
- Fewer than 4: no verdict. The exercise is listed under "Too early to tell".
- Last trained more than 12 weeks ago, or before the period: no current trend. The exercise is listed under "Not trained recently". Its detail still shows the numbers.

The median ignores one unusually good or bad day, and one typing mistake.

| Measure | Change needed |
| --- | --- |
| Estimated 1RM, top weight | 2.5% |
| Reps | 1 rep |
| Added weight, assistance | 1 kg; if the weight is steady, 1 rep on the top set |
| Hold | 5% |

A smaller change is "Steady". The change is shown as a percentage for weight and in its own unit otherwise, because a percentage of 3 reps or of an assistance stack misleads.

## New bests

A session is a new best when it beats every earlier session of that exercise. The first session is a starting point, not a best. "New bests" lists the newest one per exercise in the period, with the best from before the period when there is one.

**Heaviest by reps** is the heaviest set of at least 1, 3, 5, 8, 10 and 12 reps, over all time.

## Training weeks

- **Days a week**: different days with a working set, cardio included.
- **Sets a week**: working sets, cardio excluded.
- Both are averages over the complete weeks of the period, counted from the first logged week. A new user is not averaged over weeks before they started. Weeks without training count as zero.
- "Before" is the equally long period just before. It appears only when the log covers all of it.
- **Sets by muscle** uses the same weeks. Each set counts once, for the main muscle in the catalog. Custom exercises are "Other".

## Unusual entries

When one session is more than 1.8 times the median of the others, with at least 4 sessions, the detail says so and links to the workout. Nothing is hidden or corrected.

## Page structure

### Narrow (content under 860px)

Single column, 18px page gutters, 40px between sections:

1. Period control.
2. Headline, 24px/650: "5 of 8 exercises improving". One 14px muted line: the other counts and what is compared.
3. Ledger, grouped Improving, Steady, Declining, Cardio, Too early to tell, then "Not trained recently" (closed). Five rows per group, then "Show N more". A group is never hidden to make the page look better.
4. Training weeks.
5. Sets by muscle.
6. New bests, 5 rows, then "Show N more".
7. "How this is calculated", closed.

A row opens the exercise in place of the overview, with Back at the top. The browser's own back gesture also closes it. Scroll position and focus return to the row. The Progress tab always starts at the overview; a reload, or Back from a workout, keeps the exercise open.

### Wide (content 860px or more)

- Headline left, period right, on one line.
- Two columns, 5fr and 8fr, 28 to 40px gap, over the full page width (1536px at most). Left: ledger and New bests. Right: the selected exercise on a `#15181c` surface, 16px radius, 28px padding.
- Below: Training weeks (8fr) and Sets by muscle (5fr).
- The first exercise is selected on arrival. A row changes the panel without moving the page, unless the top of the panel is out of view: then the page moves to it. The panel stays in view while a longer list scrolls.

### Ledger row

64px minimum. Grid: name `1fr`, chart 64px (44px on the smallest phones, 160px on tablets, 56 to 72px in two columns), change 104px, 12px gaps. Hairline above.

- Name 15px/550, wraps to as many lines as it needs. Below, 12.5px: the latest day and its top set.
- Small chart: line 1.75px, dot on the latest session, same vertical scale rule as the main chart. Above 24 sessions it draws the middle value of 24 equal groups; the main chart always draws every session.
- Change 15px/650 with its sign. Below, 12.5px: "96.2 → 104.1 kg".

### Exercise detail

1. Name 22px/650, then main muscle and unit ("Chest, kg per dumbbell").
2. Change 38px/650 in the verdict colour, with "96.2 → 104.1 kg" and the measure beside it. Without a verdict: the latest value, in ink.
3. Measures as text tabs with a 2px underline, only when there is more than one.
4. Main chart, 280px (340px wide).
5. Three facts divided by hairlines: all-time best and its day; sessions since then; sessions in the period.
6. Heaviest by reps, for weight.
7. Logged sessions, newest first: day, every working set, value. Eight rows, then "Show N more". A row opens that workout in History, and Back there returns here. This list is also the text version of the chart.

## Charts

No library. The three charts share one scale, one style and one input model, and need marks that libraries do not offer (comparison bands, gaps, day grid). A library would add 40 to 100 kB for less control.

Shared rules:

- Logged weights show quarter kilos; estimates and averages show one decimal.
- Horizontal axis is real time, from the first session in the period to **today**, so a long break is visible.
- Vertical labels sit on the right. Gridlines `#262b32`, 1px. Labels 11px.
- Level charts do not start at zero, but always span at least 10% of the value (4 reps, 5 kg of assistance), so small changes look small. Bars always start at zero.
- No smoothing and no invented points.
- A 48px band above the plot holds the callout, so it never covers data.

**Main chart.** Line 2px `#5b9df0`. Session dot 3.5px radius. New best: 5px, ink fill, blue ring. When dots would touch, only the line and the best are drawn. A break longer than 28 days, and longer than three times the usual interval, is a faint dotted line. Two bands, white at 4.5%, mark the sessions being compared: "First 3" and "Last 3". Volume, total reps and minutes use bars.

**Training weeks.** One figure, one time axis. Top: sets per week as bars. Below: seven rows of days, Monday to Sunday, filled when trained. The current week is lighter. Above 60 weeks, columns become months with weekly averages and the day rows disappear.

**Sets by muscle.** 8px bars, longest first. A white mark shows the period before. Columns: per week, and this week so far.

Input: moving, touching or dragging shows the nearest session. Left, Right, Home and End work from the keyboard; Escape clears. Vertical page scrolling keeps working over a chart. The callout is announced to screen readers.

## Colour

| Use | Value |
| --- | --- |
| Data | `#5b9df0` |
| Trained day | `--ui-blue` `#accbfa` |
| Improving | `#7ed6a0` |
| Declining | `#f08089` |
| Steady, secondary | `#abb3bf`, small text `#8b94a2` |
| Canvas, panel, selected, hairline | `#0e1013`, `#15181c`, `#24282f`, `#262b32` |

Green and red are used only for a verdict, and always with a sign and a group name. Less assistance is green although the number falls. Volume, frequency, sets and cardio are never green or red.

## States

| State | Behaviour |
| --- | --- |
| Hover | Row background at 3% white. Mouse only |
| Pressed | Row background `#24282f` at once |
| Selected | Row `#24282f`; period `#24282f` with ink text; measure underlined |
| Focus | 2px `--ui-blue` outline, 2px offset |
| Loading, first time | Still placeholders in the shape of the page. No spinner |
| Loading again | Old data stays, no indicator |
| Failed, no data | One line with Try again |
| Failed, old data | Data stays; one line says it may be out of date |
| No workouts | "Your progress appears here after your first workout." |
| Nothing trained in the period or in 12 weeks | One line, a "Show all time" button, and the older exercises |
| One session | Value and dot, no change |

Targets are at least 44px high. Text at 200% wraps without horizontal scrolling. Motion: 160ms fade and 8px slide when the detail opens; 120ms on hover. None with reduced motion.

## Left out on purpose

- Total kilos lifted across exercises. The numbers cannot be added.
- One overall strength score. It would move when the choice of exercises changes, not only strength.
- Streaks. They punish rest weeks.
- Calories, muscle recovery and predictions. There is no data for them.
- Recommended sets per muscle. That is advice, not the user's data.
- Rate of perceived exertion. It is optional and mostly empty.
