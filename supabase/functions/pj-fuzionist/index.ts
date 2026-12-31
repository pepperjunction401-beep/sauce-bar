// Pepper Junction: the Fuzionist's connection.
// The page sends what the customer typed; this asks Claude Haiku and sends back his words,
// the bottles to put on the shelf and any recipe he handed over.
// Key: the FUZIONIST_ANTHROPIC_KEY secret (its own workspace, with its own monthly limit).
// Nothing a customer types is stored. Visits are counted by a scrambled address, only to keep a lid on use.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { moment, shop, TOOLS, useTool } from "./fuzionist.js";

const CATALOG = "https://pepperjunction401.com/data/Database_Pepper_Junction.json";
const ALLOWED = [/^https:\/\/(www\.)?pepperjunction401\.com$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
const MODEL = "claude-haiku-5-5";
const PER_MINUTE = 12, PER_DAY = 150, PER_MONTH = 4000, OWNER_TRIES = 20;
const MAX_TEXT = 300, MAX_ROUNDS = 6, WAIT = 40000, OWNER_HOURS = 3;
const BUSY = "Give me a minute, I\u2019ve got a full bar tonight. Try me again shortly.";
const LOST = "I lost my train of thought there. Say that one more time?";

const CLAIM = /\b(i am|i'm|im|this is|it is|it's) (the |your )?(owner|boss)\b(?! of an?\b)|\bi own (this|the) (place|shop|store|joint|bar|car|website|site|business)\b|\b(i am|i'm|im|this is|it is|it's) (the )?(head )?pepper\b(?! junction)/i;

let kept: { shop: ReturnType<typeof shop>; at: number } | null = null;
const recent = new Map<string, number[]>();

function cors(origin: string | null) {
  const ok = !!origin && ALLOWED.some((r) => r.test(origin));
  return { "access-control-allow-origin": ok ? origin! : "https://pepperjunction401.com", "access-control-allow-headers": "apikey,authorization,content-type,x-client-info", "access-control-allow-methods": "POST, OPTIONS", "vary": "Origin", "content-type": "application/json", "cache-control": "no-store" };
}

async function theShop() {
  if (kept && Date.now() - kept.at < 10 * 60 * 1000) return kept.shop;
  try {
    const res = await fetch(CATALOG, { cache: "no-store" });
    if (!res.ok) throw new Error("catalog " + res.status);
    kept = { shop: shop(await res.json()), at: Date.now() };
  } catch (e) { if (!kept) throw e; }
  return kept!.shop;
}

function databaseKey(): string {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default; if (typeof k === "string") return k; } catch { /* older setting below */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}
async function ask<T>(fn: string, body: unknown): Promise<T> {
  const key = databaseKey();
  const res = await fetch(new URL("/rest/v1/rpc/" + fn, Deno.env.get("SUPABASE_URL")!), { method: "POST", headers: { apikey: key, ...(key.startsWith("eyJ") ? { authorization: "Bearer " + key } : {}), "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(fn + " " + res.status);
  return await res.json();
}

const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sign(t: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode("pj-fuzionist:" + databaseKey()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", k, enc.encode(t)));
}
type Step = "name" | "full" | "owner";
async function makePass(step: Step, visitor: string) {
  const body = step + "." + (Date.now() + (step === "owner" ? OWNER_HOURS * 3600000 : 5 * 60000));
  return body + "." + await sign(body + "." + visitor);
}
async function readPass(pass: unknown, visitor: string): Promise<Step | null> {
  if (typeof pass !== "string" || pass.length > 200) return null;
  const [step, until, sig] = pass.split(".");
  if (!sig || Number(until) < Date.now() || sig !== await sign(step + "." + until + "." + visitor)) return null;
  return step as Step;
}

type Block = { type: string; text?: string; id?: string; name?: string; input?: unknown };
type Tray = { out: unknown[]; shelf: { slug: string }[] | null; recipes: { title: string; url: string }[] };

async function think(s: ReturnType<typeof shop>, question: string, tray: Tray) {
  const key = Deno.env.get("FUZIONIST_ANTHROPIC_KEY");
  if (!key) throw new Error("no key");
  const messages: { role: string; content: unknown }[] = [{ role: "user", content: question }];
  const until = Date.now() + WAIT, used = { in: 0, out: 0, kept: 0 };
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: AbortSignal.timeout(Math.max(1000, until - Date.now())),
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 1500, system: [{ type: "text", text: s.known, cache_control: { type: "ephemeral" } }], tools: TOOLS, ...(round === MAX_ROUNDS - 1 ? { tool_choice: { type: "none" } } : {}), messages }),
    });
    if (!res.ok) { const t = (await res.text()).slice(0, 300); console.error("fuzionist claude", res.status, t); throw Object.assign(new Error("claude " + res.status), { status: res.status, detail: t }); }
    const data = await res.json(), blocks: Block[] = data.content || [];
    used.in += data.usage?.input_tokens || 0; used.out += data.usage?.output_tokens || 0; used.kept += data.usage?.cache_read_input_tokens || 0;
    const calls = blocks.filter((b) => b.type === "tool_use");
    if (!calls.length) {
      const words = blocks.filter((b) => b.type === "text").map((b) => b.text).join(" ").replace(/\*\*?|__|^#+ /gm, "").replace(/[ \t]+/g, " ").trim();
      if (!words) throw new Error("empty");
      return { words, model: data.model, used, rounds: round + 1 };
    }
    messages.push({ role: "assistant", content: blocks });
    messages.push({ role: "user", content: calls.map((c) => ({ type: "tool_result", tool_use_id: c.id, content: JSON.stringify(useTool(s, c.name!, c.input, tray)) })) });
  }
  throw new Error("too many look-ups");
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  const reply = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return reply({ error: "METHOD_NOT_ALLOWED" }, 405);
  try {
    const raw = await req.text();
    if (raw.length > 20000) return reply({ error: "TOO_LONG" }, 413);
    let body: Record<string, unknown> = {};
    try { body = JSON.parse(raw) || {}; } catch { return reply({ error: "BAD_REQUEST" }, 400); }
    const text = typeof body.text === "string" ? body.text.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT) : "";
    if (!text) return reply({ error: "EMPTY" }, 400);

    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
    const visitor = (await sign("visitor:" + ip)).slice(0, 24);
    const now = Date.now(), list = (recent.get(visitor) || []).filter((t) => now - t < 60000);
    list.push(now); recent.set(visitor, list); if (recent.size > 2000) recent.clear();
    if (list.length > PER_MINUTE) return reply({ say: BUSY, busy: true }, 429);

    /* Is it really Pepper? His answers are kept, scrambled, in a private table. They are never in this file or in what the Fuzionist reads. */
    const pass = await readPass(body.pass, visitor);
    let owner = pass === "owner", proved = false;
    if (pass === "name" || pass === "full") {
      const right = await ask<boolean>("pj_fuzionist_owner_check", { p_step: pass, p_answer: text });
      if (right && pass === "name") return reply({ say: await ask<string>("pj_fuzionist_owner_line", {}), pass: await makePass("full", visitor), forget: true });
      if (right) owner = proved = true;
    } else if (!owner && CLAIM.test(text.replace(/\u2019/g, "'"))) {
      if (await ask<boolean>("pj_fuzionist_take", { p_key: "owner:" + visitor, p_day: OWNER_TRIES, p_month: 1000000 })) return reply({ say: "What is your name?", pass: await makePass("name", visitor) });
    }

    if (!await ask<boolean>("pj_fuzionist_take", { p_key: visitor, p_day: PER_DAY, p_month: PER_MONTH })) return reply({ say: BUSY, busy: true }, 429);

    const s = await theShop();
    const out = (Array.isArray(body.out) ? body.out : []).slice(0, 70).map((x) => s.by.get(String(x))).filter(Boolean);
    const zone = Array.isArray(body.heat) ? body.heat.map(Number) : [];
    const heat = zone.length === 2 && zone.every((n) => Number.isInteger(n) && n >= 1 && n <= 12) ? zone : null;
    const talk = (Array.isArray(body.talk) ? body.talk : []).slice(-8).map((t) => ({ me: !!t?.me, text: String(t?.text || "").replace(/[<>]/g, " ").slice(0, t?.me ? 900 : MAX_TEXT) })).filter((t) => t.text);
    const tray: Tray = { out, shelf: null, recipes: [] };
    const r = await think(s, moment({ out, heat, talk, text, owner, proved }), tray);
    console.log("fuzionist", r.model, JSON.stringify(r.used), "rounds", r.rounds);
    return reply({ say: r.words, shelf: tray.shelf ? tray.shelf.map((p) => p.slug) : null, recipes: tray.recipes.map((x) => ({ title: x.title, url: x.url })), pass: owner ? await makePass("owner", visitor) : null, forget: proved || undefined, model: r.model });
  } catch (e) {
    const err = e as { status?: number; detail?: string };
    console.error("fuzionist", String(e));
    if (err.status === 429 || err.status === 529 || /usage limit|spend|credit/i.test(err.detail || "")) return reply({ say: BUSY, busy: true }, 429);
    return reply({ say: LOST, lost: true }, 503);
  }
});
