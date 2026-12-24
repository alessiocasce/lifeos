import { addDays } from './date.js';
import { exerciseIdentityKey, exerciseLabel, resolveExercise } from './exerciseCatalog.js';
import { bestPerformance, comparePerformance, estimateOneRepMax, exerciseMeasure } from './trainingMetrics.js';
import { weekDates } from './workoutHistoryFilter.js';

// Every rule here is explained in docs/specs/training-progress.md.
export const PROGRESS_RANGES = [
  { key: '4w', weeks: 4, short: '4 wk', label: '4 weeks', period: 'in the last 4 weeks', span: 'last 4 weeks' },
  { key: '12w', weeks: 12, short: '12 wk', label: '12 weeks', period: 'in the last 12 weeks', span: 'last 12 weeks' },
  { key: '1y', weeks: 52, short: '1 yr', label: '1 year', period: 'in the last year', span: 'last year' },
  { key: 'all', weeks: null, short: 'All', label: 'All time', period: 'in your whole log', span: 'all time' },
];
export const REP_TARGETS = [1, 3, 5, 8, 10, 12];
const ROUGH_REPS = 12;
const DAY = 86400000;

const time = date => Date.parse(`${date}T12:00:00Z`);
export const daysBetween = (from, to) => Math.round((time(to) - time(from)) / DAY);
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const median = values => {
  const sorted = values.slice().sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

// Whole weeks plus the current, incomplete one.
export function progressWindow(range, today) {
  const { weeks } = PROGRESS_RANGES.find(item => item.key === range) || PROGRESS_RANGES[1];
  const thisWeek = weekDates(today)[0];
  // An exercise left alone for 12 weeks has no current trend, however long the period.
  const recent = addDays(thisWeek, -84);
  // `trend` starts the verdict: never more than 12 weeks back, so an old gain cannot hide a recent loss.
  return { today, thisWeek, weeks, recent, trend: weeks && weeks < 12 ? addDays(thisWeek, -7 * weeks) : recent, from: weeks ? addDays(thisWeek, -7 * weeks) : null, before: weeks ? addDays(thisWeek, -14 * weeks) : null };
}

// Loaded workouts are fresher than the history read: they include edits and unsynced sets.
export function mergeLoadedWorkouts(rows, sessions = []) {
  const loaded = new Map(sessions.map(session => [session.id, session]));
  return [...rows.filter(row => !loaded.has(row.workout_id)),
    ...sessions.flatMap(session => (session.workout_sets || []).map(set => ({ ...set, workout_id: session.id, performed_on: session.performed_on })))];
}

// Community workouts carry their sets in the order they were done, but no times. The made-up
// `performed_at` keeps that order, and keeps two workouts of one day apart.
export function sharedHistoryRows(shares) {
  return shares.flatMap(share => (share.sets || []).map(({ exercise, exercise_id, set_number, is_warmup, weight, reps }, index) => {
    const id = `${share.id}:${String(index).padStart(3, '0')}`;
    return { id, workout_id: share.id, performed_on: share.performed_on, performed_at: id, exercise, exercise_id, set_number, is_warmup, weight, reps };
  }));
}
export const sharedHistoryVersion = shares => shares.map(share => `${share.id}:${share.performed_on}:${share.set_count}`).join();

export function countedSets(rows, today) {
  return rows.filter(set => !set.is_warmup && String(set.exercise || '').trim() && /^\d{4}-\d{2}-\d{2}$/.test(set.performed_on || '') && set.performed_on <= today
    && Number(set.reps) > 0 && Number.isFinite(Number(set.reps)) && set.weight !== null && set.weight !== '' && Number.isFinite(Number(set.weight)) && Number(set.weight) >= 0);
}

const byTime = (a, b) => String(a.performed_at || '').localeCompare(String(b.performed_at || '')) || Number(a.set_number) - Number(b.set_number);
const reps = set => Number(set.reps), weight = set => Number(set.weight);

export function buildExercises(sets) {
  const groups = new Map();
  for (const set of sets) {
    const key = exerciseIdentityKey(set);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(set);
  }
  return [...groups].map(([key, own]) => {
    const days = new Map();
    for (const set of own) days.set(set.performed_on, [...(days.get(set.performed_on) || []), set]);
    const sessions = [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, daySets]) => ({ date, sets: daySets.sort(byTime) }));
    const sample = sessions.at(-1).sets.at(-1), exercise = resolveExercise(sample);
    let measure = exerciseMeasure(exercise, own);
    // Nothing was ever loaded, so the only thing that can progress is the reps.
    if (measure === 'load' && !own.some(set => weight(set) > 0)) measure = 'bodyweight';
    // One weighted set long ago must not hide progress in reps, so recent sessions decide.
    if (measure === 'bodyweight' && sessions.slice(-3).some(session => session.sets.some(set => weight(set) > 0))) measure = 'added';
    return { key, label: exerciseLabel(sample), measure, category: exercise?.category || 'other', loadType: exercise?.load_type || null, equipment: exercise?.equipment || null, sessions };
  });
}

const rankAs = measure => measure === 'added' ? 'bodyweight' : measure;
export const topSet = (sets, measure) => bestPerformance(sets, rankAs(measure));

// `clear` is more than one rep can explain and counts alone. `held` is smaller and counts
// only when every latest session is beyond every first one. Weight on the bar does not
// wobble like reps do, so assistance and added weight need no second limit.
const METRICS = {
  e1rm: { key: 'e1rm', label: 'Estimated 1RM', unit: 'kg', better: 1, relative: true, clear: 3.5, held: 1, value: set => estimateOneRepMax(set.weight, set.reps) },
  weight: { key: 'weight', label: 'Top weight', unit: 'kg', digits: 2, better: 1, relative: true, clear: 2.5, held: 1, value: set => weight(set) || null },
  volume: { key: 'volume', label: 'Volume', unit: 'kg', better: 0, total: true, value: set => weight(set) * reps(set) || null },
  reps: { key: 'reps', label: 'Most reps', unit: 'reps', better: 1, absolute: true, clear: 2, held: 1, value: set => weight(set) > 0 ? null : reps(set) },
  topReps: { key: 'topReps', label: 'Reps on the top set', unit: 'reps', better: 1, absolute: true, clear: 2, held: 1, top: true, value: reps },
  totalReps: { key: 'totalReps', label: 'Total reps', unit: 'reps', better: 0, total: true, value: reps },
  added: { key: 'added', label: 'Added weight', unit: 'kg', digits: 2, better: 1, absolute: true, clear: 1, held: 1, value: weight },
  assistance: { key: 'assistance', label: 'Assistance', unit: 'kg', digits: 2, better: -1, absolute: true, clear: 1, held: 1, value: weight },
  hold: { key: 'hold', label: 'Longest hold', unit: 's', better: 1, relative: true, clear: 10, held: 5, value: reps },
  totalHold: { key: 'totalHold', label: 'Total time', unit: 's', better: 0, total: true, value: reps },
  minutes: { key: 'minutes', label: 'Time', unit: 'min', better: 0, total: true, value: reps },
};
const MEASURE_METRICS = {
  load: ['e1rm', 'weight', 'volume'], bodyweight: ['reps', 'totalReps'], added: ['added', 'topReps', 'totalReps'],
  assistance: ['assistance', 'topReps'], seconds: ['hold', 'totalHold'], minutes: ['minutes'],
};
export const exerciseMetrics = exercise => MEASURE_METRICS[exercise.measure].map(key => METRICS[key]);

// One point per session over the whole log; `best` marks a session that beat all earlier ones.
export function exercisePoints(exercise, metric) {
  let record = null;
  const points = [];
  for (const { date, sets } of exercise.sessions) {
    const top = topSet(sets, exercise.measure);
    let set = top, value;
    if (metric.total) value = sets.reduce((sum, item) => sum + (metric.value(item) || 0), 0) || null;
    else if (metric.top) value = metric.value(top);
    else {
      set = sets.reduce((best, item) => {
        const next = metric.value(item);
        if (next === null) return best;
        const gain = best ? (next - metric.value(best)) * metric.better : 1;
        return gain > 0 || (gain === 0 && comparePerformance(item, best, rankAs(exercise.measure)) > 0) ? item : best;
      }, null);
      value = set ? metric.value(set) : null;
    }
    if (value === null) continue;
    // Reps on the top set only compare at equal weight, so they never set a record.
    const best = Boolean(metric.better && !metric.top && record !== null && (value - record) * metric.better > 1e-9);
    if (record === null || best) record = value;
    points.push({ date, value, set, sets, workoutId: set.workout_id, best, rough: metric.key === 'e1rm' && reps(set) > ROUGH_REPS });
  }
  return points;
}

// Small charts have no room for hundreds of sessions: the middle value of equal groups keeps the shape.
export function thinPoints(points, limit = 24) {
  if (points.length <= limit) return points;
  const earlier = points.slice(0, -1), size = earlier.length / (limit - 1);
  return [...Array.from({ length: limit - 1 }, (_, index) => {
    const group = earlier.slice(Math.round(index * size), Math.round((index + 1) * size));
    return { date: group[group.length >> 1].date, value: median(group.map(point => point.value)) };
  }), points.at(-1)];
}

export const inWindow = (points, window) => window.from ? points.filter(point => point.date >= window.from) : points;

// The change exactly as the page shows it, so a verdict never depends on hidden decimals.
export const shownPercent = ratio => Math.round(ratio * 1000) / 10;
export const shownChange = change => Math.round(change * 100) / 100;

// The start of the points against their end, robust to one odd day.
export function compareEnds(points, metric) {
  if (points.length < 4) return null;
  const count = points.length >= 6 ? 3 : 2, middle = count === 3 ? median : mean;
  const first = points.slice(0, count).map(point => point.value), last = points.slice(-count).map(point => point.value);
  const from = middle(first), to = middle(last), change = to - from, ratio = from > 0 ? change / from : null;
  const size = Math.abs(metric.relative ? shownPercent(ratio ?? 0) : shownChange(change));
  const held = change > 0 ? Math.min(...last) > Math.max(...first) : Math.max(...last) < Math.min(...first);
  const moved = size >= metric.clear || (held && size >= metric.held);
  const status = !metric.better ? 'neutral' : !moved ? 'steady' : change * metric.better > 0 ? 'up' : 'down';
  // A visible change that is still called steady needs a reason on the page.
  return { count, from, to, change, ratio, status, overlap: status === 'steady' && size >= metric.held };
}

// The verdict, and for periods over 12 weeks also the change over the whole period.
export function compareTrend(points, metric, window) {
  const start = points.findIndex(point => point.date >= window.trend), recent = start < 0 ? [] : points.slice(start);
  const comparison = compareEnds(recent, metric);
  return { comparison: comparison && { ...comparison, start }, sessions: recent.length, long: start === 0 ? null : compareEnds(points, metric) };
}

export function summarizeExercise(exercise, window) {
  const metrics = exerciseMetrics(exercise);
  let metric = metrics[0], points = inWindow(exercisePoints(exercise, metric), window), trend = compareTrend(points, metric, window);
  if (trend.comparison?.status === 'steady' && ['added', 'assistance'].includes(metric.key)) {
    const repPoints = inWindow(exercisePoints(exercise, METRICS.topReps), window), repTrend = compareTrend(repPoints, METRICS.topReps, window);
    if (repTrend.comparison && repTrend.comparison.status !== 'steady') { metric = METRICS.topReps; points = repPoints; trend = repTrend; }
  }
  const { comparison } = trend, latest = exercise.sessions.at(-1);
  const active = latest.date >= window.trend;
  const status = !active ? 'idle' : exercise.measure === 'minutes' ? 'cardio' : comparison?.status || 'early';
  return { exercise, metric, points, comparison, long: trend.long, recentCount: trend.sessions, status, lastDate: latest.date, lastSet: topSet(latest.sets, exercise.measure),
    score: comparison ? Math.abs(comparison.ratio ?? comparison.change) : 0 };
}

export const PROGRESS_GROUPS = ['up', 'steady', 'down', 'cardio', 'early', 'idle'];
export function progressOverview(exercises, window) {
  const groups = Object.fromEntries(PROGRESS_GROUPS.map(key => [key, []]));
  for (const exercise of exercises) { const summary = summarizeExercise(exercise, window); groups[summary.status].push(summary); }
  const recent = (a, b) => b.lastDate.localeCompare(a.lastDate) || a.exercise.label.localeCompare(b.exercise.label);
  for (const key of PROGRESS_GROUPS) groups[key].sort((a, b) => (['up', 'down'].includes(key) ? b.score - a.score : 0) || recent(a, b));
  return { groups, judged: groups.up.length + groups.steady.length + groups.down.length };
}

export function recentBests(exercises, window) {
  return exercises.flatMap(exercise => {
    const metric = exerciseMetrics(exercise)[0];
    if (!metric.better) return [];
    const points = exercisePoints(exercise, metric), latest = points.filter(point => point.best && (!window.from || point.date >= window.from)).at(-1);
    if (!latest) return [];
    const earlier = window.from ? points.filter(point => point.date < window.from) : [];
    // With nothing before the period, the gain is counted from the first session.
    const previous = earlier.reduce((best, point) => (point.value - best) * metric.better > 0 ? point.value : best, points[0].value);
    return [{ key: exercise.key, exercise, metric, point: latest, previous }];
  }).sort((a, b) => b.point.date.localeCompare(a.point.date) || a.exercise.label.localeCompare(b.exercise.label));
}

export function heaviestByReps(exercise) {
  const sets = exercise.sessions.flatMap(session => session.sets);
  return REP_TARGETS.map(target => ({ target, weight: Math.max(0, ...sets.filter(set => reps(set) >= target).map(weight)) || null }));
}

// A session far above the others is more often a typing mistake than a record.
export function unusualPoint(points) {
  if (points.length < 4) return null;
  const top = points.reduce((best, point) => point.value > best.value ? point : best);
  return top.value > 1.8 * median(points.filter(point => point !== top).map(point => point.value)) ? top : null;
}

const isCardio = set => resolveExercise(set)?.category === 'cardio';
const weekStarts = new Map();
function weekOf(date) {
  if (!weekStarts.has(date)) weekStarts.set(date, weekDates(date)[0]);
  return weekStarts.get(date);
}

export function trainingWeeks(sets, window) {
  const weeks = new Map();
  let first = null;
  for (const set of sets) {
    const start = weekOf(set.performed_on);
    if (!first || start < first) first = start;
    const week = weeks.get(start) || { days: new Set(), sets: 0 };
    week.days.add(set.performed_on);
    if (!isCardio(set)) week.sets += 1;
    weeks.set(start, week);
  }
  if (!first) return { columns: [], average: null, before: null };
  const list = (from, to) => { const result = []; for (let start = from; start < to; start = addDays(start, 7)) { const week = weeks.get(start); result.push({ start, days: [...(week?.days || [])].sort(), sets: week?.sets || 0 }); } return result; };
  const average = rows => rows.length ? { weeks: rows.length, days: mean(rows.map(row => row.days.length)), sets: mean(rows.map(row => row.sets)) } : null;
  const from = window.from && window.from > first ? window.from : first;
  const complete = list(from, window.thisWeek);
  // The page shows the whole chosen period; only the averages start at the first log.
  const shown = [...list(window.from || first, window.thisWeek), ...list(window.thisWeek, addDays(window.thisWeek, 7))].map(row => ({ ...row, current: row.start === window.thisWeek }));
  return { columns: shown, average: average(complete), before: window.before && first <= window.before ? average(list(window.before, window.from)) : null };
}

// Long logs read better by month. A week belongs to the month of its Thursday, as in ISO weeks.
export function monthColumns(columns) {
  const months = new Map();
  for (const column of columns) {
    if (column.current) continue;
    const key = addDays(column.start, 3).slice(0, 7);
    months.set(key, [...(months.get(key) || []), column]);
  }
  return [...months].map(([key, weeks]) => ({ start: `${key}-01`, weeks: weeks.length, days: mean(weeks.map(week => week.days.length)), sets: mean(weeks.map(week => week.sets)) }));
}

export function muscleSets(sets, window) {
  const counted = sets.filter(set => !isCardio(set));
  const first = sets.reduce((earliest, set) => !earliest || set.performed_on < earliest ? set.performed_on : earliest, null);
  if (!first) return { rows: [], weeks: 0, compared: false };
  const firstWeek = weekOf(first), from = window.from && window.from > firstWeek ? window.from : firstWeek;
  const weeks = daysBetween(from, window.thisWeek) / 7, compared = Boolean(window.before && firstWeek <= window.before);
  const totals = new Map();
  for (const set of counted) {
    const muscle = resolveExercise(set)?.category || 'other';
    const row = totals.get(muscle) || { muscle, period: 0, current: 0, before: 0 };
    if (set.performed_on >= window.thisWeek) row.current += 1;
    else if (set.performed_on >= from) row.period += 1;
    else if (compared && set.performed_on >= window.before) row.before += 1;
    totals.set(muscle, row);
  }
  return { weeks, compared, rows: [...totals.values()].filter(row => row.period || row.current || row.before)
    .map(row => ({ muscle: row.muscle, current: row.current, perWeek: weeks ? row.period / weeks : null, before: compared ? row.before / window.weeks : null }))
    .sort((a, b) => (a.muscle === 'other') - (b.muscle === 'other') || (b.perWeek ?? b.current) - (a.perWeek ?? a.current) || b.current - a.current || a.muscle.localeCompare(b.muscle)) };
}

// Vertical range for a level chart: never so tight that noise looks like a trend.
export function valueDomain(values, metric) {
  const low = Math.min(...values), high = Math.max(...values), middle = (low + high) / 2;
  const smallest = metric.unit === 'reps' ? 4 : metric.unit === 's' ? 10 : metric.absolute ? 5 : Math.max(middle * .1, 1);
  const pad = Math.max(0, smallest - (high - low)) / 2;
  const bottom = Math.max(0, low - pad);
  return [bottom, Math.max(high + pad, bottom + smallest)];
}

export function niceTicks(min, max, target = 4) {
  if (min === max) { const pad = Math.abs(min) * .1 || 1; min -= pad; max += pad; }
  const raw = (max - min) / target, power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(factor => factor * power).find(value => value >= raw);
  const ticks = [];
  for (let index = Math.floor(min / step); index * step < max + step; index += 1) ticks.push(Math.round(index * step * 1000) / 1000);
  return ticks;
}

// Indexes i where the line from point i to i + 1 crosses a real break in training.
export function trainingGaps(points) {
  const intervals = points.slice(1).map((point, index) => daysBetween(points[index].date, point.date));
  if (!intervals.length) return new Set();
  const limit = Math.max(28, 3 * median(intervals));
  return new Set(intervals.flatMap((days, index) => days > limit || (intervals.length === 1 && days > 28) ? [index] : []));
}
