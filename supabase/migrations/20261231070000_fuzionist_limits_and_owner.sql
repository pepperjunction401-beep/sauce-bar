-- The Fuzionist: use counts (no names, no questions) and the owner check.
-- Private tables. Only the server can reach them. The owner's answers are added by hand, never in this file.
create table if not exists public.pj_fuzionist_usage(
  day date not null default (now() at time zone 'America/New_York')::date,
  key text not null check (length(key) between 1 and 80),
  n integer not null default 0,
  primary key(day,key)
);
create table if not exists public.pj_fuzionist_owner(
  id boolean primary key default true check (id),
  name_hash text not null,
  full_hash text not null,
  second_line text not null
);
alter table public.pj_fuzionist_usage enable row level security;
alter table public.pj_fuzionist_owner enable row level security;
revoke all on public.pj_fuzionist_usage, public.pj_fuzionist_owner from anon, authenticated;

create or replace function public.pj_fuzionist_take(p_key text,p_day integer,p_month integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_today date:=(now() at time zone 'America/New_York')::date; v_n integer; v_month bigint;
begin
  delete from public.pj_fuzionist_usage where day<v_today-62;
  select coalesce(sum(n),0) into v_month from public.pj_fuzionist_usage where key='all' and day>=date_trunc('month',v_today)::date;
  if v_month>=p_month then return false; end if;
  insert into public.pj_fuzionist_usage(day,key,n) values(v_today,left(p_key,80),1)
  on conflict(day,key) do update set n=public.pj_fuzionist_usage.n+1 returning n into v_n;
  if v_n>p_day then return false; end if;
  if p_key not like 'owner:%' then
    insert into public.pj_fuzionist_usage(day,key,n) values(v_today,'all',1)
    on conflict(day,key) do update set n=public.pj_fuzionist_usage.n+1;
  end if;
  return true;
end $$;

create or replace function public.pj_fuzionist_owner_check(p_step text,p_answer text)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select case p_step when 'name' then o.name_hash when 'full' then o.full_hash end
    = encode(sha256(convert_to(lower(btrim(p_answer)),'UTF8')),'hex') from public.pj_fuzionist_owner o),false)
$$;
create or replace function public.pj_fuzionist_owner_line()
returns text language sql stable security definer set search_path='' as $$
  select second_line from public.pj_fuzionist_owner
$$;
revoke all on function public.pj_fuzionist_take(text,integer,integer), public.pj_fuzionist_owner_check(text,text), public.pj_fuzionist_owner_line() from public, anon, authenticated;
grant execute on function public.pj_fuzionist_take(text,integer,integer), public.pj_fuzionist_owner_check(text,text), public.pj_fuzionist_owner_line() to service_role;
