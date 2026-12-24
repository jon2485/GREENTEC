// Transactional e-mail. Configure in Railway (never in code):
//   MAIL_FROM            e.g. "גרינטק <no-reply@greentec.co.il>"
//   MAIL_PROVIDER        zeptomail | resend | brevo | sendgrid   (HTTP APIs – Railway blocks outbound SMTP below the Pro plan)
//   MAIL_API_KEY for zeptomail = the Send Mail Token (with or without the "Zoho-enczapikey " prefix)
//   MAIL_API_KEY         the provider's API key
// Without these, sendMail() returns false and nothing is sent (the caller still answers the user generically).
export const mailReady = () => Boolean(process.env.MAIL_PROVIDER && process.env.MAIL_API_KEY && process.env.MAIL_FROM);

// Staging holds real customer data imported from the legacy site: there, mail goes only to the shop's own domain
// (and to any address listed in MAIL_STAGING_ALLOW, comma separated), never to customers.
export function stagingAllowed(to: string) {
  if (process.env.STAGING !== '1') return true;
  const a = String(to || '').trim().toLowerCase();
  const extra = String(process.env.MAIL_STAGING_ALLOW || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
  return a.endsWith('@greentec.co.il') || extra.includes(a);
}

function splitFrom(from: string) { const m = from.match(/^(.*)<([^>]+)>\s*$/); return m ? { name: m[1].trim().replace(/^"|"$/g, ''), email: m[2].trim() } : { name: '', email: from.trim() }; }

export async function sendMail(to: string, subject: string, html: string, text = '', keepMinutes = 24 * 60) {
  const r = await sendMailDetailed(to, subject, html, text, keepMinutes);
  return r.ok || !!r.queued;
}

type MailResult = { ok: boolean; status?: number; error?: string; queued?: boolean };
let downUntil = 0; // the provider just failed: the next messages go straight to the queue, so a paying customer never waits for it
// Same as sendMail, but also returns the provider's status and (short) error text – never the key.
// When the provider is down (timeout, 5xx, or a refusal that is not its own JSON answer) the message is kept in MailQueue and
// sent again every few minutes (lib/mailQueue.ts), for keepMinutes at most.
export async function sendMailDetailed(to: string, subject: string, html: string, text = '', keepMinutes = 24 * 60): Promise<MailResult> {
  let r: MailResult = { ok: false, status: 0, error: 'provider down a moment ago' };
  if (Date.now() >= downUntil) {
    try { r = await deliver(to, subject, html, text); } catch (e) { r = { ok: false, status: 0, error: String(e).slice(0, 200) }; }
    if (r.ok || !outage(r)) return r;
    downUntil = Date.now() + 60_000;
  }
  try {
    const { db } = await import('./db');
    await db.mailQueue.create({ data: { to, subject, html, text, nextAt: new Date(Date.now() + 60_000), expiresAt: new Date(Date.now() + keepMinutes * 60_000) } });
    console.warn('[mail] provider down, message kept for another try', r.status, String(r.error || '').replace(/\s+/g, ' ').slice(0, 80));
    return { ...r, queued: true };
  } catch (e) { console.error('[mail] queue', String(e).replace(/\s+/g, ' ').slice(0, 200)); return r; }
}
// 4xx with the provider's own JSON (bad address, bad key…) is final; anything else is an outage
export const outage = (r: MailResult) => !r.ok && r.status !== undefined && (r.status === 0 || r.status === 429 || r.status >= 500 || !/^\s*\{/.test(r.error || ''));

/** one attempt, no queue */
export async function deliver(to: string, subject: string, html: string, text = ''): Promise<MailResult> {
  if (!mailReady()) { console.warn('[mail] not configured – message not sent'); return { ok: false, error: 'not configured' }; }
  if (!stagingAllowed(to)) { console.warn('[mail] staging: not sent to a customer address'); return { ok: false, error: 'staging: recipient not allowed' }; }
  const provider = String(process.env.MAIL_PROVIDER).toLowerCase(); const key = process.env.MAIL_API_KEY!; const from = process.env.MAIL_FROM!;
  let res: Response;
  if (provider === 'resend') res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [to], subject, html, text: text || undefined }) });
  else if (provider === 'zeptomail') { const f = splitFrom(from); res = await fetch('https://api.zeptomail.com/v1.1/email', { method: 'POST', signal: AbortSignal.timeout(20000), headers: { Authorization: /^zoho-enczapikey /i.test(key) ? key : `Zoho-enczapikey ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ from: { address: f.email, name: f.name || 'גרינטק' }, to: [{ email_address: { address: to } }], subject, htmlbody: html, ...(text ? { textbody: text } : {}) }) }); }
  else if (provider === 'brevo') { const f = splitFrom(from); res = await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', signal: AbortSignal.timeout(8000), headers: { 'api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ sender: { name: f.name || 'גרינטק', email: f.email }, to: [{ email: to }], subject, htmlContent: html, textContent: text || undefined }) }); }
  else if (provider === 'sendgrid') { const f = splitFrom(from); res = await fetch('https://api.sendgrid.com/v3/mail/send', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ personalizations: [{ to: [{ email: to }] }], from: { email: f.email, name: f.name || undefined }, subject, content: [...(text ? [{ type: 'text/plain', value: text }] : []), { type: 'text/html', value: html }] }) }); }
  else { console.warn('[mail] unknown MAIL_PROVIDER'); return { ok: false, error: 'unknown provider' }; }
  if (!res.ok) { const error = (await res.text().catch(() => '')).slice(0, 300); console.warn('[mail] provider answered', res.status, error); return { ok: false, status: res.status, error }; }
  return { ok: true, status: res.status };
}
