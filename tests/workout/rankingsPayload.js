import { addDays } from '../../src/utils/date.js';
import { exerciseCatalog, getCatalogExercise, resolveExercise } from '../../src/utils/exerciseCatalog.js';

// The database function in JavaScript, for fixtures. test-rankings-db.js proves both agree.
export function rankingsPayload({ shares, profiles, bodyweights = {}, since, today }) {
  const members = profiles.map(profile => {
    const own = shares.filter(share => share.author_id === profile.user_id && share.performed_on <= today), days = {}, groups = {};
    for (const share of own) for (const set of share.sets) {
      if (set.is_warmup || !(set.reps > 0) || !(Number(set.weight) >= 0)) continue;
      if (share.performed_on >= since) days[share.performed_on] = (days[share.performed_on] || 0) + 1;
      const id = set.exercise_id ?? exerciseCatalog.find(exercise => exercise.slug === set.exercise_slug)?.id ?? resolveExercise(set)?.id;
      if (id) (groups[id] ||= []).push([share.performed_on, Number(set.weight), Number(set.reps)]);
    }
    const lifts = {};
    for (const [id, sets] of Object.entries(groups)) {
      const sign = getCatalogExercise(id)?.load_type === 'assistance' ? -1 : 1, bucket = date => date >= since ? date : '';
      const kept = sets.filter(a => !sets.some(b => bucket(a[0]) === bucket(b[0]) && b[1] * sign >= a[1] * sign && b[2] >= a[2]
        && (b[1] !== a[1] || b[2] !== a[2] || b[0] < a[0])));
      lifts[id] = [...new Map(kept.map(set => [set.join(), set])).values()].sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1] || a[2] - b[2]);
    }
    const row = bodyweights[profile.user_id];
    return { user_id: profile.user_id, username: profile.username, avatar_url: profile.avatar_url ?? null, avatar_path: profile.avatar_path ?? null,
      bodyweight_kg: row?.bodyweight_kg ?? null, bodyweight_on: row?.bodyweight_on ?? null, first_on: own.map(share => share.performed_on).sort()[0] || null, days: Object.entries(days).sort(([a], [b]) => a.localeCompare(b)), lifts };
  }).sort((a, b) => a.user_id < b.user_id ? -1 : 1);
  return { truncated: false, members };
}

const idOf = slug => exerciseCatalog.find(exercise => exercise.slug === slug).id;
/** A member from `{ slug: [[daysAgo, weight, reps], ...] }`. Every lift day counts as a training day. */
export function memberRow(id, today, lifts, { bodyweight = null, bodyweightAgo = 0, first = null, days = null } = {}) {
  const rows = Object.fromEntries(Object.entries(lifts).map(([slug, sets]) => [idOf(slug), sets.map(([ago, weight, reps]) => [addDays(today, -ago), weight, reps])]));
  const dates = [...new Set(Object.values(rows).flat().map(([date]) => date))].sort();
  return { user_id: id, username: id, avatar_url: null, avatar_path: null, bodyweight_kg: bodyweight, bodyweight_on: bodyweight ? addDays(today, -bodyweightAgo) : null,
    first_on: first === null ? dates[0] || null : addDays(today, -first), days: days ? days.map(([ago, sets]) => [addDays(today, -ago), sets]) : dates.map(date => [date, 12]), lifts: rows };
}
