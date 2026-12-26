import { addDays } from './date.js';

// What this account last saw, kept on this device so the app opens filled in and refreshes
// behind. Health and workouts are left out on purpose. Signing out erases it.
const PREFIX = 'lifeos:snapshot:v1:', LAST = 'lifeos:last-account:v1';
const LIMITS = { expenses: 150, memos: 200, projects: 60, workoutTemplates: 60 };
export const SNAPSHOT_KEYS = ['profile', 'preferences', 'calendarEvents', 'memos', 'projects', 'expenses', 'workoutTemplates', 'personal'];

function storageOrNull(storage) {
  try { return storage ?? globalThis.localStorage ?? null; } catch { return null; }
}

export function readSnapshot(userId, { storage } = {}) {
  if (!userId) return {};
  try {
    const value = JSON.parse(storageOrNull(storage)?.getItem(PREFIX + userId) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(SNAPSHOT_KEYS.filter(key => key in value).map(key => [key, value[key]])) : {};
  } catch { return {}; }
}

export function writeSnapshot(userId, patch, { storage, today } = {}) {
  const target = storageOrNull(storage);
  if (!userId || !target) return false;
  const next = { ...readSnapshot(userId, { storage }) };
  for (const key of SNAPSHOT_KEYS) {
    if (!(key in patch)) continue;
    let value = patch[key];
    if (key === 'calendarEvents' && today) value = value.filter(row => row.event_date >= addDays(today, -7) && row.event_date <= addDays(today, 21));
    if (Array.isArray(value)) value = value.filter(row => !row.pending).slice(0, LIMITS[key] || 300);
    next[key] = value;
  }
  try { target.setItem(PREFIX + userId, JSON.stringify(next)); return true; }
  catch { try { target.removeItem(PREFIX + userId); } catch { /* Storage unavailable. */ } return false; }
}

export function readLastAccount({ storage } = {}) {
  try {
    const value = JSON.parse(storageOrNull(storage)?.getItem(LAST) || 'null');
    return typeof value?.id === 'string' ? value : null;
  } catch { return null; }
}
export function rememberAccount(user, { storage } = {}) {
  try { storageOrNull(storage)?.setItem(LAST, JSON.stringify({ id: user.id, email: user.email || '' })); } catch { /* Opening is only slower. */ }
}

export function eraseSnapshots({ storage } = {}) {
  try {
    const target = storageOrNull(storage);
    const keys = Array.from({ length: target?.length || 0 }, (_, index) => target.key(index));
    for (const key of keys) if (key?.startsWith(PREFIX) || key === LAST) target.removeItem(key);
  } catch { /* Signing out must still succeed. */ }
}
