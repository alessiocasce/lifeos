import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createCommunityDatabase, applyCommunityMigration } from '../../tests/workout/communityDatabase.js';
import { exerciseCatalog, exerciseIdentityKey, resolveExercise, searchExercises } from '../../src/utils/exerciseCatalog.js';

// Every hand-typed name found on 2026-12-24 and the standard exercise it becomes. Invented rows only.
const names = [['deadlift','barbell_deadlift',100],['adductor','machine_hip_adduction',40],['leg curl seduto','seated_leg_curl',45],
  ['Seated Leg Curl','seated_leg_curl',35],['lat machine grip pulley','pulley_grip_lat_machine',50],['leg press monogamba','single_leg_press',60],
  ['russian twist','russian_twist',0],['reverse curl cable','cable_reverse_curl',12.5],['Fireman Carry','farmers_carry',30],['dips','chest_dip',0],
  ['piegamenti rialzati','decline_push_up',0],['Partial Pull over','cable_partial_pullover',12.5],['Incline Pistol Pulley','kneeling_one_arm_incline_pulldown',30]];
const untouched = [['fly',12.5],['Leg Curl',30],['schrugs',48],['My own thing',10]];
const target = slug => exerciseCatalog.find(e => e.slug === slug);
const read = file => fs.readFileSync(`supabase/migrations/${file}`,'utf8');
const migration = `begin;${read('20261224200000_exercise_typed_names.sql')}commit;`;
const tables = ['workouts','workout_sets','workout_template_exercises'];

const db = await createCommunityDatabase();
try {
  await applyCommunityMigration(db,'community_automatic_sharing');
  await db.exec(`begin;${read('20261109033551_curl_catalog_identity.sql')}commit;`);
  for (const table of tables) await db.exec(`create trigger typed_timestamp before update on ${table} for each row execute function set_updated_at()`);
  const users = ['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
  const items = [...names.map(([name,,weight]) => [name,weight]),...untouched];
  const addSet = async (user,workout,name,id,number,weight) => (await db.query("insert into workout_sets(user_id,workout_id,exercise,exercise_id,set_number,weight,reps,rpe,notes,performed_at,updated_at) values($1,$2,$3,$4,$5,$6,8,8.5,'private','2020-01-02T10:10Z','2001-01-01') returning *",[user,workout,name,id,number,weight])).rows[0];
  const before = Object.fromEntries(tables.map(table => [table,[]]));
  const workouts = [];
  for (const [index,user] of users.entries()) {
    await db.query('insert into auth.users(id) values($1)',[user]);
    await db.query('insert into user_profiles(user_id,username,display_name) values($1,$2,$2)',[user,`member${index}`]);
    const template = (await db.query("insert into workout_templates(user_id,name) values($1,'Typed') returning id",[user])).rows[0].id;
    const snapshot = items.map(([exercise],order) => ({ exercise, exercise_id:null, exercise_order:order+1, notes:'keep', target_sets:3 }));
    const workout = (await db.query("insert into workouts(user_id,name,performed_on,started_at,ended_at,template_snapshot,updated_at) values($1,'History','2020-01-02','2020-01-02T10:00Z','2020-01-02T11:00Z',$2,'2001-01-01') returning *",[user,JSON.stringify(snapshot)])).rows[0];
    before.workouts.push(workout); workouts.push(workout.id);
    for (const [order,[name,weight]] of items.entries()) {
      // Seated and seduto become one exercise, so their numbers must differ. Case and spaces must not matter.
      before.workout_sets.push(await addSet(user,workout.id,index ? `  ${name.toUpperCase()} ` : name,null,order+1,weight));
      before.workout_template_exercises.push((await db.query("insert into workout_template_exercises(user_id,template_id,exercise,exercise_order,notes,updated_at) values($1,$2,$3,$4,'keep','2001-01-01') returning *",[user,template,name,order+1])).rows[0]);
    }
    before.workout_sets.push(await addSet(user,workout.id,'Conventional Barbell Deadlift',target('barbell_deadlift').id,50,90));
  }
  const capture = async () => (await db.query(`select jsonb_build_object(${[...tables,'community_workout_shares','exercise_catalog','exercise_aliases'].map(table => `'${table}',(select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text) from ${table} t)`).join(',')}) state`)).rows[0].state;

  await assert.rejects(db.exec(migration),/missing or inactive/); // The earlier expansion activates some targets.
  await db.exec('rollback');
  await db.exec(read('20261224101000_exercise_catalog_expansion.sql'));

  const start = await capture();
  const refuses = async (args,message) => {
    const { id } = await addSet(users[0],workouts[0],...args);
    await assert.rejects(db.exec(migration),message); await db.exec('rollback');
    await db.query('delete from workout_sets where id=$1',[id]);
    assert.deepEqual(await capture(),start,'a refused run must change nothing');
  };
  await refuses(['deadlift',null,50,100],/repeat a set number/);
  await refuses(['dips',null,60,20],/bodyweight target/);

  await db.exec(migration);
  const wanted = name => { const hit = names.find(([typed]) => typed.toLowerCase() === name.trim().toLowerCase()); return hit ? { exercise:target(hit[1]).name_en, exercise_id:target(hit[1]).id } : {}; };
  for (const table of tables) for (const row of before[table]) {
    const after = (await db.query(`select * from ${table} where id=$1`,[row.id])).rows[0];
    assert.deepEqual(after,table === 'workouts' ? { ...row, template_snapshot:row.template_snapshot.map(e => ({ ...e, ...wanted(e.exercise) })) }
      : row.exercise_id ? row : { ...row, ...wanted(row.exercise) });
  }
  const shares = (await db.query('select * from community_workout_shares')).rows;
  assert.equal(shares.length,2);
  for (const share of shares) {
    assert.equal(share.set_count,items.length+1);
    assert.equal(share.sets.filter(s => !s.exercise_id).length,untouched.length);
    assert.ok(share.sets.every(s => s.notes === null));
  }
  const once = await capture(); await db.exec(migration); assert.deepEqual(await capture(),once);
  assert.equal((await db.query("select count(*)::int n from pg_trigger where tgname='typed_timestamp' and tgenabled='O'")).rows[0].n,3);
  console.log('PASS typed exercises: every name converted for two members in sets, templates, snapshots and Community; other fields, timestamps and unanswered names untouched; repeat-safe; refuses conflicts');

  // The two names answered later: each belongs to one member only.
  const later = `begin;${read('20261224210000_exercise_pec_deck.sql')}commit;`, answers = { fly:'pec_deck_fly', 'leg curl':'lying_leg_curl' };
  await assert.rejects(db.exec(later),/More than one member typed/); await db.exec('rollback');
  assert.deepEqual(await capture(),once,'a refused run must change nothing');
  await db.query("delete from workout_sets where user_id=$1 and lower(trim(exercise)) in ('fly','leg curl')",[users[1]]);
  await db.query("delete from workout_template_exercises where user_id=$1 and lower(trim(exercise)) in ('fly','leg curl')",[users[1]]);
  await db.query("update workouts set template_snapshot='[]' where user_id=$1",[users[1]]);
  const rows = async table => (await db.query(`select * from ${table} order by id`)).rows, old = {};
  for (const table of tables) old[table] = await rows(table);
  await db.exec(later);
  const answered = entry => { const slug = !entry.exercise_id && answers[entry.exercise?.trim().toLowerCase()]; return slug ? { ...entry, exercise:target(slug).name_en, exercise_id:target(slug).id } : entry; };
  for (const table of tables) assert.deepEqual(await rows(table),old[table].map(row => table === 'workouts' ? { ...row, template_snapshot:row.template_snapshot.map(answered) } : answered(row)),table);
  const mine = (await db.query('select sets from community_workout_shares where author_id=$1',[users[0]])).rows[0].sets;
  assert.deepEqual(mine.filter(s => !s.exercise_id).map(s => s.exercise).sort(),['My own thing','schrugs']);
  assert.equal(mine.filter(s => s.exercise_id === target('pec_deck_fly').id).length,1);
  const settled = await capture(); await db.exec(later); assert.deepEqual(await capture(),settled);
  assert.equal((await db.query("select count(*)::int n from pg_trigger where tgname='typed_timestamp' and tgenabled='O'")).rows[0].n,3);
  for (const name of ['Pec Deck','pec deck fly','Croci alla pec deck']) assert.equal(searchExercises(name)[0]?.slug,'pec_deck_fly',name);
  assert.equal(searchExercises('Pectoral Machine')[0]?.slug,'pec_deck');
  assert.equal(resolveExercise('fly'),null); assert.equal(resolveExercise('Leg Curl'),null); // Still ambiguous for everybody else.
  console.log('PASS Pec Deck is its own exercise; fly and Leg Curl converted for one member, refused for two, repeat-safe');

  for (const [name,slug] of names) if (name !== 'piegamenti rialzati') assert.equal(resolveExercise(name)?.slug,slug,name);
  for (const [name,slug] of names) assert.equal(searchExercises(name)[0]?.slug,slug,`search: ${name}`);
  assert.equal(exerciseIdentityKey({ exercise:'deadlift', exercise_id:null }),'legacy:deadlift'); // "Your own" stays possible.
  console.log('PASS typed names find their standard exercise first');
} finally { await db.close(); }
