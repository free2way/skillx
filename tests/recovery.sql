-- Run with a disposable database. Never retain test identities or recovery rows.
begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000031'),('00000000-0000-4000-8000-000000000032');
set local role service_role;
do $$
declare
  a uuid:='00000000-0000-4000-8000-000000000031';
  b uuid:='00000000-0000-4000-8000-000000000032';
  ticket uuid:=gen_random_uuid();
  addr text:='sxqa-test@example.org';
begin
  if has_table_privilege('authenticated','public.skillx_recovery','select')
     or has_function_privilege('anon','public.skillx_claim(text,uuid,uuid,text,text)','execute')
     or has_function_privilege('authenticated','public.skillx_claim(text,uuid,uuid,text,text)','execute') then
    raise exception 'Recovery data is accessible by clients';
  end if;
  insert into public.skillx_recovery(user_id,username,backup_hash) values(a,'sxqa_account_a','correct'),(b,'sxqa_account_b',null);
  if not public.skillx_rate('test',1,60) or public.skillx_rate('test',1,60) then raise exception 'rate'; end if;
  if public.skillx_claim('send-reset',a,ticket,addr,'ok') then raise exception 'unverified'; end if;
  perform public.skillx_claim('send-bind',a,ticket,addr,'ok');
  if public.skillx_claim('bind',b,ticket,addr,'ok') or public.skillx_claim('reset',a,ticket,addr,'ok') then raise exception 'mismatch'; end if;
  for i in 1..5 loop
    if public.skillx_claim('bind',a,ticket,addr,'wrong') then raise exception 'wrong proof'; end if;
  end loop;
  if public.skillx_claim('bind',a,ticket,addr,'ok') then raise exception 'too many attempts'; end if;
  perform public.skillx_claim('send-bind',a,ticket,addr,'ok');
  update public.skillx_challenges set expires=now()-interval '1 minute' where user_id=a;
  if public.skillx_claim('bind',a,ticket,addr,'ok') then raise exception 'expired'; end if;
  perform public.skillx_claim('send-bind',a,ticket,addr,'ok');
  if not public.skillx_claim('bind',a,ticket,addr,'ok') then raise exception 'bind'; end if;
  if public.skillx_claim('bind',a,ticket,addr,'ok') then raise exception 'replay'; end if;
  if public.skillx_claim('backup',b,null,null,'correct') then raise exception 'wrong user'; end if;
  if not public.skillx_claim('backup',a,null,null,'correct') then raise exception 'backup'; end if;
  if public.skillx_claim('backup',a,null,null,'correct') then raise exception 'backup replay'; end if;
  perform public.skillx_claim('send-reset',a,ticket,addr,'ok');
  if not public.skillx_claim('reset',a,ticket,addr,'ok') then raise exception 'reset'; end if;
  if public.skillx_claim('reset',a,ticket,addr,'ok') then raise exception 'reset replay'; end if;
end $$;
rollback;
