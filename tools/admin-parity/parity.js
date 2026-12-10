// Admin parity check: legacy UPME admin (www.greentec.co.il/admin, the owner's logged-in browser) vs the new admin.
// Runs inside a tab on www.greentec.co.il. For every legacy menu screen, its first list row and the edit screen that
// row opens, it compares LABELS ONLY (tabs, buttons, form fields, table columns, card titles, row actions) with the
// same screen of the new admin (fetched through the temporary migrate endpoint). No values / personal data leave the page.
// Usage (in the page): window.__MT = '<token>'; then paste this file; await gtParity.run(); gtParity.report(0..n)
window.gtParity = (() => {
  const NEW = 'https://web-production-4cc24908.up.railway.app/api/migrate/personal';
  const SKIP = new Set(['configs/shutdown_site']); // deliberately not built (owner's approval needed)
  const N = (s) => String(s || '').replace(/[֑-ׇ]/g, '').replace(/ך/g, 'כ').replace(/ם/g, 'מ').replace(/ן/g, 'נ').replace(/ף/g, 'פ').replace(/ץ/g, 'צ')
    .replace(/[0-9₪%()\[\]{}:;,.!?"'״׳`*+\-–—/\\|<>#@&=_]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const T = (el) => (el.getAttribute('title') || el.getAttribute('aria-label') || el.getAttribute('data-original-title') || el.textContent || el.value || '').replace(/\s+/g, ' ').trim();
  const parse = (html) => new DOMParser().parseFromString(html, 'text/html');
  function struct(doc, legacy) {
    const root = legacy ? (doc.querySelector('.page-content, .content-wrapper, .page-container, #content, .main-content') || doc.body) : doc.body;
    const pick = (sel) => [...new Set([...root.querySelectorAll(sel)].map(T).map((x) => x.slice(0, 80)).filter((x) => N(x).length > 1))];
    return {
      tabs: pick(legacy ? '.nav-tabs > li > a, .nav-tabs .nav-link, [data-toggle="tab"], [data-bs-toggle="tab"]' : '.adm-tabs .nav-link, [data-bs-toggle="tab"]'),
      buttons: pick('.btn, button, input[type="submit"], input[type="button"]').filter((x) => !/^(×|x)$/i.test(x)),
      fields: pick('label, .control-label'),
      columns: pick('table th'),
      titles: pick(legacy ? '.portlet-title .caption, .card-title, .panel-title, .box-title, h3, h4' : '.card-title, h2, h3, h4, legend'),
      text: N(root.textContent),
    };
  }
  const legacyAjax = (html) => { const m = html.match(/["']?(?:ajax|sAjaxSource)["']?\s*:\s*(?:\{\s*["']?url["']?\s*:\s*)?["']([^"']+)["']/); return m ? m[1] : ''; };
  async function legacyRow(url) { // first row of a DataTables list (labels of its buttons + the edit link inside it)
    try {
      const u = new URL(url, location.origin); u.searchParams.set('draw', '1'); u.searchParams.set('start', '0'); u.searchParams.set('length', '1');
      const j = await (await fetch(u, { credentials: 'include' })).json();
      const r = (j.data || j.aaData || [])[0]; if (!r) return null;
      const html = (Array.isArray(r) ? r : Object.values(r)).map((c) => (typeof c === 'string' ? c : '')).join(' ');
      return parse('<div>' + html + '</div>');
    } catch { return null; }
  }
  async function newScreen(am, ac, id, lu) {
    const q = new URLSearchParams({ what: 'adminscreen', am, ac, id: String(id || 0), ...(lu ? { lu: '1' } : {}) });
    const r = await fetch(NEW + '?' + q, { headers: { 'x-migration-token': window.__MT } });
    const h = await r.text(); return { ok: r.ok && !/המסך לא נמצא|ERR /.test(h.slice(0, 400)), doc: parse(h), html: h };
  }
  function diff(L, Nw) {
    const out = {}; const nAll = Nw.text;
    for (const k of ['tabs', 'buttons', 'fields', 'columns', 'titles']) {
      const ns = new Set(Nw[k].map(N));
      const miss = L[k].filter((x) => !ns.has(N(x)));
      const missing = miss.filter((x) => !nAll.includes(N(x)));
      const moved = miss.filter((x) => nAll.includes(N(x)));
      if (missing.length || (k === 'tabs' && moved.length)) out[k] = { missing, moved: k === 'tabs' ? moved : moved.length };
    }
    return out;
  }
  const rows = [];
  async function check(label, am, ac, id, kind) {
    const key = am + '/' + ac;
    const lp = new URL('/admin', location.origin); lp.searchParams.set('am', am); lp.searchParams.set('ac', ac); if (id) lp.searchParams.set('id', id);
    const lh = await (await fetch(lp, { credentials: 'include' })).text();
    const L = struct(parse(lh), true);
    const nw = await newScreen(am, ac, id, am === 'user');
    const row = { label, key, kind, newOk: nw.ok, d: nw.ok ? diff(L, struct(nw.doc, false)) : null };
    // first list row: row actions + the edit screen it opens
    const aj = legacyAjax(lh);
    if (kind === 'menu' && aj) {
      const fr = await legacyRow(aj);
      if (fr) {
        const nr = nw.doc.querySelector('table tbody tr');
        const lActs = [...new Set([...fr.querySelectorAll('a, button, .btn')].map(T).filter((x) => N(x).length > 1 && N(x).length < 40))];
        const nActs = nr ? [...nr.querySelectorAll('a.btn, button, .btn, a')].map(T).map(N) : [];
        const mr = lActs.filter((x) => !nActs.includes(N(x)) && !(nr && N(nr.textContent).includes(N(x))));
        // only action words count (row cells also hold names / prices)
        row.rowActionsMissing = mr.filter((x) => /עריכ|מחק|צפי|עדכו|שכפ|העתק|הצג|הורד|ייצו|הדפס|שליח|כרטיס|פרטים|ערוך|מחיקה|הסר|הפעל|השבת|view|edit|delete|copy/i.test(x));
        const ed = [...fr.querySelectorAll('a[href*="am="]')].map((a) => new URL(a.getAttribute('href'), location.origin)).find((u) => /edit|view|card|update/i.test(u.searchParams.get('ac') || ''));
        if (ed) row.edit = { am: ed.searchParams.get('am'), ac: ed.searchParams.get('ac'), id: ed.searchParams.get('id') };
      }
    }
    rows.push(row); return row;
  }
  async function run(onlyFirst) {
    rows.length = 0;
    const menu = [...document.querySelectorAll('a[href*="am="]')].map((a) => { const u = new URL(a.href, location.href); return { t: a.textContent.trim().replace(/\s+/g, ' '), am: u.searchParams.get('am'), ac: u.searchParams.get('ac') || '', id: u.searchParams.get('id') || '' }; });
    const seen = new Set(); const list = menu.filter((l) => l.am && !SKIP.has(l.am + '/' + l.ac) && !seen.has(l.am + '/' + l.ac + '/' + l.id) && seen.add(l.am + '/' + l.ac + '/' + l.id)).slice(0, onlyFirst || 999);
    for (const l of list) { try { await check(l.t, l.am, l.ac, l.id, 'menu'); } catch (e) { rows.push({ label: l.t, key: l.am + '/' + l.ac, err: String(e).slice(0, 80) }); } }
    const edits = rows.filter((r) => r.edit); const doneEdit = new Set();
    for (const r of edits) { const k = r.edit.am + '/' + r.edit.ac; if (doneEdit.has(k)) continue; doneEdit.add(k); try { await check('עריכה מתוך ' + r.label, r.edit.am, r.edit.ac, r.edit.id, 'edit'); } catch (e) { rows.push({ label: 'עריכה מתוך ' + r.label, key: k, err: String(e).slice(0, 80) }); } }
    return summary();
  }
  function summary() {
    const bad = rows.filter((r) => r.err || !r.newOk || (r.d && Object.keys(r.d).length) || (r.rowActionsMissing && r.rowActionsMissing.length));
    return { screens: rows.length, withDifferences: bad.length, missingScreens: rows.filter((r) => r.newOk === false).map((r) => r.label + ' ' + r.key.replace('/', ' ⟂ ')) };
  }
  function report(page = 0, size = 12) {
    const bad = rows.filter((r) => r.err || r.newOk === false || (r.d && Object.keys(r.d).length) || (r.rowActionsMissing && r.rowActionsMissing.length));
    return bad.slice(page * size, page * size + size).map((r) => {
      const parts = [`■ ${r.label} (${r.key.replace('/', ' ⟂ ')}${r.kind === 'edit' ? ', עריכה' : ''})`];
      if (r.err) parts.push('  שגיאה: ' + r.err);
      if (r.newOk === false) parts.push('  ✗ המסך לא קיים בניהול החדש');
      for (const [k, v] of Object.entries(r.d || {})) {
        if (v.missing.length) parts.push(`  חסר ${({ tabs: 'כרטיסיות', buttons: 'כפתורים', fields: 'שדות', columns: 'עמודות', titles: 'כותרות' })[k]}: ${v.missing.join(' · ')}`);
        if (k === 'tabs' && v.moved.length) parts.push('  כרטיסיות בשם אחר/במקום אחר: ' + v.moved.join(' · '));
      }
      if (r.rowActionsMissing && r.rowActionsMissing.length) parts.push('  פעולות בשורה שחסרות: ' + r.rowActionsMissing.join(' · '));
      return parts.join('\n');
    }).join('\n');
  }
  return { run, report, summary, rows };
})();
