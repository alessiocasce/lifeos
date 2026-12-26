import { addDays, localDate } from './date.js';
import { categoryTotals, sumExpenses } from './expenses.js';
import { getHabitEntry } from './habits.js';
import { buildExercises, countedSets } from './trainingProgress.js';
import { bestsBetween } from './workoutHighlights.js';

export const mondayOf = day => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
const dayOf = value => { const date = new Date(value); return Number.isNaN(date.getTime()) ? '' : localDate(0, date); };

export function projectMinutes(sessions, projects, from, to) {
  const totals = new Map();
  for (const session of sessions) {
    if (!session.ended_at) continue;
    const day = dayOf(session.started_at);
    if (!day || day < from || day >= to) continue;
    const minutes = Number(session.duration_minutes ?? (Date.parse(session.ended_at) - Date.parse(session.started_at)) / 60000);
    if (minutes > 0) totals.set(session.project_id, (totals.get(session.project_id) || 0) + minutes);
  }
  return [...totals].map(([id, minutes]) => ({ id, name: projects.find(project => project.id === id)?.name || '', minutes: Math.round(minutes) })).sort((a, b) => b.minutes - a.minutes);
}

const trainingMinutes = sessions => sessions.reduce((sum, session) => { const minutes = (Date.parse(session.ended_at) - Date.parse(session.started_at)) / 60000; return sum + (minutes >= 1 && minutes <= 720 ? minutes : 0); }, 0);

/** Everything recorded from Monday `start`. Parts with nothing in them come back null or empty. */
export function buildRecap({ start, today, workouts = [], sets = null, projects = [], projectSessions = [], expenses = null, expensesBefore = null, events = [], memos = [], healthLogs = [], habits = [] }) {
  const end = addDays(start, 7), inside = day => Boolean(day) && day >= start && day < end;
  const own = workouts.filter(session => session.ended_at && inside(session.performed_on)), counted = countedSets(sets || [], today);
  const weekSets = counted.filter(set => inside(set.performed_on)), ids = new Set([...own.map(session => session.id), ...weekSets.map(set => set.workout_id)]);
  const spent = expenses ? sumExpenses(expenses) : 0, logs = healthLogs.filter(log => inside(log.logged_on)), nights = logs.map(log => Number(log.sleep_hours)).filter(hours => hours > 0);
  const time = projectMinutes(projectSessions, projects, start, end);
  return {
    start, end,
    training: ids.size ? { workouts: ids.size, sets: weekSets.length, minutes: own.length === ids.size ? Math.round(trainingMinutes(own)) : 0, records: bestsBetween(buildExercises(counted.filter(set => set.performed_on < end)), point => inside(point.date)) } : null,
    projects: time, projectMinutes: time.reduce((sum, item) => sum + item.minutes, 0),
    money: spent ? { total: spent, before: expensesBefore ? sumExpenses(expensesBefore) : null, categories: categoryTotals(expenses).slice(0, 3) } : null,
    sleep: nights.length ? { hours: nights.reduce((sum, hours) => sum + hours, 0) / nights.length, nights: nights.length } : null,
    habits: habits.map(habit => ({ ...habit, days: logs.filter(log => getHabitEntry(log.hygiene, habit.id).count > 0).length })).filter(habit => habit.days),
    events: events.filter(event => event.status === 'done' && inside(event.event_date)).length,
    memos: memos.filter(memo => memo.status === 'done' && inside(dayOf(memo.updated_at))).length,
  };
}
export const recapIsEmpty = recap => !recap.training && !recap.projects.length && !recap.money && !recap.sleep && !recap.habits.length && !recap.events && !recap.memos;
