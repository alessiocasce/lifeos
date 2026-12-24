// What the Progress page is showing, kept for this browser session only.
const KEY = 'lifeos:progress-view:v1';
export const DEFAULT_PROGRESS_VIEW = { range: '12w', exercise: null, page: null, open: false, hubScroll: 0 };

function stored(userId) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY));
    return saved?.userId === userId ? saved : null;
  } catch { return null; }
}

export function readProgressView(userId) {
  const saved = userId ? stored(userId) : null;
  return saved ? { range: saved.range || DEFAULT_PROGRESS_VIEW.range, exercise: saved.exercise || null, page: saved.page || null, open: Boolean(saved.open), hubScroll: Number(saved.hubScroll) || 0 } : DEFAULT_PROGRESS_VIEW;
}

export function writeProgressView(userId, view, showing) {
  if (!userId) return;
  try { sessionStorage.setItem(KEY, JSON.stringify({ userId, ...view, showing })); } catch { /* Private browsing: the view is simply not kept. */ }
}

// Leaving Training clears `showing`; a reload does not. So a reload returns to
// Progress, while opening Training from inside the app always starts at Live.
export const reopensProgress = userId => Boolean(userId && stored(userId)?.showing);
