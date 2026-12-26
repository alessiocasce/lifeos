// Expenses and memos written without a connection, and deletions that could not be sent yet.
// Each new row gets its ID on this device, so sending it twice can never create two.
const PREFIX = 'lifeos:records-outbox:v1:';
const KINDS = ['expense', 'memo', 'event'];

function storageOrNull(storage) {
  try { return storage ?? globalThis.localStorage ?? null; } catch { return null; }
}

export function readRecords(userId, { storage } = {}) {
  if (!userId) return [];
  try {
    const rows = JSON.parse(storageOrNull(storage)?.getItem(PREFIX + userId) || '[]');
    return Array.isArray(rows) ? rows.filter(entry => entry?.id && KINDS.includes(entry.kind) && ['create', 'update', 'delete'].includes(entry.op)) : [];
  } catch { return []; }
}

function write(userId, entries, storage) {
  try {
    const target = storageOrNull(storage);
    if (!userId || !target) return false;
    if (entries.length) target.setItem(PREFIX + userId, JSON.stringify(entries));
    else target.removeItem(PREFIX + userId);
    return true;
  } catch { return false; }
}

// `rev` lets a send that was already in flight notice a newer change.
export function queueRecord(userId, { kind, op, id, row = null }, options = {}) {
  const entries = readRecords(userId, options), index = entries.findIndex(entry => entry.id === id), current = entries[index];
  const next = { kind, id, op: op === 'update' && current?.op === 'create' ? 'create' : op, row: op === 'delete' ? null : { ...current?.row, ...row }, error: '', rev: (current?.rev || 0) + 1 };
  if (index < 0) entries.push(next); else entries[index] = next;
  return write(userId, entries, options.storage);
}

export function settleRecord(userId, id, rev, options = {}) {
  const entries = readRecords(userId, options), current = entries.find(entry => entry.id === id);
  if (!current) return false;
  if (current.rev === rev) return write(userId, entries.filter(entry => entry !== current), options.storage);
  // Saved, but edited again meanwhile: what is left to send is a change, not a new row.
  if (current.op === 'create') { current.op = 'update'; return write(userId, entries, options.storage); }
  return false;
}

export function dropRecord(userId, id, options = {}) {
  return write(userId, readRecords(userId, options).filter(entry => entry.id !== id), options.storage);
}

export function failRecord(userId, id, rev, error, options = {}) {
  const entries = readRecords(userId, options), current = entries.find(entry => entry.id === id && entry.rev === rev);
  if (!current) return false;
  current.error = String(error || '').slice(0, 300);
  return write(userId, entries, options.storage);
}

// Draw what is waiting over the rows the server returned.
export function overlayRecords(rows, entries, kind) {
  const mine = entries.filter(entry => entry.kind === kind);
  if (!mine.length) return rows;
  const byId = new Map(rows.map(row => [row.id, row]));
  for (const { id, op, row, error } of mine) {
    if (op === 'delete') byId.delete(id);
    // An edited row outside the loaded range is not invented from its changed fields.
    else if (op === 'create' || byId.has(id)) byId.set(id, { ...byId.get(id), ...row, id, pending: true, sync_error: error || '' });
  }
  return [...byId.values()];
}
