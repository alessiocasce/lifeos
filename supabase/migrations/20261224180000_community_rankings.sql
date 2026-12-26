-- Community Rankings. Every member is listed; results come from the workouts each one shares.
-- Additive only. Workouts, shares, preferences and their policies are unchanged.
create table public.ranking_bodyweights (
  user_id uuid primary key default auth.uid() references public.user_profiles(user_id) on delete cascade,
  -- Optional, only for the ranking per bodyweight. Visible to signed-in members while Workout Sharing is on.
  bodyweight_kg numeric(4,1) not null check (bodyweight_kg between 30 and 300),
  bodyweight_on date
);
alter table public.ranking_bodyweights enable row level security;
revoke all on public.ranking_bodyweights from public,anon,authenticated;
grant select,delete on public.ranking_bodyweights to authenticated;
grant insert(user_id,bodyweight_kg),update(bodyweight_kg) on public.ranking_bodyweights to authenticated;
grant all on public.ranking_bodyweights to service_role;

-- Workout Sharing stays the master switch: while it is off, nobody else can see the row.
create function lifeos_private.ranking_bodyweight_is_visible(p_member uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(
    select 1 from public.user_preferences where user_id=p_member and workout_sharing);
$$;
revoke all on function lifeos_private.ranking_bodyweight_is_visible(uuid) from public,anon,authenticated,service_role;
grant execute on function lifeos_private.ranking_bodyweight_is_visible(uuid) to authenticated;
create policy ranking_bodyweights_read on public.ranking_bodyweights for select to authenticated
  using ((select auth.uid())=user_id or lifeos_private.ranking_bodyweight_is_visible(user_id));
create policy ranking_bodyweights_add on public.ranking_bodyweights for insert to authenticated with check ((select auth.uid())=user_id);
create policy ranking_bodyweights_update on public.ranking_bodyweights for update to authenticated
  using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy ranking_bodyweights_remove on public.ranking_bodyweights for delete to authenticated using ((select auth.uid())=user_id);

-- Saving a bodyweight confirms it today, also when the number did not change.
create function lifeos_private.stamp_ranking_bodyweight() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  new.bodyweight_on:=(now() at time zone 'Europe/Rome')::date;
  return new;
end $$;
revoke all on function lifeos_private.stamp_ranking_bodyweight() from public,anon,authenticated,service_role;
create trigger stamp_ranking_bodyweight before insert or update on public.ranking_bodyweights
  for each row execute function lifeos_private.stamp_ranking_bodyweight();

-- Everything the rankings need, in one read. SECURITY INVOKER: the caller's own row-level
-- security on shares, bodyweights and profiles decides what is included. A member who shares
-- nothing is listed without results. No ranking formula lives here: a set is dropped only when another set of the same exercise and day beats it on weight and reps.
-- Before p_since the whole past counts as one day, which keeps all-time bests with their dates.
create function public.community_rankings(p_since date,p_version text default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare viewer uuid:=auth.uid(); today date:=(now() at time zone 'Europe/Rome')::date; result jsonb; version text;
begin
  if viewer is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if p_since is null or p_since<today-400 or p_since>today then raise exception 'Invalid period' using errcode='22023'; end if;
  with active as (
    select s.author_id as user_id,min(s.performed_on) as first_on,max(s.performed_on) as last_on
    from public.community_workout_shares s
    where s.performed_on<=today
    group by s.author_id
  ), candidates as (
    select p.user_id,p.username,p.avatar_url,p.avatar_path,
      m.bodyweight_kg,m.bodyweight_on,a.first_on,
      row_number() over(order by (p.user_id=viewer) desc,a.last_on desc nulls last,p.user_id) as place
    from public.user_profiles p
    left join public.ranking_bodyweights m on m.user_id=p.user_id
    left join active a on a.user_id=p.user_id
  ), members as (select * from candidates where place<=250),
  logged as (
    select s.author_id as user_id,s.performed_on as day,e.exercise_id,e.weight,e.reps
    from members m join public.community_workout_shares s on s.author_id=m.user_id and s.performed_on<=today
    cross join lateral jsonb_to_recordset(s.sets) as e(exercise_id uuid,is_warmup boolean,weight numeric,reps integer)
    where not coalesce(e.is_warmup,false) and e.reps>0 and e.weight>=0
  ), days as (
    select d.user_id,jsonb_agg(jsonb_build_array(d.day,d.n) order by d.day) as value
    from (select user_id,day,count(*) as n from logged where day>=p_since group by user_id,day) d group by d.user_id
  ), distinct_sets as (
    select l.user_id,l.exercise_id,l.weight,l.reps,min(l.day) as day,
      case when l.day>=p_since then l.day end as bucket,
      case when c.load_type='assistance' then -l.weight else l.weight end as merit
    from logged l join public.exercise_catalog c on c.id=l.exercise_id
    group by l.user_id,l.exercise_id,l.weight,l.reps,bucket,merit
  ), ranked as (
    select d.*,max(merit) over(partition by user_id,exercise_id,bucket order by reps desc,merit desc
      rows between unbounded preceding and 1 preceding) as beaten
    from distinct_sets d
  ), lifts as (
    select r.user_id,r.exercise_id,jsonb_agg(jsonb_build_array(r.day,r.weight,r.reps) order by r.day,r.weight,r.reps) as value
    from ranked r where r.beaten is null or r.merit>r.beaten group by r.user_id,r.exercise_id
  ), lifts_by_member as (
    select user_id,jsonb_object_agg(exercise_id,value) as value from lifts group by user_id
  )
  select jsonb_build_object('truncated',exists(select 1 from candidates where place>250),'members',jsonb_agg(jsonb_build_object(
    'user_id',m.user_id,'username',m.username,'avatar_url',m.avatar_url,'avatar_path',m.avatar_path,
    'bodyweight_kg',m.bodyweight_kg,'bodyweight_on',m.bodyweight_on,'first_on',m.first_on,
    'days',coalesce(d.value,'[]'::jsonb),'lifts',coalesce(l.value,'{}'::jsonb)) order by m.user_id))
  into result from members m left join days d using(user_id) left join lifts_by_member l using(user_id);
  version:=md5(result::text);
  -- Unchanged data does not travel again.
  if version=p_version then return jsonb_build_object('version',version,'unchanged',true); end if;
  return result||jsonb_build_object('version',version);
end $$;
revoke all on function public.community_rankings(date,text) from public,anon;
grant execute on function public.community_rankings(date,text) to authenticated;
