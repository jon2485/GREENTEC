// "החבילה שלך נשלחה" – the customer's tracking mail (owner 2026-12-24: modern design + the shipping terms, so the customer knows how it arrives).
// Tables and inline styles only: that is what mail programs draw reliably. Pictures come from the site; with pictures blocked the mail still reads well.
// The terms are the ones the checkout shows for each method; the number of days is read from the method's name in the admin.
import { SITE } from './seo';
import { streetLine } from './format';
import { postItem } from './orderMail';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
const INK = '#1f2021', SOFT = '#5f6468', LINE = '#e6e8df', LIME = '#cadb2d', OLIVE = '#5c6a00';
const FONT = "-apple-system,'Segoe UI',Roboto,Arial,sans-serif";
const PHONE = '050-8-666-800', TEL = '0508666800';

export type ShipKind = 'pickup' | 'express' | 'world' | 'mail';
/** What the customer should expect from a shipping method. days = "5 עד 10" (words, so the range never reads backwards in Hebrew) from the name in the admin ("…, 5 עד 10 ימי עסקים"), '' when it has none.
 *  item = the shipment number: a parcel is sometimes sent another way than the order says, and the customer must read how it really arrives (owner's receipts 2026-12-22).
 *  Israel Post numbers: 01123456789IL (digits) = courier to the door, RR… = registered, RK… = fast registered (both collected). The days belong to the method that was ordered, so they are left out when the two differ. */
export function shipTerms(name: string, country = 'IL', item = ''): { kind: ShipKind; days: string; title: string; where: string } {
  const n = String(name || ''); const t = n.match(/(\d+)\s*(?:-|–|עד)\s*(\d+)\s*ימי\s*עסקים/);
  const abroad = !!country && !/^(IL|ישראל|israel)$/i.test(country.trim());
  const ordered: ShipKind = /איסוף/.test(n) ? 'pickup' : /שליח|אקספרס|express/i.test(n) ? 'express' : abroad || /עולמי|חו["״']?ל|בינלאומי/.test(n) ? 'world' : 'mail';
  const it = String(item || '').trim().toUpperCase(); const sent: ShipKind | '' = /^\d{11}IL$/.test(it) ? 'express' : /^R[A-Z]\d{9}IL$/.test(it) ? 'mail' : '';
  const kind: ShipKind = sent && (ordered === 'express' || ordered === 'mail') ? sent : ordered;
  const days = t && kind === ordered && !/^RK/.test(it) ? `${t[1]} עד ${t[2]}` : '';
  if (kind === 'express') return { kind, days, title: 'דואר אקספרס, עם שליח', where: 'שליח מביא את החבילה עד הבית' };
  if (kind === 'world') return { kind, days, title: 'דואר רשום לחו״ל', where: '' };
  if (kind === 'mail') return { kind, days, title: /^RK/.test(it) ? 'דואר רשום מהיר' : 'דואר רשום', where: 'בדרך כלל בסניף דואר או בנקודת איסוף ליד הכתובת שלך' };
  return { kind, days, title: 'איסוף עצמי', where: '' };
}

type Line = { name: string; quantity: number; img?: string };
export type TrackingMail = { num?: string; /* none: the customer ordered by phone and has no order on the site */ firstName?: string | null; link: string; code?: string; method?: string | null; country?: string | null; phone?: string | null; address?: string | null; houseNumber?: string | null; apartment?: string | null; floor?: string | null; city?: string | null; items: Line[]; orderUrl?: string };

const abs = (u: string) => (/^https?:\/\//i.test(u) ? u : SITE + (u.startsWith('/') ? '' : '/') + u);

export function trackingMailHtml(o: TrackingMail): { html: string; text: string } {
  const item = o.code || postItem(o.link); const s = shipTerms(o.method || '', o.country || 'IL', o.method ? item : '');
  const city = String(o.city || '').trim(); const street = streetLine(o); const addr = [street, city && !street.includes(city) ? city : ''].filter(Boolean).join(', ');
  const hi = o.firstName ? `שלום ${o.firstName},` : 'שלום,';
  const rows: [string, string][] = ([
    o.method ? ['שיטת המשלוח', s.title] : null, s.days ? ['זמן הגעה משוער', `${s.days} ימי עסקים`] : null,
    o.method && s.where ? ['איפה מקבלים', s.where] : null, addr ? ['הכתובת בהזמנה', addr] : null, s.kind === 'express' && o.phone ? ['טלפון לתיאום', o.phone] : null,
  ] as ([string, string] | null)[]).filter((x): x is [string, string] => !!x);
  const tip = !o.method ? null : s.kind === 'express' ? ['חשוב להיות זמינים בטלפון', addr || o.phone ? 'השליח מתאם איתך את מסירת החבילה. אם הטלפון או הכתובת כאן לא נכונים, דברו איתנו בהקדם.' : 'השליח מתאם איתך את מסירת החבילה.']
    : s.kind === 'mail' ? ['כדאי לעקוב אחרי החבילה', 'בקישור המעקב רואים איפה החבילה נמצאת בכל שלב.'] : null;

  const step = (label: string, state: 'done' | 'now' | 'next') => `<td width="33.33%" valign="top" style="padding:0 3px"><div style="height:5px;line-height:5px;font-size:0;border-radius:3px;background:${state === 'next' ? '#dfe2d3' : LIME}">&nbsp;</div><div style="padding-top:8px;font-size:13px;line-height:1.35;text-align:center;color:${state === 'next' ? SOFT : INK};font-weight:${state === 'now' ? 700 : 400}">${label}</div></td>`;
  const row = ([k, v]: [string, string], i: number) => `<tr><td class="k" valign="top" width="128" style="padding:12px 0 12px 12px;${i ? `border-top:1px solid ${LINE};` : ''}font-size:14px;line-height:1.5;color:${SOFT}">${esc(k)}</td><td valign="top" style="padding:12px 0;${i ? `border-top:1px solid ${LINE};` : ''}font-size:16px;line-height:1.5;color:${INK};font-weight:600">${k === 'טלפון לתיאום' ? `<span dir="ltr">${esc(v)}</span>` : esc(v)}</td></tr>`;
  const prod = (i: Line, n: number) => `<tr>${i.img ? `<td width="64" valign="middle" style="padding:10px 0 10px 14px;${n ? `border-top:1px solid ${LINE};` : ''}"><img src="${esc(abs(i.img))}" width="56" height="56" alt="" style="display:block;width:56px;height:56px;object-fit:cover;border-radius:10px;background:#eef0e6;border:0"></td>` : ''}<td valign="middle"${i.img ? '' : ' colspan="2"'} style="padding:10px 0;${n ? `border-top:1px solid ${LINE};` : ''}font-size:16px;line-height:1.45;color:${INK}">${esc(i.name)}${i.quantity > 1 ? ` <span style="color:${SOFT}">× ${i.quantity}</span>` : ''}</td></tr>`;
  const h2 = (t: string) => `<h2 style="margin:0 0 6px;font-size:18px;line-height:1.35;font-weight:700;color:${INK}">${t}</h2>`;
  const block = (inner: string, pad = '26px 28px 0') => `<tr><td class="px" style="padding:${pad}">${inner}</td></tr>`;
  const table = (inner: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="rtl">${inner}</table>`;

  const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>החבילה שלך בדרך</title>
<style>:root{color-scheme:light}body{margin:0;padding:0}@media (max-width:480px){.wrap{padding:0!important}.card{border-radius:0!important}.px{padding-right:20px!important;padding-left:20px!important}.h1{font-size:26px!important}.k{width:104px!important}}</style></head>
<body style="margin:0;padding:0;background:#eff1e8;font-family:${FONT};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${item ? `מספר המעקב שלך: ${esc(item)}. ` : ''}${s.days ? `זמן הגעה משוער: ${s.days} ימי עסקים.` : 'לחיצה אחת למעקב אחר החבילה.'}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eff1e8"><tr><td class="wrap" align="center" style="padding:28px 12px">
<table role="presentation" class="card" width="100%" cellpadding="0" cellspacing="0" border="0" dir="rtl" bgcolor="#ffffff" style="max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;text-align:right">
<tr><td align="center" bgcolor="#1c1d1e" style="padding:22px 20px;background:#1c1d1e"><a href="${esc(SITE)}" style="text-decoration:none;color:#ffffff;font-size:24px;font-weight:700"><img src="${esc(SITE)}/t/assets/images/mail-logo.png" width="160" height="48" alt="גרינטק" style="display:block;border:0;width:160px;height:48px;color:#ffffff;font-size:24px;font-weight:700"></a></td></tr>
${block(`${o.num ? `<div style="font-size:14px;color:${SOFT}">הזמנה <b dir="ltr" style="color:${INK}">${esc(o.num)}</b></div>` : ''}<h1 class="h1" style="margin:6px 0 10px;font-size:30px;line-height:1.25;font-weight:800;color:${INK}">החבילה שלך בדרך אליך</h1><p style="margin:0;font-size:16px;line-height:1.6;color:${INK}">${esc(hi)}<br>ארזנו את ההזמנה ושלחנו אותה אליך. מכאן אפשר לעקוב אחריה.</p>`, '30px 28px 0')}
${block(table(`<tr>${step('ההזמנה התקבלה', 'done')}${step('החבילה נשלחה', 'now')}${step('מגיעה אליך', 'next')}</tr>`), '24px 25px 0')}
${block(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="rtl" bgcolor="#f6f8e6" style="background:#f6f8e6;border-radius:14px"><tr><td align="center" style="padding:22px 18px">${item ? `<div style="font-size:14px;color:${SOFT}">מספר מעקב</div><div dir="ltr" style="margin:4px 0 16px;font-size:24px;line-height:1.3;font-weight:800;letter-spacing:.5px;color:${INK}">${esc(item)}</div>` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${LIME}" style="background:${LIME};border-radius:12px"><a href="${esc(o.link)}" target="_blank" style="display:block;padding:16px 18px;font-size:18px;line-height:1.3;font-weight:800;color:${INK};text-decoration:none">למעקב אחר החבילה</a></td></tr></table></td></tr></table>`)}
${rows.length ? block(h2('איך החבילה מגיעה אליך') + table(rows.map(row).join('')) + (tip ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="rtl" bgcolor="${s.kind === 'express' ? '#fff1e6' : '#f4f5f0'}" style="margin-top:10px;background:${s.kind === 'express' ? '#fff1e6' : '#f4f5f0'};border-radius:12px"><tr><td style="padding:14px 16px;font-size:15px;line-height:1.55;color:${INK}"><b>${tip[0]}</b><br>${tip[1]}</td></tr></table>` : ''), '30px 28px 0') : ''}
${o.items.length ? block(h2('מה יש בחבילה') + table(o.items.map(prod).join('')), '30px 28px 0') : ''}
${block(`<div style="border-top:1px solid ${LINE};padding-top:20px;font-size:14px;line-height:1.6;color:${SOFT}">הכפתור לא נפתח? אפשר להעתיק את הקישור לדפדפן:<br><span dir="ltr" style="word-break:break-all;color:${INK}">${esc(o.link)}</span>${o.orderUrl ? `<br><br>קישור המעקב נמצא גם <a href="${esc(o.orderUrl)}" style="color:${OLIVE};font-weight:700">בעמוד ההזמנה שלך באתר</a>.` : ''}</div>`)}
${block(table(`<tr><td align="center" bgcolor="#1c1d1e" style="background:#1c1d1e;border-radius:14px;padding:20px 16px;font-size:15px;line-height:1.7;color:#ffffff"><b style="font-size:17px">שאלה על המשלוח?</b><br>טלפון <a href="tel:${TEL}" dir="ltr" style="color:${LIME};font-weight:700;text-decoration:none">${PHONE}</a> · <a href="https://wa.me/972${TEL.slice(1)}" style="color:${LIME};font-weight:700;text-decoration:none">וואטסאפ</a><br><span style="font-size:13px;color:#c9ccc2">ימים א׳ עד ה׳, בין 10:00 ל־16:00</span></td></tr>`), '26px 28px 28px')}
</table>
<div style="padding:16px 12px 22px;font-size:13px;line-height:1.6;color:${SOFT};text-align:center" dir="rtl">גרינטק – מוזיקה ותוכן יהודי · <a href="${esc(SITE)}" style="color:${SOFT}">${esc(SITE.replace(/^https?:\/\//, ''))}</a></div>
</td></tr></table></body></html>`;

  const text = [hi, o.num ? `החבילה של הזמנה ${o.num} יצאה אליך.` : 'החבילה שלך מגרינטק יצאה אליך.', '', ...(item ? [`מספר מעקב: ${item}`] : []), `למעקב: ${o.link}`, '', ...(rows.length ? ['איך החבילה מגיעה אליך:', ...rows.map(([k, v]) => `${k}: ${v}`), ...(tip ? [`${tip[0]}. ${tip[1]}`] : []), ''] : []),
    ...(o.items.length ? ['בחבילה:', ...o.items.map((i) => `- ${i.name}${i.quantity > 1 ? ` × ${i.quantity}` : ''}`), ''] : []), `שאלה על המשלוח? ${PHONE}, ימים א׳ עד ה׳, בין 10:00 ל־16:00`, `גרינטק · ${SITE}`].join('\n');
  return { html, text };
}
