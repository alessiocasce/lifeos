import { addDays } from './date.js';

const ROTATION_DAYS = 42;

// Which template comes next: of those in use, the one done longest ago. That follows both a
// plain rotation (A, B, C) and one that repeats a day (A, B, A, C).
export function nextWorkout(templates, sessions, today) {
  if (sessions.some(session => !session.ended_at || session.performed_on === today)) return null;
  const from = addDays(today, -ROTATION_DAYS), last = new Map();
  for (const session of sessions) {
    if (!session.template_id || session.performed_on < from || session.performed_on > today) continue;
    const at = `${session.performed_on} ${session.started_at || ''}`;
    if (!last.has(session.template_id) || at > last.get(session.template_id)) last.set(session.template_id, at);
  }
  const used = templates.filter(template => last.has(template.id) && template.workout_template_exercises?.length);
  if (used.length < 2) return null;
  const template = used.reduce((oldest, item) => last.get(item.id) < last.get(oldest.id) ? item : oldest);
  return { template, lastOn: last.get(template.id).slice(0, 10) };
}
