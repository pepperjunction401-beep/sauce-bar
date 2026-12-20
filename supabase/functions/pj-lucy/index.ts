// Pepper Junction — Lucy's operator (the Information line on the bar phone).
// Job: read a visitor's typed question and pick which of Lucy's RECORDED answers fits.
// It never writes or speaks an answer of its own. Nothing fits -> "pay-grade" (her
// "above my pay grade" clip). Only questions that end in pay-grade are logged, as text
// only, with nothing about who asked (Pepper's "unanswered question" log).
// Brain: Supabase's built-in gte-small model (no outside AI company, no key, no per-question bill).
// Clip list: the same lucy-clips.json the website uses, so there is one list to keep up to date.
// Added 2026-12-20.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CATALOG_URL = "https://pepperjunction401.com/assets/lucy/lucy-clips.json";
const ALLOWED = [/^https:\/\/(www\.)?pepperjunction401\.com$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
const MATCH_AT = 0.80;          // meaning-match needed to answer on its own
const KEYWORD_RESCUE = 2;       // ...or this many keyword hits for the same clip
const MAX_LEN = 300;
const PER_MINUTE = 20;          // questions per visitor per minute

type Clip = { id: string; title: string; desc: string; kw: string[] };

// deno-lint-ignore no-explicit-any
const model = new (globalThis as any).Supabase.ai.Session("gte-small");
let catalog: { clips: Clip[]; vecs: number[][]; at: number } | null = null;
const hits = new Map<string, number[]>();

function cors(origin: string | null) {
  const ok = !!origin && ALLOWED.some((r) => r.test(origin));
  return {
    "access-control-allow-origin": ok ? origin! : "https://pepperjunction401.com",
    "access-control-allow-headers": "apikey,authorization,content-type,x-client-info",
    "access-control-allow-methods": "POST, OPTIONS",
    "vary": "Origin",
    "content-type": "application/json",
    "cache-control": "no-store",
  };
}

async function embed(text: string): Promise<number[]> {
  return await model.run(text, { mean_pool: true, normalize: true }) as number[];
}
const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);

async function loadCatalog() {
  if (catalog && Date.now() - catalog.at < 10 * 60 * 1000) return catalog;
  const res = await fetch(CATALOG_URL, { cache: "no-store" });
  if (!res.ok) throw new Error("catalog " + res.status);
  const data = await res.json();
  const clips: Clip[] = data.clips.map((c: Clip) => ({ id: c.id, title: c.title, desc: c.desc, kw: c.kw || [] }));
  const vecs: number[][] = [];
  for (const c of clips) vecs.push(await embed(c.title + ". " + c.desc));
  catalog = { clips, vecs, at: Date.now() };
  return catalog;
}

function keywordHits(q: string, kw: string[]) {
  const t = " " + q.toLowerCase().replace(/[^a-z0-9@' -]+/g, " ") + " ";
  return kw.reduce((n, k) => n + (t.includes(" " + k.toLowerCase()) ? 1 : 0), 0);
}

function tooMany(ip: string) {
  const now = Date.now(), list = (hits.get(ip) || []).filter((t) => now - t < 60000);
  list.push(now); hits.set(ip, list);
  return list.length > PER_MINUTE;
}

function secretKey(): string | undefined {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    return typeof keys.default === "string" ? keys.default : undefined;
  } catch { return undefined; }
}

async function logMiss(question: string, best: string, score: number) {
  const url = Deno.env.get("SUPABASE_URL"), key = secretKey();
  if (!url || !key) return;
  try {
    await fetch(new URL("/rest/v1/pj_lucy_question_log", url), {
      method: "POST",
      headers: { apikey: key, "content-type": "application/json", prefer: "return=minimal" },
      body: JSON.stringify({ question, closest_clip: best, score }),
    });
  } catch { /* the log is best-effort; Lucy still answers */ }
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  const reply = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return reply({ error: "METHOD_NOT_ALLOWED" }, 405);

  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  if (tooMany(ip)) return reply({ clip: "pay-grade", reason: "slow-down" }, 429);

  let q = "";
  try { const body = await req.json(); q = typeof body?.q === "string" ? body.q : ""; } catch { /* empty */ }
  q = q.replace(/\s+/g, " ").trim().slice(0, MAX_LEN);
  if (q.length < 2) return reply({ clip: "pay-grade", reason: "empty" });

  try {
    const cat = await loadCatalog();
    const qv = await embed(q);
    let best = -1, bestScore = -1, bestKw = 0;
    cat.clips.forEach((c, i) => {
      const kw = keywordHits(q, c.kw);
      const score = dot(qv, cat.vecs[i]) + 0.03 * Math.min(kw, 3);
      if (score > bestScore) { best = i; bestScore = score; bestKw = kw; }
    });
    const clip = cat.clips[best];
    const answered = bestScore >= MATCH_AT || bestKw >= KEYWORD_RESCUE;
    if (!answered) await logMiss(q, clip.id, Math.round(bestScore * 1000) / 1000);
    return reply({ clip: answered ? clip.id : "pay-grade", score: Math.round(bestScore * 1000) / 1000 });
  } catch (e) {
    console.error("pj-lucy", e);
    return reply({ error: "SERVICE_UNAVAILABLE" }, 503);   // the website falls back to its own matching
  }
});
