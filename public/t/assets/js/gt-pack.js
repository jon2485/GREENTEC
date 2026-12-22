/* "כל האלבומים בקובץ אחד" – the button in ההורדות שלי, in an order and in the admin (lib/packs.ts).
   Click → the file is prepared → the download starts by itself: one file, one save prompt. */
(function () {
  if (window.gtPack) return; window.gtPack = 1;
  var each = function (l, f) { Array.prototype.forEach.call(l, f); };
  function size(b) { return b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB'; }
  function ui(box) {
    return { box: box, go: box.querySelector('[data-pack-go]'), note: box.querySelector('[data-pack-note]'), title: box.querySelector('[data-pack-title]'), bar: box.querySelector('.gt-pack-bar') };
  }
  function state(x, s) { x.box.className = x.box.className.replace(/ ?is-\w+/g, '') + ' is-' + s; x.bar.hidden = s !== 'busy'; }
  function idle(x) { state(x, 'idle'); x.go.setAttribute('href', '#'); x.go.textContent = picked().length ? 'הורדת האלבומים שסימנת' : 'הורדת כל האלבומים'; }
  function fail(x, msg) { idle(x); state(x, 'err'); x.note.textContent = msg || 'לא הצלחנו להכין את הקובץ. אפשר לנסות שוב, או להוריד כל אלבום בנפרד.'; }
  function picked() {
    var ids = {}; each(document.querySelectorAll('[data-pack-pick]:checked'), function (c) { c.value.split(',').forEach(function (i) { if (i) ids[i] = 1; }); }); return Object.keys(ids).map(Number);
  }
  function json(r) { return r.json().catch(function () { return {}; }).then(function (d) { if (d.login) { location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search); throw 0; } return d; }); }
  function start(url) { location.href = url; }
  function show(x, p, auto) {
    x.box.setAttribute('data-id', p.id);
    if (p.status === 'ready') {
      state(x, 'ready'); x.go.setAttribute('href', p.url); x.go.textContent = 'הורדה';
      x.note.innerHTML = (auto ? 'ההורדה מתחילה · ' : 'הקובץ מוכן · ') + '<span dir="ltr">' + size(p.bytes) + '</span>' + (p.missing && p.missing.length ? '<br>' : '');
      if (p.missing && p.missing.length) x.note.appendChild(document.createTextNode('לא נכללו, כי הקובץ שלהם עוד לא הועלה: ' + p.missing.join(', ')));
      if (auto) start(p.url); return;
    }
    if (p.error || p.status === 'expired') { fail(x, p.status === 'expired' ? 'הקובץ כבר נמחק. אפשר להכין אותו שוב.' : ''); return; }
    state(x, 'busy'); x.go.textContent = 'מכינים…';
    x.note.textContent = (p.done ? 'מוכנים ' + p.done + ' מתוך ' + p.total + ' אלבומים. ' : 'מכינים את הקובץ. ') + 'ההורדה תתחיל לבד. אפשר גם לסגור את העמוד, ונשלח מייל כשהקובץ מוכן.';
    x.bar.firstChild.style.width = Math.max(4, Math.round(100 * p.done / Math.max(1, p.total))) + '%';
    clearTimeout(x.t); x.t = setTimeout(function () { poll(x, p.id, 0); }, 2500);
  }
  function poll(x, id, bad) {
    fetch('/api/packs/' + id, { credentials: 'same-origin', cache: 'no-store' }).then(json).then(function (d) { if (d.pack) show(x, d.pack, true); else fail(x, d.error); })
      .catch(function (e) { if (e === 0) return; if (bad > 20) return fail(x); x.t = setTimeout(function () { poll(x, id, bad + 1); }, 4000); }); // a dropped connection: keep asking
  }
  function ask(x) {
    var order = x.box.getAttribute('data-order'); state(x, 'busy'); x.go.textContent = 'מכינים…'; x.note.textContent = 'מכינים את הקובץ…'; x.bar.firstChild.style.width = '4%';
    fetch('/api/packs', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(order ? { orderId: +order } : { ids: picked() }) })
      .then(json).then(function (d) { if (d.pack) show(x, d.pack, true); else fail(x, d.error); }).catch(function (e) { if (e !== 0) fail(x, 'אין חיבור לאינטרנט כרגע. כדאי לנסות שוב.'); });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-pack-go]'); if (!b) return; var box = b.closest('[data-gt-pack]'); var x = box._x || (box._x = ui(box));
    if (/is-ready/.test(box.className) && b.getAttribute('href') !== '#') return; // a normal link to the file
    e.preventDefault(); if (/is-busy/.test(box.className)) return; ask(x);
  });
  // ticking albums: the button covers only them; nothing ticked = all
  document.addEventListener('change', function (e) {
    if (!e.target.matches || !e.target.matches('[data-pack-pick]')) return; var box = document.querySelector('[data-gt-pack]'); if (!box) return; var x = box._x || (box._x = ui(box));
    clearTimeout(x.t); var n = picked().length; idle(x); x.title.textContent = (n === 1 ? 'אלבום אחד' : (n || box.getAttribute('data-total')) + ' אלבומים') + ' בקובץ אחד'; x.note.textContent = n ? 'רק האלבומים שסימנת' : 'לחיצה אחת ושמירה אחת, עם תיקייה לכל אלבום';
  });
  function init() { each(document.querySelectorAll('[data-gt-pack].is-busy[data-id]'), function (box) { var x = box._x || (box._x = ui(box)); x.bar.hidden = false; poll(x, box.getAttribute('data-id'), 0); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  // admin: which order is this song from? Reads the first bytes of the file in the browser.
  document.addEventListener('change', function (e) {
    var f = e.target.matches && e.target.matches('[data-pack-trace]') && e.target.files[0]; if (!f) return; var out = document.querySelector('[data-pack-trace-out]'); var url = e.target.getAttribute('data-pack-trace');
    f.slice(0, 256).arrayBuffer().then(function (b) {
      var s = String.fromCharCode.apply(null, new Uint8Array(b)); var m = s.match(/PRIV[\s\S]{6}greentec\.co\.il\0(o=[0-9A-Za-z-]+;s=[0-9a-f]{12})/); if (!m) { out.textContent = 'בקובץ הזה אין מספר הזמנה.'; return; }
      var fd = new FormData(); fd.append('mark', m[1]);
      return fetch(url, { method: 'POST', body: fd, credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (d) {
        out.textContent = ''; if (d.status !== 'success') { out.textContent = d.message; return; }
        var a = document.createElement(d.url ? 'a' : 'b'); if (d.url) a.href = d.url; a.textContent = 'הזמנה ' + d.order; out.appendChild(a); if (d.who) out.appendChild(document.createTextNode(' · ' + d.who + ' · ' + d.date));
      });
    }).catch(function () { out.textContent = 'לא הצלחנו לקרוא את הקובץ.'; });
  });
})();
