import { db } from './db';

// supplier activity log (admin dashboard → "הספקים – כניסות וצפייה במכירות"). Only suppliers (type 50 / 80) are logged.
const recent = new Map<string, { t: number; row: number }>();
export const isVendorType = (t?: number | null) => t === 50 || t === 80;

export async function logActivity(userId: number, kind: 'login' | 'visit' | 'sales', throttleMin = 0) {
  const k = `${userId}:${kind}`, now = Date.now();
  const last = recent.get(k);
  if (throttleMin && last && last.t > now - throttleMin * 60e3) { // a refresh of the same page is one visit, but he has seen what was sold meanwhile
    if (kind === 'sales' && last.row) try { await db.userActivity.update({ where: { id: last.row }, data: { at: new Date() } }); } catch { /* ignore */ }
    return;
  }
  const entry = { t: now, row: 0 }; recent.set(k, entry);
  try { entry.row = (await db.userActivity.create({ data: { userId, kind } })).id; } catch { /* never block the page */ }
}

export async function logLogin(userId: number) {
  try { const u = await db.user.findUnique({ where: { id: userId }, select: { type: true } }); if (isVendorType(u?.type)) await logActivity(userId, 'login'); } catch { /* ignore */ }
}
