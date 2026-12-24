import { useCallback, useEffect, useMemo, useState } from 'react';
import { workoutSetApi } from '../services/lifeosApi';
import { mergeLoadedWorkouts } from '../utils/trainingProgress';
import { friendlyWorkoutError } from '../utils/workoutOutbox';

// The last read of one account, so reopening Progress shows data at once.
let cache = { userId: null, sessions: null, rows: null, truncated: false };
let request = null;

// Shared only while nothing changed: a read started before a deletion still holds the deleted sets.
function read(userId, sessions) {
  if (request?.userId === userId && request.sessions === sessions) return request.promise;
  const promise = workoutSetApi.history().finally(() => { if (request?.promise === promise) request = null; });
  request = { userId, sessions, promise };
  return promise;
}

export function useTrainingHistory(userId, sessions) {
  const [state, setState] = useState(() => ({ rows: cache.userId === userId ? cache.rows : null, truncated: cache.userId === userId && cache.truncated, error: '' }));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!userId) return undefined;
    // Loaded workouts change after every save, edit, deletion and refresh.
    if (!attempt && cache.userId === userId && cache.sessions === sessions) return undefined;
    let current = true;
    read(userId, sessions).then(result => {
      if (!current) return;
      cache = { userId, sessions, ...result };
      setState({ ...result, error: '' });
    }, error => {
      if (current) setState(previous => ({ ...previous, error: friendlyWorkoutError(error).message || 'Progress could not be loaded.' }));
    });
    return () => { current = false; };
  }, [userId, sessions, attempt]);
  const rows = useMemo(() => state.rows ? mergeLoadedWorkouts(state.rows, sessions) : null, [state.rows, sessions]);
  const retry = useCallback(() => { setState(previous => ({ ...previous, error: '' })); setAttempt(value => value + 1); }, []);
  return { rows, truncated: state.truncated, error: state.error, retry };
}
