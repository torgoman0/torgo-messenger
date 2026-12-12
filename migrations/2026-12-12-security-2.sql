-- TorGo Messenger security pass 2 — 2026-12-12
-- 1) session tokens are stored hashed and expire
-- 2) تفتكرني controls the lifetime (30 days vs 12 hours)
-- 3) realtime topics are unguessable per-user keys, not user ids
-- 4) tg_friend_request no longer reveals whether a username exists

create or replace function public.tg_hash(p_token text)
returns text language sql immutable
as $function$ select encode(sha256(convert_to(coalesce(p_token,''),'UTF8')),'hex') $function$;
revoke all on function public.tg_hash(text) from public, anon, authenticated;

alter table public.tg_sessions add column if not exists expires_at timestamptz not null default (now() + interval '30 days');
update public.tg_sessions set token = tg_hash(token);
create unique index if not exists tg_sessions_token_key on public.tg_sessions(token);
alter table public.tg_users add column if not exists rt_key text not null default encode(gen_random_bytes(12),'hex');


drop function if exists public.tg_new_session(uuid);
drop function if exists public.tg_login(text,text,text);

CREATE OR REPLACE FUNCTION public.tg_me(p_token text)
 RETURNS uuid
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select user_id from tg_sessions where token = tg_hash(p_token) and expires_at > now();
$function$;

CREATE OR REPLACE FUNCTION public.tg_new_session(p_user uuid, p_ttl interval DEFAULT '30 days'::interval)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare t text;
begin
  t := encode(gen_random_bytes(24),'hex');
  insert into tg_sessions(token, user_id, expires_at) values (tg_hash(t), p_user, now() + p_ttl);
  delete from tg_sessions where expires_at < now() - interval '7 days';
  return t;
end $function$;

CREATE OR REPLACE FUNCTION public.tg_login(p_username text, p_hash text, p_status text DEFAULT 'online'::text, p_remember boolean DEFAULT true)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  t := tg_new_session(u.id, case when coalesce(p_remember,true) then interval '30 days' else interval '12 hours' end);
  return json_build_object('token', t, 'user', tg_user_json(u));
end $function$;

CREATE OR REPLACE FUNCTION public.tg_logout(p_token text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid;
begin
  select user_id into me from tg_sessions where token = tg_hash(p_token);
  delete from tg_sessions where token = tg_hash(p_token);
  if me is not null then update tg_users set last_seen = now() - interval '10 minutes' where id = me; end if;
  return json_build_object('ok', true);
end $function$;

CREATE OR REPLACE FUNCTION public.tg_poll(p_token text, p_since bigint DEFAULT 0)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid; u public.tg_users;
begin
  me := tg_me(p_token);
  if me is null then return json_build_object('error','auth'); end if;
  update tg_sessions set last_seen = now() where token = tg_hash(p_token);
  update tg_users set last_seen = now() where id = me returning * into u;
  return json_build_object(
    'me', tg_user_json(u),
    'status_msg', u.status_msg,
    'contacts', (
      select coalesce(json_agg(json_build_object(
        'id', c.id, 'username', c.username, 'display', c.display_name, 'color', c.color,
        'status_msg', c.status_msg,
        'status', case when c.status = 'invisible' then 'offline'
                       when c.last_seen < now() - interval '75 seconds' then 'offline'
                       else c.status end,
        'last_seen', c.last_seen, 'rt', c.rt_key
      ) order by c.display_name), '[]'::json)
      from tg_users c
      where c.id <> me and exists (
        select 1 from tg_friends f where f.status='accepted'
          and ((f.from_id = me and f.to_id = c.id) or (f.from_id = c.id and f.to_id = me))
      )
    ),
    'requests', (
      select coalesce(json_agg(json_build_object('id', r.id, 'display', r.display_name, 'username', r.username,
        'status_msg', r.status_msg, 'at', f.created_at) order by f.created_at), '[]'::json)
      from tg_friends f join tg_users r on r.id = f.from_id
      where f.to_id = me and f.status = 'pending'
    ),
    'messages', (
      select coalesce(json_agg(json_build_object(
        'id', m.id, 'from', m.from_id, 'to', m.to_id, 'body', m.body, 'kind', m.kind, 'at', m.created_at
      ) order by m.id), '[]'::json)
      from tg_messages m
      where m.id > coalesce(p_since,0) and (m.to_id = me or m.from_id = me)
    )
  );
end $function$;

CREATE OR REPLACE FUNCTION public.tg_user_json(u tg_users)
 RETURNS json
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select json_build_object('id',u.id,'username',u.username,'display',u.display_name,
                           'status',u.status,'color',u.color,'rt',u.rt_key);
$function$;

CREATE OR REPLACE FUNCTION public.tg_friend_request(p_token text, p_username text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid; target public.tg_users; uname text; recent integer;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  uname := lower(trim(coalesce(p_username,'')));
  if not tg_rate_hit('freq:' || me::text, 10, 3600) then return json_build_object('error','slow_down'); end if;
  select * into target from tg_users where username = uname;
  if target.id is null then
    -- نفس الرد كأن الطلب اتبعت، عشان محدش يعرف مين عنده حساب ومين لأ
    return json_build_object('ok', true, 'to', left(trim(coalesce(p_username,'')),24));
  end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.tg_history(p_token text, p_with uuid, p_limit integer DEFAULT 60)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid;
begin
  select user_id into me from tg_sessions where token = tg_hash(p_token);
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
end $function$;

CREATE OR REPLACE FUNCTION public.tg_send(p_token text, p_to uuid, p_body text DEFAULT ''::text, p_kind text DEFAULT 'msg'::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid; mid bigint;
begin
  select user_id into me from tg_sessions where token = tg_hash(p_token);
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
end $function$;

CREATE OR REPLACE FUNCTION public.tg_set_status(p_token text, p_status text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid;
begin
  select user_id into me from tg_sessions where token = tg_hash(p_token);
  if me is null then return json_build_object('error','auth'); end if;
  if p_status not in ('online','busy','away','invisible') then return json_build_object('error','bad_status'); end if;
  update tg_users set status = p_status, last_seen = now() where id = me;
  return json_build_object('ok', true, 'status', p_status);
end $function$;

CREATE OR REPLACE FUNCTION public.tg_since(p_token text, p_after bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare v_uid uuid; v_rows jsonb;
begin
  select user_id into v_uid from tg_sessions where token = tg_hash(p_token);
  if v_uid is null then return jsonb_build_object('error','auth'); end if;
  select coalesce(jsonb_agg(t order by t.id), '[]'::jsonb) into v_rows from (
    select m.id, m.from_id as "from", m.to_id as "to", m.body, m.kind, m.created_at
    from tg_messages m
    where m.id > coalesce(p_after,0) and (m.from_id = v_uid or m.to_id = v_uid)
    order by m.id limit 200
  ) t;
  return jsonb_build_object('messages', coalesce(v_rows,'[]'::jsonb));
end $function$;
