// The four legacy payment methods (Order.paymentMethod): 5 כרטיס אשראי · 2 PayPal · 3 העברה בנקאית · 1 טלפון.
// Rendered as selectable cards in the checkout; the radios keep the legacy values. Styles: .gt-pay-* in gt-app.css,
// behaviour (button text per method) in gt-site.js ([data-gt-pay]).

const ICON: Record<number, string> = {
  5: '<svg viewBox="0 0 48 32" aria-hidden="true"><rect x="1" y="1" width="46" height="30" rx="5" fill="#2a2b2c"/><rect x="1" y="7" width="46" height="5" fill="#cadb2d"/><rect x="6" y="19" width="14" height="3" rx="1.5" fill="#9a9b9d"/><rect x="6" y="24" width="9" height="2.5" rx="1.25" fill="#6c6d70"/><circle cx="35" cy="22" r="4.6" fill="#eb001b" opacity=".9"/><circle cx="40" cy="22" r="4.6" fill="#f79e1b" opacity=".9"/></svg>',
  2: '<svg viewBox="0 0 48 32" aria-hidden="true"><rect x="1" y="1" width="46" height="30" rx="5" fill="#fff" stroke="#d9dde3"/><path d="M19.6 8.5h6.1c3.3 0 4.6 1.7 4.3 4.1-.4 3-2.4 4.6-5.1 4.6h-1.6c-.4 0-.7.3-.8.7l-.7 4.6c0 .2-.2.4-.5.4h-3c-.3 0-.5-.2-.4-.5l2.9-13.5c0-.2.3-.4.8-.4Z" fill="#003087"/><path d="M31.2 12.2c-.4 3.1-2.6 4.8-5.5 4.8h-1.3c-.4 0-.7.3-.8.6l-.9 5.6c0 .2-.2.4-.5.4h-2.4c-.3 0-.5-.2-.4-.5l.2-1.2.7-4.6c.1-.4.4-.7.8-.7h1.6c2.7 0 4.7-1.6 5.1-4.6.1-.6.1-1.1 0-1.6 2 .4 3.4 1.6 3.4 3.4Z" fill="#009cde"/></svg>',
  3: '<svg viewBox="0 0 48 32" aria-hidden="true"><rect x="1" y="1" width="46" height="30" rx="5" fill="#f3f6e2"/><path d="M24 5.5 11 11.6v2.2h26v-2.2Z" fill="#2a2b2c"/><g fill="#2a2b2c"><rect x="13.5" y="15" width="3" height="9" rx=".6"/><rect x="20" y="15" width="3" height="9" rx=".6"/><rect x="25" y="15" width="3" height="9" rx=".6"/><rect x="31.5" y="15" width="3" height="9" rx=".6"/></g><rect x="11" y="25" width="26" height="2.6" rx="1" fill="#2a2b2c"/><circle cx="24" cy="9.6" r="1.4" fill="#cadb2d"/></svg>',
  1: '<svg viewBox="0 0 48 32" aria-hidden="true"><rect x="1" y="1" width="46" height="30" rx="5" fill="#f3f6e2"/><path d="M19.2 7.5c.7-.4 1.6-.2 2 .5l2 3.4c.4.7.2 1.5-.4 2l-1.5 1.1c.9 2.1 2.4 3.8 4.4 4.9l1.2-1.4c.5-.6 1.4-.7 2-.3l3.3 2.2c.7.4.9 1.3.5 2l-1.1 1.9c-.6 1-1.8 1.5-3 1.2-6.2-1.7-10.8-6.6-12-12.9-.2-1.1.3-2.2 1.3-2.8Z" fill="#2a2b2c"/><path d="M28 7.6a7 7 0 0 1 6.4 6.4M28 11a3.6 3.6 0 0 1 3 3" stroke="#cadb2d" stroke-width="1.9" fill="none" stroke-linecap="round"/></svg>',
};
export const PAY_TITLE: Record<number, string> = { 5: 'כרטיס אשראי', 2: 'PayPal', 3: 'העברה בנקאית', 1: 'תשלום בטלפון' };
const SUB: Record<number, string> = {
  5: 'ויזה · מאסטרקארד · אמריקן אקספרס · ישראכרט · דיינרס',
  2: 'תשלום מהיר ומאובטח בחשבון PayPal או בכרטיס דרך PayPal',
  3: 'פרטי חשבון הבנק יוצגו מיד אחרי ההזמנה',
  1: 'נציג יחזור אליך בשעות הפעילות להשלמת התשלום',
};
export const PAY_SUBMIT: Record<number, string> = { 5: 'להמשך לתשלום מאובטח', 2: 'להמשך לתשלום ב‑PayPal', 3: 'לסיום ההזמנה – העברה בנקאית', 1: 'לסיום ההזמנה – תשלום בטלפון' };

// PayPal is always offered, as on the legacy site; until PAYPAL_* keys are set the pay page asks the team to follow up
export const payMethodsShown = () => [5, 2, 3, 1];

export function payMethodsHtml(selected = 5) {
  const list = payMethodsShown();
  const sel = list.includes(selected) ? selected : 5;
  return `<div class="gt-pay" role="radiogroup" aria-label="אמצעי תשלום" data-gt-pay data-submit='${JSON.stringify(PAY_SUBMIT).replace(/'/g, '&#39;')}'>${list.map((m) => `<label class="gt-pay-opt" for="pm${m}"><input class="gt-pay-input" type="radio" name="paymentMethod" value="${m}" id="pm${m}"${m === sel ? ' checked' : ''}><span class="gt-pay-card"><span class="gt-pay-icon">${ICON[m]}</span><span class="gt-pay-text"><span class="gt-pay-title">${PAY_TITLE[m]}</span><span class="gt-pay-sub">${SUB[m]}</span></span><span class="gt-pay-check" aria-hidden="true"></span></span></label>`).join('')}</div>`;
}
