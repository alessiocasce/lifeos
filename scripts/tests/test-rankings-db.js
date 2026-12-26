import assert from 'node:assert/strict';
import { createProfileUpgradeDatabase } from '../../tests/workout/profileUpgradeDatabase.js';
import { applyCommunityMigration } from '../../tests/workout/communityDatabase.js';
import { rankingsPayload } from '../../tests/workout/rankingsPayload.js';
import { addDays, localDate } from '../../src/utils/date.js';
import { buildRankings } from '../../src/utils/rankings.js';
import { exerciseCatalog } from '../../src/utils/exerciseCatalog.js';

const [A, B, C, D] = ['1', '2', '3', '4'].map(n => `${n.repeat(8)}-${n.repeat(4)}-4${n.repeat(3)}-8${n.repeat(3)}-${n.repeat(12)}`);
const names = { [A]: 'alpha', [B]: 'bravo', [C]: 'charlie', [D]: 'delta' };
const today = localDate(), since = addDays(today, -364);
const db = await createProfileUpgradeDatabase();
try {
  for (const suffix of ['training_profile_upgrade', 'username_only_cleanup']) await applyCommunityMigration(db, suffix);
  await db.exec('alter table auth.users add email_confirmed_at timestamptz,add raw_user_meta_data jsonb');
  await db.exec(`insert into auth.users values${[A, B, C, D].map(user => `('${user}',now(),'{}')`).join()}`);
  await applyCommunityMigration(db, 'training_active_identity_media');
  await applyCommunityMigration(db, 'community_rankings');
  const as = async (user, sql, values = []) => {
    await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user || '']);
    await db.exec(`set role ${user ? 'authenticated' : 'anon'}`);
    try { return (await db.query(sql, values)).rows; } finally { await db.exec('reset role'); }
  };
  const read = async (user, version = null) => (await as(user, 'select community_rankings($1,$2) as r', [since, version]))[0].r;
  for (const user of [A, B, C, D]) await as(user, `select complete_user_profile('${names[user]}')`);
  const known = new Set((await db.query('select id from exercise_catalog')).rows.map(row => row.id));
  const id = slug => { const found = exerciseCatalog.find(exercise => exercise.slug === slug).id; assert.ok(known.has(found), slug); return found; };
  const bench = id('barbell_flat_bench_press'), squat = id('barbell_back_squat'), dead = id('barbell_deadlift'), assisted = id('assisted_pull_up');

  const log = async (user, ago, sets, ended = true) => {
    const [workout] = await as(user, `insert into workouts(name,performed_on,ended_at) values('W',$1,${ended ? 'now()' : 'null'}) returning id`, [addDays(today, -ago)]);
    for (const [index, [exercise, weight, reps, warmup = false]] of sets.entries()) await as(user, 'insert into workout_sets(workout_id,exercise,exercise_id,set_number,weight,reps,is_warmup) values($1,$2,$3,$4,$5,$6,$7)', [workout.id, exercise ? `x${exercise.slice(0, 4)}` : 'My own', exercise, index + 1, weight, reps, warmup]);
    return workout.id;
  };
  const usual = scale => [[bench, 60, 5, true], [bench, 80 * scale, 6], [bench, 75 * scale, 6], [bench, 80 * scale, 5], [bench, 70 * scale, 10], [squat, 100 * scale, 5], [dead, 140 * scale, 3], [null, 500, 1]];
  for (const [user, scale] of [[A, 1], [B, 1.1], [C, 1.2]]) { await log(user, 9, usual(scale)); await log(user, 2, usual(scale)); }
  await log(A, 400, [[bench, 120, 1], [bench, 100, 5]]); await log(A, 380, [[bench, 120, 1], [bench, 90, 5]]);
  await log(A, 3, [[assisted, 30, 8], [assisted, 20, 8], [assisted, 25, 10]]);
  await log(A, 1, [[bench, 300, 1]], false); // Unfinished.

  // Nobody joins anything: every member is listed, and results are what each one shares.
  const seen = async user => (await read(user)).members.map(member => [member.user_id, Object.keys(member.lifts).length > 0]);
  for (const viewer of [A, D]) assert.deepEqual(await seen(viewer), [[A, true], [B, true], [C, true], [D, false]]);
  await assert.rejects(as(null, 'select community_rankings($1)', [since]), /permission denied/);
  await assert.rejects(as(null, 'select * from ranking_bodyweights'), /permission denied/);
  await assert.rejects(as(A, 'select community_rankings($1)', [addDays(today, -500)]), /Invalid period/);
  console.log('PASS every member is listed for every member; anonymous readers are refused');

  await as(A, 'insert into ranking_bodyweights(bodyweight_kg) values(80)'); await as(B, 'insert into ranking_bodyweights(user_id,bodyweight_kg) values($1,70)', [B]);
  await assert.rejects(as(B, 'insert into ranking_bodyweights(user_id,bodyweight_kg) values($1,70)', [C]), /row-level security/);
  await assert.rejects(as(B, "update ranking_bodyweights set bodyweight_on='2020-01-01'"), /permission denied/);
  await assert.rejects(as(C, 'insert into ranking_bodyweights(bodyweight_kg) values(12)'), /check constraint/);
  await assert.rejects(as(A, 'update ranking_bodyweights set bodyweight_kg=null where user_id=$1', [A]), /not-null/);
  assert.equal((await as(B, 'update ranking_bodyweights set bodyweight_kg=50 where user_id=$1 returning user_id', [A])).length, 0);
  assert.equal((await as(B, 'delete from ranking_bodyweights where user_id=$1 returning user_id', [A])).length, 0);
  assert.deepEqual((await as(A, 'select bodyweight_on::text from ranking_bodyweights where user_id=$1', [A]))[0].bodyweight_on, today);
  console.log('PASS a bodyweight is personal: no one can add, change or remove somebody else’s');

  const profiles = [A, B, C, D].map(user => ({ user_id: user, username: names[user] }));
  const parity = async (label) => {
    const shares = (await db.query('select author_id,performed_on::text,sets from community_workout_shares')).rows;
    const bodyweights = Object.fromEntries((await db.query('select user_id,bodyweight_kg::float,bodyweight_on::text from ranking_bodyweights')).rows.map(row => [row.user_id, row]));
    for (const viewer of [A, C]) {
      const { version, ...actual } = await read(viewer); assert.match(version, /^[0-9a-f]{32}$/);
      assert.deepEqual(actual, rankingsPayload({ shares, profiles, bodyweights, since, today }), label);
    }
    return buildRankings(await read(A), A, today);
  };
  let result = await parity('first read');
  const entry = (ranking, user) => ranking.ranked.find(item => item.member.id === user);
  assert.deepEqual([entry(result.strength, A).place, entry(result.strength, B).place], [3, 2]);
  assert.deepEqual((await read(A)).members[0].lifts[assisted].map(set => set.slice(1)), [[20, 8], [25, 10]]); // Less help wins, more reps stay.
  assert.deepEqual((await read(A)).members[0].lifts[bench].filter(([day]) => day < since).map(set => set.slice(1)), [[100, 5], [120, 1]]);
  assert.equal(JSON.stringify(await read(A)).includes('My own'), false);
  console.log('PASS the database and the fixture agree; formulas rank the real rows');

  const { version } = await read(A);
  assert.deepEqual(await read(A, version), { version, unchanged: true });
  const extra = await log(A, 0, [[bench, 110, 3], [squat, 130, 5], [dead, 190, 3]]);
  await log(A, 1, [[bench, 110, 3], [squat, 130, 5], [dead, 190, 3]]);
  assert.notEqual((await read(A, version)).version, version);
  result = await parity('created'); assert.equal(entry(result.strength, A).place, 1);
  await as(A, 'update workout_sets set weight=1 where workout_id=$1', [extra]);
  result = await parity('edited'); assert.equal(entry(result.strength, A).place, 1); // The other new workout still counts.
  await as(A, "delete from workouts where performed_on>=$1 and ended_at is not null", [addDays(today, -1)]);
  assert.equal((await read(A, version)).unchanged, true); // Exactly the first state again.
  result = await parity('deleted'); assert.equal(entry(result.strength, A).place, 3);
  console.log('PASS creating, editing and deleting workouts moves the ranking, and undoing them restores it');

  await as(A, 'update user_preferences set workout_sharing=false where user_id=$1', [A]);
  assert.deepEqual(await seen(B), [[A, false], [B, true], [C, true], [D, false]]); // Still a member, without results.
  assert.equal((await read(B)).members[0].bodyweight_kg, null);
  assert.equal((await as(B, 'select * from ranking_bodyweights where user_id=$1', [A])).length, 0);
  assert.equal((await as(A, 'select * from ranking_bodyweights where user_id=$1', [A])).length, 1);
  await as(A, 'update user_preferences set workout_sharing=true where user_id=$1', [A]);
  assert.deepEqual((await seen(B))[0], [A, true]);
  await as(A, 'delete from ranking_bodyweights where user_id=$1', [A]);
  assert.deepEqual((await read(B)).members[0].bodyweight_kg, null);
  await db.query('delete from auth.users where id=$1', [B]);
  assert.deepEqual(await seen(C), [[A, true], [C, true], [D, false]]);
  assert.equal((await db.query('select count(*)::int as n from ranking_bodyweights')).rows[0].n, 0);
  console.log('PASS turning sharing off hides results and bodyweight at once; deleting an account removes the member');
} finally { await db.close(); }
