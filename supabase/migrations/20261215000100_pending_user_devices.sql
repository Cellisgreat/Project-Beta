-- Device-limit hardening:
-- a newly-created session beyond the three active slots is pending until the
-- user removes an active device. Pending sessions may only manage devices.

alter table public.user_devices
  add column if not exists pending boolean not null default false;

create index if not exists user_devices_active_user_idx
  on public.user_devices (user_id)
  where pending = false;

-- Normalize rows created before the pending-session flow existed. Preserve the
-- three oldest sessions per user and revoke any extra sessions; the FK then
-- removes their device rows as well.
with ranked_devices as (
  select session_id,
         row_number() over (
           partition by user_id
           order by created_at, session_id
         ) as device_number
  from public.user_devices
)
delete from auth.sessions s
using ranked_devices d
where s.id = d.session_id
  and d.device_number > 3;

create or replace function public.has_active_device_session()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_devices d
    where d.session_id = nullif((auth.jwt() ->> 'session_id'), '')::uuid
      and d.user_id = (select auth.uid())
      and d.pending = false
  );
$$;

create or replace function public.track_user_device()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  active_count integer;
begin
  -- Serialize session registration per user so simultaneous logins cannot
  -- both observe the same number of active devices.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.user_id::text, 0)
  );

  -- There can be at most one abandoned pending session. Revoke it before
  -- creating the new pending session; the FK cascades its device row.
  delete from auth.sessions old_session
  using public.user_devices old_device
  where old_session.id = old_device.session_id
    and old_device.user_id = new.user_id
    and old_device.pending = true;

  select count(*) into active_count
  from public.user_devices
  where user_id = new.user_id
    and pending = false;

  insert into public.user_devices (session_id, user_id, pending)
  values (new.id, new.user_id, active_count >= 3);
  return new;
end;
$$;

create or replace function public.check_device_limit()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_session uuid;
  current_pending boolean;
  active_count integer;
begin
  current_session := nullif((auth.jwt() ->> 'session_id'), '')::uuid;

  select d.pending into current_pending
  from public.user_devices d
  where d.session_id = current_session
    and d.user_id = (select auth.uid());

  if current_pending is true then
    raise exception 'DEVICE_LIMIT_EXCEEDED';
  end if;

  select count(*) into active_count
  from public.user_devices
  where user_id = (select auth.uid())
    and pending = false;

  if active_count > 3 then
    raise exception 'DEVICE_LIMIT_EXCEEDED';
  end if;
end;
$$;

create or replace function public.remove_user_device(target_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_session uuid;
  removed_session uuid;
begin
  current_session := nullif((auth.jwt() ->> 'session_id'), '')::uuid;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended((select auth.uid())::text, 0)
  );

  -- Only an active, different device can be removed from this screen.
  delete from auth.sessions s
  where s.id = target_session_id
    and s.user_id = (select auth.uid())
    and s.id <> current_session
    and exists (
      select 1 from public.user_devices d
      where d.session_id = s.id
        and d.user_id = (select auth.uid())
        and d.pending = false
    )
  returning s.id into removed_session;

  -- Freeing one active slot promotes the current temporary session.
  if removed_session is not null then
    update public.user_devices
    set pending = false
    where session_id = current_session
      and user_id = (select auth.uid())
      and pending = true;
  end if;
end;
$$;

create or replace function public.is_cohort_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_active_device_session()
    and exists (
      select 1 from public.purchases p
      where p.user_id = (select auth.uid()) and p.product = 'cohort'
    );
$$;

-- Rebuild member-facing policies with an active-session requirement. Policies
-- are ORed by Postgres, so adding one restrictive policy would not be enough.
drop policy if exists "read own purchases" on public.purchases;
create policy "read own purchases" on public.purchases
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and (select public.has_active_device_session())
  );

drop policy if exists "read own progress" on public.lesson_progress;
drop policy if exists "add own progress" on public.lesson_progress;
drop policy if exists "remove own progress" on public.lesson_progress;
create policy "read own progress" on public.lesson_progress
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and (select public.has_active_device_session())
  );
create policy "add own progress" on public.lesson_progress
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select public.has_active_device_session())
    and exists (
      select 1 from public.purchases p
      where p.user_id = (select auth.uid())
        and p.product = public.course_of(lesson_id)
    )
  );
create policy "remove own progress" on public.lesson_progress
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and (select public.has_active_device_session())
  );

drop policy if exists "cohort members read sessions" on public.cohort_sessions;
create policy "cohort members read sessions" on public.cohort_sessions
  for select to authenticated
  using ((select public.is_cohort_member()));

drop policy if exists material_owner on public.lesson_material;
create policy material_owner on public.lesson_material
  for select to authenticated
  using (
    (select public.has_active_device_session())
    and exists (
      select 1 from public.purchases p
      where p.user_id = (select auth.uid())
        and p.product = lesson_material.product
    )
  );

drop policy if exists activity_member on public.lesson_activity;
create policy activity_member on public.lesson_activity
  for all to authenticated
  using (
    user_id = (select auth.uid())
    and (select public.has_active_device_session())
  )
  with check (
    user_id = (select auth.uid())
    and (select public.has_active_device_session())
    and exists (
      select 1 from public.lesson_material m
      where m.lesson_id = lesson_activity.lesson_id
    )
  );

drop policy if exists test_owners on public.practice_tests;
drop policy if exists released_questions on public.practice_questions;
drop policy if exists own_attempts on public.test_attempts;
create policy test_owners on public.practice_tests
  for select to authenticated
  using (
    (select public.has_active_device_session())
    and exists (
      select 1 from public.purchases p
      where p.user_id = (select auth.uid()) and p.product = 'placement'
    )
  );
create policy released_questions on public.practice_questions
  for select to authenticated
  using (
    (select public.has_active_device_session())
    and exists (
      select 1 from public.practice_tests t
      where t.id = practice_questions.test_id and t.published
    )
  );
create policy own_attempts on public.test_attempts
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and (select public.has_active_device_session())
  );

drop policy if exists member_course_files on storage.objects;
create policy member_course_files on storage.objects
  for select to authenticated
  using (
    bucket_id = 'course-media'
    and (select public.has_active_device_session())
    and exists (
      select 1 from public.lesson_material m
      where storage.objects.name in (m.video_path, m.resource_path)
    )
  );

drop policy if exists staff_read_lessons on public.lesson_material;
create policy staff_read_lessons on public.lesson_material
  for select to authenticated
  using (
    (select public.has_active_device_session())
    and (select beta_admin.is_staff())
  );

drop policy if exists staff_read_media on storage.objects;
create policy staff_read_media on storage.objects
  for select to authenticated
  using (
    bucket_id = 'course-media'
    and (select public.has_active_device_session())
    and (select beta_admin.is_staff())
  );

create or replace function public.course_outline()
returns table(lesson_id text, product text, title text, module_name text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.has_active_device_session() then
    raise exception 'ACTIVE_DEVICE_REQUIRED';
  end if;
  return query select * from beta_admin.course_outline();
end;
$$;

create or replace function beta_admin.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_active_device_session()
    and exists(
      select from beta_admin.staff s
      join auth.users u on u.id = s.user_id
      where s.user_id = (select auth.uid())
        and u.email_confirmed_at is not null
    );
$$;

revoke all on function public.has_active_device_session() from public, anon;
revoke all on function public.track_user_device() from public, anon, authenticated;
revoke all on function public.check_device_limit() from public, anon;
revoke all on function public.remove_user_device(uuid) from public, anon;
revoke all on function public.logout_current_device() from public, anon;
grant execute on function public.has_active_device_session() to authenticated;
grant execute on function public.check_device_limit() to authenticated;
grant execute on function public.remove_user_device(uuid) to authenticated;
grant execute on function public.logout_current_device() to authenticated;

