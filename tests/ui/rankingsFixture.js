import { addDays, localDate } from '../../src/utils/date.js';

// Invented members for isolated browser tests. Nothing here reaches a real database.
export const ME = 'qa-user-a', MARTA = 'qa-user-b', LUCA = 'qa-user-c', SARA = 'qa-user-d';
export const TODAY = localDate();
const person = (user_id, username) => ({ user_id, username, avatar_url: null, avatar_path: null });
const LIFTS = { bench: ['Barbell Flat Bench Press', 'barbell_flat_bench_press'], squat: ['Barbell Back Squat', 'barbell_back_squat'], dead: ['Barbell Deadlift', 'barbell_deadlift'], press: ['Barbell Overhead Press', 'barbell_overhead_press'], row: ['Barbell Bent-Over Row', 'barbell_bent_over_row'], curl: ['Dumbbell Curl', 'dumbbell_curl'], leg: ['45-Degree Leg Press', 'leg_press_45'], pull: ['Pull-Up', 'pull_up'], help: ['Assisted Pull-Up', 'assisted_pull_up'], plank: ['Plank', 'plank'] };
export const slugOf = key => LIFTS[key][1];

export function share(id, author, ago, sets) {
  const rows = sets.flatMap(([key, weight, reps, count = 1]) => Array.from({ length: count }, () => ({ exercise: LIFTS[key][0], exercise_slug: LIFTS[key][1], weight, reps, is_warmup: false, rpe: 8, notes: null }))).map((set, index) => ({ ...set, set_number: index + 1 }));
  return { id, author_id: author.user_id, author, title: 'Workout', performed_on: addDays(TODAY, -ago), exercise_count: sets.length, set_count: rows.length, exercise_preview: sets.slice(0, 3).map(([key]) => ({ name: LIFTS[key][0], sets: 1 })), sets: rows };
}
/** Weeks of training: `base` weights grow by `gain` a week. */
export function plan(author, { base, gain = 0, weeks = 26, days = [0, 2, 4], skip = [], until = 0 }) {
  const rows = [], split = [['bench', 'row', 'curl', 'plank'], ['squat', 'leg', 'help'], ['dead', 'press', 'pull']];
  for (let week = weeks; week >= until; week -= 1) {
    if (skip.includes(week)) continue;
    days.forEach((day, index) => {
      const ago = week * 7 + (6 - day);
      const sets = split[index % 3].filter(key => base[key]).map(key => { const [weight, reps] = base[key], step = key === 'help' ? -1 : 1; return [key, ['pull', 'plank'].includes(key) ? 0 : Math.max(2.5, Math.round((weight + step * weight * gain * (weeks - week)) / 2.5) * 2.5), reps, 2]; });
      if (sets.length) rows.push(share(`${author.user_id}-${week}-${day}`, author, ago, sets));
    });
  }
  return rows;
}
const me = person(ME, 'owner'), marta = person(MARTA, 'marta'), luca = person(LUCA, 'luca'), sara = person(SARA, 'sara');
export const BASE = { bench: [70, 6], squat: [95, 5], dead: [120, 4], press: [45, 6], row: [60, 8], curl: [14, 10], leg: [160, 10], pull: [0, 8], help: [30, 8], plank: [0, 60] };
const scale = (base, ratio, changes = {}) => ({ ...Object.fromEntries(Object.entries(base).map(([key, [weight, reps]]) => [key, [weight * ratio, reps]])), ...changes });
const bodyweight = (id, kilos = null) => kilos ? { [id]: { bodyweight_kg: kilos, bodyweight_on: TODAY } } : {};

export const scenarios = {
  /** Two close rivals. */
  two: () => ({ members: [me, marta], shares: [...plan(me, { base: BASE, gain: .008 }), ...plan(marta, { base: { bench: [77.5, 5], squat: [85, 5], dead: [127.5, 4], press: [42.5, 6], row: [62.5, 8], curl: [12, 10], leg: [150, 10], pull: [0, 9], help: [25, 8], plank: [0, 75] }, gain: .0062, days: [0, 1, 3, 5], skip: [6] })], bodyweights: { ...bodyweight(ME, 78), ...bodyweight(MARTA, 64) } }),
  three: () => { const base = scenarios.two(); return { members: [...base.members, luca, sara], shares: [...base.shares, ...plan(luca, { base: scale(BASE, .84), gain: .013, days: [0, 3], skip: [3, 7] }), ...plan(sara, { base: { bench: [30, 8] }, weeks: 2 })], bodyweights: { ...base.bodyweights, ...bodyweight(LUCA, 71), ...bodyweight(SARA) } }; },
  /** Nobody else trains here yet. */
  alone: () => ({ members: [me], shares: plan(me, { base: BASE, gain: .008 }), bodyweights: bodyweight(ME) }),
  /** No exercise in common with the only other member. */
  strangers: () => ({ members: [me, marta], shares: [...plan(me, { base: { bench: BASE.bench, squat: BASE.squat, dead: BASE.dead } }), ...plan(marta, { base: { press: [40, 6], leg: [150, 8] } })], bodyweights: { ...bodyweight(ME), ...bodyweight(MARTA) } }),
  new: () => ({ members: [me], shares: [], bodyweights: {} }),
  many: () => { const base = scenarios.two(), crowd = Array.from({ length: 70 }, (_, index) => person(`qa-crowd-${String(index).padStart(2, '0')}`, `member_${String(index + 1).padStart(2, '0')}`));
    return { members: [...base.members, ...crowd], shares: [...base.shares, ...crowd.flatMap((author, index) => plan(author, { base: scale(BASE, .55 + ((index * 37) % 70) / 70 * .8), gain: .002 + index % 5 * .002, weeks: 12, days: index % 3 ? [0, 3] : [0, 2, 4] }))], bodyweights: Object.assign({}, base.bodyweights, ...crowd.map(author => bodyweight(author.user_id, 60 + author.user_id.length))) }; },
};

export const seed = (page, scenario = 'three', { language = 'en', change } = {}) => {
  const data = typeof scenario === 'string' ? scenarios[scenario]() : scenario;
  change?.(data);
  return page.addInitScript(({ data, language }) => {
    if (location.protocol === 'about:') return;
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('qa-community-members', JSON.stringify(data.members));
    localStorage.setItem('qa-community-shares', JSON.stringify(data.shares));
    localStorage.setItem('qa-ranking-bodyweights', JSON.stringify(data.bodyweights));
    for (const profile of data.members) localStorage.setItem(`qa-settings:${profile.user_id}`, JSON.stringify({ profile, preferences: { language, workout_sharing: true, share_workout_notes: false } }));
  }, { data, language });
};
