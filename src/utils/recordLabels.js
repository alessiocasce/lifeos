import { t } from '../i18n/index.js';

export const EXPENSE_CATEGORIES = ['Food', 'Training', 'Transport', 'Rent', 'Software', 'Books', 'Health', 'Other'];
export const EVENT_CATEGORIES = ['Work', 'Study', 'School', 'Health', 'Workout', 'Errands', 'Personal', 'Social', 'Entertainment', 'Sleep'];
export const EVENT_STATUSES = ['planned', 'done', 'skipped', 'cancelled'];
export const REPEATS = { daily: 'Every day', weekdays: 'Monday to Friday', weekly: 'Every week', biweekly: 'Every two weeks', monthly: 'Every month', yearly: 'Every year' };

const words = {
  planned: 'Planned', done: 'Done', skipped: 'Skipped', cancelled: 'Cancelled', dismissed: 'Dismissed', open: 'To do',
  active: 'Active project', paused: 'Paused', completed: 'Completed project', archived: 'Archived',
};
export const statusLabel = status => t(words[status] || String(status || ''));

const known = new Set([...EXPENSE_CATEGORIES, ...EVENT_CATEGORIES]);
// Only the app's own categories are translated; a category somebody typed stays as typed.
export const categoryLabel = category => known.has(category) ? t(category) : category || t('Other');
