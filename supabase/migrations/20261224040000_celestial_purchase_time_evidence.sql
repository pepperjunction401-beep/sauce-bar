-- Celestial: month of purchase, website orders only (2026-12-23, Pepper).
-- Reads the locked purchase record already saved for Shop O'Round the Clock.
-- Same months, same editions, same awards table, same hidden 2026 completion badge.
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

 -- The 2026-specific completion secret is not included in any public projection.
 if v_year=2026 and (select count(*) from public.pj_celestial_awards
     where customer_id=v_purchase.customer_id and edition_year=2026)=12 then
   insert into public.pj_celestial_secret_awards(customer_id,edition_year)
   values(v_purchase.customer_id,2026)
   on conflict do nothing;
 end if;
 return v_result;
end $$;

-- Past orders have no checkout time zone, so the evaluator now decides that itself.
create or replace function public.pj_celestial_try_purchase()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_table_name='pj_celestial_purchase_timezones' then
   perform public.pj_evaluate_celestial_purchase(new.purchase_id,new.timezone_name);
 else
   perform public.pj_evaluate_celestial_purchase(new.id,null);
 end if;
 return new;
end $$;

-- A Celestial problem must never undo the saved purchase time or the clock badge.
create function public.pj_celestial_on_clock_evidence()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 begin
  perform public.pj_evaluate_celestial_purchase(new.purchase_id,null);
 exception when others then
  raise warning 'Celestial evaluation failed for purchase % (SQLSTATE %): %',new.purchase_id,sqlstate,sqlerrm;
 end;
 return new;
end $$;
create trigger pj_celestial_on_clock_evidence after insert on public.pj_purchase_clock_evidence
 for each row execute function public.pj_celestial_on_clock_evidence();
revoke all on function public.pj_celestial_on_clock_evidence() from public,anon,authenticated;
