import { addDays } from './date.js';
import { exerciseLabel, getCatalogExercise } from './exerciseCatalog.js';
import { estimateOneRepMax, exerciseMeasure } from './trainingMetrics.js';
import { buildExercises, compareEnds, daysBetween, exerciseMetrics, exercisePoints, shownPercent } from './trainingProgress.js';
import { weekDates } from './workoutHistoryFilter.js';

// Every rule here is explained in docs/specs/community-rankings.md. Pure and deterministic:
// the same payload, viewer and day always give the same places.

/**
 * @typedef {{ date: string, weight: number, reps: number }} RankedSet
 * @typedef {{ date: string, value: number, set: RankedSet }} LiftPoint
 * @typedef {{ key: string, better: 1 | -1, unit: 'kg' | 'reps' | 's' | '×', digits: number, label: string }} RankMetric
 * @typedef {'free' | 'machine' | 'bodyweight' | 'assisted' | 'hold'} LiftKind
 * @typedef {{ id: string, slug: string, label: string, kind: LiftKind, muscle: string, equipment: string, loadType: string, metrics: string[] }} LiftInfo
 * @typedef {{ info: LiftInfo, sets: RankedSet[], unusual: RankedSet | null }} MemberLift
 * @typedef {{ id: string, profile: object, isViewer: boolean, bodyweight: number | null, bodyweightOn: string | null, first: string | null, days: Map<string, number>, lifts: Map<string, MemberLift> }} Member
 * @typedef {{ member: Member, value: number, place?: number, [detail: string]: any }} RankEntry
 * @typedef {{ member: Member, reason: string }} Unranked
 * @typedef {{ ranked: RankEntry[], unranked: Unranked[] }} Ranking
 */

export const CURRENT_DAYS = 84;
export const MOVEMENT_DAYS = 28;
export const HISTORY_DAYS = 364;
export const WEEK_DAYS = 4;
const REP_CAP = 12;
const WEEKS = 12, FEWEST_WEEKS = 4, DAY_SETS = 4, DAY_MINUTES = 10;
const PROGRESS_SPAN = 28, PROGRESS_LIMIT = .5;
const BODYWEIGHT_DAYS = 182;

/** @type {Record<string, RankMetric>} */
export const RANK_METRICS = {
  e1rm: { key: 'e1rm', better: 1, unit: 'kg', digits: 1, label: 'Estimated max' },
  weight: { key: 'weight', better: 1, unit: 'kg', digits: 2, label: 'Heaviest set' },
  relative: { key: 'relative', better: 1, unit: '×', digits: 2, label: 'Per bodyweight' },
  reps: { key: 'reps', better: 1, unit: 'reps', digits: 0, label: 'Most reps' },
  added: { key: 'added', better: 1, unit: 'kg', digits: 2, label: 'Added weight' },
  assistance: { key: 'assistance', better: -1, unit: 'kg', digits: 2, label: 'Least assistance' },
  hold: { key: 'hold', better: 1, unit: 's', digits: 0, label: 'Longest hold' },
};
const KIND_METRICS = { free: ['e1rm', 'weight', 'relative'], machine: ['e1rm', 'weight'], bodyweight: ['reps', 'added'], assisted: ['assistance'], hold: ['hold'] };

const round = (value, digits) => Math.round((value + Number.EPSILON) * 10 ** digits) / 10 ** digits;

// Twelve reps were certainly done, so a longer set counts as twelve: a lower bound, not a guess.
export const rankedMax = (weight, reps) => estimateOneRepMax(weight, Math.min(Number(reps), REP_CAP));

/** @returns {number | null} */
export function setValue(set, metricKey, bodyweight = null) {
  const { weight, reps } = set;
  if (metricKey === 'e1rm') return rankedMax(weight, reps);
  if (metricKey === 'weight' || metricKey === 'added') return weight > 0 ? weight : null;
  if (metricKey === 'relative') { const max = rankedMax(weight, reps); return max && bodyweight ? round(max / bodyweight, 2) : null; }
  if (metricKey === 'assistance') return weight;
  return reps;
}

function liftKind(exercise) {
  const measure = exerciseMeasure(exercise);
  if (measure === 'seconds') return 'hold';
  if (measure === 'assistance') return 'assisted';
  if (measure === 'bodyweight') return exercise.load_type === 'bodyweight' ? 'bodyweight' : null;
  if (measure !== 'load') return null;
  return exercise.load_type === 'machine_display' ? 'machine' : ['total_external', 'per_implement'].includes(exercise.load_type) ? 'free' : null;
}

/** @returns {LiftInfo | null} */
export function liftInfo(id) {
  const exercise = getCatalogExercise(id), kind = exercise && liftKind(exercise);
  return kind ? { id: exercise.id, slug: exercise.slug, label: exerciseLabel({ exercise_id: exercise.id }), kind, muscle: exercise.category, equipment: exercise.equipment, loadType: exercise.load_type, metrics: KIND_METRICS[kind] } : null;
}

const plausible = (set, kind) => kind === 'hold' ? set.reps <= 3600 : set.reps <= 100 && set.weight <= 500;
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '');

/** Turns the database payload into members with clean, dated lifts. */
export function buildMembers(payload, viewerId, today) {
  return (payload?.members || []).map(row => {
    const lifts = new Map(), cardio = new Map();
    for (const [id, sets] of Object.entries(row.lifts || {})) {
      const clean = sets.map(([date, weight, reps]) => ({ date, weight: Number(weight), reps: Number(reps) }))
        .filter(set => isDate(set.date) && set.date <= today && set.weight >= 0 && set.reps > 0);
      const info = liftInfo(id);
      if (!info) {
        if (getCatalogExercise(id)?.category === 'cardio') for (const set of clean) cardio.set(set.date, Math.max(cardio.get(set.date) || 0, set.reps));
        continue;
      }
      // Two catalog IDs can be one exercise (a retired ID): their sets belong together.
      const all = [...(lifts.get(info.id)?.sets || []), ...clean.filter(set => plausible(set, info.kind))].sort((a, b) => a.date.localeCompare(b.date) || a.weight - b.weight || a.reps - b.reps);
      if (all.length) lifts.set(info.id, { info, sets: all, unusual: null });
    }
    for (const lift of lifts.values()) removeUnusual(lift);
    const days = new Map();
    for (const [date, sets] of row.days || []) if (isDate(date) && date <= today && (sets >= DAY_SETS || (cardio.get(date) || 0) >= DAY_MINUTES)) days.set(date, sets);
    return { id: row.user_id, profile: { user_id: row.user_id, username: row.username, avatar_url: row.avatar_url, avatar_path: row.avatar_path }, isViewer: row.user_id === viewerId,
      bodyweight: Number(row.bodyweight_kg) || null, bodyweightOn: row.bodyweight_on || null, first: row.first_on || null, days, lifts };
  }).sort((a, b) => a.id < b.id ? -1 : 1);
}

// A session far above everything around it is more often a typing mistake than a record.
// Only sessions of the same months are compared, so a year of real progress stays, and
// the entry counts by itself once another session comes close to it.
function removeUnusual(lift) {
  if (lift.info.kind === 'assisted') return;
  const loaded = lift.info.kind === 'free' || lift.info.kind === 'machine', metric = loaded ? 'e1rm' : 'reps', factor = loaded ? 1.8 : 3;
  const points = liftPoints(lift, metric), lowest = Math.min(...points.map(point => point.value));
  const odd = points.filter(point => {
    if (points.length < 4 || point.value <= factor * lowest) return false;
    const near = points.filter(other => other !== point && Math.abs(daysBetween(other.date, point.date)) <= CURRENT_DAYS).map(other => other.value).sort((a, b) => a - b);
    return near.length >= 3 && point.value > factor * near[near.length >> 1] && near.at(-1) < point.value * .75;
  });
  if (!odd.length) return;
  lift.unusual = odd.at(-1).set;
  lift.sets = lift.sets.filter(set => !odd.some(point => set.date === point.date && setValue(set, metric) > point.value * .75));
}

/** Best value of each day. @returns {LiftPoint[]} */
export function liftPoints(lift, metricKey, bodyweight = null) {
  const better = RANK_METRICS[metricKey].better, days = new Map();
  for (const set of lift.sets) {
    const value = setValue(set, metricKey, bodyweight);
    if (value === null) continue;
    const best = days.get(set.date), gain = best ? (value - best.value) * better : 1;
    if (gain > 0 || (gain === 0 && set.weight * better > best.set.weight * better)) days.set(set.date, { date: set.date, value, set });
  }
  return [...days.values()];
}

/** The first set that reached the best value inside (from, to]. @returns {LiftPoint | null} */
export function bestPoint(lift, metricKey, { from = null, to, bodyweight = null }) {
  const better = RANK_METRICS[metricKey].better;
  let best = null;
  for (const set of lift.sets) {
    if (set.date > to || (from && set.date <= from)) continue;
    const value = setValue(set, metricKey, bodyweight);
    if (value !== null && (!best || (value - best.value) * better > 0)) best = { date: set.date, value, set };
  }
  return best;
}

/** Equal values share a place and the next one is skipped: 1, 2, 2, 4. */
export function assignPlaces(entries, compare) {
  const sorted = entries.slice().sort((a, b) => compare(a, b) || (a.member.id < b.member.id ? -1 : 1));
  sorted.forEach((entry, index) => { entry.place = index && compare(sorted[index - 1], entry) === 0 ? sorted[index - 1].place : index + 1; });
  return sorted;
}
const byValue = (a, b) => b.value - a.value;

// ---------------------------------------------------------------- Strength

/**
 * On every exercise a member meets everybody else who does it. The score is how often they are
 * ahead, starting from one win and one loss so that a single result cannot reach the top.
 * Only the order counts: machines with different scales cannot outweigh everything else.
 * @returns {Ranking}
 */
export function rankStrength(members, to, { muscle = null, relative = false } = {}) {
  const infos = new Map(), results = new Map(members.map(member => [member.id, { member, wins: 0, met: 0, points: 0, lifts: [], own: 0 }]));
  for (const member of members) for (const [id, { info }] of member.lifts) if ((!muscle || info.muscle === muscle) && (!relative || ['free', 'machine'].includes(info.kind))) infos.set(id, info);
  for (const [id, info] of infos) {
    const metric = relative ? 'relative' : info.metrics[0], entries = rankLift(members, id, metric, to);
    for (const entry of entries) {
      const row = results.get(entry.member.id), level = entries.filter(other => other.place === entry.place).length - 1, behind = entries.filter(other => other.place > entry.place).length;
      row.own += 1;
      if (entries.length < 2) continue;
      row.wins += behind; row.points += behind + level / 2; row.met += entries.length - 1;
      row.lifts.push({ info, metric, place: entry.place, count: entries.length, value: entry.value });
    }
  }
  const ranked = [], unranked = [];
  for (const { own, points, ...row } of results.values()) {
    const { member } = row, problem = relative && bodyweightProblem(member, to);
    if (row.met) ranked.push({ ...row, value: Math.round(100 * (points + 1) / (row.met + 2)), lifts: row.lifts.sort((a, b) => b.count - a.count || a.place - b.place || (a.info.slug < b.info.slug ? -1 : 1)) });
    else unranked.push({ member, reason: !member.first ? 'nothing' : problem || (own ? relative && members.filter(other => !bodyweightProblem(other, to)).length < 2 ? 'alone' : 'shared' : 'lifts') });
  }
  return { ranked: assignPlaces(ranked, byValue), unranked };
}

export function bodyweightProblem(member, today) {
  if (!member.bodyweight) return 'bodyweight';
  return !member.bodyweightOn || daysBetween(member.bodyweightOn, today) > BODYWEIGHT_DAYS ? 'bodyweightOld' : null;
}

// ------------------------------------------------------------- Consistency

const mondays = new Map();
function mondayOf(date) {
  if (!mondays.has(date)) mondays.set(date, weekDates(date)[0]);
  return mondays.get(date);
}

export function memberWeeks(member, to) {
  const current = mondayOf(to), counts = new Map();
  for (const date of member.days.keys()) if (date <= to) { const week = mondayOf(date); counts.set(week, (counts.get(week) || 0) + 1); }
  // A first week that began after Monday was never a whole week.
  const start = member.first && member.first <= to ? (mondayOf(member.first) === member.first ? member.first : addDays(mondayOf(member.first), 7)) : null;
  const weeks = [];
  for (let week = addDays(current, -7); start && week >= start && weeks.length < 52; week = addDays(week, -7)) weeks.unshift({ start: week, days: counts.get(week) || 0 });
  return { weeks, current: { start: current, days: counts.get(current) || 0 } };
}

/** Weeks in a row with two days or more. One missed week pauses the run, two end it. */
export function currentRun(weeks) {
  let run = 0, missed = 0;
  for (const week of weeks.slice().reverse()) {
    if (week.days >= 2) { run += 1; missed = 0; } else if (++missed > 1) break;
  }
  return run;
}

/** Days trained out of four a week, since the member started, at most 12 weeks. @returns {Ranking} */
export function rankConsistency(members, to) {
  const ranked = [], unranked = [];
  for (const member of members) {
    if (!member.first || member.first > to) { unranked.push({ member, reason: 'nothing' }); continue; }
    const { weeks, current } = memberWeeks(member, to), recent = weeks.slice(-WEEKS), done = recent.reduce((sum, week) => sum + Math.min(week.days, WEEK_DAYS), 0);
    // One perfect week is not yet consistency: the first month counts as four weeks.
    const possible = Math.max(recent.length, FEWEST_WEEKS) * WEEK_DAYS;
    ranked.push({ member, value: Math.round(100 * done / possible), done, possible, run: currentRun(weeks), weeks: recent, current });
  }
  return { ranked: assignPlaces(ranked, (a, b) => byValue(a, b) || b.run - a.run), unranked };
}

// ------------------------------------------------------------- Improvement

/** The change of every weighted exercise, by the rules of the Progress page. */
export function memberChanges(member, to) {
  const from = addDays(mondayOf(to), -CURRENT_DAYS), changes = [];
  for (const { info, sets } of member.lifts.values()) {
    if (info.kind !== 'free' && info.kind !== 'machine') continue;
    const recent = sets.filter(set => set.date >= from && set.date <= to && set.weight > 0);
    if (new Set(recent.map(set => set.date)).size < 4) continue;
    const [exercise] = buildExercises(recent.map((set, index) => ({ exercise_id: info.id, exercise: info.label, performed_on: set.date, set_number: index, weight: set.weight, reps: set.reps })));
    const metric = exerciseMetrics(exercise)[0], points = exercisePoints(exercise, metric), change = compareEnds(points, metric);
    if (!change?.ratio && change?.ratio !== 0) continue;
    if (daysBetween(points[0].date, points.at(-1).date) < PROGRESS_SPAN) continue;
    changes.push({ info, ratio: change.ratio, from: change.from, to: change.to, status: change.status });
  }
  return changes.sort((a, b) => b.ratio - a.ratio || (a.info.slug < b.info.slug ? -1 : 1));
}

/** @returns {Ranking} */
export function rankProgress(members, to) {
  const ranked = [], unranked = [];
  for (const member of members) {
    if (!member.first || member.first > to) { unranked.push({ member, reason: 'nothing' }); continue; }
    const changes = memberChanges(member, to);
    if (!changes.length) { unranked.push({ member, reason: 'sessions' }); continue; }
    const ratios = changes.map(change => Math.max(-PROGRESS_LIMIT, Math.min(PROGRESS_LIMIT, change.ratio))).sort((a, b) => a - b), middle = ratios.length >> 1;
    ranked.push({ member, value: shownPercent(ratios.length % 2 ? ratios[middle] : (ratios[middle - 1] + ratios[middle]) / 2), changes, up: changes.filter(change => change.status === 'up').length });
  }
  return { ranked: assignPlaces(ranked, byValue), unranked };
}

// --------------------------------------------------------------- Exercises

/** One exercise board. `current` uses the last 84 days, otherwise all time. @returns {RankEntry[]} */
export function rankLift(members, id, metricKey, to, { current = true, today = to } = {}) {
  const from = current ? addDays(to, -CURRENT_DAYS) : null, better = RANK_METRICS[metricKey].better;
  const entries = members.flatMap(member => {
    const lift = member.lifts.get(id);
    if (!lift || (metricKey === 'relative' && bodyweightProblem(member, today))) return [];
    const best = bestPoint(lift, metricKey, { from, to, bodyweight: member.bodyweight });
    return best ? [{ member, value: best.value, set: best.set, date: best.date }] : [];
  });
  return assignPlaces(entries, (a, b) => (b.value - a.value) * better);
}

/** Every exercise with somebody on it, seen from the viewer. */
export function liftBoards(members, to) {
  const ids = new Map();
  for (const member of members) for (const [id, lift] of member.lifts) ids.set(id, lift.info);
  return [...ids].flatMap(([id, info]) => {
    const metric = info.metrics[0], entries = rankLift(members, id, metric, to);
    return entries.length ? [{ info, metric, entries, mine: entries.find(entry => entry.member.isViewer) || null }] : [];
  }).sort((a, b) => a.info.label.localeCompare(b.info.label));
}

// ----------------------------------------------------------------- Records

/** Who raised the all-time best of an exercise, oldest first. */
export function recordHistory(members, id, metricKey) {
  const better = RANK_METRICS[metricKey].better, history = [];
  const points = members.flatMap(member => { const lift = member.lifts.get(id); return lift ? liftPoints(lift, metricKey).map(point => ({ ...point, member })) : []; })
    // On the same day the better set comes first, so the day has one record.
    .sort((a, b) => a.date.localeCompare(b.date) || (b.value - a.value) * better || (a.member.id < b.member.id ? -1 : 1));
  for (const point of points) if (!history.length || (point.value - history.at(-1).value) * better > 0) history.push(point);
  return history;
}

/** Standing records, newest first. An exercise only one member does has no record to hold. */
export function records(members) {
  const ids = new Map();
  for (const member of members) for (const [id, lift] of member.lifts) ids.set(id, { info: lift.info, count: (ids.get(id)?.count || 0) + 1 });
  return [...ids].filter(([, { info, count }]) => count > 1 && info.kind !== 'machine' && info.kind !== 'assisted').flatMap(([id, { info }]) => {
    const metric = info.metrics[0], history = recordHistory(members, id, metric);
    return history.length ? [{ info, metric, holder: history.at(-1), previous: history.at(-2) || null, history }] : [];
  }).sort((a, b) => b.holder.date.localeCompare(a.holder.date) || a.info.label.localeCompare(b.info.label));
}

// ----------------------------------------------------------------- History

const placesOf = ranking => new Map(ranking.ranked.map(entry => [entry.member.id, entry.place]));
/** Adds `moved`: positive when the member climbed; null without a place then. */
export function withMovement(ranking, before) {
  const past = placesOf(before);
  return { ...ranking, ranked: ranking.ranked.map(entry => ({ ...entry, moved: past.has(entry.member.id) ? past.get(entry.member.id) - entry.place : null })) };
}

/** Everything the page shows. */
export function buildRankings(payload, viewerId, today) {
  const members = buildMembers(payload, viewerId, today), then = addDays(today, -MOVEMENT_DAYS);
  const move = rank => withMovement(rank(members, today), rank(members, then));
  const boards = liftBoards(members, today);
  return { today, members, viewer: members.find(member => member.isViewer) || null, truncated: Boolean(payload?.truncated),
    strength: move(rankStrength), consistency: move(rankConsistency), progress: move(rankProgress), boards, records: records(members) };
}
