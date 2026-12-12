-- TorGo Messenger — database schema (Supabase / Postgres)
-- Everything the browser does goes through the tg_* functions below.
-- The tables have RLS on with no policies, so the anon key cannot read or write them directly.

create extension if not exists pgcrypto;

create table if not exists public.tg_users (
  id           uuid primary key default gen_random_uuid(),
  username     text unique not null,
  display_name text not null,
  pw_hash      text not null,
  pw_salt      text not null,
  pw_iter      int  not null default 150000,
  status       text not null default 'online' check (status in ('online','busy','away','invisible')),
  color        text not null default '#8a3b00',
  last_seen    timestamptz not null default now(),
  created_at   timestamptz not null default now()
);

create table if not exists public.tg_sessions (
  token      text primary key,
  user_id    uuid not null references public.tg_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen  timestamptz not null default now()
);

create table if not exists public.tg_messages (
  id         bigserial primary key,
  from_id    uuid not null references public.tg_users(id) on delete cascade,
  to_id      uuid not null references public.tg_users(id) on delete cascade,
  body       text not null default '',
  kind       text not null default 'msg' check (kind in ('msg','buzz')),
  created_at timestamptz not null default now()
);

create index if not exists tg_messages_to_idx   on public.tg_messages (to_id, id);
create index if not exists tg_messages_from_idx on public.tg_messages (from_id, id);

alter table public.tg_users    enable row level security;
alter table public.tg_sessions enable row level security;
alter table public.tg_messages enable row level security;

-- ---------- helpers ----------
create or replace function public.tg_pick_color(p_seed text) returns text
language sql immutable as $$
  select (array['#8a3b00','#0b6b2f','#6b2d8a','#005f7a','#8a2b4a','#7a5a00','#3a3a8a'])[1 + (abs(hashtext(coalesce(p_seed,''))) % 7)];
$$;

create or replace function public.tg_user_json(u public.tg_users) returns json
language sql immutable as $$
  select json_build_object('id',u.id,'username',u.username,'display',u.display_name,
                           'status',u.status,'color',u.color);
$$;

create or replace function public.tg_new_session(p_user uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare t text;
begin
  t := encode(gen_random_bytes(24),'hex');
  insert into tg_sessions(token, user_id) values (t, p_user);
  return t;
end $$;

-- ---------- auth ----------
create or replace function public.tg_salt(p_username text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u public.tg_users;
begin
  select * into u from tg_users where username = lower(trim(p_username));
  if u.id is null then return json_build_object('error','no_user'); end if;
  return json_build_object('salt', u.pw_salt, 'iter', u.pw_iter);
end $$;

create or replace function public.tg_register(p_username text, p_display text, p_hash text, p_salt text, p_iter int)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare u public.tg_users; t text;
begin
  p_username := lower(trim(p_username));
  if p_username !~ '^[a-z0-9_]{3,20}$' then return json_build_object('error','bad_username'); end if;
  if length(trim(coalesce(p_display,''))) < 1 then return json_build_object('error','bad_display'); end if;
  if exists (select 1 from tg_users where username = p_username) then return json_build_object('error','taken'); end if;
  insert into tg_users(username, display_name, pw_hash, pw_salt, pw_iter, status, color, last_seen)
    values (p_username, left(trim(p_display),24), p_hash, p_salt, coalesce(p_iter,150000), 'online', tg_pick_color(p_username), now())
    returning * into u;
  t := tg_new_session(u.id);
  return json_build_object('token', t, 'user', tg_user_json(u));
end $$;

create or replace function public.tg_login(p_username text, p_hash text, p_status text default 'online')
returns json language plpgsql security definer set search_path = public, extensions as $$
declare u public.tg_users; t text;
begin
  select * into u from tg_users where username = lower(trim(p_username));
  if u.id is null then return json_build_object('error','no_user'); end if;
  if u.pw_hash <> p_hash then return json_build_object('error','bad_password'); end if;
  if p_status in ('online','busy','away','invisible') and p_status <> 'invisible' then
    update tg_users set status = p_status, last_seen = now() where id = u.id returning * into u;
  else
    update tg_users set last_seen = now() where id = u.id returning * into u;
  end if;
  t := tg_new_session(u.id);
  return json_build_object('token', t, 'user', tg_user_json(u));
end $$;

create or replace function public.tg_logout(p_token text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare me uuid;
begin
  select user_id into me from tg_sessions where token = p_token;
  delete from tg_sessions where token = p_token;
  if me is not null then update tg_users set last_seen = now() - interval '10 minutes' where id = me; end if;
  return json_build_object('ok', true);
end $$;

-- ---------- presence + sync ----------
create or replace function public.tg_poll(p_token text, p_since bigint default 0)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare me uuid; u public.tg_users;
begin
  select user_id into me from tg_sessions where token = p_token;
  if me is null then return json_build_object('error','auth'); end if;
  update tg_sessions set last_seen = now() where token = p_token;
  update tg_users set last_seen = now() where id = me returning * into u;
  return json_build_object(
    'me', tg_user_json(u),
    'contacts', (
      select coalesce(json_agg(json_build_object(
        'id', c.id, 'username', c.username, 'display', c.display_name, 'color', c.color,
        'status', case when c.status = 'invisible' then 'offline'
                       when c.last_seen < now() - interval '75 seconds' then 'offline'
                       else c.status end,
        'last_seen', c.last_seen
      ) order by c.display_name), '[]'::json)
      from tg_users c where c.id <> me
    ),
    'messages', (
      select coalesce(json_agg(json_build_object(
        'id', m.id, 'from', m.from_id, 'to', m.to_id, 'body', m.body, 'kind', m.kind, 'at', m.created_at
      ) order by m.id), '[]'::json)
      from tg_messages m
      where m.id > coalesce(p_since,0) and (m.to_id = me or m.from_id = me)
    )
  );
end $$;

create or replace function public.tg_history(p_token text, p_with uuid, p_limit int default 60)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare me uuid;
begin
  select user_id into me from tg_sessions where token = p_token;
  if me is null then return json_build_object('error','auth'); end if;
  return json_build_object('messages', (
    select coalesce(json_agg(x), '[]'::json) from (
      select json_build_object('id', m.id, 'from', m.from_id, 'to', m.to_id,
                               'body', m.body, 'kind', m.kind, 'at', m.created_at) as x
      from tg_messages m
      where (m.from_id = me and m.to_id = p_with) or (m.from_id = p_with and m.to_id = me)
      order by m.id desc limit greatest(1, least(coalesce(p_limit,60), 200))
    ) s
  ));
end $$;

create or replace function public.tg_send(p_token text, p_to uuid, p_body text default '', p_kind text default 'msg')
returns json language plpgsql security definer set search_path = public, extensions as $$
declare me uuid; mid bigint;
begin
  select user_id into me from tg_sessions where token = p_token;
  if me is null then return json_build_object('error','auth'); end if;
  if p_kind not in ('msg','buzz') then p_kind := 'msg'; end if;
  if p_kind = 'msg' and length(trim(coalesce(p_body,''))) = 0 then return json_build_object('error','empty'); end if;
  insert into tg_messages(from_id, to_id, body, kind)
    values (me, p_to, left(coalesce(p_body,''), 2000), p_kind)
    returning id into mid;
  return json_build_object('ok', true, 'id', mid);
end $$;

create or replace function public.tg_set_status(p_token text, p_status text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare me uuid;
begin
  select user_id into me from tg_sessions where token = p_token;
  if me is null then return json_build_object('error','auth'); end if;
  if p_status not in ('online','busy','away','invisible') then return json_build_object('error','bad_status'); end if;
  update tg_users set status = p_status, last_seen = now() where id = me;
  return json_build_object('ok', true, 'status', p_status);
end $$;

-- ---------- permissions ----------
grant execute on function public.tg_salt(text)                              to anon, authenticated;
grant execute on function public.tg_register(text,text,text,text,int)       to anon, authenticated;
grant execute on function public.tg_login(text,text,text)                   to anon, authenticated;
grant execute on function public.tg_logout(text)                            to anon, authenticated;
grant execute on function public.tg_poll(text,bigint)                       to anon, authenticated;
grant execute on function public.tg_history(text,uuid,int)                  to anon, authenticated;
grant execute on function public.tg_send(text,uuid,text,text)               to anon, authenticated;
grant execute on function public.tg_set_status(text,text)                   to anon, authenticated;
