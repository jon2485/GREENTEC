/* GREENTEC admin – AJAX forms (UPME-style JSON), row editors, pickers, direct-to-bucket uploads. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var toastT;
  window.__admToast = function (m, ok) { toast(m, ok); };
  function toast(msg, ok) {
    var t = $('#admToast'); if (!t) { alert(msg); return; }
    t.textContent = msg; t.className = 'adm-toast show ' + (ok ? 'ok' : 'err');
    clearTimeout(toastT); toastT = setTimeout(function () { t.className = 'adm-toast'; }, 3800);
  }
  function post(url, fd) {
    return fetch(url, { method: 'POST', body: fd, credentials: 'same-origin' }).then(function (r) {
      return r.json().catch(function () { return { status: 'error', message: 'שגיאת שרת (' + r.status + ')' }; });
    });
  }
  function handle(res) {
    toast(res.message || (res.status === 'success' ? 'בוצע' : 'שגיאה'), res.status === 'success');
    if (res.status === 'success' && res.redirect) setTimeout(function () { location.href = res.redirect; }, 350);
    else if (res.status === 'success' && res.reload) setTimeout(function () { location.reload(); }, 450);
    return res;
  }
  window.admPost = function (url, fd) { return post(url, fd).then(handle); };

  // keep active tab across reloads
  document.addEventListener('shown.bs.tab', function (e) { try { history.replaceState(null, '', '#' + e.target.getAttribute('data-tab-key')); } catch (x) {} });
  function openHashTab() { var h = location.hash.slice(1); if (!h) return; var b = $('[data-tab-key="' + h + '"]'); if (b && window.bootstrap) bootstrap.Tab.getOrCreateInstance(b).show(); }

  // AJAX forms
  document.addEventListener('submit', function (e) {
    var f = e.target; if (!f.matches('form[data-ajax]')) return;
    e.preventDefault();
    if ($('[data-uploading]', f)) { toast('המתינו לסיום ההעלאה', false); return; }
    var b = $('button[type=submit],button:not([type])', f); if (b) b.disabled = true;
    post(f.getAttribute('action'), new FormData(f)).then(handle).catch(function () { toast('שגיאת תקשורת', false); }).then(function () { if (b) b.disabled = false; });
  });

  document.addEventListener('click', function (e) {
    var t = e.target;
    var act = t.closest('[data-act]');
    if (act) { if (act.dataset.confirm && !confirm(act.dataset.confirm)) return; admPost(act.dataset.act, new FormData()); return; }
    if (t.closest('[data-nav-toggle]')) { var gr = t.closest('.adm-nav-group'); gr.classList.toggle('open'); t.closest('[data-nav-toggle]').setAttribute('aria-expanded', String(gr.classList.contains('open'))); return; }
    if (t.closest('[data-side-toggle]')) { admSide(); return; }
    if (t.closest('[data-side-close]')) { admSide(false); return; }
    var pk = t.closest('[data-pick-image]'); if (pk) { pickImage(pk); return; }
    var cf = t.closest('[data-clear-field]'); if (cf) { var box = cf.closest('.mb-3'); var inp = box.querySelector('input[name="' + cf.dataset.clearField + '"]'); if (inp) inp.value = ''; var im = box.querySelector('img'); if (im) im.remove(); cf.remove(); return; }
    var sv = t.closest('[data-set-vendor]'); if (sv) { var sel = sv.closest('form').querySelector('select[name="vendor"]'); if (sel) { sel.value = sv.dataset.setVendor; sel.dispatchEvent(new Event('change', { bubbles: true })); } sv.closest('[data-vendor-hint]').innerHTML = 'משתמש הספק נבחר – לוחצים "שמירה".'; return; }
    var ft = t.closest('[data-filter-toggle]'); if (ft) { var fb = ft.closest('.adm-filterbox'); fb.classList.toggle('open'); ft.setAttribute('aria-expanded', String(fb.classList.contains('open'))); return; }
    if (t.closest('[data-search-toggle]')) { var top = t.closest('.adm-top'); top.classList.toggle('search-open'); if (top.classList.contains('search-open')) top.querySelector('.adm-search input').focus(); return; }
    var rm = t.closest('[data-remove-row]'); if (rm) { rm.closest('[data-row]').remove(); return; }
    var add = t.closest('[data-add-row]');
    if (add) { var k = add.dataset.addRow, tpl = $('template[data-tpl="' + k + '"]'), box = $('[data-rows="' + k + '"]'); if (tpl && box) box.insertAdjacentHTML('beforeend', tpl.innerHTML); return; }
    var mv = t.closest('[data-move]');
    if (mv) { var row = mv.closest('[data-row]'), d = mv.dataset.move; if (d === 'up' && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling); if (d === 'down' && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row); if (d === 'top') row.parentNode.insertBefore(row, row.parentNode.firstElementChild); return; }
    var all = t.closest('[data-check-all]');
    if (all) { var nm = all.getAttribute('data-check-all'); if (nm && nm !== '' ) { $$('input[type=checkbox][name="' + nm + '"]').forEach(function (c) { c.checked = all.checked; }); return; } var tb = all.closest('table'); $$('tbody input[type=checkbox]', tb).forEach(function (c) { c.checked = all.checked; }); return; }
    if (t.closest('[data-clear-file]')) { var cf = t.closest('[data-clear-file]'), nb = +(cf.getAttribute('data-buyers') || 0);
      if (nb > 0) { if (!confirm('שימו לב: ' + nb + ' לקוחות רכשו את המוצר ומורידים את הקובץ הזה. אם תסירו אותו – הם לא יוכלו להוריד יותר.\n\nלהפסקת מכירה דיגיטלית מספיק למחוק את המחיר בלשונית "מחיר".\n\nלהסיר את הקובץ בכל זאת?')) return; var cr = document.querySelector('input[name=confirmRemoveFile]'); if (cr) cr.value = '1'; }
      var bx = t.closest('[data-file-box]'); $('input[type=hidden]', bx).value = ''; $('.adm-file-state', bx).innerHTML = '<span class="badge text-bg-warning">הקובץ יוסר בשמירה</span>'; return; }
    var pv = t.closest('[data-html-preview]');
    if (pv) { var ta = pv.closest('.mb-3').querySelector('textarea'); var w = window.open('', '_blank'); w.document.write('<html dir="rtl"><body style="font-family:Heebo,sans-serif;padding:20px">' + ta.value + '</body></html>'); return; }
    var res = t.closest('[data-pick-id]');
    if (res) { e.preventDefault(); var pk = res.closest('[data-picker]'); addChip(pk, res.dataset.pickId, res.dataset.pickName); $('.adm-picker-res', pk).innerHTML = ''; $('[data-picker-q]', pk).value = ''; return; }
    var chip = t.closest('[data-rm]'); if (chip) { var pk2 = chip.closest('[data-picker]'); chip.closest('.adm-chip').remove(); syncPicker(pk2); }
  });

  // inline edits in tables (sort, qty, showHome)
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el.matches('[data-inline]')) { var fd = new FormData(); fd.append('field', el.dataset.field); fd.append('value', el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value); post(el.dataset.inline, fd).then(function (r) { toast(r.message, r.status === 'success'); }); }
    if (el.matches('[data-memo-tpl]') && el.value) { el.form.querySelector('textarea[name=text]').value = el.value; }
    if (el.matches('[data-upload-to]')) uploadImage(el);
    if (el.matches('[data-upload-gallery]')) uploadGallery(el);
    if (el.matches('[data-bucket-upload]')) uploadDigital(el);
  });

  // filters
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (el.matches('[data-filter-list]')) { var v = el.value.trim(); $$('.form-check', el.nextElementSibling).forEach(function (c) { c.style.display = !v || c.textContent.indexOf(v) >= 0 ? '' : 'none'; }); }
    if (el.matches('[data-filter-table]')) { var v2 = el.value.trim(); $$('tbody tr', el.parentNode).forEach(function (r) { r.style.display = !v2 || r.textContent.indexOf(v2) >= 0 ? '' : 'none'; }); }
    if (el.matches('[data-picker-q]')) pickerSearch(el);
  });

  // ---- product picker ----
  var pT;
  function pickerSearch(el) {
    clearTimeout(pT); var pk = el.closest('[data-picker]'), box = $('.adm-picker-res', pk), q = el.value.trim();
    if (!q) { box.innerHTML = ''; return; }
    pT = setTimeout(function () {
      fetch('/admin/adminAjax/products/lookup?q=' + encodeURIComponent(q), { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (r) {
        box.innerHTML = (r.items || []).map(function (i) { return '<a href="#" class="list-group-item list-group-item-action d-flex gap-2 align-items-center" data-pick-id="' + i.id + '" data-pick-name="' + esc(i.name) + '">' + (i.mainImage ? '<img src="' + esc(i.mainImage) + '" class="adm-thumb-xs" alt="">' : '') + '<span>' + esc(i.name) + '</span> <small class="text-muted">#' + i.id + '</small></a>'; }).join('') || '<div class="list-group-item text-muted small">לא נמצאו מוצרים</div>';
      });
    }, 250);
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function addChip(pk, id, name) {
    var chips = $('.adm-chips', pk); if ($('[data-id="' + id + '"]', chips)) return;
    chips.insertAdjacentHTML('beforeend', '<span class="adm-chip" data-id="' + id + '">' + esc(name) + ' <small>#' + id + '</small> <b data-rm>×</b></span>'); syncPicker(pk);
  }
  function syncPicker(pk) { $('input[type=hidden]', pk).value = $$('.adm-chip', pk).map(function (c) { return c.dataset.id; }).join(','); }

  // ---- uploads: presigned PUT straight to the bucket; multipart for big files ----
  function presign(file, extra) {
    var fd = new FormData(); fd.append('name', file.name); fd.append('type', file.type || 'application/octet-stream'); fd.append('size', file.size);
    Object.keys(extra || {}).forEach(function (k) { fd.append(k, extra[k]); });
    return post('/admin/adminAjax/storage/presign', fd).then(function (r) { if (r.status !== 'success') throw new Error(r.message); return r; });
  }
  function putXhr(url, body, type, onProgress) {
    return new Promise(function (ok, bad) {
      var x = new XMLHttpRequest(); x.open('PUT', url); if (type) x.setRequestHeader('Content-Type', type);
      x.upload.onprogress = function (e) { if (e.lengthComputable && onProgress) onProgress(e.loaded); };
      x.onload = function () { x.status >= 200 && x.status < 300 ? ok(x.getResponseHeader('ETag')) : bad(new Error('העלאה נכשלה (' + x.status + ')')); };
      x.onerror = function () { bad(new Error('העלאה נחסמה – ייתכן שחסרה הגדרת CORS בדלי')); }; x.send(body);
    });
  }
  function uploadFile(file, extra, progress) {
    return presign(file, extra).then(function (r) {
      if (!r.multipart) return putXhr(r.url, file, file.type || 'application/octet-stream', function (l) { progress && progress(l / file.size); }).then(function () { return r; });
      var urls = r.urls.slice(), done = new Array(r.parts).fill(0), etags = [], next = 0;
      function urlFor(n) {
        if (urls[n - 1]) return Promise.resolve(urls[n - 1]);
        var fd = new FormData(); fd.append('key', r.key); fd.append('uploadId', r.uploadId); fd.append('from', n); fd.append('count', 200);
        return post('/admin/adminAjax/storage/parts', fd).then(function (x) { x.urls.forEach(function (u, i) { urls[n - 1 + i] = u; }); return urls[n - 1]; });
      }
      function worker() {
        if (next >= r.parts) return Promise.resolve();
        var n = ++next, start = (n - 1) * r.partSize, blob = file.slice(start, Math.min(file.size, start + r.partSize));
        var attempt = function (left) {
          return urlFor(n).then(function (u) { return putXhr(u, blob, null, function (l) { done[n - 1] = l; progress && progress(done.reduce(function (a, b) { return a + b; }, 0) / file.size); }); })
            .catch(function (e) { if (left > 0) return attempt(left - 1); throw e; });
        };
        return attempt(3).then(function (etag) { if (!etag) throw new Error('הדלי לא החזיר ETag – יש להגדיר CORS עם ExposeHeaders: ETag'); etags.push({ PartNumber: n, ETag: etag }); return worker(); });
      }
      return Promise.all([worker(), worker(), worker(), worker()]).then(function () {
        var fd = new FormData(); fd.append('key', r.key); fd.append('uploadId', r.uploadId); fd.append('parts', JSON.stringify(etags));
        return post('/admin/adminAjax/storage/complete', fd).then(function (x) { if (x.status !== 'success') throw new Error(x.message); return r; });
      }).catch(function (e) { var fd = new FormData(); fd.append('key', r.key); fd.append('uploadId', r.uploadId); post('/admin/adminAjax/storage/abort', fd); throw e; });
    });
  }
  function uploadImage(el) {
    var file = el.files[0]; if (!file) return; var input = el.closest('.mb-3').querySelector('input[name="' + el.dataset.uploadTo + '"]');
    el.setAttribute('data-uploading', '1'); toast('מעלה תמונה...', true);
    uploadFile(file, { folder: el.dataset.folder }).then(function (r) { input.value = r.publicUrl || '/' + r.key; toast('התמונה הועלתה. לחצו "שמירה".', true); })
      .catch(function (e) { toast(e.message, false); }).then(function () { el.removeAttribute('data-uploading'); el.value = ''; });
  }
  function uploadGallery(el) {
    var key = el.dataset.uploadGallery, tpl = $('template[data-tpl="' + key + '"]'), box = $('[data-rows="' + key + '"]'), field = el.dataset.galleryField || 'img_url';
    var files = Array.prototype.slice.call(el.files); el.setAttribute('data-uploading', '1'); var n = 0;
    files.reduce(function (p, file) { return p.then(function () { return uploadFile(file, { folder: el.dataset.folder }).then(function (r) { box.insertAdjacentHTML('beforeend', tpl.innerHTML); var rows = $$('[data-row]', box), last = rows[rows.length - 1]; $('[name="' + field + '"]', last).value = r.publicUrl || '/' + r.key; n++; toast('הועלו ' + n + '/' + files.length, true); }); }); }, Promise.resolve())
      .then(function () { toast('ההעלאה הסתיימה. לחצו "שמירה".', true); }).catch(function (e) { toast(e.message, false); }).then(function () { el.removeAttribute('data-uploading'); el.value = ''; });
  }
  function uploadDigital(el) {
    var file = el.files[0]; if (!file) return; var bx = el.closest('[data-file-box]'), bar = $('.progress', bx), pb = $('.progress-bar', bx);
    bar.classList.remove('d-none'); el.setAttribute('data-uploading', '1');
    uploadFile(file, { kind: el.dataset.bucketUpload === 'sampleFile' ? 'sample' : 'digital', product: el.dataset.product }, function (p) { var v = Math.min(100, Math.round(p * 100)); pb.style.width = v + '%'; pb.textContent = v + '%'; })
      .then(function (r) { $('input[type=hidden]', bx).value = r.key; $('.adm-file-state', bx).innerHTML = '<span class="badge text-bg-success">הועלה</span> <code dir="ltr">' + esc(r.key) + '</code>'; pb.style.width = '100%'; pb.textContent = '100%'; toast('הקובץ הועלה. לחצו "שמירה".', true); })
      .catch(function (e) { toast(e.message, false); pb.classList.add('bg-danger'); }).then(function () { el.removeAttribute('data-uploading'); el.value = ''; });
  }

  // drag & drop ordering for [data-sortable] tbodies
  function sortable(tb) {
    var drag = null;
    $$('tr', tb).forEach(function (r) { r.draggable = true; });
    tb.addEventListener('dragstart', function (e) { drag = e.target.closest('tr'); e.dataTransfer.effectAllowed = 'move'; drag.classList.add('dragging'); });
    tb.addEventListener('dragend', function () { if (drag) drag.classList.remove('dragging'); drag = null; });
    tb.addEventListener('dragover', function (e) { e.preventDefault(); var over = e.target.closest('tr'); if (!drag || !over || over === drag) return; var r = over.getBoundingClientRect(); tb.insertBefore(drag, e.clientY > r.top + r.height / 2 ? over.nextSibling : over); });
  }
  document.addEventListener('DOMContentLoaded', function () { $$('[data-sortable]').forEach(sortable); openHashTab(); });
  if (document.readyState !== 'loading') { $$('[data-sortable]').forEach(sortable); setTimeout(openHashTab, 50); }
})();
// user menu in the top bar
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-usermenu]');
  document.querySelectorAll('.adm-usermenu-list').forEach(function (l) { if (!b || l !== b.nextElementSibling) l.hidden = true; });
  if (b) { var l = b.nextElementSibling; l.hidden = !l.hidden; b.setAttribute('aria-expanded', String(!l.hidden)); }
});
// A46 קבצים דיגיטליים: "תצוגה" shows the sales lines; ticked lines are left out of the PDF / Excel
document.addEventListener('change', function (e) {
  var f = e.target.closest('form[data-digital-report]'); if (!f) return;
  if (e.target.matches('[data-digital-show]')) {
    var p = new URLSearchParams(new FormData(f)); p.delete('format'); p.set('am', 'ProductsDigitalDownloads'); p.set('ac', 'pdd_statistics');
    if (e.target.checked) p.set('show', '1'); else p.delete('show');
    var v = p.getAll('vendor').join(','); p.delete('vendor'); if (v) p.set('vendor', v);
    location.href = '/admin?' + p.toString(); return;
  }
  if (e.target.matches('[data-exclude-all]')) f.querySelectorAll('[data-exclude-row]').forEach(function (c) { c.checked = e.target.checked; });
  if (e.target.matches('[data-exclude-row], [data-exclude-all]')) f.querySelector('input[name=ex]').value = [].map.call(f.querySelectorAll('[data-exclude-row]:checked'), function (c) { return c.value; }).join(',');
});
// user card → הזמנות ספק: ticking "סטטוס" saves at once and locks the box (as in the legacy admin)
document.addEventListener('change', function (e) {
  var cb = e.target.closest('[data-supplier-item]'); if (!cb || !cb.checked) return;
  var fd = new FormData(); fd.append('item_id', cb.getAttribute('data-supplier-item'));
  fetch('/admin/adminAjax/ProductUserSuppliers/update_order_item_status', { method: 'POST', body: fd, credentials: 'same-origin' })
    .then(function (r) { return r.json(); }).then(function (d) { if (d.status === 'success') cb.disabled = true; else { cb.checked = false; alert(d.message || 'שגיאה'); } })
    .catch(function () { cb.checked = false; alert('שגיאה בשמירה'); });
});

// order lines: "לא להציג לאמן" – saved at once (left out of the artist report and the supplier's personal area)
document.addEventListener('change', function (e) {
  var cb = e.target.closest('[data-vendor-hide]'); if (!cb) return;
  var fd = new FormData(); fd.append('item_id', cb.getAttribute('data-vendor-hide')); fd.append('on', cb.checked ? '1' : '0');
  cb.disabled = true;
  fetch('/admin/adminAjax/orders/vendor_hide', { method: 'POST', body: fd, credentials: 'same-origin' })
    .then(function (r) { return r.json(); }).then(function (d) { cb.disabled = false; if (d.status !== 'success') { cb.checked = !cb.checked; alert(d.message || 'שגיאה'); } })
    .catch(function () { cb.disabled = false; cb.checked = !cb.checked; alert('שגיאה בשמירה'); });
});

// user card → הזמנות ספק: "לא להציג לספק" / "להציג שוב" on an order. Saved at once; the row stays on the screen, so a mistake is one click to undo.
(function () {
  var seq = 0;
  function set(order, off) { document.querySelectorAll('[data-vs-order="' + order + '"]').forEach(function (c) { c.classList.toggle('is-off', off); }); }
  function counts() { // the numbers above the list, from the server
    var n = ++seq;
    fetch(location.href.split('#')[0], { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (h) {
      if (!h || n !== seq) return;
      var doc = new DOMParser().parseFromString(h, 'text/html');
      document.querySelectorAll('[data-vs]').forEach(function (el) { var f = doc.querySelector('[data-vs="' + el.getAttribute('data-vs') + '"]'); if (f) el.innerHTML = f.innerHTML; });
    }).catch(function () {});
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-vs-set]'); if (!b) return;
    var c = b.closest('[data-vs-order]'), order = c.getAttribute('data-vs-order'), off = b.getAttribute('data-vs-set') === '1';
    if (c.dataset.busy) return;
    var fd = new FormData(); fd.append('user_id', c.getAttribute('data-vs-user')); fd.append('on', off ? '1' : '0');
    c.dataset.busy = '1'; b.disabled = true;
    fetch('/admin/adminAjax/orders/vendor_hide_order/' + order, { method: 'POST', body: fd, credentials: 'same-origin' })
      .then(function (r) { return r.json(); }).then(function (d) {
        window.__admToast(d.message || (d.status === 'success' ? 'נשמר' : 'שגיאה'), d.status === 'success');
        if (d.status === 'success') { set(order, off); counts(); }
      }).catch(function () { window.__admToast('שגיאה בשמירה', false); })
      .then(function () { delete c.dataset.busy; b.disabled = false; var o = c.querySelector(c.classList.contains('is-off') ? '.vs-show' : '.vs-hide'); if (o) o.focus({ preventScroll: true }); });
  });
})();

// ---- shell: desktop = compact sidebar (remembered), phone/tablet = off-canvas drawer with backdrop, Esc and swipe to close ----
function admSide(open) {
  var sh = document.getElementById('admShell'); if (!sh) return;
  if (window.matchMedia('(min-width: 992px)').matches) {
    var small = !sh.classList.contains('small'); sh.classList.toggle('small', small);
    try { localStorage.setItem('admSmall', small ? '1' : ''); } catch (e) {}
    return;
  }
  var on = open === undefined ? !sh.classList.contains('side-open') : open;
  sh.classList.toggle('side-open', on); document.body.style.overflow = on ? 'hidden' : '';
  if (on) { var cur = sh.querySelector('.adm-nav-group.current'); if (cur) cur.scrollIntoView({ block: 'center' }); }
}
(function () {
  var sh = document.getElementById('admShell'); if (!sh) return;
  try { if (localStorage.getItem('admSmall')) sh.classList.add('small'); } catch (e) {}
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sh.classList.contains('side-open')) admSide(false); });
  window.addEventListener('resize', function () { if (window.innerWidth >= 992 && sh.classList.contains('side-open')) admSide(false); });
  var side = document.getElementById('admSide'), x0 = null, y0 = 0;
  side.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  side.addEventListener('touchend', function (e) {
    if (x0 === null) return; var dx = e.changedTouches[0].clientX - x0, dy = Math.abs(e.changedTouches[0].clientY - y0); x0 = null;
    if (dx > 70 && dx > dy * 1.5) admSide(false); // drawer opens from the right – swipe right to close
  }, { passive: true });
  // filters in use → show "פעיל" on the folded filter button
  document.querySelectorAll('.adm-filterbox').forEach(function (b) {
    var on = [].some.call(b.querySelectorAll('.adm-filters input:not([type=hidden]), .adm-filters select'), function (i) { return i.value !== ''; });
    if (on) { b.querySelector('.adm-filter-on').hidden = false; }
  });
  // bottom bar "הוספת מוצר" → the quick-add form on the products list
  if (location.hash === '#add') { var q = document.querySelector('form[action*="create_quickly"] input[name="name"]'); if (q) { q.scrollIntoView({ block: 'center' }); setTimeout(function () { q.focus(); }, 150); } }
})();

// ---- an icon on every button, chosen by its wording, so save / add / delete / edit / view look different at a glance ----
(function () {
  var RULES = [
    [/^(שמירה|שמירת|עדכון|שינוי סטטוס|החלה|אישור|כניסה)/, 'check'],
    [/^(חיפוש|סינון)/, 'magnifier'],
    [/^איפוס/, 'refresh'],
    [/^(חזרה|הקודם)/, 'arrow-right'],
    [/^(הבא)$/, 'arrow-left'],
    [/^(מחיקה|מחיקת|הסרה|הסרת|העברה לסל|ריקון)/, 'trash'],
    [/^(עריכה|עריכת)/, 'pencil'],
    [/^(צפייה|תצוגה|הצגה)/, 'eye'],
    [/^(\+\s*|הוספה|הוספת|יצירת|חדש)/, 'plus'],
    [/^(ייצוא|PDF|Excel|דוח|דו"ח)/, 'doc'],
    [/^(הורדה|הורדת)/, 'cloud-download'],
    [/^(העלאה|העלאת|ייבוא|הרצת ייבוא)/, 'cloud-upload'],
    [/^(כרטיס|משתמש)/, 'user'],
    [/^(סידור|לראש)/, 'list'],
    [/^(פריטים|מוצרים)/, 'bag'],
    [/^(שחזור)/, 'action-undo'],
    [/^(התעלמות)/, 'close'],
    [/^(הפניה)/, 'share-alt'],
    [/^(הפעלת|הרצה)/, 'control-play'],
  ];
  function deco(root) {
    (root || document).querySelectorAll('.adm-main .btn, .adm-login .btn').forEach(function (b) {
      if (b.dataset.ico || b.querySelector('i,svg,img') || b.closest('.adm-tabs')) return;
      var t = (b.textContent || '').trim(); if (!t || t.length > 40) return;
      if (b.tagName === 'A' && /^עדכון/.test(t)) { b.dataset.ico = '1'; b.insertAdjacentHTML('afterbegin', '<i class="icon-pencil" aria-hidden="true"></i>'); return; } // a link named "עדכון" opens an editor
      for (var i = 0; i < RULES.length; i++) if (RULES[i][0].test(t)) {
        b.dataset.ico = '1';
        if (/^\+\s*/.test(t)) { for (var n = b.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && /\+/.test(n.nodeValue)) { n.nodeValue = n.nodeValue.replace(/^\s*\+\s*/, ''); break; } }
        b.insertAdjacentHTML('afterbegin', '<i class="icon-' + RULES[i][1] + '" aria-hidden="true"></i>');
        break;
      }
    });
  }
  deco();
  new MutationObserver(function (m) { m.forEach(function (r) { r.addedNodes.forEach(function (n) { if (n.nodeType === 1) deco(n.parentNode || n); }); }); }).observe(document.body, { childList: true, subtree: true });
})();

// ---- menu search: type part of a screen name, matching screens are shown with their groups opened ----
(function () {
  var q = document.querySelector('[data-nav-filter]'); if (!q) return;
  var groups = [].slice.call(document.querySelectorAll('.adm-nav-group')), none = document.querySelector('.adm-nav-none');
  var keep = groups.map(function (g) { return g.classList.contains('open'); });
  // Hebrew final letters: "קופון" must find "קופונים"
  var N = function (x) { return x.replace(/ך/g, 'כ').replace(/ם/g, 'מ').replace(/ן/g, 'נ').replace(/ף/g, 'פ').replace(/ץ/g, 'צ').replace(/["'״׳]/g, '').toLowerCase(); };
  q.addEventListener('input', function () {
    var v = N(q.value.trim()), any = false;
    groups.forEach(function (g, gi) {
      var head = g.querySelector('.adm-nav-head span'), links = [].slice.call(g.querySelectorAll('ul a'));
      links.forEach(function (a) { if (!a.dataset.t) a.dataset.t = a.textContent; a.textContent = a.dataset.t; });
      if (!v) { g.hidden = false; links.forEach(function (a) { a.parentNode.hidden = false; }); g.classList.toggle('open', keep[gi]); return; }
      var gm = head && N(head.textContent).indexOf(v) > -1, hit = 0;
      links.forEach(function (a) {
        var i = N(a.dataset.t).indexOf(v), m = i > -1 || gm; a.parentNode.hidden = !m;
        if (m) { hit++; if (i > -1 && N(a.dataset.t).length === a.dataset.t.length) { a.textContent = ''; a.append(a.dataset.t.slice(0, i)); var mk = document.createElement('mark'); mk.textContent = a.dataset.t.slice(i, i + v.length); a.append(mk, a.dataset.t.slice(i + v.length)); } }
      });
      var show = hit > 0 || (gm && !links.length); g.hidden = !show; g.classList.toggle('open', show && links.length > 0); if (show) any = true;
    });
    if (none) none.hidden = any || !v;
  });
  q.addEventListener('keydown', function (e) { if (e.key === 'Enter') { var a = document.querySelector('.adm-nav-group:not([hidden]) li:not([hidden]) a, .adm-nav-group:not([hidden]) > a.adm-nav-head'); if (a) { e.preventDefault(); location.href = a.href; } } });
})();

// a link ending in #<tab key> (for example #supplier in a user card) opens that tab
(function () {
  function open() {
    var h = (location.hash || '').slice(1); if (!h) return;
    var t = document.querySelector('.adm-tabs [data-tab-key="' + h.replace(/[^a-z0-9_-]/gi, '') + '"]');
    if (t) { t.click(); setTimeout(function () { t.scrollIntoView({ block: 'start' }); }, 50); }
  }
  open(); window.addEventListener('hashchange', open);
})();

// "בחירה" next to an image field: choose one of the images already uploaded (like the legacy file manager)
function pickImage(btn) {
  var box = btn.closest('.mb-3'), input = box.querySelector('input[name="' + btn.dataset.pickImage + '"]');
  var ov = document.createElement('div'); ov.className = 'adm-picker-ov';
  ov.innerHTML = '<div class="adm-picker-box" role="dialog" aria-label="בחירת תמונה"><div class="d-flex justify-content-between align-items-center mb-2"><b>בחירת תמונה</b><button type="button" class="btn btn-sm btn-light" data-close>סגירה</button></div><input type="search" class="form-control form-control-sm mb-2" placeholder="סינון לפי שם קובץ"><div class="adm-picker-grid"><p class="text-muted">טוען…</p></div></div>';
  document.body.appendChild(ov);
  var close = function () { ov.remove(); };
  ov.addEventListener('click', function (e) { if (e.target === ov || e.target.closest('[data-close]')) close(); var im = e.target.closest('[data-url]'); if (im) { input.value = im.dataset.url; var pv = box.querySelector('img.adm-thumb'); if (!pv) { pv = document.createElement('img'); pv.className = 'adm-thumb mt-2'; box.appendChild(pv); } pv.src = im.dataset.url; (window.__admToast || function () {})('נבחרה תמונה. לחצו "שמירה".', true); close(); } });
  fetch('/admin/adminAjax/media/list', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) {
    var grid = ov.querySelector('.adm-picker-grid'), q = ov.querySelector('input');
    var draw = function () { var f = q.value.trim().toLowerCase(); var list = (j.items || []).filter(function (u) { return !f || u.toLowerCase().indexOf(f) > -1; }); grid.innerHTML = list.length ? list.map(function (u) { return '<button type="button" class="adm-picker-item" data-url="' + u.replace(/"/g, '&quot;') + '"><img src="' + u.replace(/"/g, '&quot;') + '" loading="lazy" alt=""><span dir="ltr">' + u.split('/').pop() + '</span></button>'; }).join('') : '<p class="text-muted">אין תמונות שהועלו עדיין. העלו בכפתור "בחירת תמונה".</p>'; };
    q.addEventListener('input', draw); draw();
  }).catch(function () { ov.querySelector('.adm-picker-grid').innerHTML = '<p class="text-danger">לא ניתן לטעון את רשימת התמונות</p>'; });
}

// Description fields: a visual editor (like the legacy admin) over the HTML textarea. The textarea stays the value that is saved;
// it is rewritten only after a real edit, so opening and saving a product never changes stored HTML (keepUnchanged).
(function () {
  var BTNS = [
    ['bold', '<b>B</b>', 'מודגש'], ['italic', '<i>I</i>', 'נטוי'], ['underline', '<u>U</u>', 'קו תחתון'], ['|'],
    ['h2', 'כותרת', 'כותרת'], ['h3', 'כותרת משנה', 'כותרת משנה'], ['p', 'פסקה', 'טקסט רגיל'], ['|'],
    ['insertUnorderedList', '• רשימה', 'רשימה'], ['insertOrderedList', '1. רשימה', 'רשימה ממוספרת'], ['|'],
    ['justifyRight', '⇥', 'יישור לימין'], ['justifyCenter', '≡', 'מירכוז'], ['justifyLeft', '⇤', 'יישור לשמאל'], ['|'],
    ['link', '🔗 קישור', 'הוספת קישור'], ['unlink', 'הסרת קישור', 'הסרת קישור'], ['removeFormat', 'ניקוי עיצוב', 'ניקוי עיצוב'], ['|'],
    ['source', '&lt;/&gt; קוד', 'עריכת קוד HTML']
  ];
  function init(ta) {
    if (ta.dataset.rte) return; ta.dataset.rte = '1';
    var wrap = document.createElement('div'); wrap.className = 'adm-rte-wrap';
    var bar = document.createElement('div'); bar.className = 'adm-rte-bar';
    bar.innerHTML = BTNS.map(function (b) { return b[0] === '|' ? '<span class="adm-rte-sep"></span>' : '<button type="button" class="adm-rte-btn" data-cmd="' + b[0] + '" title="' + b[2] + '" aria-label="' + b[2] + '">' + b[1] + '</button>'; }).join('');
    var ed = document.createElement('div'); ed.className = 'adm-rte gt-content'; ed.contentEditable = 'true'; ed.dir = 'rtl'; ed.innerHTML = ta.value;
    ta.parentNode.insertBefore(wrap, ta); wrap.appendChild(bar); wrap.appendChild(ed); wrap.appendChild(ta);
    ta.classList.add('d-none'); ta.setAttribute('dir', 'ltr');
    var sync = function () { ta.value = ed.innerHTML; ta.dispatchEvent(new Event('change', { bubbles: true })); };
    ed.addEventListener('input', sync);
    ed.addEventListener('paste', function (e) { // pasted text arrives clean (Word / web pages bring hidden formatting)
      var t = (e.clipboardData || window.clipboardData).getData('text/plain'); if (t == null) return; e.preventDefault();
      var html = t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').split(/\r?\n\r?\n+/).map(function (p) { return p.replace(/\r?\n/g, '<br>'); }).join('</p><p>');
      document.execCommand('insertHTML', false, t.indexOf('\n\n') > -1 ? '<p>' + html + '</p>' : html);
    });
    ta.addEventListener('input', function () { if (!ta.classList.contains('d-none')) ed.innerHTML = ta.value; });
    bar.addEventListener('mousedown', function (e) { if (e.target.closest('.adm-rte-btn')) e.preventDefault(); }); // keep the selection
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('.adm-rte-btn'); if (!b) return; var c = b.dataset.cmd;
      if (c === 'source') { var src = ta.classList.toggle('d-none') === false; ed.classList.toggle('d-none', src); b.classList.toggle('active', src); $$('.adm-rte-btn', bar).forEach(function (x) { if (x !== b) x.disabled = src; }); if (!src) ed.innerHTML = ta.value; return; }
      ed.focus();
      if (c === 'link') { var u = prompt('כתובת הקישור:', 'https://'); if (u) document.execCommand('createLink', false, u); }
      else if (c === 'h2' || c === 'h3' || c === 'p') document.execCommand('formatBlock', false, c);
      else document.execCommand(c, false, null);
      sync();
    });
  }
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var run = function () { $$('textarea.adm-html').forEach(init); };
  if (document.readyState !== 'loading') run(); else document.addEventListener('DOMContentLoaded', run);
})();

/* order shipping label: copy / print (owner 2026-12-20) */
document.addEventListener('click', function (e) {
  var c = e.target.closest && e.target.closest('[data-copy]');
  if (c) {
    var el = document.querySelector(c.getAttribute('data-copy')); if (!el) return;
    var t = el.innerText, done = function () { var o = c.textContent; c.textContent = 'הועתק ✓'; setTimeout(function () { c.textContent = o; }, 1500); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(done, function () { fallback(); });
    else fallback();
    function fallback() { var ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (x) {} ta.remove(); }
    return;
  }
  var p = e.target.closest && e.target.closest('[data-print-label]');
  if (p) {
    var l = document.querySelector(p.getAttribute('data-print-label')); if (!l) return;
    var w = window.open('', '_blank', 'width=700,height=800'); if (!w) return;
    var esc = function (s) { return s.replace(/[&<>]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]; }); };
    w.document.write('<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><title>תווית משלוח</title><style>body{margin:24px;font-family:Arial,"Heebo",sans-serif}pre{font:bold 28px/1.35 Arial,"Heebo",sans-serif;white-space:pre-wrap;margin:0}@media print{body{margin:10mm}}</style></head><body><pre>' + esc(l.innerText) + '</pre><script>window.onload=function(){window.print()}<\/script></body></html>');
    w.document.close();
  }
});

/* orders list: click the customer's name → his details + all his orders (owner 2026-12-21) */
document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('[data-customer]');
  var box = document.getElementById('custModal');
  if (!a) { if (box && (e.target === box || (e.target.closest && e.target.closest('[data-cust-close]')))) box.remove(); return; }
  e.preventDefault(); e.stopPropagation();
  if (box) box.remove();
  box = document.createElement('div'); box.id = 'custModal'; box.className = 'cust-modal';
  box.innerHTML = '<div class="cust-dlg" role="dialog" aria-modal="true"><button type="button" class="cust-x" data-cust-close aria-label="סגירה">×</button><div class="cust-body">טוען…</div></div>';
  document.body.appendChild(box);
  fetch('/admin/adminAjax/orders/customer/' + a.getAttribute('data-customer'), { method: 'POST', credentials: 'same-origin' })
    .then(function (r) { return r.json(); })
    .then(function (d) { var b = box.querySelector('.cust-body'); if (d.status === 'success') b.innerHTML = d.html; else b.textContent = d.message || 'שגיאה'; })
    .catch(function () { box.querySelector('.cust-body').textContent = 'שגיאה בטעינה'; });
}, true);
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { var b = document.getElementById('custModal'); if (b) b.remove(); } });

/* orders list: "קישור מעקב" → paste the courier's link, the customer gets it by mail (owner 2026-12-24) */
(function () {
  function q(s, r) { return (r || document).querySelector(s); }
  function link(v) { // for the "open to check" button; the server decides (lib/admin/tracking.ts trackingLink)
    v = String(v || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
    var m = v.match(/https?:\/\/[^\s<>"'`]+/i), l = m ? m[0].replace(/[.,;:!?)\]}\u0590-\u05ff]+$/, '') : '';
    if (l && (!/^https?:\/\/([^\/?#]*\.)?israelpost\.co\.il([\/?#]|$)/i.test(l) || /[?&]itemcode=[^&#]/i.test(l))) return l;
    var t = (l ? v.replace(l, ' ') : v).toUpperCase(), w = t.replace(/[\s-]+/g, ''), n = /^[A-Z0-9]{2}\d{9}IL$/.test(w) ? w : (t.match(/(?:^|[^A-Z0-9])([A-Z0-9]{2}\d{9}IL)(?![A-Z0-9])/) || [])[1];
    return n ? 'https://doar.israelpost.co.il/deliverytracking?itemcode=' + n : '';
  }
  function refresh() { // the list in place, without a jump
    fetch(location.href.split('#')[0], { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (h) {
      var now = document.querySelectorAll('.adm-content [data-live]'), doc = h && new DOMParser().parseFromString(h, 'text/html'), f = doc ? doc.querySelectorAll('.adm-content [data-live]') : [];
      if (!now.length || f.length !== now.length) { location.reload(); return; }
      var on = [].map.call(document.querySelectorAll('input[name="sel"]:checked'), function (c) { return c.value; });
      now.forEach(function (el, i) { el.innerHTML = f[i].innerHTML; });
      document.querySelectorAll('input[name="sel"]').forEach(function (c) { if (on.indexOf(c.value) > -1) c.checked = true; });
    }).catch(function () { location.reload(); });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-track]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    var old = document.getElementById('custModal'); if (old) old.remove();
    var cur = b.getAttribute('data-track-link') || '', mail = b.getAttribute('data-track-mail') || '';
    var box = document.createElement('div'); box.id = 'custModal'; box.className = 'cust-modal';
    box.innerHTML = '<div class="cust-dlg trk-dlg" role="dialog" aria-modal="true" aria-labelledby="trkT"><button type="button" class="cust-x" data-cust-close aria-label="סגירה">×</button><form><h5 class="cust-title" id="trkT"></h5><label class="form-label" for="trkPop">מספר משלוח או קישור מעקב</label><textarea class="form-control" id="trkPop" name="trackingCode" rows="2" dir="ltr" placeholder="RR123456789IL" autocomplete="off"></textarea><div class="form-text">מספיק מספר המשלוח של דואר ישראל, והאתר בונה את הקישור. אפשר גם להדביק קישור מלא.</div><p class="trk-to"></p><div class="trk-err" role="alert"></div><div class="d-flex flex-wrap gap-2 mt-3"><button class="btn btn-primary" data-ico="1"></button><a class="btn btn-light" data-ico="1" target="_blank" rel="noopener noreferrer" hidden>פתיחת הקישור לבדיקה</a></div></form></div>';
    q('.cust-title', box).textContent = 'הזמנה #' + b.getAttribute('data-track-num') + (b.getAttribute('data-track-name') ? ' · ' + b.getAttribute('data-track-name') : '');
    var to = q('.trk-to', box); to.textContent = mail ? 'המייל יישלח אל ' : 'אין כתובת מייל בהזמנה. הקישור יופיע רק באזור האישי של הלקוח.'; if (mail) { var m = document.createElement('bdi'); m.textContent = mail; to.appendChild(m); }
    var ta = q('textarea', box), go = q('button.btn', box), test = q('a.btn', box); ta.value = cur;
    go.textContent = cur ? 'שמירה ושליחה שוב ללקוח' : 'שמירה ושליחה ללקוח';
    function sync() { var l = link(ta.value); test.hidden = !l; if (l) test.href = l; else test.removeAttribute('href'); q('.trk-err', box).textContent = ''; }
    sync(); ta.addEventListener('input', sync);
    ta.addEventListener('keydown', function (k) { if (k.key === 'Enter') { k.preventDefault(); q('form', box).requestSubmit(); } });
    q('form', box).addEventListener('submit', function (s) {
      s.preventDefault(); s.stopPropagation(); if (go.disabled) return; go.disabled = true;
      fetch('/admin/adminAjax/orders/send_tracking/' + b.getAttribute('data-track'), { method: 'POST', body: new FormData(q('form', box)), credentials: 'same-origin' })
        .then(function (r) { return r.json(); }).then(function (d) {
          if (d.status !== 'success') { q('.trk-err', box).textContent = d.message || 'שגיאה'; ta.focus(); return; }
          box.remove(); window.__admToast(d.message, d.mailed !== false); refresh();
        }).catch(function () { q('.trk-err', box).textContent = 'שגיאת תקשורת. בדקו ברשימה אם הקישור נשמר לפני ניסיון נוסף'; }).then(function () { go.disabled = false; });
    });
    document.body.appendChild(box); ta.focus(); ta.select();
  }, true);

  /* "שליחת מעקב בלי הזמנה": the same mail to a customer who ordered by phone (owner 2026-12-25) */
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-track-free]'); if (!b) return;
    e.preventDefault(); var old = document.getElementById('custModal'); if (old) old.remove();
    var box = document.createElement('div'); box.id = 'custModal'; box.className = 'cust-modal';
    box.innerHTML = '<div class="cust-dlg trk-dlg" role="dialog" aria-modal="true" aria-labelledby="trfT"><button type="button" class="cust-x" data-cust-close aria-label="סגירה">×</button><form novalidate><h5 class="cust-title" id="trfT">שליחת מעקב בלי הזמנה</h5><p class="trf-lead">ללקוחות שהזמינו בטלפון ואין להם הזמנה באתר. הם מקבלים את אותו מייל.</p>'
      + '<label class="form-label" for="trfN">שם הלקוח</label><input class="form-control" id="trfN" name="name" autocomplete="off">'
      + '<label class="form-label" for="trfM">מייל</label><input class="form-control" id="trfM" name="email" type="email" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="name@gmail.com">'
      + '<label class="form-label" for="trfC">מספר משלוח או קישור מעקב</label><input class="form-control" id="trfC" name="trackingCode" dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="RR123456789IL">'
      + '<label class="form-label" for="trfI">מה בחבילה (לא חובה, כל מוצר בשורה)</label><textarea class="form-control" id="trfI" name="items" rows="2"></textarea>'
      + '<div class="trk-err" role="alert"></div><div class="d-flex flex-wrap gap-2 mt-3"><button class="btn btn-primary" data-ico="1">שליחה ללקוח</button><button type="button" class="btn btn-light" data-ico="1" data-trf-see>תצוגה מקדימה</button></div></form><div class="trf-see" hidden></div><div class="trf-last"></div></div>';
    var form = q('form', box), er = q('.trk-err', box), go = q('button.btn-primary', box), force = false;
    function reset() { er.textContent = ''; if (force) { force = false; go.textContent = 'שליחה ללקוח'; } }
    function post(act) {
      var fd = new FormData(form); fd.set('act', act); if (force) fd.set('force', '1');
      return fetch('/admin/adminAjax/orders/free_tracking', { method: 'POST', body: fd, credentials: 'same-origin' }).then(function (r) { return r.json(); });
    }
    function fail(d) {
      er.textContent = d.message || 'שגיאה'; if (d.href) { var a = document.createElement('a'); a.href = d.href; a.textContent = 'פתיחת ההזמנה'; er.appendChild(document.createTextNode(' ')); er.appendChild(a); }
      if (d.confirm) { force = true; go.textContent = 'לשלוח בכל זאת'; }
      if (d.field) { var x = form.elements[d.field]; if (x) x.focus(); }
    }
    function last() {
      fetch('/admin/adminAjax/orders/free_tracking_list', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (d) {
        var l = q('.trf-last', box); l.textContent = ''; if (!d.rows || !d.rows.length) return;
        var h = document.createElement('b'); h.textContent = 'נשלחו לאחרונה'; l.appendChild(h);
        d.rows.forEach(function (r) {
          var p = document.createElement('div'), m = document.createElement('bdi'), a = document.createElement('a'); m.textContent = r.email; a.href = r.link; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.dir = 'ltr'; a.textContent = r.code.length > 30 ? 'קישור' : r.code;
          p.appendChild(document.createTextNode((r.name ? r.name + ' · ' : ''))); p.appendChild(m); p.appendChild(document.createTextNode(' · ')); p.appendChild(a); p.appendChild(document.createTextNode(' · ' + r.at)); l.appendChild(p);
        });
      }).catch(function () {});
    }
    form.addEventListener('input', reset);
    q('[data-trf-see]', box).addEventListener('click', function () {
      var s = q('.trf-see', box); reset();
      post('preview').then(function (d) { if (d.status !== 'success') { s.hidden = true; fail(d); return; } s.textContent = ''; var i = document.createElement('iframe'); i.title = 'המייל שהלקוח מקבל'; i.setAttribute('sandbox', ''); i.srcdoc = d.html; s.appendChild(i); s.hidden = false; s.scrollIntoView({ block: 'nearest' }); }).catch(function () { er.textContent = 'שגיאת תקשורת'; });
    });
    form.addEventListener('submit', function (s) {
      s.preventDefault(); s.stopPropagation(); if (go.disabled) return; go.disabled = true; er.textContent = '';
      post('send').then(function (d) { if (d.status !== 'success') { fail(d); return; } box.remove(); window.__admToast(d.message, true); })
        .catch(function () { er.textContent = 'שגיאת תקשורת. בדקו ב"נשלחו לאחרונה" אם המייל יצא לפני ניסיון נוסף'; last(); }).then(function () { go.disabled = false; });
    });
    document.body.appendChild(box); q('#trfN', box).focus(); last();
  }, true);
})();

/* orders list: hover a row → the products in that order (owner 2026-12-20) */
(function () {
  var pop = null, cur = null;
  function hide() { if (pop) pop.style.display = 'none'; cur = null; }
  document.addEventListener('mouseover', function (e) {
    if (!window.matchMedia('(hover: hover)').matches) return;
    var tr = e.target.closest && e.target.closest('tr'); var src = tr && tr.querySelector('[data-items]');
    if (!src) { if (cur && !(e.target.closest && e.target.closest('.ord-pop'))) hide(); return; }
    if (cur === tr) return; cur = tr;
    if (!pop) { pop = document.createElement('div'); pop.className = 'ord-pop'; document.body.appendChild(pop); }
    pop.innerHTML = src.getAttribute('data-items'); pop.style.display = 'block';
    var r = tr.getBoundingClientRect(), h = pop.offsetHeight, top = r.bottom + 4;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 4);
    pop.style.top = top + 'px'; pop.style.right = Math.max(8, window.innerWidth - r.right + 40) + 'px';
  });
  window.addEventListener('scroll', hide, true);
})();

// ---- phone orders waiting for a call: checked once a minute, so the box appears without refreshing the screen ----
(function () {
  var box = document.getElementById('admPhone'); if (!box) return;
  var title = document.title;
  function show(n) {
    document.title = n ? '(' + n + ') ' + title : title;
    document.querySelectorAll('[data-phone-n]').forEach(function (e) { e.textContent = n; e.hidden = !n; });
  }
  show(+box.dataset.count || 0);
  function check() {
    fetch('/admin/adminAjax/orders/phone_alert', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || d.status !== 'success') return;
      if (+box.dataset.count === d.count && +box.dataset.last === d.last) return;
      var isNew = d.last > (+box.dataset.last || 0);
      box.dataset.count = d.count; box.dataset.last = d.last; box.innerHTML = d.html; show(d.count);
      if (isNew && d.count && window.__admToast) window.__admToast('הזמנה טלפונית חדשה ממתינה לשיחה', false); // no jump: somebody may be typing
    }).catch(function () {});
  }
  setInterval(check, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
})();

// ---- search while typing (owner 2026-12-24): the orders / customers lists filter themselves, and the top bar shows results under it ----
(function () {
  function typed(input, wait, fn) { var t; input.addEventListener('input', function (e) { if (e.isComposing) return; clearTimeout(t); t = setTimeout(fn, wait); }); }
  // one request at a time: a newer letter cancels the older request, so an old answer never replaces a newer one
  function loader() {
    var ctl = null;
    return function (url, done, fail) {
      if (ctl) ctl.abort(); var c = ctl = new AbortController();
      fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: c.signal }).then(function (r) { if (r.status === 401) { location.reload(); throw 0; } return r.json(); })
        .then(function (d) { if (c !== ctl) return; if (d.status === 'success') done(d.html); else fail && fail(); })
        .catch(function (e) { if (c === ctl && !(e && e.name === 'AbortError')) fail && fail(); });
    };
  }

  var parts = [].slice.call(document.querySelectorAll('.adm-content [data-live]')), form = document.querySelector('.adm-content .adm-filters');
  if (form && parts.length) {
    var load = loader(), cur = function () { var p = new URLSearchParams(new FormData(form)); [].slice.call(p.entries()).forEach(function (e) { if (e[1].trim() === '') p.delete(e[0]); }); return p.toString(); };
    var last = cur();
    var run = function () {
      var q = cur(); if (q === last) return; last = q;
      parts.forEach(function (p) { p.classList.add('adm-wait'); });
      load('/admin/adminAjax/search/list?' + q, function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html'), fresh = doc.querySelectorAll('[data-live]');
        parts.forEach(function (p, i) { p.classList.remove('adm-wait'); if (fresh[i]) p.innerHTML = fresh[i].innerHTML; });
        history.replaceState(null, '', '/admin?' + q); // refresh / back keep what was typed
        var on = form.parentNode.querySelector('.adm-filter-on'); if (on) on.hidden = ![].some.call(form.querySelectorAll('input:not([type=hidden]), select'), function (i) { return i.value !== ''; });
      }, function () { last = ''; parts.forEach(function (p) { p.classList.remove('adm-wait'); }); });
    };
    form.querySelectorAll('input[type=text], input[type=number]').forEach(function (i) { i.autocomplete = 'off'; typed(i, 250, run); });
  }

  var box = document.querySelector('.adm-search'), inp = box && box.querySelector('input[type=search]'); if (!inp) return;
  var top = loader(), pan = document.createElement('div'); pan.className = 'adm-live'; pan.hidden = true; box.appendChild(pan); inp.autocomplete = 'off';
  function hide() { pan.hidden = true; }
  typed(inp, 250, function () {
    var q = inp.value.trim(); if (q.length < 2) { hide(); return; }
    top('/admin/adminAjax/search/top?q=' + encodeURIComponent(q), function (html) { if (inp.value.trim().length < 2) return; pan.innerHTML = html; pan.hidden = !html; }, hide);
  });
  inp.addEventListener('focus', function () { if (pan.innerHTML && inp.value.trim().length > 1) pan.hidden = false; });
  document.addEventListener('click', function (e) { if (!box.contains(e.target)) hide(); });
  box.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { hide(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' || pan.hidden) return;
    var l = [].slice.call(pan.querySelectorAll('a')), i = l.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1); e.preventDefault();
    if (i < 0) inp.focus(); else if (l[i]) l[i].focus();
  });
})();

/* "הוספת מלאי" (owner 2026-12-24): one button for the orders list, the order, the customer popup, the dashboard and the מלאי screen.
   A popup with every product of the button: what is left, +1 / +5 / +10 or a typed number. The page is updated in place (lib/admin/stock.ts). */
(function () {
  function q(s, r) { return (r || document).querySelector(s); }
  function all(s, r) { return [].slice.call((r || document).querySelectorAll(s)); }
  function txt(n) { return n === 0 ? 'אזל' : n === 1 ? 'נשאר 1' : 'נשארו ' + n.toLocaleString('he-IL'); }
  function mark(el, n) { el.classList.toggle('is-out', n === 0); el.classList.toggle('is-low', n > 0 && n <= 2); }
  function apply(left) { // the new numbers, everywhere on the page
    Object.keys(left).forEach(function (id) { all('[data-stk-left="' + id + '"]').forEach(function (el) { el.textContent = txt(left[id]); mark(el, left[id]); }); });
    all('[data-stock]').forEach(function (b) {
      var ps = JSON.parse(b.getAttribute('data-stock')), hit = false;
      ps.forEach(function (p) { if (left[p.id] !== undefined) { p.q = left[p.id]; hit = true; } }); if (!hit) return;
      b.setAttribute('data-stock', JSON.stringify(ps));
      if (b.hasAttribute('data-stk-min')) { var low = Math.min.apply(null, ps.map(function (p) { return p.q; })); q('.stk-n', b).textContent = txt(low); mark(b, low); }
    });
    all('[data-stk-out]').forEach(function (el) { // "המלאי אזל" on an order goes away only when every product of it is back
      var ids = el.getAttribute('data-stk-out').split(',').filter(function (id) { return !(left[id] > 0); });
      if (ids.length) el.setAttribute('data-stk-out', ids.join(',')); else el.remove();
    });
  }
  function close() { var b = document.getElementById('stkModal'); if (b) b.remove(); }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.getElementById('stkModal')) { e.stopImmediatePropagation(); close(); } }, true);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-stock]'); if (!b) return;
    e.preventDefault(); e.stopPropagation(); close();
    var ps = JSON.parse(b.getAttribute('data-stock')).sort(function (x, y) { return x.q - y.q; });
    var box = document.createElement('div'); box.id = 'stkModal'; box.className = 'cust-modal stk-modal';
    box.innerHTML = '<div class="cust-dlg stk-dlg" role="dialog" aria-modal="true" aria-labelledby="stkT"><button type="button" class="cust-x" aria-label="סגירה">×</button><form novalidate><h5 class="cust-title" id="stkT">הוספת מלאי</h5><div class="stk-rows"></div><div class="stk-err" role="alert"></div><button class="btn btn-primary stk-go" data-ico="1">הוספה למלאי</button></form></div>';
    var rows = q('.stk-rows', box);
    ps.forEach(function (p, k) {
      var r = document.createElement('div'); r.className = 'stk-row';
      r.innerHTML = '<div class="stk-name"><label></label><span class="stk-left"></span></div><div class="stk-add"><button type="button" class="btn btn-light" data-n="1">+1</button><button type="button" class="btn btn-light" data-n="5">+5</button><button type="button" class="btn btn-light" data-n="10">+10</button><input type="hidden" name="pid"><input class="form-control" type="text" name="add" inputmode="numeric" dir="ltr" autocomplete="off" placeholder="כמות"><span class="stk-will" aria-live="polite"></span></div>';
      var inp = q('input[name=add]', r), will = q('.stk-will', r), left = q('.stk-left', r);
      q('label', r).textContent = p.n; q('label', r).htmlFor = inp.id = 'stkAdd' + k; q('input[name=pid]', r).value = p.id; left.textContent = txt(p.q); mark(left, p.q);
      function sync() { var n = parseInt(inp.value, 10); will.textContent = n ? 'יהיו ' + Math.max(0, p.q + n).toLocaleString('he-IL') : ''; q('.stk-err', box).textContent = ''; }
      inp.addEventListener('input', sync);
      all('[data-n]', r).forEach(function (x) { x.addEventListener('click', function () { inp.value = (parseInt(inp.value, 10) || 0) + +x.getAttribute('data-n'); sync(); }); });
      rows.appendChild(r);
    });
    var go = q('.stk-go', box), down = null; // a drag that started in a field and ended outside does not close the popup
    box.addEventListener('mousedown', function (x) { down = x.target; });
    box.addEventListener('click', function (x) { if ((x.target === box && down === box) || x.target.closest('.cust-x')) { x.stopPropagation(); close(); } });
    q('form', box).addEventListener('submit', function (s) {
      s.preventDefault(); s.stopPropagation(); if (go.disabled) return; go.disabled = true; var er = q('.stk-err', box);
      fetch('/admin/adminAjax/products/add_stock', { method: 'POST', body: new FormData(s.target), credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (d) {
        if (d.status !== 'success') { er.textContent = d.message || 'שגיאה'; return; }
        apply(d.left || {}); close(); window.__admToast(d.message, true);
      }).catch(function () { er.textContent = 'שגיאת תקשורת. רעננו את הדף ובדקו את המלאי לפני ניסיון נוסף'; }).then(function () { go.disabled = false; });
    });
    document.body.appendChild(box);
    if (window.matchMedia('(hover: hover)').matches) q('input[name=add]', box).focus(); // on a phone the keyboard would hide the buttons
  }, true);
})();
