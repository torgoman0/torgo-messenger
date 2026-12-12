-- TorGo Messenger media pass - 2026-12-12
-- display pictures + photos/files, stored in the database, reachable only by
-- the owner and by accepted friends.

create table if not exists public.tg_media(
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.tg_users(id) on delete cascade,
  mime text not null,
  name text not null default '',
  size int not null default 0,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists tg_media_owner on public.tg_media(owner);
alter table public.tg_users add column if not exists avatar_id uuid;

CREATE OR REPLACE FUNCTION public.tg_user_json(u tg_users)
 RETURNS json
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select json_build_object('id',u.id,'username',u.username,'display',u.display_name,
                           'status',u.status,'color',u.color,'rt',u.rt_key,'avatar',u.avatar_id);
$function$;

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
  if p_kind not in ('msg','buzz','img','file') then p_kind := 'msg'; end if;
  if p_kind = 'msg' and length(trim(coalesce(p_body,''))) = 0 then return json_build_object('error','empty'); end if;
  if p_kind in ('img','file') and coalesce(p_body,'') !~ '^[0-9a-f-]{36}[|][0-9]{1,7}[|]' then
    return json_build_object('error','bad_media');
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

-- ===== media: display pictures, photos, files =====
create or replace function public.tg_upload(p_token text, p_mime text, p_name text, p_data text)
returns json language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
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

create or replace function public.tg_media_get(p_token text, p_id uuid)
returns json language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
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

create or replace function public.tg_set_avatar(p_token text, p_id uuid)
returns json language plpgsql security definer set search_path to 'public'
as $function$
declare me uuid; r public.tg_media;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  select * into r from tg_media where id = p_id and owner = me;
  if r.id is null then return json_build_object('error','not_yours'); end if;
  if r.mime not like 'image/%' then return json_build_object('error','bad_type'); end if;
  update tg_users set avatar_id = r.id where id = me;
  return json_build_object('ok', true, 'avatar', r.id);
end $function$;

create or replace function public.tg_clear_avatar(p_token text)
returns json language plpgsql security definer set search_path to 'public'
as $function$
declare me uuid;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  update tg_users set avatar_id = null where id = me;
  return json_build_object('ok', true);
end $function$;

grant execute on function public.tg_upload(text,text,text,text) to anon;
grant execute on function public.tg_media_get(text,uuid) to anon;
grant execute on function public.tg_set_avatar(text,uuid) to anon;
grant execute on function public.tg_clear_avatar(text) to anon;

-- messages may now be pictures and files
alter table public.tg_messages drop constraint if exists tg_messages_kind_check;
alter table public.tg_messages add constraint tg_messages_kind_check check (kind in ('msg','buzz','img','file'));
