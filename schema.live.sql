-- Live Supabase schema for TorGo Messenger.
-- Dumped from the deployed database 2026-12-12T14:05:31. This is the source of truth; schema.sql is older.
-- RLS policies: 0 (tables are reachable only through the tg_* functions).

-- ---------- tables ----------

-- tg_friends
--   from_id          uuid                         NOT NULL
--   to_id            uuid                         NOT NULL
--   status           text                         NOT NULL DEFAULT 'pending'::text
--   created_at       timestamp with time zone     NOT NULL DEFAULT now()

-- tg_messages
--   id               bigint                       NOT NULL DEFAULT nextval('tg_messages_id_seq'::regclass)
--   from_id          uuid                         NOT NULL
--   to_id            uuid                         NOT NULL
--   body             text                         NOT NULL DEFAULT ''::text
--   kind             text                         NOT NULL DEFAULT 'msg'::text
--   created_at       timestamp with time zone     NOT NULL DEFAULT now()

-- tg_sessions
--   token            text                         NOT NULL
--   user_id          uuid                         NOT NULL
--   created_at       timestamp with time zone     NOT NULL DEFAULT now()
--   last_seen        timestamp with time zone     NOT NULL DEFAULT now()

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

-- ---------- functions ----------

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
declare me uuid; target public.tg_users;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  select * into target from tg_users where username = lower(trim(p_username));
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
  insert into tg_friends(from_id, to_id, status) values (me, target.id, 'pending');
  return json_build_object('ok', true, 'to', tg_user_json(target));
end $function$;

-- ===== tg_history =====
CREATE OR REPLACE FUNCTION public.tg_history(p_token text, p_with uuid, p_limit integer DEFAULT 60)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;

-- ===== tg_login =====
CREATE OR REPLACE FUNCTION public.tg_login(p_username text, p_hash text, p_status text DEFAULT 'online'::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  select user_id into me from tg_sessions where token = p_token;
  delete from tg_sessions where token = p_token;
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
  select user_id from tg_sessions where token = p_token;
$function$;

-- ===== tg_new_session =====
CREATE OR REPLACE FUNCTION public.tg_new_session(p_user uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare t text;
begin
  t := encode(gen_random_bytes(24),'hex');
  insert into tg_sessions(token, user_id) values (t, p_user);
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
  update tg_sessions set last_seen = now() where token = p_token;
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
        'last_seen', c.last_seen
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

-- ===== tg_register =====
CREATE OR REPLACE FUNCTION public.tg_register(p_username text, p_display text, p_hash text, p_salt text, p_iter integer)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;

-- ===== tg_salt =====
CREATE OR REPLACE FUNCTION public.tg_salt(p_username text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare u public.tg_users;
begin
  select * into u from tg_users where username = lower(trim(p_username));
  if u.id is null then return json_build_object('error','no_user'); end if;
  return json_build_object('salt', u.pw_salt, 'iter', u.pw_iter);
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
  select user_id into me from tg_sessions where token = p_token;
  if me is null then return json_build_object('error','auth'); end if;
  if p_kind not in ('msg','buzz') then p_kind := 'msg'; end if;
  if p_kind = 'msg' and length(trim(coalesce(p_body,''))) = 0 then return json_build_object('error','empty'); end if;
  if not exists (
    select 1 from tg_friends f
    where f.status = 'accepted'
      and ((f.from_id = me and f.to_id = p_to) or (f.from_id = p_to and f.to_id = me))
  ) then
    return json_build_object('error','not_friends');
  end if;
  insert into tg_messages(from_id, to_id, body, kind)
    values (me, p_to, left(coalesce(p_body,''), 2000), p_kind)
    returning id into mid;
  return json_build_object('ok', true, 'id', mid);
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
  select user_id into me from tg_sessions where token = p_token;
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
  select user_id into v_uid from tg_sessions where token = p_token;
  if v_uid is null then return jsonb_build_object('error','auth'); end if;
  select coalesce(jsonb_agg(t order by t.id), '[]'::jsonb) into v_rows from (
    select m.id, m.from_id as "from", m.to_id as "to", m.body, m.kind, m.created_at
    from tg_messages m
    where m.id > coalesce(p_after,0) and (m.from_id = v_uid or m.to_id = v_uid)
    order by m.id limit 200
  ) t;
  return jsonb_build_object('messages', coalesce(v_rows,'[]'::jsonb));
end $function$;

-- ===== tg_user_json =====
CREATE OR REPLACE FUNCTION public.tg_user_json(u tg_users)
 RETURNS json
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select json_build_object('id',u.id,'username',u.username,'display',u.display_name,
                           'status',u.status,'color',u.color);
$function$;
