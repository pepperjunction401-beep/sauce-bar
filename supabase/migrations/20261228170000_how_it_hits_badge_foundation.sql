-- Pepper Junction How It Hits badges: independent Phase 3 family (Dev -> Testing).
-- Owner rules, 28 Dec 2026:
--   * Every 5 products sharing one How It Hits rating = one level (5,10,15,20...), no cap.
--   * Any product with a How It Hits rating counts (sauces, rubs, snacks, condiments).
--   * Website, pop-up and recovered past purchases all count once attached to a verified account.
--   * Earned levels are never taken back automatically; the owner makes any adjustment by hand.
-- Reads accepted Phase 2 purchase records only. Changes no other badge family, PJ Credits,
-- checkout or Square integration.

create table if not exists public.pj_how_it_hits_definitions (
  hit_code text primary key,
  hit_name text not null unique,
  sort_order integer not null unique,
  items_per_level integer not null default 5 check (items_per_level > 0),
  is_active boolean not null default true
);

-- Approved product list. Update alongside the CNS when a product is added or re-rated.
create table if not exists public.pj_how_it_hits_products (
  product_id uuid primary key references public.pj_products(id),
  cns_slug text not null unique,
  hit_code text not null references public.pj_how_it_hits_definitions(hit_code),
  recorded_at timestamptz not null default now()
);

-- One row per purchase line, so no line can ever be counted twice. The rating is kept
-- as it was when counted; a later re-rating never rewrites a customer's history.
create table if not exists public.pj_how_it_hits_contributions (
  purchase_line_item_id uuid primary key references public.purchase_line_items(id),
  purchase_id uuid not null references public.purchases(id),
  customer_id uuid not null references public.customer_profiles(id),
  hit_code text not null references public.pj_how_it_hits_definitions(hit_code),
  quantity numeric not null check (quantity > 0),
  counted_at timestamptz not null default now()
);
create index if not exists pj_how_it_hits_contributions_customer_idx
  on public.pj_how_it_hits_contributions(customer_id, hit_code);
create index if not exists pj_how_it_hits_contributions_purchase_idx
  on public.pj_how_it_hits_contributions(purchase_id);

create table if not exists public.pj_how_it_hits_level_awards (
  customer_id uuid not null references public.customer_profiles(id),
  hit_code text not null references public.pj_how_it_hits_definitions(hit_code),
  earned_level integer not null check (earned_level > 0),
  source_purchase_id uuid references public.purchases(id),
  earned_at timestamptz not null default now(),
  primary key (customer_id, hit_code, earned_level)
);
create index if not exists pj_how_it_hits_level_awards_purchase_idx
  on public.pj_how_it_hits_level_awards(source_purchase_id);

-- Server-only tables. Customers read their own levels through the feed below.
alter table public.pj_how_it_hits_definitions enable row level security;
alter table public.pj_how_it_hits_products enable row level security;
alter table public.pj_how_it_hits_contributions enable row level security;
alter table public.pj_how_it_hits_level_awards enable row level security;
revoke all on public.pj_how_it_hits_definitions, public.pj_how_it_hits_products,
  public.pj_how_it_hits_contributions, public.pj_how_it_hits_level_awards
  from public, anon, authenticated;

insert into public.pj_how_it_hits_definitions(hit_code, hit_name, sort_order) values
 ('water_park','Water Park',1),
 ('jacuzzi_heat','Jacuzzi Heat',2),
 ('bonfire','Bonfire',3),
 ('rip_current','Rip Current',4),
 ('rogue_wave','Rogue Wave',5),
 ('tsunami','Tsunami',6)
on conflict (hit_code) do nothing;

-- 59 rated products from data/Database_Pepper_Junction.json (28 Dec 2026).
insert into public.pj_how_it_hits_products(product_id, cns_slug, hit_code)
select p.id, v.slug, v.hit
from (values
 ('13-stars-dragons-breath','jacuzzi_heat'),
 ('cajohns-la-segadora-carolina-reaper','rogue_wave'),
 ('dirty-dicks-hot-tropical-hot-sauce','rip_current'),
 ('ghost-scream','rip_current'),
 ('heartbreaking-dawns-the-green','jacuzzi_heat'),
 ('high-river-sauces-hellacious','jacuzzi_heat'),
 ('high-river-sauces-psych-sauce','jacuzzi_heat'),
 ('high-river-sauces-foo-foo-mama-choo','rip_current'),
 ('high-river-sauces-peppers-up','tsunami'),
 ('high-river-sauces-rogue','rip_current'),
 ('high-river-sauces-tears-of-the-sun','jacuzzi_heat'),
 ('high-river-sauces-thunder-juice','bonfire'),
 ('high-river-sauces-taco-x','tsunami'),
 ('hells-kitchen-cinnamon-ghost','rip_current'),
 ('hells-kitchen-coconut-curry','jacuzzi_heat'),
 ('hells-kitchen-black-forest','rip_current'),
 ('hells-kitchen-black-westside-red','rip_current'),
 ('sauce-crafters-hogs-ass-garlic-habanero-sauce','rogue_wave'),
 ('ashley-foods-mad-dog-sriracha','tsunami'),
 ('melindas-mango-habanero','jacuzzi_heat'),
 ('melindas-original-naga-jolokia','rip_current'),
 ('melindas-scotch-bonnet-sauce','rip_current'),
 ('mikey-vs-i-love-taco-sauce-hot','jacuzzi_heat'),
 ('mikey-vs-jalapeno-dill-pickle','water_park'),
 ('mikey-vs-reaper-jalapeno-dill-pickle','rip_current'),
 ('mikey-vs-ghostly-garlic','rip_current'),
 ('sauce-crafters-mountain-man-fire-roasted-habanero','rip_current'),
 ('sauce-leopard-road-dawg-red-chili-garlic','jacuzzi_heat'),
 ('puckerbutt-puckerbutt-gator-sauce','tsunami'),
 ('rheds-deja-vu','jacuzzi_heat'),
 ('rheds-lemon-drop','jacuzzi_heat'),
 ('rheds-original','jacuzzi_heat'),
 ('stanky-sauce-clasico','jacuzzi_heat'),
 ('stanky-honey-mango-habanero','jacuzzi_heat'),
 ('walker-son-slap-ya-mama-hot-sauce','jacuzzi_heat'),
 ('defcon-curbstomp','tsunami'),
 ('defcon-cluckwing','rogue_wave'),
 ('defcon-condition-2','jacuzzi_heat'),
 ('defcon-condition-3','jacuzzi_heat'),
 ('sucklebusters-original-bbq','water_park'),
 ('sucklebusters-bbq-chipotle','jacuzzi_heat'),
 ('sauce-crafters-colon-cleaner-mustard','rip_current'),
 ('melindas-chipotle-ketchup','jacuzzi_heat'),
 ('melindas-naga-jolokia-ketchup','rip_current'),
 ('the-spicy-shark-habanero-maple-syrup','rip_current'),
 ('mikey-vs-gator-toes-spicy','jacuzzi_heat'),
 ('mikey-vs-gator-toes-buffalo','jacuzzi_heat'),
 ('mikey-vs-gator-toes-loco-spice','tsunami'),
 ('sweet-gs-smoked-cheddar-pretzels-spicy','bonfire'),
 ('2-pig-mafia-steak-seasoning-14oz','jacuzzi_heat'),
 ('sucklebusters-hogwaller-14oz','jacuzzi_heat'),
 ('suckelbusters-1836-14oz','jacuzzi_heat'),
 ('sucklebusters-clucker-dust-14oz','jacuzzi_heat'),
 ('sucklebusters-bamm-14oz','rip_current'),
 ('walker-son-slap-ya-mama-cajun-original','jacuzzi_heat'),
 ('walker-son-slap-ya-mama-cajun-hot','rip_current'),
 ('walker-son-slap-ya-mama-cajun-low-sodium','jacuzzi_heat'),
 ('ass-kickin-habanero-garlic-salt','rip_current'),
 ('ariston-chili-infused-olive-oil','rip_current')
) as v(slug, hit)
join public.pj_products p on p.cns_slug = v.slug
on conflict (product_id) do nothing;

do $$
declare v_count integer;
begin
  select count(*) into v_count from public.pj_how_it_hits_products;
  if v_count <> 59 then
    raise exception 'How It Hits product list expected 59 products, found %', v_count;
  end if;
end $$;

-- Counts every eligible line not counted before, then records any newly reached level.
-- Safe to repeat: the same purchases always produce the same result.
create or replace function public.pj_how_it_hits_evaluate_customer(p_customer_id uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_added integer;
begin
  if p_customer_id is null or not exists (
    select 1 from public.customer_profiles
    where id = p_customer_id and account_state = 'verified_matched'
  ) then return 0; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_customer_id::text, 10057));

  insert into public.pj_how_it_hits_contributions
    (purchase_line_item_id, purchase_id, customer_id, hit_code, quantity)
  select li.id, p.id, p.customer_id, q.hit_code, li.quantity
  from public.purchase_line_items li
  join public.purchases p on p.id = li.purchase_id
  join public.pj_how_it_hits_products q on q.product_id = li.product_id
  join public.pj_how_it_hits_definitions d on d.hit_code = q.hit_code and d.is_active
  where p.customer_id = p_customer_id
    and p.purchase_status = 'completed' and p.import_status = 'attached'
    and li.quantity > 0
    and coalesce(li.unit_amount, 0) > 0 and coalesce(li.line_total_amount, 0) > 0
    and not exists (
      select 1 from public.purchase_refunds r
      where r.purchase_line_item_id = li.id and lower(r.refund_status) = 'completed')
  on conflict (purchase_line_item_id) do nothing;

  with running as (
    select c.hit_code, c.purchase_id,
      sum(c.quantity) over (partition by c.hit_code
        order by coalesce(p.completed_at, p.created_at), c.purchase_id, c.purchase_line_item_id) as total
    from public.pj_how_it_hits_contributions c
    join public.purchases p on p.id = c.purchase_id
    where c.customer_id = p_customer_id
  ), reached as (
    select d.hit_code, lvl.n as earned_level,
      (select r.purchase_id from running r
        where r.hit_code = d.hit_code and r.total >= lvl.n * d.items_per_level
        order by r.total limit 1) as source_purchase_id
    from public.pj_how_it_hits_definitions d
    join (select hit_code, max(total) as total from running group by hit_code) t using (hit_code)
    cross join lateral generate_series(1, floor(t.total / d.items_per_level)::integer) as lvl(n)
  )
  insert into public.pj_how_it_hits_level_awards(customer_id, hit_code, earned_level, source_purchase_id)
  select p_customer_id, hit_code, earned_level, source_purchase_id from reached
  on conflict (customer_id, hit_code, earned_level) do nothing;
  get diagnostics v_added = row_count;
  return v_added;
end $$;
revoke all on function public.pj_how_it_hits_evaluate_customer(uuid) from public, anon, authenticated;
grant execute on function public.pj_how_it_hits_evaluate_customer(uuid) to service_role;

-- A badge problem must never block a sale from being recorded. Anything missed is
-- picked up the next time this customer is evaluated.
create or replace function public.pj_how_it_hits_on_purchase()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_customer uuid;
begin
  begin
    if tg_table_name = 'purchase_line_items' then
      select customer_id into v_customer from public.purchases where id = new.purchase_id;
    else
      v_customer := new.customer_id;
    end if;
    if v_customer is not null then
      perform public.pj_how_it_hits_evaluate_customer(v_customer);
    end if;
  exception when others then
    raise warning 'How It Hits badge evaluation skipped: %', sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.pj_how_it_hits_on_purchase() from public, anon, authenticated;

create trigger pj_how_it_hits_on_line_insert
after insert on public.purchase_line_items
for each row execute function public.pj_how_it_hits_on_purchase();

create trigger pj_how_it_hits_on_purchase_attach
after insert or update of customer_id, purchase_status, import_status on public.purchases
for each row execute function public.pj_how_it_hits_on_purchase();

-- Badge Depot feed: the signed-in customer's own levels only.
create or replace function public.pj_how_it_hits_my_levels()
returns table(hit_code text, earned_level integer)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.hit_code, max(a.earned_level)
  from public.pj_how_it_hits_level_awards a
  join public.customer_profiles c on c.id = a.customer_id
  where c.id = auth.uid() and c.account_state = 'verified_matched'
  group by a.hit_code;
$$;
revoke all on function public.pj_how_it_hits_my_levels() from public, anon;
grant execute on function public.pj_how_it_hits_my_levels() to authenticated;

-- Count purchases already on file for verified accounts.
do $$
declare r record;
begin
  for r in select id from public.customer_profiles where account_state = 'verified_matched' loop
    perform public.pj_how_it_hits_evaluate_customer(r.id);
  end loop;
end $$;
