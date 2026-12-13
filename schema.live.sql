-- Live Supabase schema for TorGo Messenger.
-- Dumped from the deployed database 2026-12-13T02:07:28.
-- Client API (anon EXECUTE): tg_clear_avatar, tg_friend_accept, tg_friend_decline, tg_friend_remove, tg_friend_request, tg_history, tg_logout, tg_media_get, tg_poll, tg_profile, tg_register, tg_salt, tg_send, tg_set_avatar, tg_set_profile, tg_set_status, tg_since, tg_upload
-- Helpers (owner only): tg_hash, tg_login, tg_me, tg_new_session, tg_pick_color, tg_rate_hit, tg_user_json

-- ---------- tables ----------

-- tg_friends
--   from_id          uuid                         NOT NULL
--   to_id            uuid                         NOT NULL
--   status           text                         NOT NULL DEFAULT 'pending'::text
--   created_at       timestamp with time zone     NOT NULL DEFAULT now()

-- tg_media
--   id               uuid                         NOT NULL DEFAULT gen_random_uuid()
--   owner            uuid                         NOT NULL
--   mime             text                         NOT NULL
--   name             text                         NOT NULL DEFAULT ''::text
--   size             integer                      NOT NULL DEFAULT 0
--   data             bytea                        NOT NULL
--   created_at       timestamp with time zone     NOT NULL DEFAULT now()

-- tg_messages
--   id               bigint                       NOT NULL DEFAULT nextval('tg_messages_id_seq'::regclass)
--   from_id          uuid                         NOT NULL
--   to_id            uuid                         NOT NULL
--   body             text                         NOT NULL DEFAULT ''::text
--   kind             text                         NOT NULL DEFAULT 'msg'::text
--   created_at       timestamp with time zone     NOT NULL DEFAULT now()

-- tg_rate
--   k                text                         NOT NULL
--   window_start     timestamp with time zone     NOT NULL DEFAULT now()
--   n                integer                      NOT NULL DEFAULT 0

-- tg_sessions
--   token            text                         NOT NULL
--   user_id          uuid                         NOT NULL
--   created_at       timestamp with time zone     NOT NULL DEFAULT now()
--   last_seen        timestamp with time zone     NOT NULL DEFAULT now()
--   expires_at       timestamp with time zone     NOT NULL DEFAULT (now() + '30 days'::interval)

-- tg_users
--   id               uuid                         NOT NULL DEFAULT gen_random_uuid()
--   username         text                         NOT NULL
--   display_name     text                         NOT NULL
--   pw_hash          text                         NOT NULL
--   pw_salt          text                         NOT NULL
--   pw_iter          integer                      NOT NULL DEFAULT 150000
--   status           text                         NOT NULL DEFAULT 'online'::text
--   color            text                         NOT NULL DEFAULT '#8a3b00'::text
--   last_seen        timestamp with time zone     NOT NULL DEFAULT now()
--   created_at       timestamp with time zone     NOT NULL DEFAULT now()
--   status_msg       text                         NOT NULL DEFAULT ''::text
--   rt_key           text                         NOT NULL DEFAULT encode(gen_random_bytes(12), 'hex'::text)
--   avatar_id        uuid                         NULL

-- ---------- functions ----------

-- ===== tg_clear_avatar =====
CREATE OR REPLACE FUNCTION public.tg_clear_avatar(p_token text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  update tg_users set avatar_id = null where id = me;
  return json_build_object('ok', true);
end $function$;

-- ===== tg_friend_accept =====
CREATE OR REPLACE FUNCTION public.tg_friend_accept(p_token text, p_from uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid; n int;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  update tg_friends set status='accepted' where from_id = p_from and to_id = me and status='pending';
  get diagnostics n = row_count;
  if n = 0 then return json_build_object('error','no_request'); end if;
  return json_build_object('ok', true);
end $function$;

-- ===== tg_friend_decline =====
CREATE OR REPLACE FUNCTION public.tg_friend_decline(p_token text, p_from uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  delete from tg_friends where from_id = p_from and to_id = me and status='pending';
  return json_build_object('ok', true);
end $function$;

-- ===== tg_friend_remove =====
CREATE OR REPLACE FUNCTION public.tg_friend_remove(p_token text, p_other uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  delete from tg_friends where (from_id=me and to_id=p_other) or (from_id=p_other and to_id=me);
  return json_build_object('ok', true);
end $function$;

-- ===== tg_friend_request =====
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

-- ===== tg_hash =====
CREATE OR REPLACE FUNCTION public.tg_hash(p_token text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$ select encode(sha256(convert_to(coalesce(p_token,''),'UTF8')),'hex') $function$;

-- ===== tg_history =====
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

-- ===== tg_login =====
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

-- ===== tg_logout =====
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

-- ===== tg_me =====
CREATE OR REPLACE FUNCTION public.tg_me(p_token text)
 RETURNS uuid
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select user_id from tg_sessions where token = tg_hash(p_token) and expires_at > now();
$function$;

-- ===== tg_media_get =====
CREATE OR REPLACE FUNCTION public.tg_media_get(p_token text, p_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare me uuid; r public.tg_media; allowed boolean;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  select * into r from tg_media where id = p_id;
  if r.id is null then return json_build_object('error','gone'); end if;
  allowed := (r.owner = me)
    or exists (select 1 from tg_users u where u.avatar_id = r.id and exists (
         select 1 from tg_friends f where f.status='accepted'
           and ((f.from_id=me and f.to_id=u.id) or (f.from_id=u.id and f.to_id=me))))
    or exists (select 1 from tg_friends f where f.status='accepted'
         and ((f.from_id=me and f.to_id=r.owner) or (f.from_id=r.owner and f.to_id=me)));
  if not allowed then return json_build_object('error','denied'); end if;
  return json_build_object('mime', r.mime, 'name', r.name, 'size', r.size,
                           'data', encode(r.data, 'base64'));
end $function$;

-- ===== tg_new_session =====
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

-- ===== tg_pick_color =====
CREATE OR REPLACE FUNCTION public.tg_pick_color(p_seed text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select (array['#8a3b00','#0b6b2f','#6b2d8a','#005f7a','#8a2b4a','#7a5a00','#3a3a8a'])[1 + (abs(hashtext(coalesce(p_seed,''))) % 7)];
$function$;

-- ===== tg_poll =====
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
        'last_seen', c.last_seen, 'rt', c.rt_key, 'avatar', c.avatar_id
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

-- ===== tg_profile =====
CREATE OR REPLACE FUNCTION public.tg_profile(p_token text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid; u public.tg_users;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  select * into u from tg_users where id = me;
  return json_build_object('user', tg_user_json(u), 'status_msg', u.status_msg,
    'created_at', u.created_at,
    'friends', (select count(*) from tg_friends where status='accepted' and (from_id=me or to_id=me)),
    'pending_in', (select count(*) from tg_friends where status='pending' and to_id=me),
    'pending_out', (select count(*) from tg_friends where status='pending' and from_id=me));
end $function$;

-- ===== tg_rate_hit =====
CREATE OR REPLACE FUNCTION public.tg_rate_hit(p_key text, p_limit integer, p_window integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.tg_rate;
begin
  insert into tg_rate(k, window_start, n) values (p_key, now(), 1)
  on conflict (k) do update set
    n = case when tg_rate.window_start < now() - make_interval(secs => p_window) then 1 else tg_rate.n + 1 end,
    window_start = case when tg_rate.window_start < now() - make_interval(secs => p_window) then now() else tg_rate.window_start end
  returning * into r;
  return r.n <= p_limit;
end $function$;

-- ===== tg_register =====
CREATE OR REPLACE FUNCTION public.tg_register(p_username text, p_display text, p_hash text, p_salt text, p_iter integer)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;

-- ===== tg_salt =====
CREATE OR REPLACE FUNCTION public.tg_salt(p_username text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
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
end $function$;

-- ===== tg_send =====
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
  if p_kind not in ('msg','buzz','img','file','game') then p_kind := 'msg'; end if;
  if p_kind = 'msg' and length(trim(coalesce(p_body,''))) = 0 then return json_build_object('error','empty'); end if;
  if p_kind in ('img','file') and coalesce(p_body,'') !~ '^[0-9a-f-]{36}[|][0-9]{1,7}[|]' then
    return json_build_object('error','bad_media');
  end if;
  if p_kind = 'game' and coalesce(p_body,'') !~ '^xo[|][0-9]{1,12}[|](start|move)[|][0-8]?$' then
    return json_build_object('error','bad_game');
  end if;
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

-- ===== tg_set_avatar =====
CREATE OR REPLACE FUNCTION public.tg_set_avatar(p_token text, p_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid; r public.tg_media;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  select * into r from tg_media where id = p_id and owner = me;
  if r.id is null then return json_build_object('error','not_yours'); end if;
  if r.mime not like 'image/%' then return json_build_object('error','bad_type'); end if;
  update tg_users set avatar_id = r.id where id = me;
  return json_build_object('ok', true, 'avatar', r.id);
end $function$;

-- ===== tg_set_profile =====
CREATE OR REPLACE FUNCTION public.tg_set_profile(p_token text, p_display text, p_status_msg text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid; u public.tg_users;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  if length(trim(coalesce(p_display,''))) < 1 then return json_build_object('error','bad_display'); end if;
  update tg_users set display_name = left(trim(p_display),24), status_msg = left(coalesce(p_status_msg,''),80)
   where id = me returning * into u;
  return json_build_object('ok', true, 'user', tg_user_json(u), 'status_msg', u.status_msg);
end $function$;

-- ===== tg_set_status =====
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

-- ===== tg_since =====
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

-- ===== tg_upload =====
CREATE OR REPLACE FUNCTION public.tg_upload(p_token text, p_mime text, p_name text, p_data text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare me uuid; raw bytea; mid uuid; m text;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  m := lower(coalesce(p_mime,''));
  if m not in ('image/png','image/jpeg','image/gif','image/webp','application/pdf','text/plain','application/zip') then
    return json_build_object('error','bad_type');
  end if;
  if p_data is null or length(p_data) = 0 then return json_build_object('error','empty'); end if;
  if length(p_data) > 5600000 then return json_build_object('error','too_big'); end if;
  raw := decode(p_data, 'base64');
  if length(raw) > 3000000 then return json_build_object('error','too_big'); end if;
  if not tg_rate_hit('up:' || me::text, 40, 3600) then return json_build_object('error','slow_down'); end if;
  insert into tg_media(owner, mime, name, size, data)
    values (me, m, left(coalesce(p_name,''), 80), length(raw), raw) returning id into mid;
  return json_build_object('ok', true, 'id', mid, 'mime', m, 'size', length(raw));
end $function$;

-- ===== tg_user_json =====
CREATE OR REPLACE FUNCTION public.tg_user_json(u tg_users)
 RETURNS json
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select json_build_object('id',u.id,'username',u.username,'display',u.display_name,
                           'status',u.status,'color',u.color,'rt',u.rt_key,'avatar',u.avatar_id);
$function$;
