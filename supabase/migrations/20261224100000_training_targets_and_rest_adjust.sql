-- Template targets, supersets, and rest-timer adjustment. Additive: existing rows keep null targets.
alter table public.workout_template_exercises
  add column target_sets integer check (target_sets between 1 and 20),
  add column target_reps integer check (target_reps between 1 and 999),
  add column superset_with_next boolean not null default false;

-- A set queued offline may arrive long after it was performed. Its rest is over: never arm a reminder for it.
create or replace function lifeos_private.schedule_workout_web_rest() returns trigger
language plpgsql security definer set search_path='' as $$
declare p public.workout_web_rest_preferences; w public.workouts;
begin
  if new.performed_at < statement_timestamp()-interval '5 minutes' then return new; end if;
  -- Serialize with preference changes and completion; never schedule historical corrections.
  select * into p from public.workout_web_rest_preferences where user_id=new.user_id for update;
  if not found or not p.enabled then return new; end if;
  select * into w from public.workouts where id=new.workout_id and user_id=new.user_id for update;
  if not found or w.ended_at is not null then return new; end if;
  if exists(select 1 from public.workout_rest_timers where set_id=new.id) then return new; end if;
  update public.workout_rest_timers set state='cancelled',finished_at=now()
    where user_id=new.user_id and state in ('queued','claimed','sent');
  begin
    insert into public.workout_rest_timers(user_id,workout_id,set_id,scheduled_for,expires_at,delivery_enabled)
      values(new.user_id,new.workout_id,new.id,statement_timestamp()+make_interval(secs=>p.seconds),statement_timestamp()+make_interval(secs=>p.seconds+300),p.notifications);
  exception when others then
    -- Keep the prior cancellation even if this replacement cannot be inserted.
    raise warning 'Workout notification replacement failed [%]',sqlstate;
  end;
  return new;
exception when others then
  -- This subtransaction rolls back timer changes ONLY. Real workout logging wins.
  raise warning 'Workout notification scheduling failed [%]',sqlstate;
  return new;
end $$;
revoke all on function lifeos_private.schedule_workout_web_rest() from public,anon,authenticated;

-- Move the pending countdown of the caller's own workout. A claimed timer is
-- already being delivered, so it is left alone. Remaining rest stays 0-600 seconds.
create function public.adjust_workout_web_rest(p_workout_id uuid, p_seconds integer)
returns table(id uuid, workout_id uuid, scheduled_for timestamptz, state text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare target public.workout_rest_timers; due timestamptz;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_seconds is null or p_seconds=0 or abs(p_seconds)>300 then raise exception 'Invalid rest adjustment' using errcode='22023'; end if;
  perform 1 from public.workout_web_rest_preferences where user_id=auth.uid() for update;
  select t.* into target from public.workout_rest_timers t
    join public.workouts w on w.id=t.workout_id and w.user_id=t.user_id and w.ended_at is null
    where t.user_id=auth.uid() and t.workout_id=p_workout_id and t.state='queued' for update of t;
  if not found then return; end if;
  due:=least(greatest(target.scheduled_for,statement_timestamp())+make_interval(secs=>p_seconds),statement_timestamp()+interval '600 seconds');
  due:=greatest(due,statement_timestamp());
  return query update public.workout_rest_timers t set scheduled_for=due,expires_at=due+interval '300 seconds'
    where t.id=target.id returning t.id,t.workout_id,t.scheduled_for,t.state;
end $$;
revoke all on function public.adjust_workout_web_rest(uuid,integer) from public,anon;
grant execute on function public.adjust_workout_web_rest(uuid,integer) to authenticated;
