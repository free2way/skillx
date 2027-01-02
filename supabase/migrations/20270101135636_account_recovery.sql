-- Only the account Edge Function may access recovery data. Client JWTs have no grants.
create table public.skillx_recovery (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  email text unique,
  verified_at timestamptz,
  backup_hash text,
  check ((email is null) = (verified_at is null))
);
create table public.skillx_challenges (
  id uuid primary key,
  user_id uuid not null references public.skillx_recovery(user_id) on delete cascade,
  purpose text not null check (purpose in ('bind','reset')),
  email text not null,
  proof text not null,
  tries int not null default 0,
  expires timestamptz not null default (now()+interval '10 minutes'),
  unique(user_id,purpose)
);
create table public.skillx_account_limits (
  bucket text primary key,
  started timestamptz not null default now(),
  attempts int not null default 1
);
alter table public.skillx_recovery enable row level security;
alter table public.skillx_challenges enable row level security;
alter table public.skillx_account_limits enable row level security;
revoke all on public.skillx_recovery,public.skillx_challenges,public.skillx_account_limits from public,anon,authenticated;
grant select,insert,update,delete on public.skillx_recovery,public.skillx_challenges,public.skillx_account_limits to service_role;
create policy recovery_service on public.skillx_recovery for all to service_role using (true) with check (true);
create policy challenge_service on public.skillx_challenges for all to service_role using (true) with check (true);
create policy limits_service on public.skillx_account_limits for all to service_role using (true) with check (true);

create function public.skillx_rate(scope_key text, max_count integer, seconds integer)
returns boolean language plpgsql security invoker set search_path='' as $$
declare hits int;
begin
  delete from public.skillx_account_limits where started < now()-interval '2 hours';
  delete from public.skillx_challenges where expires <= now();
  insert into public.skillx_account_limits as l(bucket) values(scope_key)
  on conflict(bucket) do update set
    attempts=case when l.started <= now()-make_interval(secs=>seconds) then 1 else l.attempts+1 end,
    started=case when l.started <= now()-make_interval(secs=>seconds) then now() else l.started end
  returning attempts into hits;
  return hits<=max_count;
end $$;

-- Serialise issuance, binding and redemption on the same account row.
create function public.skillx_claim(op text, who uuid, ticket uuid, addr text, digest text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  profile public.skillx_recovery%rowtype;
  challenge public.skillx_challenges%rowtype;
  kind text;
begin
  select * into profile from public.skillx_recovery where user_id=who for update;
  if not found then return false; end if;
  if op='backup' then
    if profile.backup_hash is null or digest is distinct from profile.backup_hash then return false; end if;
  elsif op in ('send-bind','send-reset') then
    kind:=substr(op,6);
    if kind='reset' and addr is distinct from profile.email then return false; end if;
    insert into public.skillx_challenges(id,user_id,purpose,email,proof) values(ticket,who,kind,addr,digest)
    on conflict(user_id,purpose) do update set
      id=excluded.id, email=excluded.email, proof=excluded.proof, tries=0, expires=excluded.expires;
    return true;
  elsif op in ('bind','reset') then
    select * into challenge from public.skillx_challenges
      where id=ticket and user_id=who and purpose=op and email=addr and expires>now() and tries<5 for update;
    if not found then return false; end if;
    if challenge.proof is distinct from digest then
      update public.skillx_challenges set tries=tries+1 where id=ticket;
      return false;
    end if;
    if op='bind' then
      update public.skillx_recovery set email=addr, verified_at=now() where user_id=who;
    elsif addr is distinct from profile.email then return false;
    end if;
  else return false;
  end if;
  delete from public.skillx_challenges where user_id=who;
  if op<>'bind' then
    update public.skillx_recovery set backup_hash=null where user_id=who;
  end if;
  return true;
end $$;
revoke execute on function public.skillx_rate(text,integer,integer),public.skillx_claim(text,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.skillx_rate(text,integer,integer),public.skillx_claim(text,uuid,uuid,text,text) to service_role;
