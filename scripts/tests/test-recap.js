import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setLanguage } from '../../src/i18n/index.js';
import { formatDay } from '../../src/utils/format.js';
import { nextWorkout } from '../../src/utils/nextWorkout.js';
import { buildRankings } from '../../src/utils/rankings.js';
import { buildRecap, mondayOf, recapIsEmpty } from '../../src/utils/recap.js';
import { payloadWithout, rankingChanges, workoutHighlights } from '../../src/utils/workoutHighlights.js';
import { workoutImageRows } from '../../src/utils/workoutImage.js';
import { exerciseCatalog } from '../../src/utils/exerciseCatalog.js';

const bench = exerciseCatalog.find(item => item.slug === 'barbell_flat_bench_press'), squat = exerciseCatalog.find(item => item.slug === 'barbell_back_squat');
const today = '2026-12-26';
const set = (workout, exercise, weight, reps, number = 1, extra = {}) => ({ id: `${workout}-${exercise.slug}-${number}`, workout_id: workout, exercise: exercise.slug, exercise_id: exercise.id, set_number: number, is_warmup: false, weight, reps, performed_at: `2026-01-01T10:0${number}:00Z`, ...extra });
const workout = (id, day, sets, extra = {}) => ({ id, name: id, performed_on: day, started_at: `${day}T09:00:00Z`, ended_at: `${day}T10:00:00Z`, workout_sets: sets, ...extra });
const rows = sessions => sessions.flatMap(session => session.workout_sets.map(item => ({ ...item, performed_on: session.performed_on })));

test('a new best is shown as the set that was lifted, against the best before it', () => {
  const history = [workout('a', '2026-12-01', [set('a', bench, 80, 5)]), workout('b', '2026-12-10', [set('b', bench, 85, 5)]), workout('c', '2026-12-20', [set('c', bench, 82.5, 5)]), workout('d', today, [set('d', bench, 87.5, 5), set('d', bench, 60, 5, 2, { is_warmup: true })])];
  const { records, better, compared, last } = workoutHighlights(history[3], rows(history), today);
  assert.equal(records.length, 1);
  assert.deepEqual([records[0].set.weight, records[0].before.weight], [87.5, 85]);
  assert.deepEqual([better, compared], [1, 1]);
  const [previous] = [...last.values()];
  assert.deepEqual([previous.date, previous.set.weight, previous.change], ['2026-12-20', 82.5, 1]);
});

test('a first time, a weaker day and a later workout make no record', () => {
  const first = workout('a', today, [set('a', bench, 80, 5)]);
  assert.deepEqual(workoutHighlights(first, rows([first]), today).records, []);
  const history = [workout('a', '2026-12-01', [set('a', bench, 80, 5)]), workout('b', '2026-12-10', [set('b', bench, 75, 5)]), workout('c', today, [set('c', bench, 100, 5)])];
  const weaker = workoutHighlights(history[1], rows(history), today);
  assert.deepEqual([weaker.records.length, weaker.better, weaker.compared], [0, 0, 1]);
});

const member = (id, weight, days, first = '2026-12-01') => ({ user_id: id, username: id, first_on: first, lifts: { [bench.id]: days.map(day => [day, weight, 5]), [squat.id]: days.map(day => [day, weight, 5]) }, days: days.map(day => [day, 6]) });
test('the Rankings change is the same payload with and without this workout, for every member', () => {
  const payload = { members: [member('me', 80, ['2026-12-10']), member('ada', 90, ['2026-12-11']), member('bob', 100, ['2026-12-12'])] };
  const session = workout('w', today, [set('w', bench, 95, 5), set('w', squat, 95, 5)]);
  const me = payload.members[0];
  me.lifts[bench.id].push([today, 95, 5]); me.lifts[squat.id].push([today, 95, 5]); me.days.push([today, 2]);
  const frozen = JSON.stringify(payload), before = payloadWithout(payload, 'me', session);
  assert.equal(JSON.stringify(payload), frozen, 'the shared payload is never changed');
  assert.deepEqual(before.members[0].lifts[bench.id], [['2026-12-10', 80, 5]]);
  const changes = rankingChanges(buildRankings(payload, 'me', today), buildRankings(before, 'me', today));
  const strength = changes.find(change => change.key === 'strength');
  assert.deepEqual([strength.from, strength.to, strength.count], [3, 2, 3]);
  assert.equal(changes.filter(change => change.key.startsWith('lift:')).length, 2);
  assert.equal(payloadWithout(before, 'me', session), null, 'a workout that is not in there yet changes nothing');
  assert.equal(payloadWithout(payload, 'stranger', session), null);
});

test('the next workout is the template in use done longest ago', () => {
  const template = id => ({ id, name: id, workout_template_exercises: [{}] }), all = ['a', 'b', 'c', 'unused'].map(template);
  const done = (id, day) => ({ template_id: id, performed_on: day, started_at: `${day}T09:00:00Z`, ended_at: `${day}T10:00:00Z` });
  const sessions = [done('a', '2026-12-16'), done('b', '2026-12-18'), done('a', '2026-12-21'), done('c', '2026-12-23')];
  assert.equal(nextWorkout(all, sessions, today).template.id, 'b');
  assert.equal(nextWorkout(all, [...sessions, done('b', today)], today), null, 'nothing after training today');
  assert.equal(nextWorkout(all, [...sessions, { ...done('b', '2026-12-25'), ended_at: null }], today), null, 'nothing during a workout');
  assert.equal(nextWorkout(all, [done('a', '2026-12-21')], today), null, 'one template is not a rotation');
  assert.equal(nextWorkout(all, [done('a', '2026-08-01'), done('b', '2026-12-21')], today), null, 'an abandoned template does not come back');
});

test('the week starts on Monday and holds only its own days', () => {
  assert.deepEqual(['2026-12-21', '2026-12-26', '2026-12-27', '2026-12-28'].map(mondayOf), ['2026-12-21', '2026-12-21', '2026-12-21', '2026-12-28']);
  const history = [workout('old', '2026-12-15', [set('old', bench, 80, 5)]), workout('new', '2026-12-22', [set('new', bench, 85, 5), set('new', bench, 85, 5, 2)])];
  const recap = buildRecap({ start: '2026-12-21', today, workouts: history, sets: rows(history),
    projects: [{ id: 'p', name: 'Thesis' }], projectSessions: [
      { project_id: 'p', started_at: '2026-12-22T08:00:00Z', ended_at: '2026-12-22T09:30:00Z', duration_minutes: 90 }, { project_id: 'p', started_at: '2026-12-20T08:00:00Z', ended_at: '2026-12-20T09:00:00Z', duration_minutes: 60 },
      // Just after midnight in Rome belongs to Monday, although it is still Sunday in UTC.
      { project_id: 'p', started_at: '2026-12-20T23:30:00Z', ended_at: '2026-12-21T00:00:00Z', duration_minutes: 30 }, { project_id: 'p', started_at: '2026-12-23T08:00:00Z', ended_at: null }],
    expenses: [{ category: 'Food', amount: 10.1, spent_on: '2026-12-22' }, { category: 'Food', amount: 0.2, spent_on: '2026-12-23' }], expensesBefore: [{ category: 'Food', amount: 5, spent_on: '2026-12-15' }],
    events: [{ status: 'done', event_date: '2026-12-22' }, { status: 'planned', event_date: '2026-12-22' }, { status: 'done', event_date: '2026-12-28' }], memos: [{ status: 'done', updated_at: '2026-12-24T10:00:00Z' }, { status: 'open', updated_at: '2026-12-24T10:00:00Z' }],
    healthLogs: [{ logged_on: '2026-12-21', sleep_hours: 7, hygiene: { shower: { count: 1, times: [] } } }, { logged_on: '2026-12-22', sleep_hours: 8, hygiene: {} }, { logged_on: '2026-12-20', sleep_hours: 2, hygiene: { shower: { count: 1, times: [] } } }], habits: [{ id: 'shower', label: 'Shower' }, { id: 'skin', label: 'Skin' }] });
  assert.deepEqual([recap.training.workouts, recap.training.sets, recap.training.minutes, recap.training.records.length], [1, 2, 60, 1]);
  assert.deepEqual(recap.projects, [{ id: 'p', name: 'Thesis', minutes: 120 }]);
  assert.deepEqual([recap.money.total, recap.money.before], [10.3, 5]);
  assert.deepEqual(recap.sleep, { hours: 7.5, nights: 2 });
  assert.deepEqual(recap.habits.map(habit => [habit.id, habit.days]), [['shower', 1]]);
  assert.deepEqual([recap.events, recap.memos], [1, 1]);
  assert.equal(recapIsEmpty(recap), false);
  assert.equal(recapIsEmpty(buildRecap({ start: '2026-12-21', today })), true);
});

test('the share image lists each exercise once with its best working set', () => {
  const session = workout('w', today, [set('w', bench, 80, 5), set('w', bench, 90, 5, 2), set('w', bench, 120, 5, 3, { is_warmup: true }), set('w', squat, 100, 3)]);
  assert.deepEqual(workoutImageRows(session).map(row => [row.sets, row.result.replace(/\s/g, ' '), row.record]), [[2, '90 kg × 5', false], [1, '100 kg × 3', false]]);
});

test('days inside a sentence follow each language', () => {
  const options = { today, inline: true };
  setLanguage('it'); assert.deepEqual([formatDay(today, options), formatDay('2026-12-21', options), formatDay('2026-12-21', { today })], ['oggi', 'lun 21 dic', 'Lun 21 dic']);
  setLanguage('en'); assert.deepEqual([formatDay(today, options), formatDay('2026-12-21', options)], ['today', 'Mon 21 Dec']);
});
