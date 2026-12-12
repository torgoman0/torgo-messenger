-- Security hardening pass 1: rate limiting, lockout, generic salt, input validation.
-- Applied to the live database by the task agent; mirrored into schema.live.sql afterwards.

create table if not exists public.tg_rate (
  k            text primary key,
  window_start timestamptz not null default now(),
  n            integer not null default 0
);

create or replace function public.tg_rate_hit(p_key text, p_limit integer, p_window integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare r public.tg_rate;
begin
  insert into tg_rate(k, window_start, n) values (p_key, now(), 1)
  on conflict (k) do update set
    n = case when tg_rate.window_start < now() - make_interval(secs => p_window) then 1 else tg_rate.n + 1 end,
    window_start = case when tg_rate.window_start < now() - make_interval(secs => p_window) then now() else tg_rate.window_start end
  returning * into r;
  return r.n <= p_limit;
end $$;

-- Salt lookup must not reveal whether a username exists: unknown users get a
-- stable fake salt and the standard iteration count, and login fails the same way.
create or replace function public.tg_salt(p_username text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare u public.tg_users; fake text;
begin
  if not tg_rate_hit('salt:' || coalesce(lower(trim(p_username)),'-'), 60, 3600) then
    return json_build_object('error','slow_down');
  end if;
  select * into u from tg_users where username = lower(trim(p_username));
  if u.id is not null then
    return json_build_object('salt', u.pw_salt, 'iter', u.pw_iter);
  end if;
  fake := encode(digest('tg-fake:' || coalesce(lower(trim(p_username)),'-'), 'sha256'), 'hex');
  return json_build_object('salt', substr(fake, 1, 32), 'iter', 150000);
end $$;

create or replace function public.tg_login(p_username text, p_hash text, p_status text default 'online')
returns json language plpgsql security definer set search_path = public as $$
declare u public.tg_users; t text; uname text; fails integer;
begin
  uname := lower(trim(coalesce(p_username,'')));
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return json_build_object('error','bad'); end if;
  if not tg_rate_hit('login:' || uname, 30, 600) then return json_build_object('error','slow_down'); end if;

  select coalesce(sum(n),0) into fails from tg_rate
    where k like 'fail:' || uname || ':%' and window_start > now() - interval '15 minutes';
  if fails >= 5 then return json_build_object('error','locked'); end if;

  select * into u from tg_users where username = uname;
  if u.id is null or u.pw_hash is distinct from p_hash then
    perform tg_rate_hit('fail:' || uname || ':' || to_char(now(),'YYYYMMDDHH24MI'), 1, 900);
    return json_build_object('error','bad');
  end if;

  if p_status in ('online','busy','away') then
    update tg_users set status = p_status, last_seen = now() where id = u.id returning * into u;
  else
    update tg_users set last_seen = now() where id = u.id returning * into u;
  end if;
  t := tg_new_session(u.id);
  return json_build_object('token', t, 'user', tg_user_json(u));
end $$;

create or replace function public.tg_register(p_username text, p_display text, p_hash text, p_salt text, p_iter integer)
returns json language plpgsql security definer set search_path = public as $$
declare u public.tg_users; uname text;
begin
  uname := lower(trim(coalesce(p_username,'')));
  if uname !~ '^[a-z0-9_.]{3,20}$' then return json_build_object('error','bad_username'); end if;
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return json_build_object('error','bad'); end if;
  if p_salt is null or p_salt !~ '^[0-9a-f]{32}$' then return json_build_object('error','bad'); end if;
  if p_iter is null or p_iter < 100000 or p_iter > 2000000 then return json_build_object('error','bad'); end if;
  if not tg_rate_hit('register:' || uname, 5, 3600) then return json_build_object('error','slow_down'); end if;
  if exists (select 1 from tg_users where username = uname) then return json_build_object('error','taken'); end if;
  insert into tg_users(username, display_name, pw_hash, pw_salt, pw_iter, status, color, last_seen)
    values (uname, left(trim(coalesce(p_display, uname)),24), p_hash, p_salt, p_iter, 'online', tg_pick_color(uname), now())
    returning * into u;
  return json_build_object('token', tg_new_session(u.id), 'user', tg_user_json(u));
end $$;

-- Friend requests: capped, and the reply no longer leaks the target's id or raw status.
create or replace function public.tg_friend_request(p_token text, p_username text)
returns json language plpgsql security definer set search_path = public as $$
declare me uuid; target public.tg_users; uname text; recent integer;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  uname := lower(trim(coalesce(p_username,'')));
  if not tg_rate_hit('freq:' || me::text, 10, 3600) then return json_build_object('error','slow_down'); end if;
  select * into target from tg_users where username = uname;
  if target.id is null then return json_build_object('error','no_user'); end if;
  if target.id = me then return json_build_object('error','self'); end if;
  if exists (select 1 from tg_friends where status='accepted' and ((from_id=me and to_id=target.id) or (from_id=target.id and to_id=me))) then
    return json_build_object('error','already');
  end if;
  if exists (select 1 from tg_friends where status='pending' and from_id=me and to_id=target.id) then
    return json_build_object('error','pending');
  end if;
  if exists (select 1 from tg_friends where status='pending' and from_id=target.id and to_id=me) then
    return json_build_object('error','they_asked');
  end if;
  select count(*) into recent from tg_friends
    where from_id = me and created_at > now() - interval '24 hours';
  if recent >= 20 then return json_build_object('error','slow_down'); end if;
  insert into tg_friends(from_id, to_id, status) values (me, target.id, 'pending');
  return json_build_object('ok', true, 'to', target.display_name);
end $$;

-- Sending: rate limit per sender so one account cannot flood a friend.
create or replace function public.tg_send(p_token text, p_to uuid, p_body text default '', p_kind text default 'msg')
returns json language plpgsql security definer set search_path = public as $$
declare me uuid; mid bigint;
begin
  select user_id into me from tg_sessions where token = p_token;
  if me is null then return json_build_object('error','auth'); end if;
  if p_kind not in ('msg','buzz') then p_kind := 'msg'; end if;
  if p_kind = 'msg' and length(trim(coalesce(p_body,''))) = 0 then return json_build_object('error','empty'); end if;
  if not exists (
    select 1 from tg_friends f where f.status='accepted'
      and ((f.from_id=me and f.to_id=p_to) or (f.from_id=p_to and f.to_id=me))
  ) then return json_build_object('error','not_friends'); end if;
  if not tg_rate_hit('send:' || me::text, 60, 60) then return json_build_object('error','slow_down'); end if;
  if p_kind = 'buzz' and not tg_rate_hit('buzz:' || me::text || ':' || p_to::text, 3, 60) then
    return json_build_object('error','slow_down');
  end if;
  insert into tg_messages(from_id, to_id, body, kind)
    values (me, p_to, left(coalesce(p_body,''), 2000), p_kind)
    returning id into mid;
  return json_build_object('ok', true, 'id', mid);
end $$;

revoke all on function public.tg_rate_hit(text,integer,integer) from public;
revoke all on function public.tg_rate_hit(text,integer,integer) from anon;
revoke all on function public.tg_rate_hit(text,integer,integer) from authenticated;

grant execute on function public.tg_salt(text) to anon;
grant execute on function public.tg_login(text,text,text) to anon;
grant execute on function public.tg_register(text,text,text,text,integer) to anon;
grant execute on function public.tg_friend_request(text,text) to anon;
grant execute on function public.tg_send(text,uuid,text,text) to anon;
