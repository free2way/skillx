-- Run inside a disposable transaction as postgres. No accounts or data are retained.
begin;
insert into auth.users (id) values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
begin
  perform public.skillx_sync('{"f:pstack/tdd":true,"q:pstack/tdd":true}');
  perform public.skillx_sync('{"f:pstack/tdd":null,"d:pstack/tdd":1798761600000}');
  if public.skillx_sync() <> '{"q:pstack/tdd":true,"d:pstack/tdd":1798761600000}'::jsonb then
    raise exception 'Patch did not preserve unrelated items';
  end if;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
begin
  if exists(select from public.skillx_library) or public.skillx_sync() <> '{}'::jsonb then
    raise exception 'Cross-account read';
  end if;
  update public.skillx_library set items='{}';
  if found then raise exception 'Cross-account update'; end if;
  begin
    insert into public.skillx_library values ('00000000-0000-4000-8000-000000000001','{}');
    raise exception 'Cross-account insert';
  exception when insufficient_privilege then null;
  end;
  if has_function_privilege('anon','public.skillx_sync(jsonb)','execute')
     or has_table_privilege('anon','public.skillx_library','select') then
    raise exception 'Anonymous access';
  end if;
end $$;
rollback;
