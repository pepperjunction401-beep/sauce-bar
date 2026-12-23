-- Testing project only. Always rolls back: the result is returned in the final exception.
do $t$
declare
 k uuid:='00000000-0000-4000-8000-00000000c10c'; m uuid:='00000000-0000-4000-8000-00000000c20c';
 cust uuid; o record; r jsonb; pid uuid; run uuid; has_new boolean; ln jsonb; res jsonb; cc text; ids jsonb:='{}';
 zero uuid:='00000000-0000-0000-0000-000000000000';
begin
 has_new:=to_regclass('public.pj_purchase_clock_evidence') is not null;
 foreach cust in array array[k,m] loop
  insert into auth.users(id,instance_id,aud,role,email,email_confirmed_at,created_at,updated_at)
  values(cust,zero,'authenticated','authenticated','rc-'||right(cust::text,4)||'@example.test',now(),now(),now());
  update customer_profiles set account_state='verified_matched' where id=cust;
  insert into square_customer_links(customer_id,square_customer_id,link_source) values(cust,'SQ'||right(cust::text,4),'test');
 end loop;
 for o in select * from (values
  -- who, order, placed/paid (UTC), closed (UTC), region, browser tz, product, zip, country, lines
  ('k','K1','2021-03-11 20:02+00','2021-03-12 14:20+00','RI',null,'ONLINE_STORE','02812','US','sucklebusters-clucker-dust-14oz:1'),
  ('k','K2','2023-06-13 19:57+00','2023-08-07 02:51+00','RI',null,'ONLINE_STORE','02812','US','sucklebusters-hogwaller-14oz:1,suckelbusters-1836-14oz:1,2-pig-mafia-steak-seasoning-14oz:1'),
  ('k','K3','2023-08-27 21:02+00','2023-09-18 14:50+00','RI',null,'ONLINE_STORE','02812','US','sucklebusters-clucker-dust-14oz:1,pepper-junction-all-purpose-spg-14oz:1'),
  ('k','K4','2024-06-24 00:23+00','2024-06-24 17:57+00',null,null,'ONLINE_STORE','02812','US','sucklebusters-hogwaller-14oz:1,pepper-junction-all-purpose-spg-14oz:1'),
  ('k','K5','2024-12-20 12:23+00','2024-12-22 00:42+00',null,null,'ONLINE_STORE','02812','US','pepper-junction-all-purpose-spg-14oz:1,suckelbusters-1836-14oz:1,sucklebusters-clucker-dust-14oz:1,sucklebusters-hogwaller-14oz:1'),
  ('k','K6','2025-07-24 13:19+00','2025-07-25 21:50+00',null,null,'ONLINE_STORE','02812','US','sucklebusters-clucker-dust-14oz:1,suckelbusters-1836-14oz:1,2-pig-mafia-steak-seasoning-14oz:1,sucklebusters-hogwaller-14oz:1,pepper-junction-all-purpose-spg-14oz:1,sucklebusters-original-bbq:1'),
  ('k','K7','2026-05-07 10:39+00','2026-05-10 16:24+00','RI',null,'ONLINE_STORE','02812','US','suckelbusters-1836-14oz:1,pepper-junction-all-purpose-spg-14oz:1,sucklebusters-clucker-dust-14oz:2,ariston-garlic-infused-olive-oil:1'),
  ('m','SHIPPED_LATER','2026-12-01 20:00+00','2026-12-01 20:00+00','RI','America/New_York','OTHER','02812','US','sucklebusters-bamm-14oz:1'),
  ('m','WEST_COAST','2025-03-05 01:00+00','2025-03-06 18:00+00','CA',null,'ONLINE_STORE','90210','US','sucklebusters-bamm-14oz:1'),
  ('m','GIFT_TO_AZ','2025-03-10 21:00+00','2025-03-12 18:00+00','AZ',null,'ONLINE_STORE','02812-1234','US','sucklebusters-bamm-14oz:1'),
  ('m','POPUP_NOON','2025-06-07 16:00+00','2025-06-07 16:00+00',null,null,'SQUARE_POS','02812','US','sucklebusters-bamm-14oz:1'),
  ('m','LOCAL_DELIVERY','2025-06-09 16:15+00','2025-06-11 20:00+00',null,null,'ONLINE_STORE','02812','US','sucklebusters-bamm-14oz:1'),
  ('m','NO_BILLING','2025-06-10 16:15+00','2025-06-11 20:00+00',null,null,'ONLINE_STORE',null,null,'sucklebusters-bamm-14oz:1'),
  ('m','UNKNOWN_SOURCE','2025-06-12 16:15+00','2025-06-12 20:00+00',null,null,'OTHER','02812','US','sucklebusters-bamm-14oz:1'),
  ('m','OVERSEAS','2025-06-13 16:15+00','2025-06-14 20:00+00',null,null,'ONLINE_STORE','10115','DE','sucklebusters-bamm-14oz:1'),
  ('m','BROWSER_WINS','2026-11-20 01:00+00','2026-11-20 01:00+00','RI','America/Los_Angeles','OTHER','02812','US','sucklebusters-bamm-14oz:1'),
  ('m','EDGE_0530','2025-01-06 10:30+00','2025-01-08 20:00+00','RI',null,'ONLINE_STORE','02812','US','sucklebusters-bamm-14oz:1'),
  ('m','EDGE_0700','2025-01-07 12:00+00','2025-01-08 20:00+00','RI',null,'ONLINE_STORE','02812','US','sucklebusters-bamm-14oz:1'),
  ('m','NIGHT_OWL_2AM','2025-01-08 07:00+00','2025-01-09 20:00+00','RI',null,'ONLINE_STORE','02812','US','sucklebusters-bamm-14oz:1'),
  ('m','REFUNDED','2025-01-09 16:45+00','2025-01-10 20:00+00','RI',null,'ONLINE_STORE','02812','US','sucklebusters-bamm-14oz:1')
 ) v(who,ord,paid,closed,region,tz,product,zip,country,items) loop
  cust:=case o.who when 'k' then k else m end;
  insert into purchase_import_runs(customer_id,import_mode,status) values(cust,'history_import','running') returning id into run;
  if o.tz is not null then
   perform pj_celestial_register_checkout_timezone(o.ord,'req-'||rpad(o.ord,14,'x'),o.tz);
  end if;
  select jsonb_agg(jsonb_build_object('product_id',p.id,'square_line_item_uid',o.ord||'-'||x.n,'cns_slug_snapshot',p.cns_slug,
    'quantity',split_part(x.i,':',2),'unit_amount','14.99','line_total_amount',(14.99*split_part(x.i,':',2)::int)::text,'currency_code','USD',
    'classification_snapshot',jsonb_build_object('Heat Category',case when p.cns_slug like '%clucker%' then 'Medium' else 'Mild' end)) order by x.n)
   into ln from unnest(string_to_array(o.items,',')) with ordinality x(i,n) join pj_products p on p.cns_slug=split_part(x.i,':',1);
  r:=record_square_purchase(run,cust,'SQ'||right(cust::text,4),jsonb_build_object('square_order_id',o.ord,'square_payment_id','P'||o.ord,
    'square_payment_ids',jsonb_build_array('P'||o.ord),'total_amount','50','currency_code','USD','completed_at',o.closed,'square_created_at',o.paid,
    'destination_region',o.region,'destination_country_code',case when o.region is null then null else 'US' end,'source_channel','history_import'),ln);
  pid:=(r->>'purchase_id')::uuid; ids:=ids||jsonb_build_object(o.ord,pid);
  insert into pj_passenger_merchandise_evidence(purchase_id,square_line_uid,square_item_name,classification,quantity,gross_line_cents,merchandise_net_cents,evidence_source)
   values(pid,o.ord||'-1','t','merchandise',1,5000,5000,'square_order_line');
  if has_new then execute 'select pj_record_purchase_clock_evidence($1,$2,$3,$4,$5,$6)' using pid,o.paid::timestamptz,o.product,null::text,o.zip,o.country; end if;
 end loop;
 -- Marked shipped at 5:15 PM Eastern: Square re-sends the order with a new closing time.
 insert into purchase_import_runs(customer_id,import_mode,status) values(m,'webhook','running') returning id into run;
 perform record_square_purchase(run,m,'SQ'||right(m::text,4),jsonb_build_object('square_order_id','SHIPPED_LATER','square_payment_id','PSHIPPED_LATER',
   'total_amount','50','completed_at','2026-12-01 22:15+00','source_channel','webhook'),jsonb_build_array(jsonb_build_object('product_id',(select id from pj_products limit 1))));
 update purchases set purchase_status='refunded' where square_order_id='REFUNDED';
 update purchase_import_runs set status='succeeded',completed_at=now() where customer_id in (k,m);
 perform pj_state_process_queue(500);
 select jsonb_build_object(
  'clock',(select jsonb_object_agg(p.square_order_id,coalesce(e.window_code||case when e.reversed_at is not null then ' (reversed)' else '' end,'-') order by p.square_order_id) from purchases p left join pj_round_clock_award_events e on e.purchase_id=p.id where p.customer_id in(k,m)),
  'clock_secret',(select count(*) from pj_round_clock_secret_awards where customer_id in(k,m)),
  'others',jsonb_build_object(
   'heat',(select jsonb_agg(jsonb_build_array(right(customer_id::text,4),badge_code,award_state) order by customer_id,badge_code) from pj_customer_badge_awards where customer_id in(k,m)),
   'food',(select jsonb_agg(jsonb_build_array(right(customer_id::text,4),badge_code,earned_level,qualifying_quantity) order by customer_id,badge_code) from pj_customer_food_badge_levels where customer_id in(k,m)),
   'order_size',(select jsonb_agg(jsonb_build_array(right(customer_id::text,4),badge_code,earned_level) order by customer_id,badge_code) from pj_customer_purchase_progress_levels where customer_id in(k,m)),
   'coins',(select jsonb_agg(jsonb_build_array(right(customer_id::text,4),coin_code,coin_level) order by customer_id,coin_code) from pj_customer_bottle_coin_levels where customer_id in(k,m)),
   'milestone',(select jsonb_agg(jsonb_build_array(right(customer_id::text,4),threshold) order by customer_id,threshold) from pj_milestone_tier_awards where customer_id in(k,m)),
   'passenger',(select jsonb_agg(jsonb_build_array(right(customer_id::text,4),token_code) order by customer_id,token_code) from pj_passenger_token_awards where customer_id in(k,m)),
   'state',(select jsonb_agg(jsonb_build_array(right(customer_id::text,4),state_code,level) order by customer_id,state_code) from pj_state_customer_levels where customer_id in(k,m)),
   'state_queue',(select jsonb_agg(jsonb_build_array(p.square_order_id,q.result) order by p.square_order_id) from pj_state_evaluation_queue q join purchases p on p.id=q.purchase_id where p.customer_id in(k,m)),
   'celestial',(select jsonb_agg(jsonb_build_array(right(customer_id::text,4),edition_year,month_number) order by customer_id,edition_year,month_number) from pj_celestial_awards where customer_id in(k,m)),
   'credits',(select jsonb_agg(jsonb_build_array(right(customer_id::text,4),balance) order by customer_id) from pj_credit_wallets where customer_id in(k,m)),
   'purchases',(select md5(string_agg(square_order_id||completed_at::text||total_amount::text||purchase_status||coalesce(destination_region,''),'|' order by square_order_id)) from purchases where customer_id in(k,m)))) into res;
 raise exception 'RESULT %',res||jsonb_build_object('engine',case when has_new then 'after' else 'before' end,'others_md5',md5((res->'others')::text));
end $t$;
