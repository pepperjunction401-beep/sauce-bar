// Releases a customer's earlier, unpaid Loyalty Bridge checkout so a new one
// can open. Never touches credits. The old checkout is released only after
// Square itself shows the order CANCELED (or no longer existing).
type SquareCall = (method: string, path: string, body?: unknown) => Promise<any>;
export type ReleaseResult = "none" | "released" | "paid" | "unconfirmed";

async function readOrder(square: SquareCall, orderId: string): Promise<any | null> {
  try {
    const order = (await square("GET", "/v2/orders/" + encodeURIComponent(orderId)))?.order;
    if (order?.id !== orderId) throw new Error("Square order response mismatch");
    return order;
  } catch (error) {
    if (Number((error as any)?.status) === 404) return null;
    throw error;
  }
}

const canceled = (order: any | null) => order === null || order.state === "CANCELED";
const paid = (order: any | null) => order !== null &&
  (order.state === "COMPLETED" || (order.tenders ?? []).length > 0);

export async function releasePriorLoyaltyCheckout(
  admin: any, square: SquareCall, customerId: string,
): Promise<ReleaseResult> {
  const { data: prior, error } = await admin.from("pj_loyalty_order_bindings")
    .select("checkout_request_id,square_order_id,square_payment_link_id,state")
    .eq("customer_id", customerId).in("state", ["creating", "opened"]).maybeSingle();
  if (error) return "unconfirmed";
  if (!prior) return "none";

  if (prior.state === "opened") {
    try {
      let order = await readOrder(square, prior.square_order_id);
      if (paid(order)) return "paid";
      // Delete the page even if the order is already gone.
      try {
        await square("DELETE", "/v2/online-checkout/payment-links/" +
          encodeURIComponent(prior.square_payment_link_id));
      } catch (deleteError) {
        if (Number((deleteError as any)?.status) !== 404) throw deleteError;
      }
      // Square can answer OK without canceling. Only the order itself counts.
      order = await readOrder(square, prior.square_order_id);
      if (paid(order)) return "paid";
      if (!canceled(order)) {
        // The version makes Square refuse this if a payment got in first.
        await square("PUT", "/v2/orders/" + encodeURIComponent(prior.square_order_id), {
          order: {
            location_id: order.location_id, version: order.version, state: "CANCELED",
            fulfillments: (order.fulfillments ?? []).map((f: any) => ({ uid: f.uid, state: "CANCELED" })),
          },
        });
        order = await readOrder(square, prior.square_order_id);
        if (paid(order)) return "paid";
        if (!canceled(order)) return "unconfirmed";
      }
    } catch (squareError) {
      console.error("Prior Loyalty checkout could not be confirmed canceled",
        prior.square_order_id, (squareError as any)?.status ?? squareError);
      return "unconfirmed";
    }
  }

  const { data: voided, error: voidError } = await admin.rpc("pj_loyalty_void_unpaid_binding", {
    p_request_id: prior.checkout_request_id, p_customer_id: customerId,
    p_square_order_id: prior.square_order_id,
  });
  return !voidError && voided === true ? "released" : "unconfirmed";
}
