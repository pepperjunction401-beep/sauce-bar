// Pepper Junction Wing Tour — owner-only prototype.
// Same owner check as pj-owner-dashboard: verified JWT, exact owner UUID and owner email.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.83.0";
import { cleanCard, feetBetween, FORM, gradeCard } from "./grade.ts";
const OWNER_EMAIL = "john@pepperjunction401.com";
const CHECK_IN_FEET = 500;      // How close the phone has to be.
const WORST_ACCURACY_FEET = 1500; // A vaguer fix than this can't confirm anything.
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,apikey,content-type,x-client-info", "access-control-allow-methods": "POST,OPTIONS", "cache-control": "no-store", "content-type": "application/json" };
function reply(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: cors }); }
function key(): string | undefined { try { const o = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); return typeof o.default === "string" ? o.default : undefined; } catch { return undefined; } }
const VISIT = "stop_slug,checked_in_at,location_verified,distance_ft,card,notes,score,grade,updated_at";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ error: "METHOD_NOT_ALLOWED" }, 405);
  const url = Deno.env.get("SUPABASE_URL"), secret = key();
  const ownerId = url?.includes("cdbenwthxhypuuipyjlv.supabase.co") ? "60e36cd4-50aa-452e-b1cc-f3060ac32952"
    : url?.includes("slubpfmpjgoupujptayy.supabase.co") ? Deno.env.get("PJ_REVIEW_OWNER_USER_ID") : undefined;
  if (!url || !secret || !ownerId) return reply({ error: "NOT_CONFIGURED" }, 503);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "").trim();
  if (!token) return reply({ error: "SIGN_IN_REQUIRED" }, 401);
  const admin = createClient(url, secret, { auth: { persistSession: false } });
  const { data: identity, error: authError } = await admin.auth.getUser(token);
  const owner = identity?.user;
  if (authError || !owner || !owner.email_confirmed_at) return reply({ error: "SIGN_IN_REQUIRED" }, 401);
  if (owner.id !== ownerId || String(owner.email || "").toLowerCase() !== OWNER_EMAIL) return reply({ error: "FORBIDDEN" }, 403);

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return reply({ error: "BAD_REQUEST" }, 400);

  if (body.action === "load") {
    const [stops, visits] = await Promise.all([
      admin.from("pj_wing_stops").select("slug,name,address,town,state,lat,lng,phone,instagram,coupon_rule,roaming").eq("active", true).order("name"),
      admin.from("pj_wing_visits").select(VISIT).eq("user_id", owner.id),
    ]);
    if (stops.error || visits.error) return reply({ error: "UNAVAILABLE" }, 503);
    return reply({ ok: true, stops: stops.data, visits: visits.data, form: FORM, checkInFeet: CHECK_IN_FEET });
  }

  if (typeof body.slug !== "string") return reply({ error: "BAD_REQUEST" }, 400);
  const { data: stop, error: stopError } = await admin.from("pj_wing_stops").select("slug,lat,lng,roaming").eq("slug", body.slug).eq("active", true).maybeSingle();
  if (stopError) return reply({ error: "UNAVAILABLE" }, 503);
  if (!stop) return reply({ error: "UNKNOWN_STOP" }, 404);

  if (body.action === "checkin") {
    const row: Record<string, unknown> = { user_id: owner.id, stop_slug: stop.slug };
    if (!stop.roaming) {
      const { lat, lng, accuracy } = body;
      if (![lat, lng, accuracy].every((n) => typeof n === "number" && Number.isFinite(n)) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || accuracy < 0) return reply({ error: "LOCATION_REQUIRED" }, 400);
      const accuracyFt = Math.round(accuracy * 3.28084), distance = feetBetween(lat, lng, stop.lat, stop.lng);
      if (accuracyFt > WORST_ACCURACY_FEET) return reply({ error: "LOCATION_TOO_VAGUE", accuracyFt }, 422);
      if (distance > CHECK_IN_FEET) return reply({ error: "TOO_FAR", distanceFt: distance, checkInFeet: CHECK_IN_FEET }, 422);
      Object.assign(row, { location_verified: true, distance_ft: distance, accuracy_ft: accuracyFt });
    }
    // A second tap never resets the first check-in.
    const { error } = await admin.from("pj_wing_visits").upsert(row, { onConflict: "user_id,stop_slug", ignoreDuplicates: true });
    if (error) return reply({ error: "UNAVAILABLE" }, 503);
  } else if (body.action === "save") {
    const card = cleanCard(body.card);
    if (!card || typeof body.notes !== "string" || body.notes.length > 2000) return reply({ error: "BAD_CARD" }, 400);
    const result = gradeCard(card);
    const { data, error } = await admin.from("pj_wing_visits")
      .update({ card, notes: body.notes, score: result?.score ?? null, grade: result?.grade ?? null, updated_at: new Date().toISOString() })
      .eq("user_id", owner.id).eq("stop_slug", stop.slug).select("stop_slug");
    if (error) return reply({ error: "UNAVAILABLE" }, 503);
    if (!data?.length) return reply({ error: "CHECK_IN_FIRST" }, 409);
  } else if (body.action === "remove") {
    const { error } = await admin.from("pj_wing_visits").delete().eq("user_id", owner.id).eq("stop_slug", stop.slug);
    if (error) return reply({ error: "UNAVAILABLE" }, 503);
    return reply({ ok: true, visit: null });
  } else return reply({ error: "UNKNOWN_ACTION" }, 400);

  const { data: visit, error } = await admin.from("pj_wing_visits").select(VISIT).eq("user_id", owner.id).eq("stop_slug", stop.slug).maybeSingle();
  return error || !visit ? reply({ error: "UNAVAILABLE" }, 503) : reply({ ok: true, visit });
});
