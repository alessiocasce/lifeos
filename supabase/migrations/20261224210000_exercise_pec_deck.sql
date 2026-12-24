-- Pec Deck becomes its own exercise, and the last two hand-typed names become standard (owner request, 2026-12-24).
-- Pectoral Machine = elbows bent at 90 degrees; Pec Deck = arms extended.
-- Run as one transaction, before the frontend, after 20261224200000. Safe to run twice.
-- Only the exercise name and exercise_id change: weights, reps, notes, order, dates and timestamps stay.
select pg_catalog.pg_advisory_xact_lock(742029301::bigint);
do $$ begin
  if (select count(*) from public.exercise_catalog where slug in ('pec_deck','lying_leg_curl','russian_twist'))<>3 then
    raise exception 'Exercise catalog baseline mismatch: apply the earlier catalog migrations first';
  end if;
end $$;
insert into public.exercise_catalog(id,slug,name_en,name_it,category,primary_muscle_group,equipment,load_type,uses_external_load,is_unilateral,leaderboard_eligible,active,display_order) values
('3869a034-c727-568a-a563-c029961b441b','pec_deck_fly','Pec Deck','Pec Deck','chest','chest','machine','machine_display',true,false,false,true,238)
on conflict(id) do nothing;
delete from public.exercise_aliases where alias in ('pec deck fly','croci alla pec deck') and exercise_id='6e66ff29-09ec-5f29-a105-19c3ff9f0913';
insert into public.exercise_aliases(alias,exercise_id) values
('pec deck','3869a034-c727-568a-a563-c029961b441b'),
('pec deck fly','3869a034-c727-568a-a563-c029961b441b'),
('croci alla pec deck','3869a034-c727-568a-a563-c029961b441b')
on conflict do nothing;

lock table public.workouts,public.workout_sets,public.workout_template_exercises in access exclusive mode;
do $$
declare trg record; modes jsonb; shares_before bigint; converted text;
begin
  drop table if exists pg_temp.typed_names;
  create temp table typed_names as
    select m.typed,c.id,c.name_en,c.uses_external_load from (values
      ('fly','pec_deck_fly'),
      ('leg curl','lying_leg_curl')
    ) m(typed,slug) join public.exercise_catalog c on c.slug=m.slug and c.active;
  if (select count(*) from typed_names)<>2 then raise exception 'A target exercise is missing or inactive; stop and review'; end if;

  -- These two words are ambiguous: the answer is valid only for the one member who used each of them.
  select string_agg(typed,', ') into converted from (
    select t.typed from typed_names t join (
      select user_id,exercise from public.workout_sets where exercise_id is null
      union select user_id,exercise from public.workout_template_exercises where exercise_id is null
      union select w.user_id,e->>'exercise' from public.workouts w
        cross join lateral jsonb_array_elements(case when jsonb_typeof(w.template_snapshot)='array' then w.template_snapshot else '[]'::jsonb end) e
        where e->>'exercise_id' is null
    ) u on public.normalize_exercise_alias(u.exercise)=t.typed group by t.typed having count(distinct u.user_id)>1) shared;
  if converted is not null then raise exception 'More than one member typed: %; stop and review',converted; end if;
  -- The same exercise logged twice in one workout, typed and standard, would repeat set numbers.
  if exists(select 1 from (
      select s.workout_id,coalesce(t.id,s.exercise_id) target,s.set_number,bool_or(t.id is not null) touched,count(*) n
      from public.workout_sets s left join typed_names t on s.exercise_id is null and t.typed=public.normalize_exercise_alias(s.exercise)
      group by 1,2,3) d where d.target is not null and d.touched and d.n>1) then
    raise exception 'Converting would repeat a set number in one workout; stop and review';
  end if;
  select count(*) into shares_before from public.community_workout_shares;

  -- Suspend only timestamp writers, retaining ownership and Community triggers.
  select coalesce(jsonb_agg(jsonb_build_object('table',c.relname,'name',t.tgname,'mode',t.tgenabled)),'[]'::jsonb) into modes
    from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid
    where t.tgrelid in('public.workouts'::regclass,'public.workout_sets'::regclass,'public.workout_template_exercises'::regclass)
      and not t.tgisinternal and p.pronamespace='public'::regnamespace and p.proname='set_updated_at' and t.tgenabled<>'D';
  for trg in select * from jsonb_to_recordset(modes) as r("table" text,name text,mode text) loop
    execute format('alter table public.%I disable trigger %I',trg."table",trg.name);
  end loop;
  update public.workout_sets s set exercise=t.name_en,exercise_id=t.id from typed_names t
    where s.exercise_id is null and t.typed=public.normalize_exercise_alias(s.exercise);
  update public.workout_template_exercises s set exercise=t.name_en,exercise_id=t.id from typed_names t
    where s.exercise_id is null and t.typed=public.normalize_exercise_alias(s.exercise);
  with corrected as (
    select w.id,jsonb_agg(case when t.id is null then a.e else a.e||jsonb_build_object('exercise',t.name_en,'exercise_id',t.id) end order by a.pos) snapshot
    from public.workouts w
      cross join lateral jsonb_array_elements(case when jsonb_typeof(w.template_snapshot)='array' then w.template_snapshot else '[]'::jsonb end) with ordinality a(e,pos)
      left join typed_names t on a.e->>'exercise_id' is null and t.typed=public.normalize_exercise_alias(a.e->>'exercise')
    group by w.id having bool_or(t.id is not null))
  update public.workouts w set template_snapshot=c.snapshot from corrected c where w.id=c.id;
  for trg in select * from jsonb_to_recordset(modes) as r("table" text,name text,mode text) loop
    execute format('alter table public.%I enable %strigger %I',trg."table",case trg.mode when 'A' then 'always ' when 'R' then 'replica ' else '' end,trg.name);
  end loop;

  -- Community copies are rebuilt by their own triggers, which withdraw a copy on failure: check none was lost.
  if (select count(*) from public.community_workout_shares)<>shares_before then raise exception 'A Community workout was withdrawn; stop and review'; end if;
  if exists(select 1 from public.community_workout_shares c cross join lateral jsonb_array_elements(c.sets) e
      join typed_names t on e->>'exercise_id' is null and t.typed=public.normalize_exercise_alias(e->>'exercise')) then
    raise exception 'A Community workout still has a typed name; stop and review';
  end if;
  drop table typed_names;
end $$;
