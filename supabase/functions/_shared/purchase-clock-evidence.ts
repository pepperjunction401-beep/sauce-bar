// Shop O'Round the Clock purchase-time evidence (2026-12-23).
// Reads the moment the customer PAID, the Square product that took the payment and the
// billing ZIP. Never throws: a badge-evidence problem must not fail a purchase import.
type ClockPayment = {
  id?: string; order_id?: string; status?: string; created_at?: string;
  application_details?: { square_product?: string };
  billing_address?: { postal_code?: string; country?: string };
};
type ClockOrder = { id?: string; source?: { name?: string } };

export function earliestCompletedPayment(orderId: string | undefined, payments: ClockPayment[]): ClockPayment | null {
  const usable = payments.filter((p) =>
    p?.status === "COMPLETED" && !!p.created_at && !!orderId && p.order_id === orderId);
  usable.sort((a, b) => Date.parse(a.created_at!) - Date.parse(b.created_at!));
  return usable[0] ?? null;
}

export async function recordPurchaseClockEvidence(
  // deno-lint-ignore no-explicit-any
  admin: any,
  purchaseId: string,
  order: ClockOrder,
  knownPayments: ClockPayment[],
  paymentIds: string[],
  fetchPayment: (id: string) => Promise<ClockPayment | null | undefined>,
): Promise<void> {
  try {
    const { data: existing, error: existingError } = await admin
      .from("pj_purchase_clock_evidence").select("purchase_id").eq("purchase_id", purchaseId).maybeSingle();
    if (existingError) throw new Error(existingError.message);
    if (existing) return; // Locked once. Shipping or closing an order never changes it.
    const payments = [...knownPayments];
    for (const id of paymentIds) {
      if (payments.some((p) => p?.id === id)) continue;
      const fetched = await fetchPayment(id);
      if (fetched) payments.push(fetched);
    }
    const payment = earliestCompletedPayment(order.id, payments);
    if (!payment) return;
    const { error } = await admin.rpc("pj_record_purchase_clock_evidence", {
      p_purchase_id: purchaseId,
      p_paid_at: payment.created_at,
      p_square_product: payment.application_details?.square_product ?? null,
      p_order_source: order.source?.name ?? null,
      p_billing_zip: payment.billing_address?.postal_code ?? null,
      p_billing_country: payment.billing_address?.country ?? null,
    });
    if (error) throw new Error(error.message);
  } catch (error) {
    console.error("Shop O'Round purchase-time evidence not recorded", purchaseId,
      error instanceof Error ? error.message : String(error));
  }
}
