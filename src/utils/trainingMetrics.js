// How a logged set is measured. `reps` holds minutes for cardio and seconds for
// holds, so every surface must ask here before labelling, ranking or summing it.
const SECONDS_SLUGS = new Set(['plank', 'side_plank', 'hollow_body_hold']);

export function exerciseMeasure(exercise, sets = []) {
  if (exercise?.category === 'cardio') return 'minutes';
  if (SECONDS_SLUGS.has(exercise?.slug)) return 'seconds';
  if (exercise?.load_type === 'assistance') return 'assistance';
  if (exercise && !exercise.uses_external_load) return 'bodyweight';
  if (exercise) return 'load';
  // Custom names carry no metadata: any recorded load means load is what matters.
  return sets.some(set => Number(set.weight) > 0) ? 'load' : 'bodyweight';
}

export const isDurationMeasure = measure => measure === 'minutes' || measure === 'seconds';

// Epley. One rep is already a one-rep max, so it is not inflated by the formula.
export function estimateOneRepMax(weight, reps) {
  const load = Number(weight), count = Number(reps);
  if (!Number.isFinite(load) || !Number.isFinite(count) || load <= 0 || count <= 0) return null;
  return Math.round(load * (count === 1 ? 1 : 1 + count / 30) * 10) / 10;
}

const number = value => Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : 0;

// Positive when `a` is the better performance.
export function comparePerformance(a, b, measure) {
  const weight = number(a?.weight) - number(b?.weight), reps = number(a?.reps) - number(b?.reps);
  if (measure === 'assistance') return -weight || reps;
  if (isDurationMeasure(measure)) return reps || weight;
  if (measure === 'bodyweight') return weight || reps;
  return number(estimateOneRepMax(a?.weight, a?.reps)) - number(estimateOneRepMax(b?.weight, b?.reps)) || weight || reps;
}

export function bestPerformance(sets, measure) {
  return (sets || []).reduce((best, set) => !best || comparePerformance(set, best, measure) > 0 ? set : best, null);
}

export function formatPerformance(set, measure) {
  if (!set) return '';
  const weight = number(set.weight);
  if (isDurationMeasure(measure)) return `${set.reps} ${measure === 'minutes' ? 'min' : 's'}${weight > 0 ? ` +${weight}kg` : ''}`;
  if (measure === 'assistance') return `${weight}kg assistance x ${set.reps}`;
  if (measure === 'bodyweight') return weight > 0 ? `+${weight}kg x ${set.reps}` : `${set.reps} reps`;
  return `${weight}kg x ${set.reps}`;
}
