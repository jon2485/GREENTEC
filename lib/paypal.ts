// PayPal Checkout (REST v2, redirect flow – no PayPal script on our pages). Keys only in Railway variables:
//   PAYPAL_CLIENT_ID, PAYPAL_SECRET, PAYPAL_ENV = live | sandbox (default sandbox).
// /api/paypal/start creates a PayPal order (custom_id = our order id) and sends the customer to PayPal; PayPal sends him
// back to /api/paypal/return?order=…&token=…, where we capture. The order is marked paid only when PayPal answers
// COMPLETED for the same amount in ILS – never on the word of the redirect alone.
const env = (k: string) => (process.env[k] || '').trim();
export const paypalReady = () => !!(env('PAYPAL_CLIENT_ID') && env('PAYPAL_SECRET'));
const base = () => (env('PAYPAL_ENV') === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com');

let tok: { v: string; until: number } | null = null;
async function token() {
  if (tok && tok.until > Date.now()) return tok.v;
  const r = await fetch(base() + '/v1/oauth2/token', { method: 'POST', signal: AbortSignal.timeout(20000), headers: { Authorization: 'Basic ' + Buffer.from(`${env('PAYPAL_CLIENT_ID')}:${env('PAYPAL_SECRET')}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials' });
  const j: any = await r.json().catch(() => null);
  if (!r.ok || !j?.access_token) throw new Error(`PayPal token HTTP ${r.status} ${j?.error_description || j?.error || ''}`.trim());
  tok = { v: j.access_token, until: Date.now() + Math.max(60, (Number(j.expires_in) || 3000) - 120) * 1000 };
  return tok.v;
}
async function call(path: string, body?: any, method = 'POST') {
  const r = await fetch(base() + path, { method, signal: AbortSignal.timeout(30000), headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: body ? JSON.stringify(body) : undefined });
  const j: any = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`PayPal ${path} HTTP ${r.status} ${(j?.details?.[0]?.issue || j?.name || '')} ${(j?.message || '').slice(0, 160)}`.trim());
  return j;
}

export async function paypalStart(o: { id: number; total: any; orderNumber?: string | null }, site: string) {
  const value = (Math.round(Number(o.total) * 100) / 100).toFixed(2);
  const j = await call('/v2/checkout/orders', {
    intent: 'CAPTURE',
    purchase_units: [{ custom_id: String(o.id), invoice_id: `GT-${o.id}`, description: `הזמנה ${o.orderNumber || o.id} – גרינטק`, amount: { currency_code: 'ILS', value } }],
    payment_source: { paypal: { experience_context: { brand_name: 'גרינטק', locale: 'he-IL', shipping_preference: 'NO_SHIPPING', user_action: 'PAY_NOW', return_url: `${site}/api/paypal/return?order=${o.id}`, cancel_url: `${site}/pay/${o.id}?fail=1` } } },
  });
  const link = (j?.links || []).find((l: any) => l.rel === 'payer-action' || l.rel === 'approve')?.href;
  if (!j?.id || !link) throw new Error('PayPal: no approve link');
  return { id: String(j.id), link: String(link) };
}

/** capture the approved PayPal order; returns what PayPal says (never trusts the redirect itself) */
export async function paypalCapture(paypalOrderId: string) {
  let j: any;
  try { j = await call(`/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {}); }
  catch (e) { // already captured (customer reloaded the return page): read the order instead
    if (!/ORDER_ALREADY_CAPTURED|UNPROCESSABLE/i.test(String(e))) throw e;
    j = await call(`/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`, undefined, 'GET');
  }
  const pu = j?.purchase_units?.[0]; const cap = pu?.payments?.captures?.[0];
  return {
    completed: j?.status === 'COMPLETED' && cap?.status === 'COMPLETED',
    orderId: Number(pu?.custom_id) || null,
    amount: Number(cap?.amount?.value ?? NaN), currency: String(cap?.amount?.currency_code || ''),
    captureId: String(cap?.id || ''), payer: String(j?.payer?.payer_id || ''),
  };
}
