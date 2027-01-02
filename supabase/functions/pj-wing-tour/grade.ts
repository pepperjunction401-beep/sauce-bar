// The Head Pepper's Wing Card. One definition drives the form, the checks and the grade.
// Everyone starts at 90. A plus is worth 3, a minus costs 4. Held between 70 (C) and 100.
export type Card = Record<string, unknown>;
type Option = { value: string; side?: string; points: number };
export type Question = { id: string; label: string; hint?: string; only?: string[]; options: Option[] };
const PLUS = 3, MINUS = -4;
const plus = (value: string): Option => ({ value, points: PLUS });
const zero = (value: string): Option => ({ value, points: 0 });
const minus = (value: string): Option => ({ value, points: MINUS });

export const BONE = ["Bone in", "Boneless"];
export const COOK = ["Fried", "Baked", "Smoked", "Other"];
export const GRADED: Question[] = [
  { id: "skinCrisp", label: "Skin", hint: "Taste the crispness.", only: ["Fried", "Baked"], options: [plus("Crispy"), zero("Medium"), minus("Not crispy")] },
  { id: "skinSmoked", label: "Skin", only: ["Smoked"], options: [plus("Crispy"), zero("Soft"), minus("Rubbery")] },
  { id: "wing", label: "The wing", options: [plus("Juicy"), zero("Between"), minus("Dry")] },
  { id: "alone", label: "On its own, no sauce", options: [plus("Stands alone"), zero("Fine"), minus("Needs help")] },
  { id: "advertised", label: "As advertised?", options: [zero("Yes"), minus("No")] },
  { id: "coated", label: "Coated", options: [minus("Skimpy"), plus("Perfect"), minus("Heavy")] },
  { id: "flavor", label: "Sauce or rub flavor", options: [plus("Epic"), zero("Fine"), minus("Misses")] },
  { id: "sauceMade", label: "Wing sauce", options: [plus("House made"), zero("From a jar"), zero("Not sure")] },
  { id: "dipMade", label: "Blue cheese and ranch", options: [plus("House made"), zero("From a jar"), zero("Not sure")] },
];
export const OFFERS = ["Sauces", "Dry rubs"];
export const COUNT = ["1–5", "6–10", "11–15", "16–20", "21+"];
export const WING_NIGHT = ["No", "Yes", "Not sure"];
export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const FORM = { bone: BONE, cook: COOK, graded: GRADED.map((q) => ({ id: q.id, label: q.label, hint: q.hint, only: q.only, options: q.options.map((o) => o.value) })), offers: OFFERS, count: COUNT, wingNight: WING_NIGHT, days: DAYS };

export function letter(score: number): string {
  return score >= 97 ? "A+" : score >= 90 ? "A" : score >= 87 ? "B+" : score >= 80 ? "B" : score >= 77 ? "C+" : "C";
}
const applies = (q: Question, cook: unknown) => !q.only || q.only.includes(String(cook));

// Returns a clean card holding only known answers, or null if anything is not an allowed answer.
export function cleanCard(raw: unknown): Card | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const a = raw as Card, out: Card = {};
  const pick = (key: string, allowed: string[]): boolean => {
    const v = a[key];
    if (v === undefined || v === null || v === "") return true;
    if (typeof v !== "string" || !allowed.includes(v)) return false;
    out[key] = v; return true;
  };
  if (!pick("bone", BONE)) return null;
  if (out.bone === "Boneless") return out; // Boneless shuts the card down.
  if (!pick("cook", COOK)) return null;
  for (const q of GRADED) if (applies(q, out.cook) && !pick(q.id, q.options.map((o) => o.value))) return null;
  if (!pick("count", COUNT) || !pick("wingNight", WING_NIGHT)) return null;
  if (a.offers !== undefined) {
    if (!Array.isArray(a.offers) || a.offers.some((x) => !OFFERS.includes(x as string))) return null;
    out.offers = OFFERS.filter((x) => (a.offers as unknown[]).includes(x));
  }
  if (out.wingNight === "Yes") {
    if (!pick("wingNightDay", DAYS)) return null;
    if (typeof a.wingNightPrice === "string" && a.wingNightPrice.trim()) out.wingNightPrice = a.wingNightPrice.trim().slice(0, 60);
  }
  return out;
}
export function gradeCard(card: Card): { score: number; grade: string } | null {
  if (card.bone !== "Bone in" || !card.cook) return null;
  let score = 90;
  for (const q of GRADED) {
    if (!applies(q, card.cook)) continue;
    const chosen = q.options.find((o) => o.value === card[q.id]);
    if (!chosen) return null; // Unfinished card: saved, not graded.
    score += chosen.points;
  }
  score = Math.max(70, Math.min(100, score));
  return { score, grade: letter(score) };
}
// Straight-line distance in feet.
export function feetBetween(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = Math.PI / 180, dLat = (bLat - aLat) * r, dLng = (bLng - aLng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 20902231 * Math.asin(Math.sqrt(h)));
}
