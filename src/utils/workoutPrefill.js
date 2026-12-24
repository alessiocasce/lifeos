const numeric = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) ? String(value) : '';

// Only targets are copied. RPE and notes are outcomes of the completed set.
// The next working set starts from the one just done; a warmup says nothing
// about working load, so after it the previous session is the better guide.
export function nextWorkoutDraft(draft, historicalSets, savedSet, workingSetNumber, targetReps = null) {
  return prefillWorkoutTargets({ ...draft, is_warmup: false, set_number: workingSetNumber }, historicalSets, {
    afterSave: true, savedSet: savedSet && { ...savedSet, is_warmup: Boolean(draft.is_warmup) }, targetReps });
}

export function prefillWorkoutTargets(draft, historicalSets = [], { afterSave = false, savedSet = null, targetReps = null } = {}) {
  const warmup = Boolean(draft.is_warmup);
  const number = Number(draft.set_number);
  const candidates = historicalSets.filter((set) => Boolean(set.is_warmup) === warmup)
    .slice().sort((a, b) => Number(a.set_number) - Number(b.set_number));
  const sameSession = !warmup && savedSet && !savedSet.is_warmup ? savedSet : null;
  const target = sameSession
    || candidates.find((set) => Number(set.set_number) === number)
    || (warmup ? candidates[number - 1001] : null)
    || (afterSave ? savedSet : null);
  return {
    ...draft,
    weight: afterSave || draft.weight === '' ? numeric(target?.weight) : draft.weight,
    reps: afterSave || draft.reps === '' ? numeric(target?.reps) || (warmup ? '' : numeric(targetReps)) : draft.reps,
    ...(afterSave ? { rpe: '', notes: '' } : {}),
  };
}

// The exercise to log after `current` in a superset chain, skipping exercises
// that already have their target number of sets. Null when there is no partner.
export function nextSupersetExercise(plan, currentKey, keyOf, completedSets) {
  const index = plan.findIndex((exercise) => keyOf(exercise) === currentKey);
  if (index < 0) return null;
  let first = index, last = index;
  while (first > 0 && plan[first - 1].superset_with_next) first -= 1;
  while (last < plan.length - 1 && plan[last].superset_with_next) last += 1;
  const size = last - first + 1;
  for (let step = 1; step < size; step += 1) {
    const candidate = plan[first + (index - first + step) % size];
    if (!candidate.target_sets || completedSets(candidate) < Number(candidate.target_sets)) return candidate;
  }
  return null;
}
