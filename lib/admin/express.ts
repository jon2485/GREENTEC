import { db } from '../db';
// Orders shipped by express courier stand out wherever the admin shows an order (owner 2026-12-24).
// Express = a shipping method whose name says so ("דואר אקספרס (שליחים)"), so a renamed or added method keeps working.
export const isExpress = (name?: string | null) => /אקספרס|express/i.test(name || '');
export async function expressIds() { return new Set((await db.shippingMethod.findMany({ select: { id: true, name: true } })).filter((m) => isExpress(m.name)).map((m) => m.id)); }
export const EXPRESS_TAG = '<span class="adm-express"><i class="icon-rocket" aria-hidden="true"></i> משלוח אקספרס</span>';
export const expressTag = (ids: Set<number>, o: { shippingMethodId?: number | null }) => (o.shippingMethodId && ids.has(o.shippingMethodId) ? ' ' + EXPRESS_TAG : '');
