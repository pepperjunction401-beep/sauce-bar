-- Shop O'Round the Clock: time of purchase + website-only evidence (2026-12-23, Pepper).
-- Additive. Shared purchase recorder, Celestial, State and every other badge engine are untouched.
create table public.pj_zip_timezone_ranges(
 zip3_from text primary key, zip3_to text not null, timezone_name text not null);
create table public.pj_zip_timezone_exceptions(
 zip5 text primary key, timezone_name text not null);
-- Military mail prefixes (090-098, 340, 962-966) are left out on purpose: no guess.
insert into public.pj_zip_timezone_ranges values
 ('005','005','America/New_York'), ('006','009','America/Puerto_Rico'), ('010','089','America/New_York'), ('100','323','America/New_York'), ('324','325','America/Chicago'),
 ('326','339','America/New_York'), ('341','349','America/New_York'), ('350','372','America/Chicago'), ('373','374','America/New_York'), ('375','375','America/Chicago'),
 ('376','379','America/New_York'), ('380','397','America/Chicago'), ('398','418','America/New_York'), ('420','424','America/Chicago'),
 ('425','426','America/New_York'), ('427','427','America/Chicago'), ('430','462','America/New_York'), ('463','464','America/Chicago'),
 ('465','475','America/New_York'), ('476','477','America/Chicago'), ('478','499','America/New_York'), ('500','567','America/Chicago'),
 ('569','569','America/New_York'), ('570','575','America/Chicago'), ('576','577','America/Denver'), ('580','585','America/Chicago'),
 ('586','586','America/Denver'), ('587','588','America/Chicago'), ('590','599','America/Denver'), ('600','690','America/Chicago'),
 ('691','691','America/Denver'), ('692','692','America/Chicago'), ('693','693','America/Denver'), ('700','798','America/Chicago'),
 ('799','834','America/Denver'), ('835','835','America/Los_Angeles'), ('836','837','America/Denver'), ('838','838','America/Los_Angeles'),
 ('840','847','America/Denver'), ('850','864','America/Phoenix'), ('865','885','America/Denver'), ('888','888','America/New_York'),
 ('889','961','America/Los_Angeles'), ('967','968','Pacific/Honolulu'), ('969','969','Pacific/Guam'), ('970','978','America/Los_Angeles'),
 ('979','979','America/Denver'), ('980','994','America/Los_Angeles'), ('995','999','America/Anchorage');
insert into public.pj_zip_timezone_exceptions(zip5,timezone_name)
select z, v.tz from (values
 ('America/New_York','32456 32457 42701 42702 42716 42718 42719 42724 42732 42733 42740 42748 42757 42758 42776 42784 42788'),
 ('America/Chicago','37301 37305 37306 37313 37318 37324 37327 37328 37330 37334 37335 37338 37339 37340 37342 37345 37347 37348 37349 37352 37355 37356 37357 37359 37360 37365 37366 37367 37374 37375 37376 37378 37380 37382 37383 37387 37388 37389 37394 37396 37397 37398 37723 40111 40115 40119 40140 40143 40144 40145 40146 40152 40153 40170 40171 40176 40178 42602 42603 42629 42642 46531 46532 46534 46968 47514 47515 47520 47523 47525 47531 47536 47537 47550 47551 47552 47556 47574 47576 47577 47579 47586 47588 47922 47943 47948 47951 47963 47964 47977 47978 49801 49802 49812 49815 49821 49831 49834 49845 49847 49848 49852 49858 49863 49870 49873 49874 49876 49877 49881 49886 49887 49892 49893 49896 49902 49903 49911 49915 49920 49927 49935 49938 49947 49959 49964 49968 49969 57601 57631 57632 57646 57648 58631 58638 69101 69103 69120 69123 69130 69132 69135 69138 69142 69143 69151 69157 69161 69163 69165 69166 69167 69169 69170 69171 79942'),
 ('America/Denver','57521 57537 57543 57547 57551 57552 57553 57567 57574 57577 58529 58533 58562 58564 58569 67733 67735 67741 67758 67761 67762 67836 67878 67879 69021 69023 69027 69030 69033 69037 69041 69045 69211 69216 69218 69219 79821 79835 79836 79837 79838 79839 79847 79849 79851 79853 83522 83547 83549 86003 86016 86020 86031 86033 86035 86040 86044 86053 86054'),
 ('America/Phoenix','86502 86512 86555'),
 ('America/Los_Angeles','97904 97905 97907')
) v(tz,zips), unnest(string_to_array(v.zips,' ')) z;

-- Which Square product took the payment decides website vs in person.
-- Anything not listed is treated as NOT a website order (no badge, no guess).
create table public.pj_website_sale_products(square_product text primary key);
insert into public.pj_website_sale_products values ('ONLINE_STORE'),('ECOMMERCE_API');

-- One locked row per purchase. Never updated by shipping, closing or edits.
create table public.pj_purchase_clock_evidence(
 purchase_id uuid primary key references public.purchases(id) on delete cascade,
 paid_at timestamptz not null,
 is_website_order boolean not null,
 square_product text,
 order_source text,
 estimated_timezone text,
 evidence_source text not null check (evidence_source in ('square_payment','owner_verified')),
 recorded_at timestamptz not null default now());

alter table public.pj_zip_timezone_ranges enable row level security;
alter table public.pj_zip_timezone_exceptions enable row level security;
alter table public.pj_website_sale_products enable row level security;
alter table public.pj_purchase_clock_evidence enable row level security;
revoke all on public.pj_zip_timezone_ranges, public.pj_zip_timezone_exceptions,
 public.pj_website_sale_products, public.pj_purchase_clock_evidence from public, anon, authenticated;
grant select on public.pj_zip_timezone_ranges, public.pj_zip_timezone_exceptions,
 public.pj_website_sale_products, public.pj_purchase_clock_evidence to service_role;

create function public.pj_timezone_from_us_zip(p_zip text, p_country text)
returns text language sql stable set search_path=public,pg_temp as $$
 with z as (select substring(btrim(p_zip) from '^([0-9]{5})(-[0-9]{4})?$') as zip5
            where upper(btrim(coalesce(nullif(btrim(p_country),''),'US')))='US')
 select coalesce(
  (select e.timezone_name from public.pj_zip_timezone_exceptions e, z where e.zip5=z.zip5),
  (select r.timezone_name from public.pj_zip_timezone_ranges r, z
    where left(z.zip5,3) between r.zip3_from and r.zip3_to));
$$;

create function public.pj_purchase_clock_evidence_locked()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin raise exception 'PURCHASE_CLOCK_EVIDENCE_IMMUTABLE'; end $$;
create trigger pj_purchase_clock_evidence_lock before update on public.pj_purchase_clock_evidence
 for each row execute function public.pj_purchase_clock_evidence_locked();

-- Called by the two Square importers. The billing ZIP is used once and not stored.
create function public.pj_record_purchase_clock_evidence(
 p_purchase_id uuid, p_paid_at timestamptz, p_square_product text, p_order_source text,
 p_billing_zip text, p_billing_country text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare v_order text; v_website boolean; v_new uuid;
begin
 if p_paid_at is null then return false; end if;
 select square_order_id into v_order from public.purchases where id=p_purchase_id;
 if not found then return false; end if;
 -- An order our own checkout opened is a website order by definition.
 v_website := exists(select 1 from public.pj_celestial_checkout_order_timezones where square_order_id=v_order)
  or exists(select 1 from public.pj_bottle_coin_checkout_orders where square_order_id=v_order)
  or exists(select 1 from public.pj_website_sale_products where square_product=p_square_product);
 insert into public.pj_purchase_clock_evidence(purchase_id,paid_at,is_website_order,square_product,
  order_source,estimated_timezone,evidence_source)
 values(p_purchase_id,p_paid_at,v_website,left(p_square_product,60),left(p_order_source,120),
  public.pj_timezone_from_us_zip(p_billing_zip,p_billing_country),'square_payment')
 on conflict(purchase_id) do nothing returning purchase_id into v_new;
 return v_new is not null;
end $$;

-- Same windows, same awards, same secret. Only the inputs change:
-- website orders only, locked payment time, browser time zone first and billing estimate second.
create or replace function public.pj_round_clock_evaluate_purchase(p_purchase_id uuid)
returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare p record; local_time time; minutes integer; code text;
begin
 select u.id,u.customer_id,u.purchase_status,u.import_status,u.total_amount,c.account_state,
        e.paid_at,e.is_website_order,
        coalesce(t.timezone_name,e.estimated_timezone) as timezone_name
 into p
 from public.purchases u
 join public.customer_profiles c on c.id=u.customer_id
 left join public.pj_celestial_purchase_timezones t on t.purchase_id=u.id
  and t.evidence_source in ('checkout_captured','owner_verified_historical')
 left join public.pj_purchase_clock_evidence e on e.purchase_id=u.id
 where u.id=p_purchase_id for update of u;
 if not found or p.customer_id is null then return 'ineligible'; end if;
 if p.account_state<>'verified_matched' or p.import_status<>'attached'
    or p.total_amount<=0 then return 'ineligible'; end if;
 -- Refunds reverse an earned badge even when it predates the evidence table.
 if p.purchase_status='refunded' then
  update public.pj_round_clock_award_events
  set reversed_at=coalesce(reversed_at,now())
  where purchase_id=p_purchase_id and reversed_at is null;
  return 'refunded';
 end if;
 if p.paid_at is null then return 'missing_purchase_time'; end if;
 if not p.is_website_order then return 'not_website_order'; end if;
 if p.timezone_name is null
    or not exists(select 1 from pg_timezone_names where name=p.timezone_name)
 then return 'missing_timezone'; end if;
 local_time:=(p.paid_at at time zone p.timezone_name)::time;
 minutes:=extract(hour from local_time)::integer*60+extract(minute from local_time)::integer;
 code:=case
   when minutes>=330 and minutes<420 then 'early_bird'
   when minutes>=690 and minutes<780 then 'lunch_hour'
   when minutes>=990 and minutes<1080 then 'evening_commute'
   when minutes>=1350 then 'late_night'
   when minutes>=90 and minutes<180 then 'night_owl'
   else null end;
 if p.purchase_status='completed' and code is not null then
   insert into public.pj_round_clock_award_events
     (purchase_id,customer_id,window_code,timezone_name,completed_at)
   values(p_purchase_id,p.customer_id,code,p.timezone_name,p.paid_at)
   on conflict(purchase_id) do nothing;
 end if;
 if (select count(distinct window_code) from public.pj_round_clock_award_events
      where customer_id=p.customer_id and reversed_at is null)=5 then
   insert into public.pj_round_clock_secret_awards(customer_id)
   values(p.customer_id) on conflict do nothing;
 end if;
 return coalesce(code,'no_window');
end $$;

create function public.pj_round_clock_on_evidence()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin perform public.pj_round_clock_evaluate_purchase(new.purchase_id); return new; end $$;
create trigger pj_round_clock_on_clock_evidence after insert on public.pj_purchase_clock_evidence
 for each row execute function public.pj_round_clock_on_evidence();

revoke all on function public.pj_timezone_from_us_zip(text,text),
 public.pj_purchase_clock_evidence_locked(), public.pj_round_clock_on_evidence(),
 public.pj_record_purchase_clock_evidence(uuid,timestamptz,text,text,text,text) from public, anon, authenticated;
grant execute on function public.pj_record_purchase_clock_evidence(uuid,timestamptz,text,text,text,text) to service_role;
