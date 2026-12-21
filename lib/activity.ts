import { db } from './db';

// supplier activity log (admin dashboard → "הספקים – כניסות וצפייה במכירות"). Only suppliers (type 50 / 80) are logged.
const recent = new Map<string, number>();
export const isVendorType = (t?: number | null) => t === 50 || t === 80;

export async function logActivity(userId: number, kind: 'login' | 'visit' | 'sales', throttleMin = 0) {
  const k = `${userId}:${kind}`, now = Date.now();
  if (throttleMin && (recent.get(k) || 0) > now - throttleMin * 60e3) return; // a refresh of the same page is one visit
  recent.set(k, now);
  try { await db.userActivity.create({ data: { userId, kind } }); } catch { /* never block the page */ }
}

export async function logLogin(userId: number) {
  try { const u = await db.user.findUnique({ where: { id: userId }, select: { type: true } }); if (isVendorType(u?.type)) await logActivity(userId, 'login'); } catch { /* ignore */ }
}
