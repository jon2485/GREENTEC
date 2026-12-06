// Admin only: a sample PDF of an order's חשבונית מס / קבלה (חשבונית ירוקה /documents/preview – nothing is issued or sent).
import { requireAdmin } from '@/lib/auth';
import { previewInvoice, invoiceMode } from '@/lib/greenInvoice';

export const dynamic = 'force-dynamic';
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return new Response('forbidden', { status: 403 });
  if (invoiceMode() === 'off') return new Response('חשבונית ירוקה לא מחוברת', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const { id } = await ctx.params;
  try {
    const b64 = await previewInvoice(Number(id));
    if (!b64) return new Response('לא התקבל קובץ', { status: 502, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    return new Response(Buffer.from(b64, 'base64'), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="invoice-preview-${id}.pdf"`, 'Cache-Control': 'no-store' } });
  } catch (e) {
    return new Response(String((e as Error).message || e).slice(0, 400), { status: 502, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}
