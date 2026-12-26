-- State badges: date of purchase instead of the closing date (2026-12-26, Pepper).
-- Reads the locked purchase record already saved for Shop O'Round the Clock.
-- Unchanged: ship-to address decides the state, Oct 8 2026 start, levels, divisions.
CREATE OR REPLACE FUNCTION public.pj_state_evaluate_purchase(p_purchase_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
 v_p record;
 v_state text;
 v_division text;
 v_awarded_level integer;
 v_inserted uuid;
begin
 select p.id,p.customer_id,e.paid_at,p.purchase_status,p.import_status,
        p.destination_region,p.destination_country_code,c.account_state
 into v_p
 from public.purchases p
 left join public.customer_profiles c on c.id=p.customer_id
 left join public.pj_purchase_clock_evidence e on e.purchase_id=p.id
 where p.id=p_purchase_id;
 if not found then return 'held_missing_purchase'; end if;
 if exists(select 1 from public.pj_state_purchase_credits e
           where e.purchase_id=p_purchase_id)
 then return 'already_credited'; end if;

 if v_p.customer_id is null or v_p.account_state is distinct from 'verified_matched'
    or v_p.import_status is distinct from 'attached'
    or v_p.purchase_status is distinct from 'completed'
 then return 'held_not_eligible'; end if;

 -- Never fall back to the closing date: wait for the purchase time instead.
 if v_p.paid_at is null then return 'held_missing_purchase_time'; end if;

 -- Go-live day is interpreted as a Rhode Island business calendar date.
 if (v_p.paid_at at time zone 'America/New_York')::date < date '2026-10-08'
 then return 'excluded_pre_cutoff'; end if;

 if upper(btrim(coalesce(v_p.destination_country_code,''))) <> 'US'
    or nullif(btrim(v_p.destination_region),'') is null
 then return 'held_no_us_destination'; end if;

 select r.state_code,r.division_code into v_state,v_division
 from public.pj_state_registry r
 where r.state_code=upper(btrim(v_p.destination_region))
    or lower(r.state_name)=lower(btrim(v_p.destination_region))
 limit 1;
 if v_state is null then return 'held_unknown_state'; end if;

 -- Per-customer serialization guarantees correct state levels AND
 -- nine-division completion under concurrent distinct state purchases.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_p.customer_id::text,910926));

 -- A retry for the same purchase must never increment twice.
 insert into public.pj_state_purchase_credits
 (purchase_id,customer_id,state_code,completed_at,awarded_level,rules_version)
 values (v_p.id,v_p.customer_id,v_state,v_p.paid_at,1,'G9-STATE-1.0')
 on conflict(purchase_id) do nothing returning purchase_id into v_inserted;
 if v_inserted is null then return 'already_credited'; end if;

 insert into public.pj_state_customer_levels
 (customer_id,state_code,level,first_earned_at,last_leveled_at)
 values (v_p.customer_id,v_state,1,v_p.paid_at,v_p.paid_at)
 on conflict(customer_id,state_code) do update set
 level=public.pj_state_customer_levels.level+1,
 first_earned_at=least(public.pj_state_customer_levels.first_earned_at,excluded.first_earned_at),
 last_leveled_at=greatest(public.pj_state_customer_levels.last_leveled_at,excluded.last_leveled_at)
 returning level into v_awarded_level;

 update public.pj_state_purchase_credits
 set awarded_level=v_awarded_level where purchase_id=v_p.id;

 -- Only full distinct-state division completion awards a secret.
 insert into public.pj_state_secret_awards
 (customer_id,division_code,source_purchase_id,rules_version)
 select v_p.customer_id,d.division_code,v_p.id,'G9-STATE-1.0'
 from public.pj_state_divisions d
 join public.pj_state_registry s on s.division_code=d.division_code
 left join public.pj_state_customer_levels l
   on l.customer_id=v_p.customer_id and l.state_code=s.state_code
 where d.division_code=v_division
 group by d.division_code,d.required_state_count
 having count(s.state_code)=d.required_state_count
    and count(l.state_code)=d.required_state_count
 on conflict(customer_id,division_code) do nothing;
 return 'credited';
end
$function$;

-- The purchase time is saved moments after the order. If the State worker looked
-- first, this puts the order back in line. A problem here never undoes the evidence.
CREATE OR REPLACE FUNCTION public.pj_state_on_clock_evidence()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
 begin
  insert into public.pj_state_evaluation_queue(purchase_id,status,next_attempt_at)
  values(new.purchase_id,'pending',now())
  on conflict(purchase_id) do update set
   status='pending',next_attempt_at=now(),last_error=null,updated_at=now()
  where public.pj_state_evaluation_queue.status <> 'done';
 exception when others then
  raise warning 'State queue enqueue failed (purchase %, SQLSTATE %): %',new.purchase_id,sqlstate,sqlerrm;
 end;
 return new;
end
$function$;
create trigger pj_state_on_clock_evidence after insert on public.pj_purchase_clock_evidence
 for each row execute function public.pj_state_on_clock_evidence();
revoke all on function public.pj_state_on_clock_evidence() from public,anon,authenticated;
