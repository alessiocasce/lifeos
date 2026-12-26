import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../../src/utils/date.js';
import { assignPlaces, bestPoint, buildMembers, buildRankings, currentRun, liftBoards, liftInfo, memberWeeks, rankConsistency, rankLift, rankProgress, rankStrength, rankedMax, recordHistory, records } from '../../src/utils/rankings.js';
import { exerciseCatalog } from '../../src/utils/exerciseCatalog.js';
import { memberRow } from './rankingsPayload.js';

const TODAY = '2026-12-24'; // A Thursday.
const BENCH = 'barbell_flat_bench_press', SQUAT = 'barbell_back_squat', DEAD = 'barbell_deadlift', PRESS = 'barbell_overhead_press', ROW = 'barbell_bent_over_row', FLY = 'dumbbell_flat_fly', INCLINE = 'barbell_incline_bench_press';
const id = slug => exerciseCatalog.find(exercise => exercise.slug === slug).id;
const build = (rows, viewer = rows[0].user_id) => buildMembers({ members: rows }, viewer, TODAY);
const row = (name, lifts, options) => memberRow(name, TODAY, lifts, options);
// The same single on two days: the estimated max is the weight itself.
const max = weight => [[3, weight, 1], [10, weight, 1]];
const names = ranking => ranking.ranked.map(entry => entry.member.id);
const reasonOf = (ranking, name) => ranking.unranked.find(entry => entry.member.id === name)?.reason;

test('an estimated max is Epley, exact for one rep and capped at twelve', () => {
  assert.equal(rankedMax(100, 1), 100);
  assert.equal(rankedMax(100, 6), 120); // 100 × (1 + 6/30)
  assert.equal(rankedMax(100, 12), 140);
  assert.equal(rankedMax(100, 25), 140);
  assert.equal(rankedMax(0, 10), null);
});

test('equal results share a place and the next one is skipped', () => {
  const entries = [5, 9, 9, 1].map((value, index) => ({ member: { id: String(index) }, value }));
  assert.deepEqual(assignPlaces(entries, (a, b) => b.value - a.value).map(entry => [entry.member.id, entry.place]), [['1', 1], ['2', 1], ['0', 3], ['3', 4]]);
});

test('strength is how often you are ahead of the others, worked by hand', () => {
  // Bench a > b > c, squat b > a. Ahead: a 2 of 3, b 2 of 3, c 0 of 2. Plus one win and one loss.
  const { ranked } = rankStrength(build([row('a', { [BENCH]: max(110), [SQUAT]: max(100) }), row('b', { [BENCH]: max(100), [SQUAT]: max(120) }), row('c', { [BENCH]: max(90) })]), TODAY);
  assert.deepEqual(ranked.map(entry => [entry.member.id, entry.place, entry.wins, entry.met, entry.value]), [['a', 1, 2, 3, 60], ['b', 1, 2, 3, 60], ['c', 3, 0, 2, 25]]);
});

test('one exercise only two members do cannot outweigh the ones everybody does', () => {
  // The best on the shared machine was last overall, because of one leg press on another scale.
  const members = build([row('huge', { leg_press_45: max(355), leg_extension: max(80) }), row('best', { leg_press_45: max(93), leg_extension: max(120) }), row('c', { leg_extension: max(93) }), row('d', { leg_extension: max(90) })]);
  assert.deepEqual(names(rankStrength(members, TODAY)), ['best', 'c', 'd', 'huge']);
});

test('many wins beat a single one, a tie is half, and an exercise done alone changes nothing', () => {
  const many = Object.fromEntries([BENCH, SQUAT, DEAD, ROW].map(slug => [slug, max(100)])), less = Object.fromEntries([BENCH, SQUAT, DEAD, ROW].map(slug => [slug, max(90)]));
  const { ranked } = rankStrength(build([row('many', many), row('less', less), row('once', { [PRESS]: max(60) }), row('other', { [PRESS]: max(50) })]), TODAY);
  assert.deepEqual(ranked.map(entry => [entry.member.id, entry.value]), [['many', 83], ['once', 67], ['other', 33], ['less', 17]]);
  const tie = rankStrength(build([row('a', { [BENCH]: max(100), [FLY]: max(40) }), row('b', { [BENCH]: max(100) })]), TODAY);
  assert.deepEqual(tie.ranked.map(entry => [entry.value, entry.place, entry.met]), [[50, 1, 1], [50, 1, 1]]);
});

test('whoever shares no exercise is listed with the reason', () => {
  const ranking = rankStrength(build([row('a', { [BENCH]: max(100) }), row('b', { [BENCH]: max(90) }), row('returning', { [BENCH]: [[200, 300, 1]] }), row('stranger', { [PRESS]: max(60) }), row('empty', {})]), TODAY);
  assert.deepEqual(names(ranking), ['a', 'b']);
  for (const [name, reason] of [['returning', 'lifts'], ['stranger', 'shared'], ['empty', 'nothing']]) assert.equal(reasonOf(ranking, name), reason, name);
});

test('every member is in every ranking, with a place or a reason', () => {
  const rows = [row('a', { [BENCH]: max(100) }), row('b', { [BENCH]: max(90), leg_press_45: max(200) }), row('c', { leg_press_45: max(100) }), row('new', { plank: [[0, 0, 60]] }), row('silent', {})];
  const model = buildRankings({ members: rows }, 'a', TODAY);
  for (const key of ['strength', 'consistency', 'progress']) assert.deepEqual([...model[key].ranked, ...model[key].unranked].map(entry => entry.member.id).sort(), ['a', 'b', 'c', 'new', 'silent'], key);
  assert.deepEqual(names(model.strength), ['a', 'b', 'c']); // c only uses a machine and still has a place.
});

test('one member alone, or nobody, gives no strength ranking', () => {
  const alone = rankStrength(build([row('a', { [BENCH]: max(100), [SQUAT]: max(120), [DEAD]: max(150) })]), TODAY);
  assert.deepEqual([alone.ranked.length, reasonOf(alone, 'a')], [0, 'shared']);
  assert.deepEqual(rankStrength([], TODAY), { ranked: [], unranked: [] });
});

test('per bodyweight: the lighter lifter can lead, and an old or missing bodyweight is said', () => {
  const lifts = scale => ({ [BENCH]: max(100 * scale), [SQUAT]: max(140 * scale), [DEAD]: max(180 * scale) });
  const members = build([row('heavy', lifts(1.2), { bodyweight: 100 }), row('light', lifts(1), { bodyweight: 60 }), row('old', lifts(1), { bodyweight: 70, bodyweightAgo: 200 }), row('none', lifts(1))]);
  assert.equal(names(rankStrength(members, TODAY))[0], 'heavy');
  const relative = rankStrength(members, TODAY, { relative: true });
  assert.deepEqual(names(relative), ['light', 'heavy']); assert.equal(reasonOf(relative, 'old'), 'bodyweightOld'); assert.equal(reasonOf(relative, 'none'), 'bodyweight');
  assert.deepEqual(rankLift(members, id(BENCH), 'relative', TODAY).map(entry => [entry.member.id, entry.value]), [['light', 1.67], ['heavy', 1.2]]);
});

const everyWeek = (weekdays, weeks, skip = []) => Array.from({ length: weeks }, (_, week) => skip.includes(week + 1) ? [] : weekdays.map(day => [3 + 7 * (week + 1) - day, 12])).flat();
// `3 + 7n - day`: TODAY is a Thursday, so 3 days ago was Monday. Week 1 is the last complete one.
test('consistency: four and six days a week tie, fewer days score less, and the days shown decide the place', () => {
  const who = (name, days) => row(name, {}, { days: everyWeek(days, 14), first: 101 });
  const { ranked } = rankConsistency(build([who('four', [0, 1, 3, 4]), who('six', [0, 1, 2, 3, 4, 5]), who('three', [0, 2, 4]), who('two', [0, 3])]), TODAY);
  assert.deepEqual(ranked.map(entry => [entry.member.id, entry.value, entry.place]), [['four', 100, 1], ['six', 100, 1], ['three', 75, 3], ['two', 50, 4]]);
  assert.deepEqual(ranked.map(entry => [entry.done, entry.possible]), [[48, 48], [48, 48], [36, 48], [24, 48]]);
});

test('consistency: a missed week counts, and a longer run breaks a tie', () => {
  const who = (name, weeks, skip) => row(name, {}, { days: everyWeek([0, 2, 4, 5], weeks, skip), first: 7 * weeks + 3 });
  const { ranked } = rankConsistency(build([who('holiday', 12, [5]), who('long', 30, []), who('perfect', 12, [])]), TODAY);
  assert.deepEqual(ranked.map(entry => [entry.member.id, entry.value, entry.run]), [['long', 100, 30], ['perfect', 100, 12], ['holiday', 92, 11]]); // 44 of 48
});

test('consistency: weeks before a member started are not missed weeks, but one good week is not the top', () => {
  const ranking = rankConsistency(build([row('since7', {}, { days: everyWeek([0, 2, 4, 5], 7), first: 52 }), row('patchy', {}, { days: everyWeek([0, 2, 4, 5], 12, [2, 4, 6]), first: 87 }), row('week1', {}, { days: everyWeek([0, 2, 4, 5], 1), first: 10 }), row('today', {}, { days: [[0, 20]], first: 0 }), row('empty', {})]), TODAY);
  assert.deepEqual(ranking.ranked.map(entry => [entry.member.id, entry.value]), [['since7', 100], ['patchy', 75], ['week1', 25], ['today', 0]]);
  assert.equal(reasonOf(ranking, 'empty'), 'nothing');
});

test('ten minutes of cardio is a training day, and a first partial week is ignored', () => {
  const cardio = minutes => row('a', { treadmill_run: [[4, 0, minutes]] }, { days: [[4, 1]], first: 4 });
  assert.equal(build([cardio(10)])[0].days.size, 1); assert.equal(build([cardio(9)])[0].days.size, 0);
  const [member] = build([row('a', {}, { days: [[8, 12]], first: 8 })]); // Started on a Wednesday last week.
  assert.deepEqual(memberWeeks(member, TODAY).weeks, []);
});

test('a run survives one missed week and ends after two', () => {
  const run = days => currentRun(days.map(count => ({ days: count })));
  assert.equal(run([3, 3, 0, 2, 2]), 4); assert.equal(run([3, 3, 0, 1, 2, 2]), 2); assert.equal(run([3, 3, 0]), 2); assert.equal(run([]), 0);
});

const climb = (from, to, count = 6, span = 70) => Array.from({ length: count }, (_, index) => [2 + span - Math.round(index * span / (count - 1)), index < count / 2 ? from : to, 1]);
test('improvement is the median change, so one spectacular exercise does not decide', () => {
  const steady = row('steady', { [BENCH]: climb(100, 110), [SQUAT]: climb(100, 108), [DEAD]: climb(100, 109) }, { first: 300 });
  const lucky = row('lucky', { [BENCH]: climb(100, 145), [SQUAT]: climb(100, 100), [DEAD]: climb(100, 102) }, { first: 300 });
  const ranking = rankProgress(build([lucky, steady]), TODAY);
  assert.deepEqual(ranking.ranked.map(entry => [entry.member.id, entry.value]), [['steady', 9], ['lucky', 2]]);
});

test('improvement needs one exercise with evidence, whoever you are', () => {
  const ranking = rankProgress(build([row('beginner', { [BENCH]: climb(100, 130, 6, 35) }, { first: 37 }), row('two', { [BENCH]: max(100) }, { first: 300 }), row('burst', { [BENCH]: climb(100, 130, 6, 20) }, { first: 300 }), row('machines', { leg_press_45: climb(200, 210) }, { first: 300 }), row('empty', {})]), TODAY);
  assert.deepEqual(ranking.ranked.map(entry => [entry.member.id, entry.value]), [['beginner', 30], ['machines', 5]]);
  assert.deepEqual([reasonOf(ranking, 'two'), reasonOf(ranking, 'burst'), reasonOf(ranking, 'empty')], ['sessions', 'sessions', 'nothing']);
});

test('exercise kinds keep their own measure', () => {
  assert.deepEqual([BENCH, 'leg_press_45', 'pull_up', 'assisted_pull_up', 'plank'].map(slug => liftInfo(id(slug)).kind), ['free', 'machine', 'bodyweight', 'assisted', 'hold']);
  assert.equal(liftInfo(id('treadmill_run')), null); assert.equal(liftInfo(id('boxing_bag')), null); assert.equal(liftInfo('unknown'), null);
  const members = build([row('a', { assisted_pull_up: [[2, 30, 8]], pull_up: [[2, 0, 12], [4, 10, 5]] }), row('b', { assisted_pull_up: [[2, 15, 6]], pull_up: [[2, 0, 9], [4, 20, 3]] })]);
  assert.equal(rankLift(members, id('assisted_pull_up'), 'assistance', TODAY)[0].member.id, 'b'); // Less help is better.
  assert.equal(rankLift(members, id('pull_up'), 'reps', TODAY)[0].member.id, 'a');
  assert.equal(rankLift(members, id('pull_up'), 'added', TODAY)[0].member.id, 'b');
});

test('current and all-time boards differ for somebody who stopped', () => {
  const members = build([row('away', { [BENCH]: [[100, 150, 1]] }), row('here', { [BENCH]: [[1, 100, 1]] })]);
  assert.deepEqual(rankLift(members, id(BENCH), 'e1rm', TODAY).map(entry => entry.member.id), ['here']);
  assert.deepEqual(rankLift(members, id(BENCH), 'e1rm', TODAY, { current: false }).map(entry => entry.member.id), ['away', 'here']);
  // Exactly 84 days ago is outside, 83 is inside.
  assert.equal(bestPoint(build([row('a', { [BENCH]: [[84, 100, 1]] })])[0].lifts.get(id(BENCH)), 'e1rm', { from: addDays(TODAY, -84), to: TODAY }), null);
  assert.equal(bestPoint(build([row('a', { [BENCH]: [[83, 100, 1]] })])[0].lifts.get(id(BENCH)), 'e1rm', { from: addDays(TODAY, -84), to: TODAY }).value, 100);
});

test('a typing mistake does not count, a real new level and a year of progress do', () => {
  const best = sets => { const lift = build([row('a', { [BENCH]: sets })])[0].lifts.get(id(BENCH)); return [rankLift(build([row('a', { [BENCH]: sets })]), id(BENCH), 'e1rm', TODAY)[0].value, lift.unusual?.weight ?? null]; };
  const usual = [[40, 80, 1], [30, 80, 1], [20, 82.5, 1]];
  assert.deepEqual(best([...usual, [2, 825, 1]]), [82.5, null]); // Impossible, never counted.
  assert.deepEqual(best([...usual, [2, 182.5, 1]]), [82.5, 182.5]);
  assert.deepEqual(best([...usual, [4, 160, 1], [2, 182.5, 1]]), [182.5, null]); // Supported by another day.
  assert.deepEqual(best([[340, 40, 1], [330, 40, 1], [320, 42.5, 1], [310, 42.5, 1], [2, 100, 1]]), [100, null]);
  assert.deepEqual(build([row('a', { [BENCH]: [[-3, 200, 1], [2, 80, 1]] })])[0].lifts.get(id(BENCH)).sets.length, 1); // A future date.
});

test('records follow the calendar, name one holder a day and need two members', () => {
  const members = build([row('a', { [BENCH]: [[50, 100, 1], [10, 110, 1]], [SQUAT]: max(200), leg_press_45: max(300) }), row('b', { [BENCH]: [[30, 105, 1], [10, 108, 1], [5, 110, 1]], leg_press_45: max(200) })]);
  assert.deepEqual(recordHistory(members, id(BENCH), 'e1rm').map(point => [point.member.id, point.value]), [['a', 100], ['b', 105], ['a', 110]]); // Equalling is not breaking.
  assert.deepEqual(records(members).map(record => record.info.slug), [BENCH]);
});

const community = extra => ({ members: [row('me', { [BENCH]: [[40, 95, 1], [35, 95, 1], ...extra], [SQUAT]: [[40, 100, 1], [35, 100, 1]], [DEAD]: [[40, 140, 1], [35, 140, 1]] }, { first: 300 }), row('rival', { [BENCH]: [[40, 100, 1], [35, 100, 1]], [SQUAT]: [[40, 100, 1], [35, 100, 1]], [DEAD]: [[40, 140, 1], [35, 140, 1]] }, { first: 300 })] });
test('creating, editing and deleting a workout moves the places and moves them back', () => {
  const place = payload => buildRankings(payload, 'me', TODAY).strength.ranked.find(entry => entry.member.id === 'me');
  assert.equal(place(community([])).place, 2);
  assert.equal(place(community([[2, 105, 1]])).place, 1); assert.equal(place(community([[2, 105, 1]])).moved, 1);
  assert.equal(place(community([[2, 97, 1]])).place, 2); // Corrected.
  assert.deepEqual(place(community([])), place(community([]))); // Deleted: same input, same result.
});

test('movement claims nothing without a place back then', () => {
  const recent = { [BENCH]: [[5, 100, 1], [2, 100, 1]] };
  assert.deepEqual(buildRankings({ members: [row('a', recent), row('b', recent)] }, 'a', TODAY).strength.ranked.map(entry => entry.moved), [null, null]);
});

test('an exercise board holds everybody who does it and marks your place', () => {
  const [board] = liftBoards(build([row('me', { [BENCH]: max(98) }), row('b', { [BENCH]: max(100) }), row('c', { [BENCH]: max(90) })]), TODAY);
  assert.deepEqual([board.entries.map(entry => entry.member.id), board.mine.place], [['b', 'me', 'c'], 2]);
});

test('the result does not depend on the order members arrive, and an empty payload is safe', () => {
  const rows = ['a', 'b', 'c'].map((name, index) => row(name, { [BENCH]: max(100 + index), [SQUAT]: max(120), [DEAD]: max(150 - index) }));
  const result = order => buildRankings({ members: order }, 'a', TODAY).strength.ranked.map(entry => [entry.member.id, entry.value, entry.place]);
  assert.deepEqual(result(rows), result(rows.slice().reverse()));
  const empty = buildRankings({ members: [] }, 'a', TODAY); assert.equal(empty.viewer, null); assert.deepEqual(empty.boards, []);
});

test('250 members with a year of training are ranked quickly', () => {
  const slugs = [BENCH, SQUAT, DEAD, PRESS, ROW, FLY, INCLINE, 'barbell_romanian_deadlift', 'lat_pulldown', 'leg_press_45', 'dumbbell_curl', 'pull_up'];
  const rows = Array.from({ length: 250 }, (_, member) => row(`m${String(member).padStart(3, '0')}`, Object.fromEntries(slugs.map((slug, lift) => [slug, Array.from({ length: 52 }, (_, week) => [week * 7 + lift % 6, 60 + (member * 7 + lift * 3) % 50 - Math.floor(week / 5), 5 + (week + member) % 4])])), { first: 364 }));
  const start = performance.now(), result = buildRankings({ members: rows }, 'm000', TODAY), ms = performance.now() - start;
  assert.equal(result.strength.ranked.length, 250); assert.ok(ms < 6000, `took ${Math.round(ms)} ms`);
  console.log(`250 members, ${250 * 12 * 52} sessions: ${Math.round(ms)} ms`);
});
