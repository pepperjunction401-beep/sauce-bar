-- Pepper Junction Event Badges: independent Phase 3 family (Dev -> Testing).
-- Owner rules, 28-29 Dec 2026:
--   * Any completed purchase on the exact event date earns that badge. Website and pop-up both count.
--   * The date is the customer's own clock for website orders, and Eastern at pop-ups.
--   * Time of purchase decides, never the time an order was closed out.
--   * Badges are year-specific and earned once. Missed ones retire; earned ones are kept.
--   * Refunds go to the owner. Nothing here takes an earned badge back.
-- Reuses the purchase-time and time-zone evidence behind Shop O'Round the Clock and Celestial.
-- Changes no other badge family, PJ Credits, checkout or Square integration.

create table public.pj_event_badges (
  badge_code text primary key,
  event_name text not null,
  event_date date not null,
  art_file text not null,
  is_active boolean not null default true,
  unique (event_name, event_date)
);
create index pj_event_badges_date_idx on public.pj_event_badges(event_date);

create table public.pj_event_badge_awards (
  customer_id uuid not null references public.customer_profiles(id),
  badge_code text not null references public.pj_event_badges(badge_code),
  source_purchase_id uuid not null references public.purchases(id),
  paid_at timestamptz not null,
  timezone_name text not null,
  earned_at timestamptz not null default now(),
  primary key (customer_id, badge_code)
);
create index pj_event_badge_awards_purchase_idx on public.pj_event_badge_awards(source_purchase_id);
create index pj_event_badge_awards_badge_idx on public.pj_event_badge_awards(badge_code);

alter table public.pj_event_badges enable row level security;
alter table public.pj_event_badge_awards enable row level security;
revoke all on public.pj_event_badges, public.pj_event_badge_awards from public, anon, authenticated;

-- Safe to repeat: the same purchase always produces the same result.
create function public.pj_event_badges_evaluate_purchase(p_purchase_id uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare p record; v_zone text; v_day date; v_added integer;
begin
  select u.id, u.customer_id, u.purchase_status, u.import_status, u.total_amount, c.account_state,
         e.paid_at, e.is_website_order, t.timezone_name as captured_zone, e.estimated_timezone
    into p
  from public.purchases u
  join public.customer_profiles c on c.id = u.customer_id
  left join public.pj_purchase_clock_evidence e on e.purchase_id = u.id
  left join public.pj_celestial_purchase_timezones t on t.purchase_id = u.id
  where u.id = p_purchase_id;
  if not found or p.account_state <> 'verified_matched' or p.import_status <> 'attached'
     or p.purchase_status <> 'completed' or coalesce(p.total_amount, 0) <= 0
  then return 'ineligible'; end if;
  -- Never fall back to the closing date: wait for the purchase time instead.
  if p.paid_at is null then return 'missing_purchase_time'; end if;

  -- One purchase keeps one clock, so it can never earn two different days.
  select a.timezone_name into v_zone from public.pj_event_badge_awards a
   where a.source_purchase_id = p.id limit 1;
  if v_zone is null then
    v_zone := case when p.is_website_order
      then coalesce(p.captured_zone, p.estimated_timezone, 'America/New_York')
      else 'America/New_York' end;
  end if;
  v_day := (p.paid_at at time zone v_zone)::date;

  insert into public.pj_event_badge_awards(customer_id, badge_code, source_purchase_id, paid_at, timezone_name)
  select p.customer_id, b.badge_code, p.id, p.paid_at, v_zone
  from public.pj_event_badges b where b.is_active and b.event_date = v_day
  on conflict (customer_id, badge_code) do nothing;
  get diagnostics v_added = row_count;
  return case when v_added > 0 then 'awarded' else 'no_new_badge' end;
end $$;
revoke all on function public.pj_event_badges_evaluate_purchase(uuid) from public, anon, authenticated;
grant execute on function public.pj_event_badges_evaluate_purchase(uuid) to service_role;

-- Run after adding badges, or to pick up anything missed.
create function public.pj_event_badges_catch_up()
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; v_count integer := 0;
begin
  for r in select u.id from public.purchases u
    join public.pj_purchase_clock_evidence e on e.purchase_id = u.id
    where u.customer_id is not null
      and e.paid_at >= (select min(event_date) from public.pj_event_badges) - interval '2 days'
    order by e.paid_at, u.id
  loop
    if public.pj_event_badges_evaluate_purchase(r.id) = 'awarded' then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end $$;
revoke all on function public.pj_event_badges_catch_up() from public, anon, authenticated;
grant execute on function public.pj_event_badges_catch_up() to service_role;

-- A badge problem must never block a sale from being recorded.
create function public.pj_event_badges_on_purchase()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  begin
    if tg_table_name = 'purchases' then
      perform public.pj_event_badges_evaluate_purchase(new.id);
    else
      perform public.pj_event_badges_evaluate_purchase(new.purchase_id);
    end if;
  exception when others then
    raise warning 'Event badge evaluation skipped: %', sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.pj_event_badges_on_purchase() from public, anon, authenticated;

create trigger pj_event_badges_on_clock_evidence
after insert on public.pj_purchase_clock_evidence
for each row execute function public.pj_event_badges_on_purchase();

create trigger pj_event_badges_on_purchase_attach
after update of customer_id, purchase_status, import_status on public.purchases
for each row execute function public.pj_event_badges_on_purchase();

-- Signed-in account holders: every event badge, and whether they achieved it.
create function public.pj_event_badges_my_collection()
returns table(badge_code text, event_name text, event_date date, art_file text, achieved boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select b.badge_code, b.event_name, b.event_date, b.art_file,
    exists (select 1 from public.pj_event_badge_awards a
      where a.badge_code = b.badge_code and a.customer_id = c.id
        and c.account_state = 'verified_matched')
  from public.pj_event_badges b
  join public.customer_profiles c on c.id = auth.uid()
  where b.is_active
  order by b.event_date, b.badge_code;
$$;
revoke all on function public.pj_event_badges_my_collection() from public, anon;
grant execute on function public.pj_event_badges_my_collection() to authenticated;

insert into public.pj_event_badges(badge_code, event_name, event_date, art_file) values
 ('bloody_mary_2027','National Bloody Mary Day','2027-01-01','event-2027-01-01-bloody-mary.png'),
 ('spaghetti_2027','National Spaghetti Day','2027-01-04','event-2027-01-04-spaghetti.png'),
 ('hot_pastrami_2027','National Hot Pastrami Sandwich Day','2027-01-14','event-2027-01-14-hot-pastrami.png'),
 ('hot_and_spicy_2027','International Hot and Spicy Food Day','2027-01-16','event-2027-01-16-hot-and-spicy.png'),
 ('hot_sauce_2027','National Hot Sauce Day','2027-01-22','event-2027-01-22-hot-sauce.png'),
 ('corn_chip_2027','National Corn Chip Day','2027-01-29','event-2027-01-29-corn-chip.png');

select public.pj_event_badges_catch_up();
