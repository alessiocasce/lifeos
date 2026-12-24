// Expected numbers are worked out by hand from docs/specs/training-progress.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExercises, compareEnds, countedSets, exerciseMetrics, exercisePoints, heaviestByReps, inWindow, mergeLoadedWorkouts, monthColumns, muscleSets, niceTicks, progressOverview, progressWindow, recentBests, sharedHistoryRows, sharedHistoryVersion, summarizeExercise, thinPoints, trainingGaps, trainingWeeks, unusualPoint, valueDomain } from '../../src/utils/trainingProgress.js';
import { estimateOneRepMax } from '../../src/utils/trainingMetrics.js';
import { addDays, localDate } from '../../src/utils/date.js';

const today = '2026-12-24'; // Thursday; its week starts on 21 December.
let next = 0;
const set = (exercise, date, weight, reps, patch = {}) => ({ id: `s${next += 1}`, workout_id: `w-${date}`, exercise, set_number: next, is_warmup: false, weight, reps, performed_on: date, performed_at: `${date}T17:00:00Z`, ...patch });
const only = (sets, day = today) => buildExercises(countedSets(sets, day))[0];
const summary = (sets, range = '12w') => summarizeExercise(only(sets), progressWindow(range, today));
const weekly = (exercise, rows, from = '2026-11-02') => rows.map(([weight, reps], index) => set(exercise, addDays(from, index * 7), weight, reps));
const BENCH = 'Barbell Bench Press', values = points => points.map(point => point.value);

test('periods are whole Monday weeks plus the current one, also across a year and daylight saving', () => {
  assert.deepEqual([progressWindow('4w', today).from, progressWindow('12w', today).from, progressWindow('12w', today).before], ['2026-11-23', '2026-09-28', '2026-07-06']);
  assert.equal(progressWindow('all', today).from, null);
  assert.equal(progressWindow('4w', '2026-12-21').thisWeek, '2026-12-21');
  assert.equal(progressWindow('4w', '2026-12-20').thisWeek, '2026-12-14');
  assert.deepEqual([progressWindow('4w', '2027-01-01').thisWeek, progressWindow('4w', '2027-01-01').from], ['2026-12-28', '2026-11-30']);
  // 23:30 UTC on Sunday is already Monday in Rome.
  assert.equal(progressWindow('4w', localDate(0, new Date('2026-12-20T23:30:00Z'))).thisWeek, '2026-12-21');
});

test('one rep is its own maximum and more reps use Epley', () => {
  assert.equal(estimateOneRepMax(100, 1), 100);
  assert.equal(estimateOneRepMax(90, 10), 120);
  assert.equal(estimateOneRepMax(100, 2), 106.7);
  assert.equal(estimateOneRepMax(0, 10), null);
});

test('warmups, future days and unusable rows never count', () => {
  const rows = [set(BENCH, today, 80, 5), set(BENCH, today, 200, 1, { is_warmup: true }), set(BENCH, '2026-12-25', 300, 1), set(BENCH, today, 80, 0), set(BENCH, today, 80, null),
    set(BENCH, today, null, 8), set(BENCH, today, -5, 8), set(BENCH, today, 'x', 8), set('  ', today, 80, 8), set(BENCH, null, 80, 8), set('Pull-Up', today, 0, 8)];
  assert.deepEqual(countedSets(rows, today).map(row => row.id), [rows[0].id, rows[10].id]);
  assert.deepEqual(buildExercises([]), []);
});

test('two workouts on one day are one session, and sets keep their real order', () => {
  const exercise = only([set(BENCH, '2026-12-01', 90, 5, { workout_id: 'evening', performed_at: '2026-12-01T19:00:00Z' }), set(BENCH, '2026-12-01', 80, 8, { workout_id: 'morning', performed_at: '2026-12-01T07:00:00Z' })]);
  assert.equal(exercise.sessions.length, 1);
  assert.deepEqual(exercise.sessions[0].sets.map(row => row.workout_id), ['morning', 'evening']);
  const [e1rm, , volume] = exerciseMetrics(exercise);
  // 80 x 8 = 101.3 and 90 x 5 = 105, so the evening set wins; volume is 640 + 450.
  assert.deepEqual([exercisePoints(exercise, e1rm)[0].value, exercisePoints(exercise, e1rm)[0].workoutId, exercisePoints(exercise, volume)[0].value], [105, 'evening', 1090]);
});

test('six sessions compare the medians of three and three', () => {
  // One rep each, so the estimate is the weight itself.
  const result = summary(weekly(BENCH, [[100, 1], [102, 1], [104, 1], [106, 1], [108, 1], [110, 1]]));
  assert.deepEqual([result.comparison.count, result.comparison.from, result.comparison.to, result.status], [3, 102, 108, 'up']);
  assert.ok(Math.abs(result.comparison.ratio - 6 / 102) < 1e-12);
  // A typing mistake at the end does not turn into progress.
  assert.equal(summary(weekly(BENCH, [[100, 1], [100, 1], [100, 1], [100, 1], [100, 1], [1000, 1]])).status, 'steady');
});

test('four or five sessions compare the means of two and two, fewer give no verdict', () => {
  const five = summary(weekly(BENCH, [[100, 1], [104, 1], [50, 1], [96, 1], [98, 1]]));
  assert.deepEqual([five.comparison.count, five.comparison.from, five.comparison.to, five.status], [2, 102, 97, 'down']);
  assert.equal(summary(weekly(BENCH, [[100, 1], [110, 1], [120, 1]])).status, 'early');
  assert.equal(summary(weekly(BENCH, [[100, 1]])).status, 'early');
});

test('a small change counts only when every latest session is beyond every first one', () => {
  const status = (exercise, before, after) => summary(weekly(exercise, [before, before, after, after])).status;
  assert.equal(status(BENCH, [100, 1], [101, 1]), 'up');
  assert.equal(status(BENCH, [100, 1], [100.9, 1]), 'steady');
  assert.equal(status(BENCH, [100, 1], [99, 1]), 'down');
  assert.equal(status('Pull-Up', [0, 8], [0, 9]), 'up');
  assert.equal(status('Pull-Up', [0, 8], [0, 8]), 'steady');
  assert.equal(status('Plank', [0, 100], [0, 105]), 'up');
  assert.equal(status('Plank', [0, 100], [0, 104]), 'steady');
  // Overlapping sessions: medians 100 to 103.4 stay steady, with a reason; 103.5 is enough alone.
  const overlap = end => summary(weekly(BENCH, [[100, 1], [100, 1], [104, 1], [99, 1], [end, 1], [end, 1]]));
  assert.deepEqual([overlap(103.4).status, overlap(103.4).comparison.overlap, overlap(103.5).status, overlap(103.5).comparison.overlap], ['steady', true, 'up', false]);
  assert.equal(summary(weekly(BENCH, [[100, 1], [100, 1], [100, 1], [100, 1], [100, 1], [100, 1]])).comparison.overlap, false);
});

test('one rep more or less now and then is not a trend', () => {
  // 60 kg throughout: 10, 10, 9 against 9, 10, 9 reps is 80 to 78 kg, one rep.
  const load = summary(weekly('Lat Pulldown', [[60, 10], [60, 10], [60, 9], [60, 9], [60, 10], [60, 9]]));
  assert.deepEqual([load.comparison.from, load.comparison.to, load.status], [80, 78, 'steady']);
  const reps = summary(weekly('Pull-Up', [[0, 10], [0, 10], [0, 9], [0, 9], [0, 10], [0, 9]]));
  assert.deepEqual([reps.comparison.change, reps.status], [-1, 'steady']);
});

test('the same shown change gets the same verdict, whatever its hidden decimals', () => {
  const at = end => compareEnds([1000, 1000, 1040, 990, end, end].map(value => ({ value })), { better: 1, relative: true, clear: 3.5, held: 1 }).status;
  // 3.46% and 3.54% both show as 3.5%.
  assert.deepEqual([at(1034.6), at(1035.4), at(1034.4)], ['up', 'up', 'steady']);
});

test('long periods judge the last 12 weeks and keep the long change beside it', () => {
  // 40 weeks up from 60 to 99 kg, then 12 weeks down to 87.
  const rows = Array.from({ length: 52 }, (_, index) => [index < 40 ? 60 + index : 99 - (index - 39), 1]), sets = weekly(BENCH, rows, '2025-12-29');
  for (const range of ['1y', 'all']) {
    const result = summary(sets, range);
    assert.equal(result.status, 'down', range);
    assert.deepEqual([result.comparison.from, result.comparison.to, result.long.from, result.long.to], [98, 88, 61, 88], range);
    assert.equal(result.points[result.comparison.start].date, '2026-09-28', range);
  }
  assert.equal(summary(sets, '12w').long, null);
  // Nothing older than 12 weeks: there is no second change to show.
  assert.equal(summary(weekly(BENCH, [[100, 1], [100, 1], [110, 1], [110, 1]]), 'all').long, null);
});

test('less assistance is progress, and more reps count when it does not change', () => {
  const less = summary(weekly('Assisted Pull-Up', [[40, 8], [40, 8], [35, 8], [30, 8]]));
  assert.deepEqual([less.metric.key, less.comparison.change, less.status], ['assistance', -7.5, 'up']);
  assert.equal(summary(weekly('Assisted Pull-Up', [[30, 8], [30, 8], [40, 8], [40, 8]])).status, 'down');
  const reps = summary(weekly('Assisted Pull-Up', [[30, 6], [30, 6], [30, 9], [30, 9]]));
  assert.deepEqual([reps.metric.key, reps.comparison.change, reps.status], ['topReps', 3, 'up']);
  // The best is the lowest assistance.
  assert.deepEqual(exercisePoints(less.exercise, less.metric).map(point => point.best), [false, false, true, true]);
});

test('bodyweight uses reps until weight is added, and never hides the reps', () => {
  assert.equal(only(weekly('Pull-Up', [[0, 8]])).measure, 'bodyweight');
  const added = summary(weekly('Pull-Up', [[0, 10], [0, 10], [5, 8], [10, 6]]));
  assert.deepEqual([added.exercise.measure, added.comparison.from, added.comparison.to, added.status], ['added', 0, 7.5, 'up']);
  assert.equal(added.comparison.ratio, null); // Growth from zero has no percentage.
  // One weighted day long ago neither switches the measure nor looks like fewer reps.
  const mostly = summary(weekly('Pull-Up', [[0, 8], [20, 3], [0, 8], [0, 9], [0, 10], [0, 10]]));
  assert.deepEqual([mostly.metric.key, values(mostly.points), mostly.status], ['reps', [8, 8, 9, 10, 10], 'up']);
  // A barbell name logged at 0 kg can only progress in reps.
  assert.equal(only(weekly(BENCH, [[0, 20]])).measure, 'bodyweight');
});

test('cardio adds the minutes of the day and is never judged', () => {
  const result = summary([...weekly('Treadmill Run', [[0, 30], [0, 25], [0, 20], [0, 10]]), set('Treadmill Run', '2026-11-02', 0, 15)]);
  assert.equal(result.status, 'cardio'); assert.equal(result.comparison.status, 'neutral');
  assert.deepEqual(values(result.points), [45, 25, 20, 10]);
  assert.deepEqual(recentBests([result.exercise], progressWindow('all', today)), []);
});

test('volume and other totals are never good or bad', () => {
  const exercise = only(weekly(BENCH, [[100, 1], [100, 1], [100, 9], [100, 9]]));
  const volume = exerciseMetrics(exercise).find(metric => metric.key === 'volume');
  const points = exercisePoints(exercise, volume);
  assert.equal(compareEnds(points, volume).status, 'neutral');
  assert.ok(points.every(point => !point.best));
});

test('a new best beats every earlier session; the first and an equal one do not count', () => {
  const exercise = only(weekly(BENCH, [[100, 1], [100, 1], [105, 1], [103, 1], [110, 1]]));
  const points = exercisePoints(exercise, exerciseMetrics(exercise)[0]);
  assert.deepEqual(points.map(point => point.best), [false, false, true, false, true]);
  // 2, 9, 16, 23 and 30 November: only the last two are inside 4 weeks.
  const [best] = recentBests([exercise], progressWindow('4w', today));
  assert.deepEqual([best.point.date, best.point.value, best.previous], ['2026-11-30', 110, 105]);
  assert.equal(recentBests([exercise], progressWindow('all', today))[0].previous, 100); // The first session.
  assert.deepEqual(recentBests([only([set(BENCH, today, 100, 5)])], progressWindow('all', today)), []);
});

test('an exercise left alone for 12 weeks has no current trend in any period', () => {
  const old = weekly(BENCH, [[100, 1], [90, 1], [80, 1], [70, 1]], '2026-08-03');
  for (const range of ['4w', '12w', '1y', 'all']) assert.equal(summary(old, range).status, 'idle', range);
  // One recent session is not a current trend, but the change over the whole log is still known.
  const lastDay = [...old, set(BENCH, '2026-09-28', 70, 1)], late = summary(lastDay, 'all');
  assert.deepEqual([late.status, late.recentCount, late.comparison, late.long.status], ['early', 1, null, 'down']);
  assert.equal(summary(lastDay, '4w').status, 'idle');
});

test('the overview groups and orders exercises by size of change', () => {
  const sets = [...weekly(BENCH, [[100, 1], [100, 1], [110, 1], [110, 1]]), ...weekly('Barbell Row', [[50, 1], [50, 1], [60, 1], [60, 1]]), ...weekly('Leg Press', [[100, 1], [100, 1], [80, 1], [80, 1]]), ...weekly('Pull-Up', [[0, 5]])];
  const { groups, judged } = progressOverview(buildExercises(sets), progressWindow('12w', today));
  assert.equal(judged, 3);
  assert.deepEqual([groups.up.length, groups.down.length, groups.early.length], [2, 1, 1]);
  assert.deepEqual(groups.up.map(item => Math.round(item.comparison.ratio * 100)), [20, 10]);
});

test('heaviest by reps means at least that many reps', () => {
  const exercise = only([set(BENCH, '2026-12-01', 100, 3), set(BENCH, '2026-12-01', 90, 8), set(BENCH, '2026-12-08', 95, 6)]);
  assert.deepEqual(heaviestByReps(exercise).map(item => item.weight), [100, 100, 95, 90, null, null]);
});

test('weekly averages skip the current week, count rest weeks and start at the first log', () => {
  // First log on 30 November: three complete weeks, one of them empty.
  const sets = [set(BENCH, '2026-11-30', 80, 5), set(BENCH, '2026-11-30', 80, 5), set(BENCH, '2026-12-02', 80, 5), set('Treadmill Run', '2026-12-04', 0, 20), set(BENCH, '2026-12-14', 80, 5), set(BENCH, '2026-12-22', 80, 5)];
  const { columns, average, before } = trainingWeeks(sets, progressWindow('12w', today));
  assert.equal(columns.length, 13);
  assert.deepEqual(columns.slice(-4).map(week => [week.start, week.days.length, week.sets, week.current]), [['2026-11-30', 3, 3, false], ['2026-12-07', 0, 0, false], ['2026-12-14', 1, 1, false], ['2026-12-21', 1, 1, true]]);
  assert.deepEqual(average, { weeks: 3, days: 4 / 3, sets: 4 / 3 }); // Cardio is a day, not a set.
  assert.equal(before, null);
  assert.equal(trainingWeeks([sets[5]], progressWindow('12w', today)).average, null);
  assert.deepEqual(trainingWeeks([], progressWindow('12w', today)).columns, []);
});

test('the period before is shown only when the log covers all of it', () => {
  const window = progressWindow('4w', today); // Before: 26 October to 22 November.
  const recent = [set(BENCH, '2026-11-24', 80, 5), set(BENCH, '2026-12-01', 80, 5)];
  const covered = [set(BENCH, '2026-10-26', 80, 5), set(BENCH, '2026-10-27', 80, 5), ...recent], partial = [set(BENCH, '2026-11-02', 80, 5), ...recent];
  assert.deepEqual(trainingWeeks(covered, window).before, { weeks: 4, days: .5, sets: .5 });
  assert.equal(trainingWeeks(partial, window).before, null);
  assert.deepEqual(muscleSets(covered, window), { weeks: 4, compared: true, rows: [{ muscle: 'chest', current: 0, perWeek: .5, before: .5 }] });
  assert.equal(muscleSets(partial, window).rows[0].before, null);
});

test('sets by muscle count each set once, without cardio, custom exercises last', () => {
  const sets = [set(BENCH, '2026-12-15', 80, 5), set('My own thing', '2026-12-15', 10, 5), set('My own thing', '2026-12-16', 10, 5), set('Pull-Up', '2026-12-22', 0, 5), set('Treadmill Run', '2026-12-15', 0, 20)];
  assert.deepEqual(muscleSets(sets, progressWindow('12w', today)).rows, [{ muscle: 'chest', current: 0, perWeek: 1, before: null }, { muscle: 'back', current: 1, perWeek: 0, before: null }, { muscle: 'other', current: 0, perWeek: 2, before: null }]);
  assert.deepEqual(muscleSets([], progressWindow('12w', today)).rows, []);
});

test('months average their weeks and leave out the current one', () => {
  const columns = [{ start: '2026-10-26', days: ['a'], sets: 4 }, { start: '2026-11-02', days: ['a', 'b'], sets: 10 }, { start: '2026-12-21', days: ['a'], sets: 9, current: true }];
  // The Thursday of 26 October is still in October.
  assert.deepEqual(monthColumns(columns), [{ start: '2026-10-01', weeks: 1, days: 1, sets: 4 }, { start: '2026-11-01', weeks: 1, days: 2, sets: 10 }]);
});

test('loaded workouts replace their rows, so edits, deletions and unsynced sets show', () => {
  const rows = [set(BENCH, '2026-12-01', 80, 5, { workout_id: 'a' }), set(BENCH, '2026-12-08', 80, 5, { workout_id: 'b' })];
  const merged = mergeLoadedWorkouts(rows, [{ id: 'b', performed_on: '2026-12-09', workout_sets: [{ ...rows[1], weight: 90 }, { id: 'new', exercise: BENCH, weight: 95, reps: 5 }] }]);
  assert.deepEqual(merged.map(row => [row.workout_id, row.performed_on, row.weight]), [['a', '2026-12-01', 80], ['b', '2026-12-09', 90], ['b', '2026-12-09', 95]]);
  assert.equal(mergeLoadedWorkouts(rows, [{ id: 'a', performed_on: '2026-12-01', workout_sets: [] }]).length, 1);
});

test('a probable typing mistake is found, normal progress is not', () => {
  const points = list => list.map((value, index) => ({ value, date: addDays('2026-11-02', index * 7) }));
  assert.equal(unusualPoint(points([80, 82, 800, 84])).value, 800);
  assert.equal(unusualPoint(points([80, 90, 100, 110, 120])), null);
  assert.equal(unusualPoint(points([80, 800, 82])), null);
});

test('small changes are not stretched to look large, and axes always hold the data', () => {
  const metric = { unit: 'kg' };
  const [low, high] = valueDomain([100, 101], metric);
  assert.ok(high - low >= 10 && low <= 100 && high >= 101);
  assert.deepEqual(valueDomain([80, 120], metric), [80, 120]);
  assert.ok(valueDomain([0, 0], { unit: 'kg', absolute: 1 })[0] === 0);
  for (const [min, max] of [[80, 85], [0, 1], [0, 12345], [7, 7], [0, 0], [99.5, 112.5], [.1, .3]]) {
    const ticks = niceTicks(min, max);
    assert.ok(ticks[0] <= min && ticks.at(-1) >= max && ticks.length >= 2 && ticks.length <= 7, `${min}-${max}: ${ticks}`);
  }
});

test('breaks are found from the usual rhythm, and thinning keeps the last session', () => {
  const at = days => days.map(day => ({ date: addDays('2026-01-01', day), value: day }));
  assert.deepEqual([...trainingGaps(at([0, 7, 14, 60, 67]))], [2]);
  assert.deepEqual([...trainingGaps(at([0, 30, 60, 90]))], []); // Monthly training is not a series of breaks.
  assert.deepEqual([...trainingGaps(at([5]))], []);
  const many = at(Array.from({ length: 300 }, (_, index) => index)), thin = thinPoints(many);
  assert.equal(thin.length, 24); assert.equal(thin.at(-1), many.at(-1));
  assert.ok(thin.every((point, index) => !index || point.date > thin[index - 1].date));
  assert.equal(thinPoints(at([1, 2])).length, 2);
});

test('the newest 20,000 sets are ready quickly', () => {
  const names = [BENCH, 'Pull-Up', 'Barbell Row', 'Leg Press', 'Assisted Pull-Up', 'My own thing'];
  const rows = Array.from({ length: 20000 }, (_, index) => set(names[index % 6], addDays('2020-01-06', Math.floor(index / 20) * 2), 50 + index / 400, 5 + index % 6));
  const start = performance.now(), sets = countedSets(rows, today), exercises = buildExercises(sets), window = progressWindow('all', today);
  progressOverview(exercises, window); recentBests(exercises, window); trainingWeeks(sets, window); muscleSets(sets, window);
  const took = performance.now() - start;
  assert.ok(took < 1500, `${Math.round(took)} ms`);
  assert.equal(inWindow(exercises[0].sessions, progressWindow('4w', today)).length < exercises[0].sessions.length, true);
});

test('shared Community workouts give the same exercises as the private log', () => {
  const set = (exercise, weight, reps, set_number, is_warmup = false) => ({ exercise, weight, reps, set_number, is_warmup, rpe: 9, notes: 'private' });
  const shares = [
    { id: 'b', performed_on: '2026-03-09', set_count: 3, sets: [set('Barbell Row', 60, 5, 1), set('Barbell Bench Press', 40, 5, 1, true), set('Barbell Bench Press', 82.5, 5, 2)] },
    { id: 'a', performed_on: '2026-03-02', set_count: 1, sets: [set('Barbell Bench Press', 80, 5, 1)] },
  ];
  const rows = sharedHistoryRows(shares);
  assert.equal(rows.length, 4);
  assert.equal(rows.some(row => 'notes' in row || 'rpe' in row), false);
  const bench = buildExercises(countedSets(rows, '2026-03-10')).find(exercise => exercise.sessions.length === 2);
  assert.deepEqual(bench.sessions.map(({ date, sets }) => [date, sets.map(item => [item.weight, item.workout_id])]), [['2026-03-02', [[80, 'a']]], ['2026-03-09', [[82.5, 'b']]]]);
  assert.equal(sharedHistoryVersion(shares), 'b:2026-03-09:3,a:2026-03-02:1');
});
