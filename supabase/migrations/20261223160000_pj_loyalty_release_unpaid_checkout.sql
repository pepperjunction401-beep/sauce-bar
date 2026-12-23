-- Loyalty Bridge: the server-only release path planned in
-- 20261122024925. Without it, a customer who opened a reward checkout and
-- never paid could not redeem again. No wallet, ledger or badge writes.
-- The caller must first prove the old Square order can no longer be paid.
alter table public.pj_loyalty_order_bindings add column voided_at timestamptz;

create function public.pj_loyalty_void_unpaid_binding(
 p_request_id text,p_customer_id uuid,p_square_order_id text
) returns boolean
language plpgsql
set search_path = ''
as $function$
begin
 if p_request_id is null or p_customer_id is null then return false; end if;
 -- 'creating' (no Square order recorded): its link was never given to the
 -- customer, because the address is returned only after a successful bind.
 -- Voiding also makes a late bind of that request fail.
 -- 'opened': exact Square order only. A paid_verified row never matches.
 update public.pj_loyalty_order_bindings
   set state='voided',voided_at=now()
 where checkout_request_id=p_request_id and customer_id=p_customer_id
   and ((p_square_order_id is null and state='creating' and square_order_id is null)
     or (p_square_order_id is not null and state='opened' and square_order_id=p_square_order_id));
 return found;
end
$function$;

revoke all on function public.pj_loyalty_void_unpaid_binding(text,uuid,text) from public,anon,authenticated;
grant execute on function public.pj_loyalty_void_unpaid_binding(text,uuid,text) to service_role;
