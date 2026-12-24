import { useEffect, useMemo, useState } from 'react';
import { useOptionalLifeOS } from '../context/LifeOSContext';
import { workoutSetApi } from '../services/lifeosApi';
import { exerciseIdentityKey, resolveExercise } from '../utils/exerciseCatalog';

const older = new Map();

// Newest first, one entry per exercise, from sets that were really logged.
export function recentExercises(sessions = [], activeId = null) {
  const time = value => Date.parse(value) || 0;
  const ordered = sessions.slice().sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId)
    || String(b.performed_on || '').localeCompare(String(a.performed_on || '')) || time(b.started_at) - time(a.started_at));
  const found = new Map();
  for (const session of ordered) {
    for (const set of (session.workout_sets || []).slice().sort((a, b) => time(b.performed_at) - time(a.performed_at))) {
      const key = exerciseIdentityKey(set);
      if (set.exercise && !found.has(key)) found.set(key, set);
    }
  }
  return [...found.values()];
}

export const customExerciseNames = rows => [...new Map(rows.filter(row => row.exercise?.trim() && !resolveExercise(row))
  .map(row => [exerciseIdentityKey({ exercise: row.exercise, exercise_id: null }), row.exercise.trim()])).values()];

export function useExerciseHistory(open) {
  const { authUser, activeWorkoutId, workoutSessions = [], workoutTemplates = [] } = useOptionalLifeOS() || {};
  const userId = authUser?.id;
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!open || !userId || older.has(userId)) return undefined;
    let active = true;
    workoutSetApi.customExercises().then(names => { older.set(userId, names); if (active) refresh(count => count + 1); }, () => {});
    return () => { active = false; };
  }, [open, userId]);
  const names = older.get(userId);
  return useMemo(() => {
    if (!open) return { recent: [], customs: [] };
    const recent = recentExercises(workoutSessions, activeWorkoutId);
    return { recent, customs: customExerciseNames([...recent, ...workoutTemplates.flatMap(template => template.workout_template_exercises || []),
      ...(names || []).map(exercise => ({ exercise, exercise_id: null }))]) };
  }, [open, workoutSessions, workoutTemplates, activeWorkoutId, names]);
}
