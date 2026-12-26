export const UNDO_MS = 6000;

// A deleted row disappears at once and is deleted for real a few seconds later. Only one
// deletion waits at a time: starting another, leaving the app or signing out settles it.
export function createUndoQueue({ onChange, onStart = () => {}, onSettled = () => {}, onError = () => {}, delay = UNDO_MS, schedule = setTimeout, cancel = clearTimeout }) {
  let waiting = null;
  // Rows stay hidden while their deletion is on its way.
  const hidden = new Map();
  const publish = () => onChange([...hidden.values()]);
  const flush = () => {
    if (!waiting) return Promise.resolve();
    const entry = waiting;
    waiting = null;
    cancel(entry.timer);
    return Promise.resolve().then(entry.commit).then(() => { onSettled(entry); }, error => { onError(entry, error); })
      .finally(() => { hidden.delete(entry.key); publish(); });
  };
  return {
    add(entry) {
      if (hidden.has(entry.key)) return;
      void flush();
      waiting = { ...entry, timer: schedule(flush, delay) };
      hidden.set(entry.key, waiting);
      publish();
      onStart(waiting);
    },
    undo(key) {
      if (waiting?.key !== key) return false;
      cancel(waiting.timer);
      waiting = null;
      hidden.delete(key);
      publish();
      return true;
    },
    flush,
    // Another account must never see, or finish, this one's deletions.
    drop() { if (waiting) cancel(waiting.timer); waiting = null; hidden.clear(); publish(); },
  };
}
