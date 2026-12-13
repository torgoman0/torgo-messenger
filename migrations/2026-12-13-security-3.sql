-- Sign out everywhere: revoke every session a user has.
-- Also documents the limits already live on tg_send / tg_friend_request / tg_register / tg_login.
create or replace function public.tg_logout_all(p_token text)
returns json
language plpgsql security definer set search_path = public
as $$
declare me uuid; n integer;
begin
  me := tg_me(p_token);
  if me is null then return json_build_object('error','auth'); end if;
  delete from tg_sessions where user_id = me;
  get diagnostics n = row_count;
  update tg_users set last_seen = now() - interval '10 minutes' where id = me;
  return json_build_object('ok', true, 'closed', n);
end $$;

revoke all on function public.tg_logout_all(text) from public;
grant execute on function public.tg_logout_all(text) to anon, authenticated;
