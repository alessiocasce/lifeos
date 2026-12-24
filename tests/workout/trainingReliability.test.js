import test from 'node:test';
import assert from 'node:assert/strict';
import { failOutbox, friendlyWorkoutError, hasPendingSets, isNetworkError, overlayOutbox, queueOutbox, readOutbox, settleOutbox, withTimeout } from '../../src/utils/workoutOutbox.js';
import { nextSupersetExercise, nextWorkoutDraft, prefillWorkoutTargets } from '../../src/utils/workoutPrefill.js';
import { chooseWorkoutSession, isForgottenWorkout, sanitizeSetDraft, shouldResumeTraining } from '../../src/utils/workoutContinuity.js';
import { formatSetResult, workoutCompletionMetrics, workoutRepsLabel } from '../../src/utils/workoutCompletion.js';
import { groupProgress, niceTicks, personalRecords, progressMetrics, progressSeries, weeklyMuscleSets } from '../../src/utils/trainingProgress.js';
import { restDeadline } from '../../src/utils/workoutRest.js';
import { exerciseCatalog, exerciseIdentityKey, resolveExercise } from '../../src/utils/exerciseCatalog.js';
import * as api from '../../api/_utils/exerciseIdentity.js';
import { buildWorkoutIntelligence } from '../../api/_utils/workoutIntelligence.js';
import { createTrainingMatcher } from '../../api/_utils/companionTraining.js';

const memory = () => { const values = new Map(); return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }; };
const row = (id, patch = {}) => ({ id, workout_id: 'w', exercise: 'Curl', set_number: 1, weight: 20, reps: 8, is_warmup: false, ...patch });

test('queued sets stay per account, in order, and a newer edit survives an older sync', () => {
  const storage = memory();
  queueOutbox('a', { op: 'save', id: '1', workout_id: 'w', row: row('1') }, { storage });
  queueOutbox('a', { op: 'save', id: '2', workout_id: 'w', row: row('2') }, { storage });
  const syncing = readOutbox('a', { storage })[0];
  queueOutbox('a', { op: 'save', id: '1', workout_id: 'w', row: row('1', { reps: 9 }) }, { storage });
  assert.equal(settleOutbox('a', '1', syncing.rev, { storage }), false);
  assert.deepEqual(readOutbox('a', { storage }).map(entry => [entry.id, entry.row.reps]), [['1', 9], ['2', 8]]);
  assert.equal(settleOutbox('a', '1', readOutbox('a', { storage })[0].rev, { storage }), true);
  assert.deepEqual(readOutbox('b', { storage }), []);
  assert.equal(hasPendingSets('a', 'w', { storage }), true);
});

test('queued work is drawn over server rows, including deletions and rejections', () => {
  const storage = memory();
  queueOutbox('a', { op: 'save', id: 'new', workout_id: 'w', row: row('new') }, { storage });
  queueOutbox('a', { op: 'delete', id: 'gone', workout_id: 'w' }, { storage });
  failOutbox('a', 'new', 1, 'rejected', { storage });
  const [session] = overlayOutbox([{ id: 'w', workout_sets: [row('gone'), row('kept')] }], readOutbox('a', { storage }));
  assert.deepEqual(session.workout_sets.map(set => [set.id, Boolean(set.pending), set.sync_error || '']), [['kept', false, ''], ['new', true, 'rejected']]);
});

test('only unanswered requests count as network failures', async () => {
  assert.equal(isNetworkError(new TypeError('Failed to fetch')), true);
  assert.equal(isNetworkError(new TypeError('Load failed')), true);
  assert.equal(isNetworkError(Object.assign(new Error('Failed to fetch dependency'), { code: '23514' })), false);
  assert.equal(isNetworkError(new Error('Set not saved.')), false);
  assert.match(friendlyWorkoutError(new TypeError('Failed to fetch')).message, /offline/);
  await assert.rejects(withTimeout(new Promise(() => {}), 5), error => isNetworkError(error));
});

test('the next working set repeats the set just done; a warmup still uses last time', () => {
  const history = [{ set_number: 1, weight: 80, reps: 8 }, { set_number: 2, weight: 75, reps: 10 }];
  const draft = { exercise: 'Bench', weight: '85', reps: '6', is_warmup: false };
  assert.deepEqual((({ weight, reps }) => [weight, reps])(nextWorkoutDraft(draft, history, { weight: 85, reps: 6 }, 2)), ['85', '6']);
  assert.equal(nextWorkoutDraft({ ...draft, is_warmup: true }, history, { weight: 40, reps: 12 }, 1).weight, '80');
  assert.equal(prefillWorkoutTargets({ weight: '', reps: '', set_number: 1, is_warmup: false }, [], { targetReps: 12 }).reps, '12');
});

test('supersets alternate and skip partners that reached their target', () => {
  const plan = [{ id: 'a', superset_with_next: true, target_sets: 2 }, { id: 'b', target_sets: 2 }, { id: 'c' }];
  const next = (id, done) => nextSupersetExercise(plan, id, item => item.id, item => done[item.id] || 0)?.id ?? null;
  assert.equal(next('a', { a: 1 }), 'b');
  assert.equal(next('b', { a: 1, b: 1 }), 'a');
  assert.equal(next('b', { a: 2, b: 1 }), null);
  assert.equal(next('c', {}), null);
});

test('a stray character never clears a number', () => {
  const clean = weight => sanitizeSetDraft({ weight }).weight;
  assert.equal(clean('82.5k'), '82.5'); assert.equal(clean('82,,5'), '82,5'); assert.equal(clean('8 2'), '82');
  assert.equal(clean('61.2599'), '61.259'); assert.equal(clean('abc'), '');
});

test('a forgotten workout is not reopened by itself but can be continued', () => {
  const now = Date.parse('2026-12-24T10:00:00Z');
  const old = { id: 'old', performed_on: '2026-12-23', started_at: '2026-12-23T10:00:00Z', ended_at: null, workout_sets: [{ performed_at: '2026-12-23T11:00:00Z' }] };
  assert.equal(isForgottenWorkout(old, now), true);
  assert.equal(chooseWorkoutSession([old], 'old', { sessionId: 'old' }, '2026-12-24', { now }), null);
  assert.equal(chooseWorkoutSession([old], 'old', null, '2026-12-24', { now, continuedId: 'old' }), 'old');
  assert.equal(shouldResumeTraining({ pathname: '/', workspace: { tab: 'workout', sessionId: 'old' }, sessions: [old], now }), false);
  assert.equal(isForgottenWorkout({ ...old, workout_sets: [{ performed_at: '2026-12-24T08:00:00Z' }] }, now), false);
});

test('volume ignores warmups; timed exercises read as time', () => {
  const set = (exercise, patch) => ({ exercise, exercise_id: resolveExercise(exercise).id, weight: 60, reps: 10, ...patch });
  assert.equal(workoutCompletionMetrics({ workout_sets: [set('Barbell Bench Press', { is_warmup: true }), set('Barbell Bench Press')] }).volume, 600);
  assert.equal(formatSetResult(set('Treadmill Run', { weight: 0, reps: 25 })), '25 min');
  assert.equal(formatSetResult(set('Plank', { weight: 0, reps: 45 })), '45 s');
  assert.match(formatSetResult(set('Pull-Up', { weight: 0, reps: 11 })), /^11 (reps|ripetizioni)$/);
  assert.match(formatSetResult(set('Barbell Bench Press', { weight: 61.25 })), /^61[.,]25/);
  assert.equal(workoutRepsLabel({ exercise: 'Treadmill Run' }), 'Minutes');
});

test('progress picks the right best for each kind of exercise', () => {
  const at = (exercise, workout, date, weight, reps, patch = {}) => ({ id: `${workout}-${weight}-${reps}`, exercise, exercise_id: resolveExercise(exercise)?.id || null, workout_id: workout, performed_on: date, weight, reps, is_warmup: false, ...patch });
  const bench = 'Barbell Bench Press', assisted = exerciseCatalog.find(e => e.active && e.load_type === 'assistance').name_en;
  const groups = groupProgress([at(bench, 'w1', '2026-12-01', 80, 8), at(bench, 'w1', '2026-12-01', 140, 1, { is_warmup: true }), at(bench, 'w2', '2026-12-22', 85, 5),
    at(assisted, 'w1', '2026-12-01', 40, 8), at(assisted, 'w2', '2026-12-22', 30, 8)]);
  const load = groups.find(group => group.measure === 'load'), help = groups.find(group => group.measure === 'assistance');
  assert.deepEqual(progressSeries(load.sets, progressMetrics('load')[1]).map(point => point.value), [80, 85]);
  assert.deepEqual(progressSeries(load.sets, progressMetrics('load')[1], '2026-12-10').map(point => point.value), [85]);
  assert.deepEqual(progressSeries(help.sets, progressMetrics('assistance')[0]).map(point => point.value), [40, 30]);
  const records = personalRecords(groups);
  assert.equal(records.find(record => record.key === help.key).best.weight, 30);
  assert.deepEqual((({ heaviest, e1rm }) => [heaviest.weight, e1rm])(records.find(record => record.key === load.key)), [85, 101.3]);
  const muscles = weeklyMuscleSets(load.sets, '2026-12-24');
  assert.equal(muscles.weeks, 3);
  assert.deepEqual(muscles.rows, [{ muscle: 'chest', current: 1, average: .3 }]);
  const ticks = niceTicks(80, 85); assert.ok(ticks[0] <= 80 && ticks.at(-1) >= 85 && ticks.length <= 7);
});

test('a finished countdown clears after a minute', () => {
  const now = Date.now(), due = new Date(now - 59000).toISOString();
  assert.equal(restDeadline(due, now), due); assert.equal(restDeadline(due, now + 2000), null);
});

test('the server resolves exercises exactly like the app', () => {
  for (const label of new Set(exerciseCatalog.flatMap(e => [e.name_en, e.name_it, ...e.aliases]))) {
    assert.equal(api.resolveExercise(label)?.id, resolveExercise(label)?.id, label);
    assert.equal(api.exerciseIdentityKey(label), exerciseIdentityKey(label), label);
  }
});

test('progression understands less assistance, more reps and renamed exercises', () => {
  const assisted = exerciseCatalog.find(e => e.active && e.load_type === 'assistance');
  const workouts = [{ id: 'a', performed_on: '2026-12-01' }, { id: 'b', performed_on: '2026-12-08' }];
  const run = (first, second) => buildWorkoutIntelligence({ workouts, days: 30, sets: [{ set_number: 1, ...first, id: '1', workout_id: 'a' }, { set_number: 1, ...second, id: '2', workout_id: 'b' }] }).exercise_progression;
  const help = run({ exercise: assisted.name_en, weight: 40, reps: 8 }, { exercise: assisted.name_en, weight: 30, reps: 8 })[0];
  assert.equal(help.performance_trend, 'up'); assert.equal(help.estimated_1rm_trend, 'unknown'); assert.match(help.next_target.text, /30kg assistance x9/);
  assert.equal(run({ exercise: 'Pull-Up', weight: 0, reps: 12 }, { exercise: 'Pull-Up', weight: 0, reps: 8 })[0].performance_trend, 'down');
  const ez = exerciseCatalog.find(e => e.slug === 'ez_bar_curl');
  assert.equal(run({ exercise: 'EZ-Bar Curl', exercise_id: ez.id, weight: 30, reps: 8 }, { exercise: 'Barbell Curl', exercise_id: ez.id, weight: 32.5, reps: 8 }).length, 1);
});

test('muscle filters follow the catalog, with keywords only for custom names', () => {
  for (const [query, category] of [['petto', 'chest'], ['spalle', 'shoulders'], ['bicipiti', 'biceps'], ['tricipiti', 'triceps'], ['addominali', 'core'], ['cardio', 'cardio']]) {
    const matcher = createTrainingMatcher(query);
    for (const exercise of exerciseCatalog.filter(e => e.active && e.category !== 'full_body')) {
      assert.equal(matcher.matchesExercise({ name: exercise.name_en, exercise_id: exercise.id }), exercise.category === category, `${query}: ${exercise.name_en}`);
    }
  }
  assert.equal(createTrainingMatcher('cardio').matchesExercise('Reverse Crunch'), false);
});
