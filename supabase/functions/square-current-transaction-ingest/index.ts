import { recordPurchaseClockEvidence } from "../_shared/purchase-clock-evidence.ts";
import { recordPassengerMerchandiseEvidence } from "../_shared/passenger-merchandise-evidence.ts";
import { hasLoyaltyOrderEvidence, loyaltyPreviewMatches } from "../_shared/loyalty-order-evidence.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { resolveSquareProduct } from "../_shared/square-product-identity.ts";
import { lookupCnsProduct } from "../_shared/cns-product-snapshot.ts";
import { fullyPaidOpenSquareOrder, squarePaymentIds } from "../_shared/square-payment-evidence.ts";

const IS_TESTING_PROJECT =
  Deno.env.get("SUPABASE_URL") === "https://slubpfmpjgoupujptayy.supabase.co";
const SQUARE_BASE_URL = IS_TESTING_PROJECT
  ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com";
function databaseServiceKey(): string | undefined {
  if (!IS_TESTING_PROJECT) return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const direct = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
    Deno.env.get("SUPABASE_SECRET_KEY");
  if (direct) return direct;
  try {
    const parsed = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    return typeof parsed.default === "string" ? parsed.default : undefined;
  } catch { return undefined; }
}

const SQUARE_VERSION = "2026-09-16";

type Money = { amount?: number; currency?: string };
type Tender = { payment_id?: string; customer_id?: string };
type Address = { administrative_district_level_1?: string; country?: string };
type Fulfillment = { shipment_details?: { recipient?: { address?: Address } } };
type Line = {
  uid?: string;
  catalog_object_id?: string;
  catalog_version?: number;
  quantity?: string;
  name?: string;
  variation_name?: string;
  base_price_money?: Money;
  total_money?: Money;
  total_tax_money?: Money;
};
type Order = {
  id?: string;
  customer_id?: string;
  location_id?: string;
  state?: string;
  created_at?: string;
  updated_at?: string;
  closed_at?: string;
  total_money?: Money;
  tenders?: Tender[];
  line_items?: Line[];
  fulfillments?: Fulfillment[];
};
type CatalogObject = {
  type?: string;
  id?: string;
  item_variation_data?: { item_id?: string };
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function serviceRoleAuthorized(authHeader: string | null, apiKeyHeader: string | null) {
  const presented = new Set<string>();
  if (authHeader?.startsWith("Bearer ")) presented.add(authHeader.slice(7));
  if (apiKeyHeader) presented.add(apiKeyHeader);

  const candidates = new Set<string>();
  for (const name of ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY"]) {
    const value = Deno.env.get(name);
    if (value) candidates.add(value);
  }

  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const stack: unknown[] = [JSON.parse(raw)];
      while (stack.length) {
        const current = stack.pop();
        if (typeof current === "string") candidates.add(current);
        else if (Array.isArray(current)) stack.push(...current);
        else if (current && typeof current === "object") {
          stack.push(...Object.values(current as Record<string, unknown>));
        }
      }
    } catch {
      return false;
    }
  }

  for (const value of presented) {
    if (candidates.has(value)) return true;
  }
  return false;
}

async function squareGet(path: string, token: string) {
  const res = await fetch(SQUARE_BASE_URL + path, {
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      "Square-Version": SQUARE_VERSION,
    },
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error("Square " + path + " failed (" + res.status + "): " + JSON.stringify(payload));
  return payload;
}

async function squarePost(path: string, token: string, body: unknown) {
  const res = await fetch(SQUARE_BASE_URL + path, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      "Square-Version": SQUARE_VERSION,
    },
    body: JSON.stringify(body),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error("Square " + path + " failed (" + res.status + "): " + JSON.stringify(payload));
  return payload;
}

function chunks<T>(values: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

function shippingDestination(order: Order) {
  for (const f of order.fulfillments ?? []) {
    const a = f.shipment_details?.recipient?.address;
    if (a?.administrative_district_level_1 || a?.country) {
      return {
        destination_region: a.administrative_district_level_1 ?? null,
        destination_country_code: a.country ?? null,
      };
    }
  }
  return { destination_region: null, destination_country_code: null };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!serviceRoleAuthorized(req.headers.get("Authorization"), req.headers.get("apikey"))) {
    return json({ error: "Service-role authorization required" }, 403);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = databaseServiceKey();
  const squareToken = Deno.env.get(IS_TESTING_PROJECT
    ? "SQUARE_SANDBOX_ACCESS_TOKEN" : "SQUARE_PRODUCTION_ACCESS_TOKEN");
  const squareLocationId = Deno.env.get(IS_TESTING_PROJECT
    ? "SQUARE_SANDBOX_LOCATION_ID" : "SQUARE_PEPPER_JUNCTION_LOCATION_ID");

  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Supabase environment incomplete" }, 500);
  // Fail closed if a Testing function is accidentally configured for Production.
  const functionHost = new URL(req.url).hostname;
  const configuredHost = new URL(supabaseUrl).hostname;
  if (!/^[a-z0-9]+[.]supabase[.]co$/.test(functionHost) || configuredHost !== functionHost) {
    return json({ error: "Supabase project environment mismatch; intake refused" }, 503);
  }
  if (!squareToken || !squareLocationId) return json({ error: "Square production transaction intake is not configured" }, 503);

  const body = await req.json().catch(() => ({}));
  const orderIdInput = typeof body?.square_order_id === "string" ? body.square_order_id : null;
  const paymentIdInput = typeof body?.square_payment_id === "string" ? body.square_payment_id : null;
  const sourceMode = body?.source_mode === "reconciliation" ? "reconciliation" : "webhook";

  if (!orderIdInput && !paymentIdInput) {
    return json({ error: "square_order_id or square_payment_id is required" }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let runId: string | null = null;

  try {
    let payment: any = null;
    let orderId = orderIdInput;

    if (paymentIdInput) {
      const payload = await squareGet("/v2/payments/" + encodeURIComponent(paymentIdInput), squareToken);
      payment = payload?.payment;
      if (!payment?.id) throw new Error("Square payment response did not include payment");
      if (payment.status !== "COMPLETED") {
        return json({ status: "ignored", reason: "square_payment_not_completed" });
      }
      orderId = orderId ?? payment.order_id ?? null;
    }

    if (!orderId) return json({ status: "ignored", reason: "square_order_id_unavailable" });

    const orderPayload = await squareGet("/v2/orders/" + encodeURIComponent(orderId), squareToken);
    const order = orderPayload?.order as Order | undefined;

    if (!order?.id) throw new Error("Square order response did not include order");
    if (payment && payment.order_id !== order.id) {
      throw new Error("Square payment is not linked to the supplied order");
    }
    // Square-hosted checkout can leave a paid order OPEN. Accept that state
    // ONLY when the exact Square payment was retrieved and fully captured.
    const paidOpenOrder = fullyPaidOpenSquareOrder({
      order,
      payments: payment ? [payment] : [],
      requiredLocationId: squareLocationId,
    });
    if (order.state !== "COMPLETED" && !paidOpenOrder) {
      return json({ status: "ignored", reason: "square_order_not_completed_or_fully_paid" });
    }
    if (order.location_id && order.location_id !== squareLocationId) {
      return json({ status: "ignored", reason: "different_square_location" });
    }

    const paymentIds = squarePaymentIds(order.tenders, payment ? [payment] : []);

    if (paymentIdInput && paymentIds.length > 0 && !paymentIds.includes(paymentIdInput)) {
      throw new Error("Square payment does not belong to the confirmed order");
    }

    const candidateSquareCustomerIds = Array.from(new Set([
      order.customer_id,
      payment?.customer_id,
      ...(order.tenders ?? []).map((t) => t.customer_id),
    ].filter((v): v is string => typeof v === "string" && v.length > 0)));

    if (candidateSquareCustomerIds.length === 0) {
      return json({ status: "ignored", reason: "no_square_customer_identity" });
    }

    const { data: links, error: linkError } = await admin
      .from("square_customer_links")
      .select("customer_id, square_customer_id, is_active, is_historical_alias")
      .in("square_customer_id", candidateSquareCustomerIds);

    if (linkError) throw new Error("Unable to read accepted Square identity links");

    const acceptedLinks = (links ?? []).filter(
      (r: any) => r.is_active === true || r.is_historical_alias === true
    );

    const pjCustomerIds = Array.from(new Set(
      acceptedLinks.map((r: any) => r.customer_id).filter((v: unknown): v is string => typeof v === "string")
    ));

    if (pjCustomerIds.length === 0) {
      return json({ status: "ignored", reason: "no_verified_pj_identity_link" });
    }
    if (pjCustomerIds.length > 1) {
      return json({ status: "blocked", reason: "square_identity_candidates_span_multiple_pj_customers" }, 409);
    }

    const customerId = pjCustomerIds[0];
    const acceptedSquareIdsForCustomer = new Set(
      acceptedLinks
        .filter((r: any) => r.customer_id === customerId)
        .map((r: any) => r.square_customer_id)
    );
    const matchedSquareCustomerId = [
      order.customer_id,
      payment?.customer_id,
      ...(order.tenders ?? []).map((t) => t.customer_id),
    ].find((v): v is string => typeof v === "string" && acceptedSquareIdsForCustomer.has(v));

    if (!matchedSquareCustomerId) {
      return json({ status: "ignored", reason: "square_order_did_not_reconfirm_accepted_identity" });
    }

    const { data: profile, error: profileError } = await admin
      .from("customer_profiles")
      .select("id, account_state")
      .eq("id", customerId)
      .maybeSingle();

    if (profileError) throw new Error("Unable to read PJ customer state");
    if (!profile || profile.account_state !== "verified_matched") {
      return json({ status: "ignored", reason: "pj_customer_not_verified_matched" });
    }

    const catalogIds = Array.from(new Set(
      (order.line_items ?? [])
        .map((l) => l.catalog_object_id)
        .filter((v): v is string => typeof v === "string" && v.length > 0)
    ));

    const catalogById = new Map<string, CatalogObject>();
    for (const batch of chunks(catalogIds, 100)) {
      const payload = await squarePost("/v2/catalog/batch-retrieve", squareToken, {
        object_ids: batch,
        include_related_objects: false,
      });
      for (const obj of (payload.objects ?? []) as CatalogObject[]) {
        if (obj.id) catalogById.set(obj.id, obj);
      }
    }

    const { data: mappings, error: mappingsError } = await admin
      .from("square_product_mappings")
      .select("product_id, square_item_library_token");
    if (mappingsError) throw new Error("Unable to read PJ-to-Square product mappings");

    // Testing-only fixture overlay: the existing importer still resolves
    // products from its standard mapping shape; Production mappings are untouched.
    let effectiveMappings: Array<{product_id:string;square_item_library_token:string}> =
      (mappings ?? []).map((m: any) => ({
        product_id:m.product_id, square_item_library_token:m.square_item_library_token,
      }));
    if (IS_TESTING_PROJECT) {
      const {data: fixtures,error:fixtureError} = await admin
        .from("pj_review_sandbox_catalog")
        .select("product_id,square_sandbox_item_id,sandbox_verified_at");
      if (fixtureError || !fixtures || fixtures.some((f:any) =>
          !f.sandbox_verified_at || !f.square_sandbox_item_id)) {
        throw new Error("Testing Sandbox fixture identity unavailable");
      }
      const byId = new Map(fixtures.map((f:any) =>
        [f.product_id,f.square_sandbox_item_id]));
      effectiveMappings = effectiveMappings.map(m => ({
        ...m,
        square_item_library_token:
          (byId.get(m.product_id) as string | undefined) ??
          m.square_item_library_token,
      }));
    }
    const productBySquareToken = new Map<string, string>();
    const tokenByProduct = new Map<string, string>();
    // Sandbox variation/item IDs identify the real Square test-order lines,
    // but the CNS snapshot still has the authoritative original item ID.
    // Do not feed Sandbox IDs into the CNS identity assertion.
    for (const m of mappings ?? []) tokenByProduct.set(m.product_id, m.square_item_library_token);
    for (const m of effectiveMappings) productBySquareToken.set(m.square_item_library_token, m.product_id);

    const productIds = Array.from(new Set((mappings ?? []).map((m: any) => m.product_id)));
    const slugByProductId = new Map<string, string>();
    if (productIds.length) {
      const { data: products, error: productsError } = await admin
        .from("pj_products")
        .select("id, cns_slug")
        .in("id", productIds);
      if (productsError) throw new Error("Unable to read PJ product identities");
      for (const p of products ?? []) slugByProductId.set(p.id, p.cns_slug);
    }

    // Only the established Square transaction importer completes reward redemption.
    // Ordinary paid-only orders never consult the Review Board tables.
    const rewardDiscountLines = (order.line_items ?? []).filter((line: any) =>
      (line.applied_discounts ?? []).some((d: any) => d.discount_uid === "PJ_REVIEW_FREE"));
    let verifiedRewardRow: number | null = null;
    if (rewardDiscountLines.length) {
      const {data: rewardAttempt, error: rewardAttemptError} = await admin
        .from("pj_review_reward_checkout_attempts")
        .select("customer_id,row_number,selected_product_id,state")
        .eq("square_order_id", order.id).maybeSingle();
      if (rewardAttemptError || !rewardAttempt ||
          rewardAttempt.customer_id !== customerId ||
          !["opened", "paid_verified"].includes(rewardAttempt.state)) {
        throw new Error("Review reward order is not bound to the verified customer");
      }
      const freeLines = (order.line_items ?? []).filter((line: any) =>
        line.total_money?.amount === 0);
      const paidLines = (order.line_items ?? []).filter((line: any) =>
        Number(line.total_money?.amount) > 0);
      if (freeLines.length !== 1 || rewardDiscountLines.length !== 1 ||
          freeLines[0] !== rewardDiscountLines[0] ||
          freeLines[0].quantity !== "1" || paidLines.length < 1 ||
          paidLines.some((line: any) => (line.applied_discounts ?? [])
            .some((d: any) => d.discount_uid === "PJ_REVIEW_FREE"))) {
        throw new Error("Review reward order does not contain one isolated free line alongside paid merchandise");
      }
      const freeLine = freeLines[0];
      const freeCatalogId = freeLine.catalog_object_id ?? null;
      const freeCatalog = freeCatalogId ? catalogById.get(freeCatalogId) : undefined;
      const resolvedReward = resolveSquareProduct(
        freeCatalogId, freeCatalog, productBySquareToken);
      if (resolvedReward.productId !== rewardAttempt.selected_product_id) {
        throw new Error("Review reward line is not the reserved product");
      }
      verifiedRewardRow = Number(rewardAttempt.row_number);
      if (!Number.isInteger(verifiedRewardRow) || verifiedRewardRow < 1) {
        throw new Error("Invalid reserved Review Board row");
      }
    }

    // Validate Loyalty reward evidence against the same canonical pricing
    // registered by the existing checkout. No browser-supplied token or cost.
    let loyaltyBinding: any = null;
    let loyaltyRewardLineUid: string | null = null;
    if (IS_TESTING_PROJECT || hasLoyaltyOrderEvidence(order)) {
      const {data:binding,error:bindingError} = await admin.from("pj_loyalty_order_bindings")
        .select("customer_id,token_number,reward_kind,reward_product_slug,discount_percent,expected_pricing,reward_variation_id,state")
        .eq("square_order_id",order.id).maybeSingle();
      if (bindingError) throw new Error("Loyalty order evidence unavailable");
      if (binding || hasLoyaltyOrderEvidence(order)) {
        if (!binding || binding.customer_id !== customerId ||
            !["opened","paid_verified"].includes(binding.state) ||
            verifiedRewardRow !== null ||
            !loyaltyPreviewMatches({order},binding.expected_pricing,binding,binding.reward_variation_id))
          throw new Error("Loyalty order does not match its authenticated reward binding");
        // Require actual completed payments for the exact order (even if
        // Square has already marked the order COMPLETED). Reuse the existing
        // payment evidence validator, not a separate payment pathway.
        const verifiedPayments: any[] = [];
        for (const id of paymentIds) {
          const p = payment?.id === id ? payment :
            (await squareGet("/v2/payments/"+encodeURIComponent(id),squareToken))?.payment;
          if (!p || p.id !== id ||
              Number(p.refunded_money?.amount ?? 0) !== 0 ||
              (p.customer_id && !acceptedSquareIdsForCustomer.has(p.customer_id)))
            throw new Error("Loyalty payment requires reconciliation");
          verifiedPayments.push(p);
        }
        if (!fullyPaidOpenSquareOrder({order:{...order,state:"OPEN"},payments:verifiedPayments,
              requiredLocationId:squareLocationId}))
          throw new Error("Loyalty order lacks full captured payment evidence");
        if (binding.reward_kind === "product") {
          const freeLine = (order.line_items ?? []).find((l:any) =>
            (l.applied_discounts ?? []).some((d:any) => d.discount_uid === "PJ_LOYALTY_FREE"));
          if (!freeLine?.uid) throw new Error("Loyalty complimentary line identity missing");
          loyaltyRewardLineUid = freeLine.uid;
        }
        loyaltyBinding = binding;
      }
    }
    const normalizedLines: any[] = [];

    for (const line of order.line_items ?? []) {
      if (!line.uid) throw new Error("Current Square order contains a line without a stable line UID");

      const quantity = Number(line.quantity);
      const lineTotalCents = line.total_money?.amount;
      if (!Number.isFinite(quantity) || quantity <= 0 || typeof lineTotalCents !== "number" || lineTotalCents < 0) {
        throw new Error("Current Square order contains an invalid line item");
      }

      const catalogId = line.catalog_object_id ?? null;
      const catalog = catalogId ? catalogById.get(catalogId) : undefined;

      const { squareItemId, squareVariationId, productId } = resolveSquareProduct(catalogId, catalog, productBySquareToken);
      if (!productId) {
        throw new Error("Current Square order contains a product without a valid current PJ/CNS mapping");
      }

      const cnsData = lookupCnsProduct(slugByProductId.get(productId) ?? null, tokenByProduct.get(productId) ?? null);
      normalizedLines.push({
        product_id: productId,
        square_catalog_object_id: catalogId,
        square_item_id: squareItemId,
        square_variation_id: squareVariationId,
        square_line_item_uid: line.uid,
        cns_slug_snapshot: slugByProductId.get(productId) ?? null,
        quantity,
        unit_amount: typeof line.base_price_money?.amount === "number" ? line.base_price_money.amount / 100 : null,
        line_total_amount: lineTotalCents / 100,
        currency_code: line.total_money?.currency ?? order.total_money?.currency ?? "USD",
        pj_credits_rate_snapshot: cnsData.pj_credits_rate_snapshot,
        classification_snapshot: cnsData.classification_snapshot,
        source_product_snapshot: {
          square_name: line.name ?? null,
          square_variation_name: line.variation_name ?? null,
          catalog_object_id: catalogId,
          catalog_version: line.catalog_version ?? null,
          mapping_status: "mapped",
        },
      });
    }

    if (normalizedLines.length === 0) throw new Error("Current Square order has no mapped PJ product lines");

    const totalAmountCents = order.total_money?.amount;
    if (typeof totalAmountCents !== "number" || totalAmountCents < 0) {
      throw new Error("Square order total is invalid");
    }

    const { data: run, error: runError } = await admin
      .from("purchase_import_runs")
      .insert({
        customer_id: customerId,
        import_mode: sourceMode,
        status: "running",
        square_customer_ids: candidateSquareCustomerIds,
      })
      .select("id")
      .single();

    if (runError || !run) throw new Error("Unable to start current transaction intake run");
    runId = run.id;

    const destination = shippingDestination(order);

    const { data: recorded, error: recordError } = await admin.rpc("record_square_purchase", {
      p_import_run_id: run.id,
      p_customer_id: customerId,
      p_square_customer_id: matchedSquareCustomerId,
      p_order: {
        square_order_id: order.id,
        square_payment_id: paymentIds.length === 1 ? paymentIds[0] : null,
        square_payment_ids: paymentIds,
        square_location_id: order.location_id ?? squareLocationId,
        total_amount: totalAmountCents / 100,
        currency_code: order.total_money?.currency ?? "USD",
        completed_at: order.closed_at ?? order.updated_at ?? null,
        square_created_at: order.created_at ?? null,
        square_updated_at: order.updated_at ?? null,
        source_channel: sourceMode,
        ...destination,
      },
      p_lines: normalizedLines,
    });

    if (recordError) throw new Error("Atomic purchase record failed: " + recordError.message);
    if (recorded?.result === "conflict") {
      await admin.from("purchase_import_runs").update({
        status: "blocked",
        transactions_seen: 1,
        transactions_blocked: 1,
        completed_at: new Date().toISOString(),
        error_summary: "Square transaction ownership conflict",
      }).eq("id", run.id);
      return json({ status: "blocked", reason: "transaction_owned_by_another_customer" }, 409);
    }

    const purchaseId = recorded?.purchase_id;
    if (typeof purchaseId !== "string") throw new Error("Purchase recorder did not return a purchase ID");
    await recordPassengerMerchandiseEvidence(admin, purchaseId, order.line_items ?? []);
    await recordPurchaseClockEvidence(admin, purchaseId, order, payment ? [payment] : [], paymentIds,
      async (id) => (await squareGet("/v2/payments/" + encodeURIComponent(id), squareToken))?.payment);

    // The reward is spent ONLY after the existing verified importer has attached
    // the purchase and recorded its free-line exclusion evidence. No browser
    // confirmation action, secondary Square checkout or second payment verifier.
    if (verifiedRewardRow !== null) {
      const {data: redeemed, error: redeemError} = await admin.rpc(
        "pj_review_reward_finalize_verified_order", {
          p_customer_id: customerId,
          p_row_number: verifiedRewardRow,
          p_square_order_id: order.id,
        });
      if (redeemError || redeemed !== true) {
        throw new Error("Review reward could not be finalized from the verified purchase");
      }
    }

    if (loyaltyBinding) {
      const {data:settled,error:settleError} = await admin.rpc("pj_loyalty_settle_verified_order",{
        p_purchase_id:purchaseId,p_square_order_id:order.id,
        p_reward_line_uid:loyaltyRewardLineUid,
      });
      if (settleError || settled?.committed !== true ||
          settled.delivery_state !== "fulfilled_in_order")
        throw new Error("Loyalty reward settlement requires reconciliation");
    }
    await admin.from("purchase_import_runs").update({
      status: "succeeded",
      transactions_seen: 1,
      transactions_inserted: recorded?.result === "inserted" ? 1 : 0,
      transactions_refreshed: recorded?.result === "refreshed" ? 1 : 0,
      transactions_failed: 0,
      completed_at: new Date().toISOString(),
      error_summary: null,
    }).eq("id", run.id);

    return json({
      status: "succeeded",
      result: recorded?.result,
      purchase_id: purchaseId,
      customer_id: customerId,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    if (runId) {
      await admin.from("purchase_import_runs").update({
        status: "failed",
        transactions_seen: 1,
        transactions_failed: 1,
        completed_at: new Date().toISOString(),
        error_summary: message,
      }).eq("id", runId);
    }

    return json({ error: "Current Square transaction intake failed", detail: message }, 502);
  }
});
