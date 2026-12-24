import { db } from './db';
import { deliver, outage } from './mail';
// Sends the messages the provider could not take before (lib/mail.ts). Runs every minute (instrumentation.ts).
export async function drainMailQueue() {
  const now = new Date();
  const gone = await db.mailQueue.deleteMany({ where: { expiresAt: { lt: now } } });
  if (gone.count) console.error('[mail] gave up on', gone.count, 'kept messages');
  for (const m of await db.mailQueue.findMany({ where: { nextAt: { lte: now } }, orderBy: { id: 'asc' }, take: 20 })) {
    // claim: during a deploy two servers run for a moment, only one sends
    const wait = Math.min(2 ** m.tries, 15) * 60_000;
    const mine = await db.mailQueue.updateMany({ where: { id: m.id, tries: m.tries }, data: { tries: m.tries + 1, nextAt: new Date(Date.now() + wait) } });
    if (!mine.count) continue;
    const r = await deliver(m.to, m.subject, m.html, m.text).catch((e) => ({ ok: false, status: 0, error: String(e) }));
    if (r.ok) { await db.mailQueue.deleteMany({ where: { id: m.id } }); console.log('[mail] kept message', m.id, 'sent, try', m.tries + 1); continue; }
    if (!outage(r)) { await db.mailQueue.deleteMany({ where: { id: m.id } }); console.error('[mail] kept message', m.id, 'refused', r.status); continue; }
    console.warn('[mail] kept message', m.id, 'still waiting, try', m.tries + 1, r.status); break; // still down: no point in trying the rest
  }
}
