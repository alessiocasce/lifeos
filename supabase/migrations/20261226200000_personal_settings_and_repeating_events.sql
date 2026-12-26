-- Personal choices (monthly budget, own habits) and repeating calendar events. Additive only.
-- Existing rows, policies, sharing and Brain tables are unchanged.

create table public.personal_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  monthly_budget numeric(10,2) check (monthly_budget > 0),
  -- [{"id":"shower"},{"id":"h_1a2b","name":"Reading"}] in display order; null means the original three.
  habits jsonb check (habits is null or (jsonb_typeof(habits)='array' and jsonb_array_length(habits)<=20)),
  updated_at timestamptz not null default now()
);
alter table public.personal_settings enable row level security;
revoke all on public.personal_settings from public,anon,authenticated;
grant select,delete on public.personal_settings to authenticated;
grant insert(user_id,monthly_budget,habits),update(monthly_budget,habits) on public.personal_settings to authenticated;
grant all on public.personal_settings to service_role;
create policy personal_settings_own on public.personal_settings for all to authenticated
  using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create trigger personal_settings_updated before update on public.personal_settings
  for each row execute function public.set_updated_at();

-- A repeating event is a series of ordinary calendar rows, so every reader (app, Companion,
-- WhatsApp, reminders) keeps working. The series remembers how far its rows have been written:
-- a date that was deleted is never written again.
create table public.calendar_series (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  frequency text not null check (frequency in ('daily','weekdays','weekly','biweekly','monthly','yearly')),
  starts_on date not null,
  ends_on date,
  written_until date not null,
  title text not null,
  start_time time,
  end_time time,
  category text,
  location text,
  notes text,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on>=starts_on)
);
create index calendar_series_user_idx on public.calendar_series(user_id);
alter table public.calendar_series enable row level security;
revoke all on public.calendar_series from public,anon,authenticated;
grant select,insert,update,delete on public.calendar_series to authenticated;
grant all on public.calendar_series to service_role;
create policy calendar_series_own on public.calendar_series for all to authenticated
  using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);

alter table public.calendar_events add column series_id uuid references public.calendar_series(id) on delete set null;
create index calendar_events_series_idx on public.calendar_events(series_id,event_date) where series_id is not null;

-- Write the missing rows of the caller's series: a year ahead, five for yearly events. Months
-- count from the first date, so an event on the 31st returns after a shorter month.
create function public.extend_calendar_series() returns integer
language plpgsql security invoker set search_path='' as $$
declare s public.calendar_series; horizon date; added integer:=0; n integer;
begin
  for s in select * from public.calendar_series where user_id=auth.uid() order by id for update loop
    horizon:=(now() at time zone 'Europe/Rome')::date+case s.frequency when 'yearly' then 1830 when 'daily' then 120 when 'weekdays' then 120 else 366 end;
    horizon:=least(horizon,coalesce(s.ends_on,horizon));
    -- Topped up in steps, so opening the app rarely writes anything.
    if horizon<=s.written_until or (horizon-s.written_until<30 and s.ends_on is distinct from horizon) then continue; end if;
    insert into public.calendar_events(user_id,series_id,title,event_date,start_time,end_time,category,location,notes)
      select s.user_id,s.id,s.title,day,s.start_time,s.end_time,s.category,s.location,s.notes
      from (
        select case s.frequency when 'daily' then s.starts_on+step when 'weekdays' then s.starts_on+step
          when 'weekly' then s.starts_on+step*7 when 'biweekly' then s.starts_on+step*14
          when 'monthly' then (s.starts_on+make_interval(months=>step))::date
          else (s.starts_on+make_interval(years=>step))::date end as day
        from generate_series(0,(horizon-s.starts_on)/case s.frequency when 'weekly' then 7 when 'biweekly' then 14
          when 'monthly' then 28 when 'yearly' then 365 else 1 end) as step
      ) dates
      where day>s.written_until and day<=horizon and (s.frequency<>'weekdays' or extract(isodow from day)<6)
      order by day;
    get diagnostics n=row_count;
    added:=added+n;
    update public.calendar_series set written_until=horizon where id=s.id;
  end loop;
  return added;
end $$;
revoke all on function public.extend_calendar_series() from public,anon;
grant execute on function public.extend_calendar_series() to authenticated;

-- Turn one saved event into the first of a series. Repeating the call changes nothing.
create function public.repeat_calendar_event(p_event uuid,p_frequency text,p_until date default null) returns uuid
language plpgsql security invoker set search_path='' as $$
declare e public.calendar_events; made uuid;
begin
  select * into e from public.calendar_events where id=p_event and user_id=auth.uid() for update;
  if not found then raise exception 'This event no longer exists.'; end if;
  if e.series_id is not null then return e.series_id; end if;
  if p_until is not null and p_until<e.event_date then raise exception 'The last date must come after the first.'; end if;
  insert into public.calendar_series(frequency,starts_on,ends_on,written_until,title,start_time,end_time,category,location,notes)
    values(p_frequency,e.event_date,p_until,e.event_date,e.title,e.start_time,e.end_time,e.category,e.location,e.notes) returning id into made;
  update public.calendar_events set series_id=made where id=e.id;
  perform public.extend_calendar_series();
  return made;
end $$;
revoke all on function public.repeat_calendar_event(uuid,text,date) from public,anon;
grant execute on function public.repeat_calendar_event(uuid,text,date) to authenticated;

-- Change this event and every later one of its series. Dates and statuses stay as they are.
create function public.update_calendar_series(p_event uuid,p_title text,p_start time,p_end time,p_category text,p_location text,p_notes text) returns integer
language plpgsql security invoker set search_path='' as $$
declare e public.calendar_events; n integer;
begin
  select * into e from public.calendar_events where id=p_event and user_id=auth.uid();
  if not found or e.series_id is null then raise exception 'This event no longer repeats.'; end if;
  update public.calendar_series set title=p_title,start_time=p_start,end_time=p_end,category=p_category,location=p_location,notes=p_notes where id=e.series_id;
  update public.calendar_events set title=p_title,start_time=p_start,end_time=p_end,category=p_category,location=p_location,notes=p_notes
    where series_id=e.series_id and event_date>=e.event_date;
  get diagnostics n=row_count;
  return n;
end $$;
revoke all on function public.update_calendar_series(uuid,text,time,time,text,text,text) from public,anon;
grant execute on function public.update_calendar_series(uuid,text,time,time,text,text,text) to authenticated;

-- End the series before this event: it and every later one are removed, earlier ones stay.
create function public.end_calendar_series(p_event uuid) returns integer
language plpgsql security invoker set search_path='' as $$
declare e public.calendar_events; n integer;
begin
  select * into e from public.calendar_events where id=p_event and user_id=auth.uid();
  if not found then return 0; end if;
  if e.series_id is null then raise exception 'This event no longer repeats.'; end if;
  delete from public.calendar_events where series_id=e.series_id and event_date>=e.event_date;
  get diagnostics n=row_count;
  -- Earlier rows become ordinary events. Nothing is left that could write new dates.
  delete from public.calendar_series where id=e.series_id;
  return n;
end $$;
revoke all on function public.end_calendar_series(uuid) from public,anon;
grant execute on function public.end_calendar_series(uuid) to authenticated;
