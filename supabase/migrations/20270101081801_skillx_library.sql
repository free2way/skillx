-- Each account owns one small document. Patches affect only the supplied keys.
create table public.skillx_library (
  user_id uuid primary key references auth.users(id) on delete cascade,
  items jsonb not null default '{}'::jsonb
    check (jsonb_typeof(items) = 'object' and octet_length(items::text) <= 524288)
);
alter table public.skillx_library enable row level security;
revoke all on public.skillx_library from public, anon, authenticated;
grant select, insert, update on public.skillx_library to authenticated;
create policy own_library on public.skillx_library for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create function public.skillx_sync(edits jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  result jsonb;
begin
  if owner_id is null then raise exception 'Sign in required'; end if;
  if edits = '{}'::jsonb then
    select items into result from public.skillx_library where user_id = owner_id;
    return coalesce(result, '{}'::jsonb);
  end if;
  if edits is null or jsonb_typeof(edits) <> 'object' or octet_length(edits::text) > 524288
     or exists (select from jsonb_each(edits) e where
       e.key !~ '^[fqd]:[a-z0-9_-]{1,101}/[a-z0-9_-]{1,101}$'
       or (e.value <> 'null'::jsonb and case when left(e.key,2) = 'd:'
            then jsonb_typeof(e.value) <> 'number' or e.value::text !~ '^[0-9]{1,14}$'
            else e.value <> 'true'::jsonb end))
  then raise exception 'Invalid list changes'; end if;
  insert into public.skillx_library as lib(user_id,items)
    values(owner_id,jsonb_strip_nulls(edits))
    on conflict (user_id) do update
    set items = jsonb_strip_nulls(lib.items || edits)
    returning items into result;
  return result;
end;
$$;
revoke execute on function public.skillx_sync(jsonb) from public, anon;
grant execute on function public.skillx_sync(jsonb) to authenticated;
