// Sets that could not reach the server yet. Entries are kept per account and,
// unlike drafts, survive sign-out: they are recorded work, not unsaved input.
const PREFIX = 'lifeos:training-outbox:v1:';

function storageOrNull(storage) {
  try { return storage ?? globalThis.localStorage ?? null; } catch { return null; }
}

export function readOutbox(userId, { storage } = {}) {
  if (!userId) return [];
  try {
    const rows = JSON.parse(storageOrNull(storage)?.getItem(PREFIX + userId) || '[]');
    return Array.isArray(rows) ? rows.filter(entry => entry?.id && entry.workout_id && ['save', 'delete'].includes(entry.op)) : [];
  } catch { return []; }
}

function writeOutbox(userId, entries, storage) {
  try {
    const target = storageOrNull(storage);
    if (!userId || !target) return false;
    if (entries.length) target.setItem(PREFIX + userId, JSON.stringify(entries));
    else target.removeItem(PREFIX + userId);
    return true;
  } catch { return false; }
}

// `rev` lets a sync that was already in flight notice a newer local edit.
export function queueOutbox(userId, { op, id, workout_id, row = null, error = '' }, options = {}) {
  const entries = readOutbox(userId, options);
  const index = entries.findIndex(entry => entry.id === id);
  const next = { op, id, workout_id, row, error, rev: (entries[index]?.rev || 0) + 1 };
  if (index < 0) entries.push(next); else entries[index] = next;
  return writeOutbox(userId, entries, options.storage);
}

export function settleOutbox(userId, id, rev, options = {}) {
  const entries = readOutbox(userId, options);
  const current = entries.find(entry => entry.id === id);
  if (!current || current.rev !== rev) return false;
  return writeOutbox(userId, entries.filter(entry => entry !== current), options.storage);
}

export function failOutbox(userId, id, rev, error, options = {}) {
  const entries = readOutbox(userId, options);
  const current = entries.find(entry => entry.id === id && entry.rev === rev);
  if (!current) return false;
  current.error = String(error || '').slice(0, 300);
  return writeOutbox(userId, entries, options.storage);
}

export function dropWorkoutOutbox(userId, workoutId, options = {}) {
  return writeOutbox(userId, readOutbox(userId, options).filter(entry => entry.workout_id !== workoutId), options.storage);
}

export const hasPendingSets = (userId, workoutId, options = {}) => readOutbox(userId, options).some(entry => entry.workout_id === workoutId);

// Show queued work on top of whatever the server returned.
export function overlayOutbox(sessions, entries) {
  if (!entries.length) return sessions;
  return sessions.map(session => {
    const mine = entries.filter(entry => entry.workout_id === session.id);
    if (!mine.length) return session;
    const sets = new Map((session.workout_sets || []).map(set => [set.id, set]));
    for (const entry of mine) {
      if (entry.op === 'delete') sets.delete(entry.id);
      else sets.set(entry.id, { ...sets.get(entry.id), ...entry.row, pending: true, sync_error: entry.error || '' });
    }
    return { ...session, workout_sets: [...sets.values()] };
  });
}

// The request never got a server answer, so the outcome is unknown. Errors with
// a database code are real answers and must never be queued.
export function isNetworkError(error) {
  // 20 and 23 are the DOM codes of an aborted and a timed-out request, not database codes.
  return Boolean(error) && (!error.code || ['20', '23'].includes(String(error.code)))
    && /failed to fetch|fetch failed|networkerror|network request failed|load failed|aborted|aborterror|timed out|timeout/i.test(`${error.name || ''} ${error.message || ''}`);
}

export const OFFLINE_MESSAGE = 'You appear to be offline. Check your connection and try again.';

// Never show the browser's own "Failed to fetch" text.
export function friendlyWorkoutError(error) {
  return isNetworkError(error) ? Object.assign(new Error(OFFLINE_MESSAGE), { cause: error }) : error;
}

// An auth refresh can stall a request before it is even sent, so bound the whole call.
export function withTimeout(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('The request timed out.')), ms);
  })]).finally(() => clearTimeout(timer));
}
