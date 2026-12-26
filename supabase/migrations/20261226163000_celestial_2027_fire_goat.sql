-- 2027 Celestial edition: hidden Fire Goat for all 12 months of 2027 (2026-12-26, Pepper).
-- Everything else in the Celestial evaluator is unchanged, including the 2026 Horse.
create or replace function public.pj_evaluate_celestial_purchase(
  p_purchase_id uuid, p_checkout_timezone text
) returns text language plpgsql security definer set search_path = public,pg_temp as $$
declare
 v_purchase record;
 v_year integer;
 v_month integer;
 v_local_date date;
 v_edition public.pj_celestial_editions%rowtype;
 v_result text;
begin
 select p.id,p.customer_id,p.purchase_status,p.import_status,
        p.total_amount,c.account_state,e.paid_at,e.is_website_order,
        coalesce(p_checkout_timezone,t.timezone_name,e.estimated_timezone) as timezone_name
 into v_purchase from public.purchases p
 join public.customer_profiles c on c.id=p.customer_id
 left join public.pj_purchase_clock_evidence e on e.purchase_id=p.id
 left join public.pj_celestial_purchase_timezones t on t.purchase_id=p.id
 where p.id=p_purchase_id for update of p;
 if not found then return 'ineligible'; end if;
 if v_purchase.account_state <> 'verified_matched'
    or v_purchase.import_status <> 'attached'
    or v_purchase.purchase_status <> 'completed'
    or v_purchase.total_amount <= 0 then return 'ineligible'; end if;

 -- Never fall back to the closing date: wait for the purchase time instead.
 if v_purchase.paid_at is null then return 'missing_purchase_time'; end if;
 if not v_purchase.is_website_order then return 'not_website_order'; end if;
 if v_purchase.timezone_name is null or not exists
   (select 1 from pg_timezone_names where name=v_purchase.timezone_name)
 then return 'missing_timezone'; end if;

 -- One order earns one month. Awards made before this change are kept as they are.
 if exists(select 1 from public.pj_celestial_awards where source_purchase_id=v_purchase.id)
 then return 'already_earned'; end if;

 v_local_date := (v_purchase.paid_at at time zone v_purchase.timezone_name)::date;
 v_year := extract(year from v_local_date)::integer;
 v_month := extract(month from v_local_date)::integer;
 select * into v_edition from public.pj_celestial_editions
 where edition_year=v_year and is_enabled
   and v_local_date >= opens_on and v_local_date < closes_before;
 if not found then return 'edition_unavailable'; end if;

 perform 1 from public.customer_profiles where id=v_purchase.customer_id for update;
 insert into public.pj_celestial_awards(customer_id,edition_year,month_number,
   source_purchase_id,completed_at,timezone_name,rules_version)
 values(v_purchase.customer_id,v_year,v_month,v_purchase.id,v_purchase.paid_at,
   v_purchase.timezone_name,v_edition.rules_version)
 on conflict(customer_id,edition_year,month_number) do nothing;
 v_result := case when found then 'awarded' else 'already_earned' end;
 insert into public.pj_celestial_evaluation_events
  (purchase_id,customer_id,edition_year,month_number,result,rules_version)
 values(v_purchase.id,v_purchase.customer_id,v_year,v_month,v_result,v_edition.rules_version)
 on conflict(purchase_id,customer_id) do nothing;

 -- All 12 months of an edition unlock its hidden badge: 2026 Horse, 2027 Fire Goat.
 -- Never included in any public projection.
 if v_year in (2026,2027) and (select count(*) from public.pj_celestial_awards
     where customer_id=v_purchase.customer_id and edition_year=v_year)=12 then
   insert into public.pj_celestial_secret_awards(customer_id,edition_year)
   values(v_purchase.customer_id,v_year)
   on conflict do nothing;
 end if;
 return v_result;
end $$;

create or replace function public.pj_my_earned_time_secrets()
returns table(secret_code text, edition_year integer)
language sql stable security definer set search_path = public, pg_temp
as $$
 select case s.edition_year when 2026 then 'celestial_horse_2026' else 'celestial_fire_goat_2027' end::text,s.edition_year
 from public.pj_celestial_secret_awards s
 where auth.uid() is not null and s.customer_id=auth.uid() and s.edition_year in (2026,2027)
 union all
 select 'round_clock_clocked_out'::text,null::integer from public.pj_round_clock_secret_awards s
 where auth.uid() is not null and s.customer_id=auth.uid();
$$;
revoke all on function public.pj_my_earned_time_secrets() from public, anon;
grant execute on function public.pj_my_earned_time_secrets() to authenticated;
