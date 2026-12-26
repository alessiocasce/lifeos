import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { addDays, localDate } from '../../src/utils/date.js';

const [A, B] = ['1', '2'].map(n => `${n.repeat(8)}-${n.repeat(4)}-4${n.repeat(3)}-8${n.repeat(3)}-${n.repeat(12)}`);
const db = new PGlite();
try {
  await db.exec(`create schema auth;create role anon;create role authenticated;create role service_role;
    create table auth.users(id uuid primary key);insert into auth.users values('${A}'),('${B}');
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth,public to authenticated,anon;
    create function public.set_updated_at() returns trigger language plpgsql set search_path='' as $$begin new.updated_at=now();return new;end$$;`);
  const schema = fs.readFileSync('supabase/schema.sql', 'utf8'), start = schema.indexOf('create table if not exists public.calendar_events (');
  await db.exec(schema.slice(start, schema.indexOf('\n);', start) + 3));
  const policy = schema.indexOf('create policy "calendar_events are user scoped"');
  await db.exec(`alter table public.calendar_events enable row level security;grant select,insert,update,delete on public.calendar_events to authenticated;${schema.slice(policy, schema.indexOf(';', policy) + 1)}`);
  const as = async (user, sql, values = []) => {
    await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user || '']);
    await db.exec(`set role ${user ? 'authenticated' : 'anon'}`);
    try { return (await db.query(sql, values)).rows; } finally { await db.exec('reset role'); }
  };
  const today = localDate();
  const [old] = await as(A, 'insert into calendar_events(title,event_date) values($1,$2) returning id', ['Before the migration', today]);
  await db.exec(fs.readFileSync('supabase/migrations/20261226200000_personal_settings_and_repeating_events.sql', 'utf8'));
  assert.equal((await as(A, 'select series_id from calendar_events where id=$1', [old.id]))[0].series_id, null);

  await as(A, 'insert into personal_settings(monthly_budget,habits) values(600,$1)', [JSON.stringify([{ id: 'shower' }, { id: 'h_1', name: 'Reading' }])]);
  await assert.rejects(as(B, 'insert into personal_settings(user_id,monthly_budget) values($1,5)', [A]), /row-level security/);
  assert.deepEqual(await as(B, 'select * from personal_settings'), []);
  assert.deepEqual(await as(B, 'update personal_settings set monthly_budget=1 where user_id=$1 returning user_id', [A]), []);
  await assert.rejects(as(A, 'update personal_settings set monthly_budget=0'), /check constraint/);
  await assert.rejects(as(A, `update personal_settings set habits='{"id":1}'`), /check constraint/);
  await assert.rejects(as(null, 'select * from personal_settings'), /permission denied/);
  assert.equal((await as(A, 'update personal_settings set monthly_budget=null returning habits'))[0].habits.length, 2);
  console.log('PASS budget and habits are private to their owner and validated');

  const add = async (user, title, day) => (await as(user, `insert into calendar_events(title,event_date,start_time) values($1,$2,'18:30') returning id`, [title, day]))[0].id;
  const dates = async (user, title) => (await as(user, 'select event_date::text as day from calendar_events where title=$1 order by event_date', [title])).map(row => row.day);
  const repeat = (user, id, frequency, until = null) => as(user, 'select repeat_calendar_event($1,$2,$3) as id', [id, frequency, until]);

  const gym = await add(A, 'Gym', today);
  const [{ id: series }] = await repeat(A, gym, 'weekly');
  let days = await dates(A, 'Gym');
  assert.equal(days.length, 53); assert.deepEqual(days.slice(0, 3), [today, addDays(today, 7), addDays(today, 14)]);
  assert.equal((await repeat(A, gym, 'daily'))[0].id, series); assert.equal((await dates(A, 'Gym')).length, 53);
  console.log('PASS a weekly event fills a year ahead, and asking twice changes nothing');

  await as(A, 'delete from calendar_events where title=$1 and event_date=$2', ['Gym', days[2]]);
  await as(A, "update calendar_events set status='done' where id=$1", [gym]);
  await db.query('update calendar_series set written_until=$1 where id=$2', [addDays(today, 200), series]);
  await db.query('delete from calendar_events where series_id=$1 and event_date>$2', [series, addDays(today, 200)]);
  await as(A, 'select extend_calendar_series()'); days = await dates(A, 'Gym');
  assert.equal(days.length, 52); assert.ok(!days.includes(addDays(today, 14)));
  assert.equal((await as(A, 'select extend_calendar_series() as n'))[0].n, 0);
  console.log('PASS topping up never brings back a deleted date, and is quiet when nothing is missing');

  const until = addDays(today, 10); await repeat(A, await add(A, 'Medicine', today), 'daily', until);
  assert.equal((await dates(A, 'Medicine')).length, 11); assert.equal((await dates(A, 'Medicine')).at(-1), until);
  await repeat(A, await add(A, 'Standup', today), 'weekdays'); assert.ok((await dates(A, 'Standup')).slice(1).every(day => ![0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay())));
  const year = Number(today.slice(0, 4)); await repeat(A, await add(A, 'Rent', `${year}-01-31`), 'monthly', `${year}-04-30`);
  assert.deepEqual(await dates(A, 'Rent'), [`${year}-01-31`, `${year}-02-${year % 4 ? 28 : 29}`, `${year}-03-31`, `${year}-04-30`]);
  await repeat(A, await add(A, 'Birthday', today), 'yearly'); assert.equal((await dates(A, 'Birthday')).length, 6);
  await repeat(A, await add(A, 'Bins', today), 'biweekly'); assert.equal((await dates(A, 'Bins'))[1], addDays(today, 14));
  await assert.rejects(repeat(A, await add(A, 'Wrong', today), 'hourly'), /check constraint/);
  await assert.rejects(repeat(A, await add(A, 'Backwards', today), 'daily', addDays(today, -1)), /last date/);
  console.log('PASS every frequency lands on the right dates, including the 31st');

  const from = (await as(A, 'select id from calendar_events where title=$1 and event_date=$2', ['Gym', addDays(today, 21)]))[0].id;
  const [{ n: changed }] = await as(A, `select update_calendar_series($1,'Boxing','19:00','20:00','Health',null,null) as n`, [from]);
  assert.equal(changed, 50); assert.equal((await dates(A, 'Gym')).length, 2);
  for (const sql of ['select repeat_calendar_event($1,\'daily\') as n', `select update_calendar_series($1,'X',null,null,null,null,null)`]) await assert.rejects(as(B, sql, [from]), /no longer/);
  assert.equal((await as(B, 'select end_calendar_series($1) as n', [from]))[0].n, 0); assert.deepEqual(await as(B, 'select * from calendar_series'), []);
  assert.equal((await as(A, 'select end_calendar_series($1) as n', [from]))[0].n, 50);
  assert.equal((await dates(A, 'Gym')).length, 2); assert.equal((await dates(A, 'Boxing')).length, 0);
  assert.equal((await as(A, 'select status,series_id from calendar_events where id=$1', [gym]))[0].status, 'done');
  await as(A, 'select extend_calendar_series()'); assert.equal((await dates(A, 'Boxing')).length, 0);
  await assert.rejects(as(null, 'select extend_calendar_series()'), /permission denied/);
  console.log('PASS changing or ending a series keeps earlier events, and nobody else can touch it');
} catch (error) { console.error(`FAIL personal database: ${error.stack}`); process.exitCode = 1; }
finally { await db.close(); }
