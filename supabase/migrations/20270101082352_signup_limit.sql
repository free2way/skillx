create table public.skillx_signup_limits(
  bucket text primary key,
  started timestamptz not null default now(),
  attempts integer not null default 1
);
alter table public.skillx_signup_limits enable row level security;
revoke all on public.skillx_signup_limits from public, anon, authenticated;
grant select,insert,update,delete on public.skillx_signup_limits to service_role;

create function public.skillx_signup_allowed(client_hash text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  n integer;
begin
  delete from public.skillx_signup_limits where started < now() - interval '1 hour';
  insert into public.skillx_signup_limits as t(bucket) values ('global')
    on conflict(bucket) do update set attempts=t.attempts+1 returning attempts into n;
  if n>300 then return false; end if;
  insert into public.skillx_signup_limits as t(bucket) values (client_hash)
    on conflict(bucket) do update set attempts=t.attempts+1 returning attempts into n;
  return n<=12;
end;
$$;
revoke execute on function public.skillx_signup_allowed(text) from public,anon,authenticated;
grant execute on function public.skillx_signup_allowed(text) to service_role;
