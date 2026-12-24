// Shipping rules as on the legacy site (UPME):
// - a method is offered only for the countries in its list (codes like "IL"; empty = all countries)
// - fixed price when the method has one; a method without a price is priced by the cart's weight
//   (legacy "משקלים" tab: from–to kg → price; above the last tier the last tier's price applies)
// - "חינם מעל" (free over) applies when set above 0, and only ABOVE the sum: a cart of exactly ₪150 pays (owner 2026-12-24)
export type Tier = { from: number; upTo: number; price: number };

export const ISRAEL = 'IL';

export function tiersOf(m: { weights?: string | null }): Tier[] {
  try {
    const a = JSON.parse(m.weights || '[]');
    return Array.isArray(a) ? a.map((t: any) => ({ from: Number(t.from) || 0, upTo: Number(t.upTo), price: Number(t.price) })).filter((t) => t.upTo > 0 && t.price >= 0).sort((x, y) => x.upTo - y.upTo) : [];
  } catch { return []; }
}

export function countriesOf(m: { countries?: string | null }): string[] {
  return String(m.countries || '').split(',').map((s) => s.trim()).filter(Boolean).map((c) => (c === 'ישראל' ? ISRAEL : c.toUpperCase()));
}

export const offeredIn = (m: { countries?: string | null }, country: string) => { const c = countriesOf(m); return !c.length || c.includes(country); };

/** Price of a method for this cart. `weightKg` = total weight of the shipped items. */
export function methodPrice(m: { price: any; freeFrom: any; weights?: string | null }, subtotal: number, weightKg: number) {
  const tiers = tiersOf(m);
  let price = Number(m.price) || 0;
  const byWeight = !price && tiers.length > 0;
  if (byWeight) price = (tiers.find((t) => weightKg <= t.upTo + 1e-9) || tiers[tiers.length - 1]).price;
  const freeFrom = m.freeFrom != null && Number(m.freeFrom) > 0 ? Number(m.freeFrom) : null;
  return { price: freeFrom != null && Math.round(subtotal * 100) > Math.round(freeFrom * 100) ? 0 : price, base: price, byWeight, freeFrom };
}
