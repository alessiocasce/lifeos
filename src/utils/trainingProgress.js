import { addDays } from './date.js';
import { exerciseIdentityKey, exerciseLabel, resolveExercise } from './exerciseCatalog.js';
import { bestPerformance, estimateOneRepMax, exerciseMeasure } from './trainingMetrics.js';
import { weekDates } from './workoutHistoryFilter.js';

export const PROGRESS_RANGES = [['4w', 28, '4 weeks'], ['12w', 84, '12 weeks'], ['1y', 365, '1 year'], ['all', null, 'All time']];
export const rangeStart = (range, today) => {
  const days = PROGRESS_RANGES.find(([key]) => key === range)?.[1];
  return days ? addDays(today, -(days - 1)) : null;
};

// Warmups are preparation and never count as progress.
export function groupProgress(rows) {
  const groups = new Map();
  for (const set of rows) {
    if (set.is_warmup || !set.exercise || !set.performed_on) continue;
    const key = exerciseIdentityKey(set);
    if (!groups.has(key)) groups.set(key, { key, sets: [] });
    groups.get(key).sets.push(set);
  }
  return [...groups.values()].map(group => {
    const last = group.sets.reduce((latest, set) => set.performed_on > latest.performed_on ? set : latest);
    return { ...group, sample: last, label: exerciseLabel(last), lastDate: last.performed_on, measure: exerciseMeasure(resolveExercise(last), group.sets) };
  }).sort((a, b) => b.lastDate.localeCompare(a.lastDate) || a.label.localeCompare(b.label));
}

// The question each kind of exercise can answer. `lower` marks fewer-is-better.
export function progressMetrics(measure) {
  if (measure === 'load') return [
    { key: 'e1rm', label: 'Estimated 1RM', unit: 'kg', value: set => estimateOneRepMax(set.weight, set.reps) },
    { key: 'weight', label: 'Heaviest weight', unit: 'kg', value: set => Number(set.weight) },
  ];
  if (measure === 'assistance') return [{ key: 'assistance', label: 'Lowest assistance', unit: 'kg', lower: true, value: set => Number(set.weight) }];
  if (measure === 'minutes') return [{ key: 'time', label: 'Longest session', unit: 'min', value: set => Number(set.reps) }];
  if (measure === 'seconds') return [{ key: 'time', label: 'Longest hold', unit: 's', value: set => Number(set.reps) }];
  return [{ key: 'reps', label: 'Most reps', unit: 'reps', value: set => Number(set.reps) }];
}

export function progressSeries(sets, metric, from = null) {
  const sessions = new Map();
  for (const set of sets) {
    if (from && set.performed_on < from) continue;
    const value = metric.value(set);
    if (!Number.isFinite(value) || value === null) continue;
    const current = sessions.get(set.workout_id);
    if (!current || (metric.lower ? value < current.value : value > current.value)) {
      sessions.set(set.workout_id, { id: set.workout_id, date: set.performed_on, startedAt: set.started_at || '', value, set });
    }
  }
  return [...sessions.values()].sort((a, b) => a.date.localeCompare(b.date) || a.startedAt.localeCompare(b.startedAt));
}

// All-time bests. The earliest set that reached a value holds the record.
export function personalRecords(groups) {
  return groups.map(group => {
    const ordered = group.sets.slice().sort((a, b) => a.performed_on.localeCompare(b.performed_on) || String(a.performed_at || '').localeCompare(String(b.performed_at || '')));
    const best = bestPerformance(ordered, group.measure);
    const heaviest = group.measure === 'load'
      ? ordered.reduce((top, set) => !top || Number(set.weight) > Number(top.weight) || (Number(set.weight) === Number(top.weight) && Number(set.reps) > Number(top.reps)) ? set : top, null) : null;
    return { key: group.key, label: group.label, measure: group.measure, best, heaviest: heaviest || best,
      e1rm: group.measure === 'load' ? estimateOneRepMax(best.weight, best.reps) : null, date: (heaviest || best).performed_on };
  });
}

const MUSCLES = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'quadriceps', 'hamstrings', 'glutes', 'calves', 'core', 'full_body', 'other'];

// Working sets per main muscle: this week, and the weekly average of the
// complete weeks in the range (counted from the first logged week).
export function weeklyMuscleSets(rows, today, from = null) {
  const monday = weekDates(today)[0];
  const counted = rows.filter(set => !set.is_warmup && set.performed_on && set.performed_on < addDays(monday, 7) && resolveExercise(set)?.category !== 'cardio');
  const past = counted.filter(set => set.performed_on < monday && (!from || set.performed_on >= weekDates(from)[0]));
  const first = past.reduce((earliest, set) => !earliest || set.performed_on < earliest ? set.performed_on : earliest, null);
  let weeks = 0;
  for (let day = first ? weekDates(first)[0] : monday; day < monday; day = addDays(day, 7)) weeks += 1;
  const count = (sets, muscle) => sets.filter(set => (resolveExercise(set)?.category || 'other') === muscle).length;
  const current = counted.filter(set => set.performed_on >= monday);
  return { weeks, rows: MUSCLES.map(muscle => ({ muscle, current: count(current, muscle), average: weeks ? Math.round(count(past, muscle) / weeks * 10) / 10 : null }))
    .filter(row => row.current || row.average) };
}

export function niceTicks(min, max, target = 4) {
  if (min === max) { const pad = Math.abs(min) * .1 || 1; min -= pad; max += pad; }
  const raw = (max - min) / target, power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(factor => factor * power).find(value => value >= raw);
  const ticks = [];
  for (let index = Math.floor(min / step); index * step < max + step; index += 1) ticks.push(Math.round(index * step * 1000) / 1000);
  return ticks;
}

