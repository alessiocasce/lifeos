-- Hand-typed exercises become standard ones, for every member (owner request, 2026-12-24).
-- Run as one transaction, before the frontend. Safe to run twice.
-- Only the exercise name and exercise_id change: weights, reps, notes, order, dates and timestamps stay.
-- Names still waiting for an answer (fly, leg curl, schrugs) are left alone on purpose.
select pg_catalog.pg_advisory_xact_lock(742029301::bigint);
do $$ begin
  if (select count(*) from public.exercise_catalog where slug in ('barbell_deadlift','machine_hip_adduction','seated_leg_curl','pulley_grip_lat_machine','single_leg_press','farmers_carry','chest_dip','decline_push_up'))<>8 then
    raise exception 'Exercise catalog baseline mismatch: apply the earlier catalog migrations first';
  end if;
end $$;
insert into public.exercise_catalog(id,slug,name_en,name_it,category,primary_muscle_group,equipment,load_type,uses_external_load,is_unilateral,leaderboard_eligible,active,display_order) values
('fd85d179-1436-5b6a-a0c5-7c32852e4756','cable_partial_pullover','Partial Cable Pullover','Pullover parziale al cavo','back','back','cable','machine_display',true,false,false,true,234),
('3759cfcd-e8ee-537a-aea8-b348f8a5558a','kneeling_one_arm_incline_pulldown','Kneeling One-Arm Incline Pulldown','Pulldown inclinato a un braccio in ginocchio','back','back','cable','machine_display',true,true,false,true,235),
('36de92da-f8ee-5379-a85a-55d40cb5cc38','cable_reverse_curl','Cable Reverse Curl','Curl inverso al cavo','biceps','biceps','cable','machine_display',true,false,false,true,236),
('4f514985-82ca-5b9c-ac14-91d98673dc2c','russian_twist','Russian Twist','Russian twist a corpo libero','core','core','bodyweight','bodyweight',false,false,false,true,237)
on conflict(id) do nothing;
insert into public.exercise_aliases(alias,exercise_id) values
('partial cable pullover','fd85d179-1436-5b6a-a0c5-7c32852e4756'),
('pullover parziale al cavo','fd85d179-1436-5b6a-a0c5-7c32852e4756'),
('partial pull over','fd85d179-1436-5b6a-a0c5-7c32852e4756'),
('kneeling one-arm incline pulldown','3759cfcd-e8ee-537a-aea8-b348f8a5558a'),
('pulldown inclinato a un braccio in ginocchio','3759cfcd-e8ee-537a-aea8-b348f8a5558a'),
('incline pistol pulley','3759cfcd-e8ee-537a-aea8-b348f8a5558a'),
('cable reverse curl','36de92da-f8ee-5379-a85a-55d40cb5cc38'),
('curl inverso al cavo','36de92da-f8ee-5379-a85a-55d40cb5cc38'),
('reverse curl cable','36de92da-f8ee-5379-a85a-55d40cb5cc38'),
('russian twist','4f514985-82ca-5b9c-ac14-91d98673dc2c'),
('russian twist a corpo libero','4f514985-82ca-5b9c-ac14-91d98673dc2c'),
('machine hip adduction','4b3269b3-5e95-53c2-ae0e-948c76cf374b'),
('adduzioni delle anche alla macchina','4b3269b3-5e95-53c2-ae0e-948c76cf374b'),
('adductor','4b3269b3-5e95-53c2-ae0e-948c76cf374b'),
('seated leg curl','7a00c907-adf5-5201-a3ba-825838985351'),
('leg curl da seduto','7a00c907-adf5-5201-a3ba-825838985351'),
('leg curl seduto','7a00c907-adf5-5201-a3ba-825838985351'),
('pulley grip lat machine','04e84d08-ae9c-568b-a041-b103665021ed'),
('lat machine presa pulley','04e84d08-ae9c-568b-a041-b103665021ed'),
('lat machine grip pulley','04e84d08-ae9c-568b-a041-b103665021ed'),
('chest dip','305ef29c-35a0-5df7-a3cf-cee62b800971'),
('dip alle parallele per il petto','305ef29c-35a0-5df7-a3cf-cee62b800971'),
('dips','305ef29c-35a0-5df7-a3cf-cee62b800971'),
('decline push-up','6bfd9c3a-90cd-5ba5-a9d8-d4073dd720e5'),
('piegamenti con piedi rialzati','6bfd9c3a-90cd-5ba5-a9d8-d4073dd720e5'),
('single-leg press','79c7e92c-5d9c-5f03-a820-8e39c51949ab'),
('leg press a una gamba','79c7e92c-5d9c-5f03-a820-8e39c51949ab'),
('leg press monogamba','79c7e92c-5d9c-5f03-a820-8e39c51949ab'),
('dumbbell farmer''s carry','0013ee67-39d3-5cf3-ad80-639e55123878'),
('camminata del contadino con manubri','0013ee67-39d3-5cf3-ad80-639e55123878'),
('fireman carry','0013ee67-39d3-5cf3-ad80-639e55123878')
on conflict do nothing;
update public.exercise_catalog set active=true,updated_at=now() where not active and slug in ('decline_push_up','single_leg_press','farmers_carry');

lock table public.workouts,public.workout_sets,public.workout_template_exercises in access exclusive mode;
do $$
declare trg record; modes jsonb; shares_before bigint; converted text;
begin
  drop table if exists pg_temp.typed_names;
  create temp table typed_names as
    select m.typed,c.id,c.name_en,c.uses_external_load from (values
      ('deadlift','barbell_deadlift'),
      ('adductor','machine_hip_adduction'),
      ('leg curl seduto','seated_leg_curl'),
      ('seated leg curl','seated_leg_curl'),
      ('lat machine grip pulley','pulley_grip_lat_machine'),
      ('leg press monogamba','single_leg_press'),
      ('russian twist','russian_twist'),
      ('reverse curl cable','cable_reverse_curl'),
      ('fireman carry','farmers_carry'),
      ('dips','chest_dip'),
      ('piegamenti rialzati','decline_push_up'),
      ('partial pull over','cable_partial_pullover'),
      ('incline pistol pulley','kneeling_one_arm_incline_pulldown')
    ) m(typed,slug) join public.exercise_catalog c on c.slug=m.slug and c.active;
  if (select count(*) from typed_names)<>13 then raise exception 'A target exercise is missing or inactive; stop and review'; end if;

  -- A weight on a bodyweight exercise means the typed name was something else.
  select string_agg(distinct s.exercise,', ') into converted from public.workout_sets s
    join typed_names t on t.typed=public.normalize_exercise_alias(s.exercise)
    where s.exercise_id is null and not t.uses_external_load and s.weight<>0;
  if converted is not null then raise exception 'Weighted sets on a bodyweight target (%); stop and review',converted; end if;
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
