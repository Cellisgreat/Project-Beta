create table public.user_devices (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  device_label text
);

alter table public.user_devices enable row level security;

create policy "Users can view own devices"
  on public.user_devices
  for select
  using (auth.uid() = user_id);

create or replace function public.track_user_device()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_devices (session_id, user_id)
  values (new.id, new.user_id);
  return new;
end;
$$;

create trigger on_auth_session_created
  after insert on auth.sessions
  for each row execute function public.track_user_device();

create or replace function public.check_device_limit()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  device_count int;
begin
  select count(*) into device_count
  from public.user_devices
  where user_id = auth.uid();

  if device_count > 3 then
    raise exception 'DEVICE_LIMIT_EXCEEDED';
  end if;
end;
$$;

create or replace function public.register_device_label(label text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_session uuid;
begin
  current_session := (auth.jwt() ->> 'session_id')::uuid;
  update public.user_devices
  set device_label = left(trim(label), 100)
  where session_id = current_session
    and user_id = auth.uid();
end;
$$;

create or replace function public.remove_user_device(target_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from auth.sessions
  where id = target_session_id
    and user_id = auth.uid();
end;
$$;


create or replace function public.logout_current_device()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_session uuid;
begin
  current_session := (auth.jwt() ->> 'session_id')::uuid;
  delete from auth.sessions
  where id = current_session
    and user_id = auth.uid();
end;
$$;

create or replace function public.cleanup_revoked_device()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.revoked is true and new.session_id is not null then
    delete from auth.sessions where id = new.session_id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_refresh_token_revoked on auth.refresh_tokens;
create trigger on_refresh_token_revoked
  after update of revoked on auth.refresh_tokens
  for each row execute function public.cleanup_revoked_device();
tent custom chevron
Positions it 1rem from the right
Adds enough right 