// One message at a time, above the dock.
let toast = null, timer = null, next = 0;
const listeners = new Set();
const publish = value => { toast = value; listeners.forEach(listener => listener()); };

export const subscribeToast = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export const currentToast = () => toast;
export function showToast({ duration = 4000, ...value }) {
  clearTimeout(timer);
  const id = ++next;
  publish({ ...value, id });
  timer = setTimeout(() => dismissToast(id), duration);
  return id;
}
export function dismissToast(id = toast?.id) {
  if (!toast || toast.id !== id) return;
  clearTimeout(timer);
  publish(null);
}
