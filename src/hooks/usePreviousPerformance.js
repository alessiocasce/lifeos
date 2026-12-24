import { useEffect, useRef, useState } from 'react';
import { workoutApi } from '../services/lifeosApi';
import { exerciseIdentityKey } from '../utils/exerciseCatalog';

// Loaded history covers only the newest workouts. When older ones exist, ask the
// server for this exercise so "Last time" is right however long ago it was.
export function useOlderExerciseSessions({ userId, session, exercise, enabled }) {
  const key = enabled && userId && session && (exercise.exercise || exercise.exercise_id)
    ? JSON.stringify([userId, session.id, session.performed_on, exerciseIdentityKey(exercise)]) : null;
  const cache = useRef(new Map());
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!key || cache.current.get(key)?.status === 'ready') return undefined;
    let active = true;
    const store = value => { cache.current.set(key, value); if (active) refresh(count => count + 1); };
    store({ status: 'loading', sessions: [] });
    workoutApi.withExercise({ exercise: exercise.exercise, exercise_id: exercise.exercise_id }, { onOrBefore: session.performed_on, excludeId: session.id })
      .then(sessions => store({ status: 'ready', sessions }), () => store({ status: 'error', sessions: [] }));
    return () => { active = false; };
  }, [key]);
  return cache.current.get(key) || { status: key ? 'loading' : 'ready', sessions: [] };
}
