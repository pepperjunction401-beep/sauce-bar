// Run: deno run release_check.ts   (no network, no database)
import { releasePriorLoyaltyCheckout as release } from "../../supabase/functions/_shared/loyalty-checkout-release.ts";
const err = (status: number) => Object.assign(new Error("sq"), { status });
type W = { row: any; order: any; deleteWorks?: boolean; deleteThrows?: number; getThrows?: number; putThrows?: number; putWorks?: boolean; payDuring?: "delete" | "put"; voidFails?: boolean; dbDown?: boolean };
function world(w: W) {
  const log: string[] = [];
  const pay = () => { w.order.state = "OPEN"; w.order.tenders = [{ id: "T" }]; w.order.version++; };
  const square = async (m: string, p: string, b?: any) => {
    log.push(m);
    if (m === "GET") { if (w.getThrows) throw err(w.getThrows); if (!w.order) throw err(404); return { order: structuredClone(w.order) }; }
    if (m === "DELETE") { if (w.payDuring === "delete") { pay(); return {}; } if (w.deleteThrows) throw err(w.deleteThrows); if (w.deleteWorks !== false && w.order) w.order.state = "CANCELED"; return {}; }
    if (w.payDuring === "put") pay();
    if (w.putThrows || b.order.version !== w.order.version) throw err(w.putThrows ?? 409);
    if (w.putWorks !== false) w.order.state = "CANCELED"; return {};
  };
  const q: any = { select: () => q, eq: () => q, in: () => q, maybeSingle: async () => w.dbDown ? { data: null, error: {} } : { data: w.row && ["creating", "opened"].includes(w.row.state) ? { ...w.row } : null, error: null } };
  const admin = { from: () => q, rpc: async (_: string, a: any) => { log.push("VOID"); if (w.voidFails || w.row.square_order_id !== a.p_square_order_id) return { data: false, error: null }; w.row.state = "voided"; return { data: true, error: null }; } };
  return { log, run: () => release(admin, square, "C") };
}
const opened = () => ({ checkout_request_id: "req-1", square_order_id: "O", square_payment_link_id: "L", state: "opened" });
const draft = () => ({ id: "O", location_id: "LOC", state: "DRAFT", version: 1, fulfillments: [{ uid: "F" }] });
const cases: [string, W, string, string][] = [
  ["nothing pending", { row: null, order: null }, "none", ""],
  ["walked away, came back", { row: opened(), order: draft() }, "released", "voided"],
  ["already canceled at Square", { row: opened(), order: { ...draft(), state: "CANCELED" } }, "released", "voided"],
  ["Square purged the old order", { row: opened(), order: null, deleteThrows: 404 }, "released", "voided"],
  ["old one was paid", { row: opened(), order: { ...draft(), state: "OPEN", tenders: [{}] } }, "paid", "opened"],
  ["old one paid and completed", { row: opened(), order: { ...draft(), state: "COMPLETED" } }, "paid", "opened"],
  ["paid at the same instant as cancel", { row: opened(), order: draft(), payDuring: "delete" }, "paid", "opened"],
  ["Square says OK but did not cancel", { row: opened(), order: draft(), deleteWorks: false }, "released", "voided"],
  ["same, and direct cancel ignored too", { row: opened(), order: draft(), deleteWorks: false, putWorks: false }, "unconfirmed", "opened"],
  ["same, and payment lands first", { row: opened(), order: draft(), deleteWorks: false, payDuring: "put" }, "unconfirmed", "opened"],
  ["Square down on read", { row: opened(), order: draft(), getThrows: 503 }, "unconfirmed", "opened"],
  ["Square down on cancel", { row: opened(), order: draft(), deleteThrows: 500 }, "unconfirmed", "opened"],
  ["database down", { row: opened(), order: draft(), dbDown: true }, "unconfirmed", "opened"],
  ["settled while we were canceling", { row: opened(), order: draft(), voidFails: true }, "unconfirmed", "opened"],
  ["link never finished being created", { row: { ...opened(), state: "creating", square_order_id: null, square_payment_link_id: null }, order: null }, "released", "voided"],
];
let bad = 0;
for (const [name, w, want, state] of cases) {
  const x = world(w), got = await x.run(), end = w.row?.state ?? "";
  const ok = got === want && end === state; if (!ok) bad++;
  console.log(ok ? "PASS" : "FAIL", name, "->", got, end, x.log.join(","));
}
console.log(bad ? bad + " FAILED" : "all " + cases.length + " passed"); if (bad) Deno.exit(1);
