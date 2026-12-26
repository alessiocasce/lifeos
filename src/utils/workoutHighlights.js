import { exerciseIdentityKey } from './exerciseCatalog.js';
import { comparePerformance } from './trainingMetrics.js';
import { buildExercises, countedSets, exerciseMetrics, exercisePoints, topSet, unusualPoint } from './trainingProgress.js';

const rankAs = measure => measure === 'added' ? 'bodyweight' : measure;

// Bests are found by the rules of the Progress page and always shown as the set that was lifted.
export function bestsBetween(exercises, keep) {
  return exercises.flatMap(exercise => {
    const metric = exerciseMetrics(exercise)[0];
    if (!metric.better) return [];
    const points = exercisePoints(exercise, metric), odd = unusualPoint(points);
    const index = points.findLastIndex(point => point.best && point !== odd && keep(point));
    if (index < 0) return [];
    const first = points.findIndex(keep), before = points.slice(0, first).reduce((best, point) => !best || (point.value - best.value) * metric.better > 0 ? point : best, null);
    return before ? [{ key: exercise.key, label: exercise.label, set: points[index].set, before: before.set, date: points[index].date }] : [];
  });
}

// What this workout changed: new bests, and each exercise against the last time it was done.
export function workoutHighlights(session, rows, today) {
  const own = new Set((session.workout_sets || []).filter(set => !set.is_warmup).map(exerciseIdentityKey));
  // Workouts of a later day do not count: this page may be opened again afterwards.
  const exercises = buildExercises(countedSets(rows, today).filter(set => set.performed_on <= session.performed_on)).filter(exercise => own.has(exercise.key));
  const records = bestsBetween(exercises, point => point.date === session.performed_on && point.set.workout_id === session.id);
  const last = new Map();
  let better = 0, compared = 0;
  for (const exercise of exercises) {
    const now = exercise.sessions.find(day => day.date === session.performed_on)?.sets.filter(set => set.workout_id === session.id) || [];
    const previous = exercise.sessions.filter(day => day.date < session.performed_on).at(-1);
    if (!now.length || !previous) continue;
    const top = topSet(now, exercise.measure), before = topSet(previous.sets, exercise.measure), change = Math.sign(comparePerformance(top, before, rankAs(exercise.measure)));
    last.set(exercise.key, { date: previous.date, set: before, change });
    if (exercise.measure === 'minutes') continue;
    compared += 1; if (change > 0) better += 1;
  }
  return { records, last, better, compared };
}

// The same Rankings payload with this workout taken out, or null when it is not in there yet.
export function payloadWithout(payload, viewerId, session) {
  const viewer = payload?.members?.find(member => member.user_id === viewerId);
  if (!viewer) return null;
  const mine = (session.workout_sets || []).filter(set => !set.is_warmup).map(set => ({ weight: Number(set.weight), reps: Number(set.reps) })), lifts = {};
  let removed = 0;
  for (const [id, sets] of Object.entries(viewer.lifts || {})) {
    const left = sets.filter(([date, weight, reps]) => date !== session.performed_on || !mine.some(set => set.weight === Number(weight) && set.reps === Number(reps)));
    removed += sets.length - left.length;
    if (left.length) lifts[id] = left;
  }
  if (!removed) return null;
  const days = (viewer.days || []).map(([date, sets]) => date === session.performed_on ? [date, Math.max(0, sets - mine.length)] : [date, sets]).filter(([, sets]) => sets > 0);
  return { ...payload, members: payload.members.map(member => member === viewer ? { ...viewer, lifts, days } : member) };
}

// Places this workout changed. Every member is ranked in both, so nothing is compared one to one.
export function rankingChanges(now, before) {
  const place = ranking => ranking.ranked.find(entry => entry.member.isViewer)?.place ?? null;
  const boards = ['strength', 'consistency', 'progress'].flatMap(key => {
    const to = place(now[key]), from = place(before[key]);
    return to && to !== from ? [{ key, from, to, count: now[key].ranked.length }] : [];
  });
  const lifts = now.boards.flatMap(board => {
    const old = before.boards.find(item => item.info.id === board.info.id), to = board.mine?.place ?? null, from = old?.mine?.place ?? null;
    return to && board.entries.length > 1 && (from === null || to < from) ? [{ key: `lift:${board.info.id}`, label: board.info.label, from, to, count: board.entries.length }] : [];
  }).sort((a, b) => a.to - b.to || b.count - a.count).slice(0, 3);
  return [...boards, ...lifts];
}
