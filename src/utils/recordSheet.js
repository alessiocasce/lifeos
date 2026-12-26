// Which record is open in a sheet, from any screen.
let open = null, next = 0;
const listeners = new Set();
const publish = value => { open = value; listeners.forEach(listener => listener()); };

export const subscribeSheet = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export const currentSheet = () => open;
// kind: expense, memo, event, budget, habits or search. `id` opens a saved row, `draft` a new one.
export const openSheet = (kind, options = {}) => publish({ kind, ...options, key: ++next });
export const closeSheet = () => { if (open) publish(null); };
