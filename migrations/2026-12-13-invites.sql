-- TorGo Messenger invite links — 2026-12-13
-- A link carries the inviter's username: ?invite=torgoman
-- Whoever signs up through it is recorded as invited by him and leaves him a
-- pending friend request automatically.

alter table public.tg_users add column if not exists invited_by uuid;

drop function if exists public.tg_register(text, text, text, text, integer);

create or replace function public.tg_register(
  p_username text, p_display text, p_hash text, p_salt text, p_iter integer,
  p_invite text default null)
returns json language plpgsql security definer set search_path to 'public'
as $function$
declare u public.tg_users; inv public.tg_users; uname text;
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

  /* اللي دخله بلينك دعوة: يتسجل عنده، ويتبعتله طلب صداقة على طول */
  if p_invite is not null and length(trim(p_invite)) > 0 then
    select * into inv from tg_users where username = lower(trim(p_invite));
    if inv.id is not null and inv.id <> u.id then
      update tg_users set invited_by = inv.id where id = u.id;
      if not exists (select 1 from tg_friends f
                     where (f.from_id = u.id and f.to_id = inv.id)
                        or (f.from_id = inv.id and f.to_id = u.id)) then
        insert into tg_friends(from_id, to_id, status) values (u.id, inv.id, 'pending');
      end if;
    end if;
  end if;

  return json_build_object('token', tg_new_session(u.id), 'user', tg_user_json(u));
end $function$;

create or replace function public.tg_invites(p_token text)
returns json language plpgsql security definer set search_path to 'public'
as $function$
declare me uuid;
begin
  me := tg_me(p_token); if me is null then return json_build_object('error','auth'); end if;
  return json_build_object(
    'invited', (
      select coalesce(json_agg(json_build_object(
        'id', u.id, 'username', u.username, 'display', u.display_name, 'at', u.created_at,
        'status', case when u.last_seen > now() - interval '75 seconds' then 'online' else 'offline' end,
        'friend', exists (select 1 from tg_friends f where f.status='accepted'
                          and ((f.from_id=me and f.to_id=u.id) or (f.from_id=u.id and f.to_id=me))),
        'pending', exists (select 1 from tg_friends f where f.status='pending'
                          and ((f.from_id=me and f.to_id=u.id) or (f.from_id=u.id and f.to_id=me)))
      ) order by u.created_at desc), '[]'::json)
      from tg_users u where u.invited_by = me
    )
  );
end $function$;

grant execute on function public.tg_register(text,text,text,text,integer,text) to anon;
grant execute on function public.tg_invites(text) to anon;
