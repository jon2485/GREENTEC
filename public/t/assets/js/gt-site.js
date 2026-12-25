/* GREENTEC 2.0 – live behaviour on top of the template (cart, wishlist, search, shop controls) */
(function () {
  function hdr() { var h = document.querySelector('.main-header'); if (h) document.documentElement.style.setProperty('--gt-hdr', h.offsetHeight + 'px'); }
  function sc() { document.documentElement.classList.toggle('gt-scrolled', window.scrollY > 40); } sc(); window.addEventListener('scroll', sc, { passive: true });
  hdr(); window.addEventListener('load', function () { hdr(); window.dispatchEvent(new Event('resize')); }); window.addEventListener('resize', hdr);
  function badge(n) {
    var b = document.querySelector('.cart-button');
    if (!b) return;
    var s = b.querySelector('.badge');
    if (!s) { s = document.createElement('span'); s.className = 'position-absolute top-0 start-0 translate-middle badge rounded-pill'; b.appendChild(s); }
    s.textContent = n; s.hidden = !n;
  }
  // extra = { v, pr } for products with sizes / add-ons. A product that needs a choice and has none
  // (e.g. tapped from a product card or quick view) opens its product page instead.
  window.gtAdd = function (id, mode, qty, extra) {
    extra = extra || {};
    return fetch('/api/cart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: +id, mode: mode, qty: qty || 1, v: extra.v, pr: extra.pr }) })
      .then(function (r) { return r.json(); }).then(function (d) {
        if (d.error) {
          if (d.error === 'choose' && extra.href) { location.href = extra.href; return Promise.reject(d); }
          alert(d.message || 'לא ניתן להוסיף לסל'); return Promise.reject(d);
        }
        badge(d.count);
        try { if (window.GT_GA_CART && window.GT_GA_FIRE) window.GT_GA_FIRE(window.GT_GA_CART.filter(function (ev) { return !ev.pid || String(ev.pid) === String(id); })); } catch (x) {}
        return d;
      });
  };
  document.addEventListener('click', function (e) {
    var so = e.target.closest('[data-soldout]');
    if (so) { e.preventDefault(); var sc = so.closest('article, .album-card, .item-box, .carousel-cell'); var sl = sc && sc.querySelector('a[href]:not([href="#"])'); if (sl) location.href = sl.href; return; }
    var a = e.target.closest('[data-add]');
    if (a && !a.hasAttribute('data-qv')) {
      e.preventDefault();
      var card = a.closest('article, .album-card, .item-box, .carousel-cell'); var ln = card && card.querySelector('a[href]:not([href="#"])');
      window.gtAdd(a.dataset.add, a.dataset.mode, 1, { href: ln ? ln.href : '' }).then(function () {
        a.classList.add('added'); var s = a.querySelector('span'); var t = s && s.textContent;
        if (s) s.textContent = 'נוסף ✓'; setTimeout(function () { a.classList.remove('added'); if (s) s.textContent = t; }, 1800);
      }).catch(function () {});
    }
    var w = e.target.closest('[data-wish]');
    if (w) {
      e.preventDefault();
      fetch('/api/wishlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: +w.dataset.wish }) })
        .then(function (r) { if (r.status === 401) { location.href = '/login?next=' + encodeURIComponent(location.pathname); return; } w.classList.toggle('on'); });
    }
  });
  // live search (replaces the template's mock suggestions)
  if (window.jQuery) {
    var $in = jQuery('.search-input-field'), $sug = jQuery('.search-suggestions'), timer;
    $in.off('input').on('input', function () {
      var v = this.value.trim(); clearTimeout(timer);
      if (v.length < 2) { $sug.addClass('d-none').empty(); return; }
      timer = setTimeout(function () {
        fetch('/api/search?q=' + encodeURIComponent(v)).then(function (r) { return r.json(); }).then(function (d) {
          $sug.empty();
          (d.items || []).forEach(function (it) {
            var el = jQuery('<a class="search-suggestion-item"><span class="name"></span><span class="category"></span></a>');
            el.attr('href', it.href); el.find('.name').text(it.name); el.find('.category').text(it.category); $sug.append(el);
          });
          $sug.toggleClass('d-none', !(d.items || []).length);
        });
      }, 180);
    });
    // while the search field is open the menu items fade away (the field takes their place instead of covering them)
    var sbw = document.querySelector('.main-header .search-box-wrapper'), sHdr = document.querySelector('.main-header');
    if (sbw && sHdr && window.MutationObserver) new MutationObserver(function () { sHdr.classList.toggle('gt-searching', sbw.classList.contains('active')); }).observe(sbw, { attributes: true, attributeFilter: ['class'] });
    jQuery(document).on('keydown', function (e) { if (e.key === 'Escape') { jQuery('.search-box-wrapper').removeClass('active'); $sug.addClass('d-none'); } });
    // the header search is a <form action="/search">; an empty search just keeps the box open
    jQuery('.gt-search-form').on('submit', function (e) { var q = jQuery(this).find('[name=q]'); if (!q.val().trim()) { e.preventDefault(); q.focus(); } });
  }
  // shop toolbar → server-side sort / paging / price filter
  var shop = document.getElementById('shopGrid');
  if (shop) {
    var u = new URL(location.href);
    function go(k, v) { u.searchParams.set(k, v); if (k !== 'page') u.searchParams.delete('page'); location.href = u.toString(); }
    var sb = document.getElementById('sortBy'), pp = document.getElementById('perPage');
    if (sb) { sb.value = u.searchParams.get('sort') || 'i'; sb.addEventListener('change', function () { go('sort', sb.value); }); }
    if (pp) { pp.value = u.searchParams.get('per') || '24'; pp.addEventListener('change', function () { go('per', pp.value); }); }
    var mn = document.getElementById('pMin'), mx = document.getElementById('pMax'), out = document.getElementById('pOut');
    if (mn && mx) {
      mn.value = u.searchParams.get('min') || 0; mx.value = u.searchParams.get('max') || mx.max;
      var upd = function () { if (+mn.value > +mx.value) { var t = mn.value; mn.value = mx.value; mx.value = t; } out.textContent = '₪' + mn.value + ' – ₪' + mx.value; };
      upd(); mn.addEventListener('input', upd); mx.addEventListener('input', upd);
      document.getElementById('pApply').addEventListener('click', function () { u.searchParams.set('min', mn.value); u.searchParams.set('max', mx.value); u.searchParams.delete('page'); location.href = u.toString(); });
    }
    document.querySelectorAll('.shop-views button').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('.shop-views button').forEach(function (x) { x.classList.toggle('active', x === b); });
        shop.classList.toggle('is-list', b.dataset.view === 'list');
      });
    });
    var st = document.getElementById('sideToggle'), side = document.getElementById('shopSide');
    if (st && side) st.addEventListener('click', function () { side.classList.toggle('open'); });
  }

  // phone/tablet menu: chevrons (rendered by the server) open sub-categories in place; no page scroll behind the open menu.
  // Delegated listeners only — never add DOM nodes inside React-rendered markup (it breaks hydration and drops handlers).
  document.addEventListener('click', function (e) {
    var c = e.target.closest('.main-header .gt-chev');
    if (c) { e.preventDefault(); e.stopPropagation(); c.closest('.nav-item').classList.toggle('open'); return; }
    if (e.target.closest('#toggle-nav')) setTimeout(function () { var nav = document.getElementById('nav'); document.documentElement.classList.toggle('gt-menu-open', !!nav && !nav.classList.contains('nav-open')); }, 0);
  });

  // manufacturer (יצרן) filter on category / search / artist pages
  (function () {
    var list = document.querySelector('.maker-list'); var chips = document.querySelector('.maker-chips');
    if (!list && !chips) return;
    function go(ids) { var u = new URL(location.href); if (ids.length) u.searchParams.set('sup', ids.join(',')); else u.searchParams.delete('sup'); u.searchParams.delete('page'); location.href = u.toString(); }
    if (list) list.addEventListener('change', function () { go([].slice.call(list.querySelectorAll('.maker-cb:checked')).map(function (c) { return c.value; })); });
    var f = document.querySelector('.maker-find');
    if (f) f.addEventListener('input', function () { var v = f.value.trim().toLowerCase(); [].forEach.call(list.children, function (li) { li.hidden = v && li.textContent.toLowerCase().indexOf(v) < 0; }); });
    if (chips) chips.addEventListener('click', function (e) { var b = e.target.closest('[data-unsup]'); if (!b) return; var cur = (new URL(location.href).searchParams.get('sup') || '').split(',').filter(Boolean); go(b.dataset.unsup === 'all' ? [] : cur.filter(function (x) { return x !== b.dataset.unsup; })); });
  })();

  // top bar: rotating announcements
  (function () {
    var items = [].slice.call(document.querySelectorAll('.gt-ann .gt-ann-item')); if (items.length < 2) return;
    var i = 0, paused = false, box = document.querySelector('.gt-ann');
    box.addEventListener('mouseenter', function () { paused = true; }); box.addEventListener('mouseleave', function () { paused = false; });
    setInterval(function () {
      if (paused || document.hidden) return;
      var cur = items[i]; i = (i + 1) % items.length; var nx = items[i];
      cur.classList.remove('on'); cur.classList.add('out');
      setTimeout(function () { cur.classList.remove('out'); }, 460);
      nx.classList.add('on');
    }, 4500);
  })();

  // ----- album sample player (lib/pages.ts samplePlayer) -----
  (function () {
    var fmt = function (t) { if (!isFinite(t) || t < 0) return '--:--'; t = Math.floor(t); return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2); };
    var frac = function (el, ev) { var r = el.getBoundingClientRect(); var x = (ev.touches ? ev.touches[0].clientX : ev.clientX); return Math.min(1, Math.max(0, (r.right - x) / r.width)); }; // RTL: fills from the right
    document.querySelectorAll('[data-gt-player]').forEach(function (box) {
      var a = box.querySelector('audio'), play = box.querySelector('[data-play]'), seek = box.querySelector('[data-seek]'), bar = box.querySelector('.player-play-bar'),
        buf = box.querySelector('.player-buffer'), cur = box.querySelector('[data-cur]'), dur = box.querySelector('[data-dur]'), mute = box.querySelector('[data-mute]'),
        vol = box.querySelector('[data-vol]'), volv = box.querySelector('.player-volume-value');
      if (!a) return;
      a.volume = 0.8;
      var draw = function () { var p = a.duration ? a.currentTime / a.duration : 0; bar.style.width = (p * 100) + '%'; seek.setAttribute('aria-valuenow', Math.round(p * 100)); cur.textContent = fmt(a.currentTime); };
      play.addEventListener('click', function () {
        if (a.paused) { document.querySelectorAll('[data-gt-player] audio').forEach(function (o) { if (o !== a) o.pause(); }); box.classList.add('is-loading'); a.play().catch(function () { box.classList.remove('is-loading'); box.classList.add('has-error'); }); }
        else a.pause();
      });
      a.addEventListener('playing', function () { box.classList.remove('is-loading', 'has-error'); box.classList.add('is-playing'); play.setAttribute('aria-label', 'השהיה'); });
      a.addEventListener('pause', function () { box.classList.remove('is-playing', 'is-loading'); play.setAttribute('aria-label', 'השמעה'); });
      a.addEventListener('ended', function () { a.currentTime = 0; draw(); });
      a.addEventListener('loadedmetadata', function () { dur.textContent = fmt(a.duration); });
      a.addEventListener('durationchange', function () { dur.textContent = fmt(a.duration); });
      a.addEventListener('timeupdate', draw);
      a.addEventListener('progress', function () { try { if (a.duration && a.buffered.length) buf.style.width = (a.buffered.end(a.buffered.length - 1) / a.duration * 100) + '%'; } catch (e) {} });
      a.addEventListener('error', function () { box.classList.remove('is-loading', 'is-playing'); box.classList.add('has-error'); box.querySelector('.player-title').textContent = 'הטעימה לא זמינה כרגע'; });
      var dragging = false, to = function (ev) { if (!a.duration) return; a.currentTime = frac(seek, ev) * a.duration; draw(); };
      seek.addEventListener('pointerdown', function (ev) { dragging = true; seek.setPointerCapture && seek.setPointerCapture(ev.pointerId); if (!a.duration) { a.preload = 'metadata'; a.load(); } to(ev); });
      seek.addEventListener('pointermove', function (ev) { if (dragging) to(ev); });
      seek.addEventListener('pointerup', function () { dragging = false; });
      seek.addEventListener('keydown', function (ev) { if (!a.duration) return; if (ev.key === 'ArrowLeft') { a.currentTime = Math.min(a.duration, a.currentTime + 5); ev.preventDefault(); } if (ev.key === 'ArrowRight') { a.currentTime = Math.max(0, a.currentTime - 5); ev.preventDefault(); } if (ev.key === ' ' || ev.key === 'Enter') { play.click(); ev.preventDefault(); } });
      var setVol = function (v) { a.volume = v; a.muted = v === 0; volv.style.width = (v * 100) + '%'; box.classList.toggle('is-muted', a.muted); };
      vol.addEventListener('pointerdown', function (ev) { setVol(frac(vol, ev)); });
      vol.addEventListener('keydown', function (ev) { if (ev.key === 'ArrowLeft') setVol(Math.min(1, a.volume + 0.1)); if (ev.key === 'ArrowRight') setVol(Math.max(0, a.volume - 0.1)); });
      mute.addEventListener('click', function () { a.muted = !a.muted; box.classList.toggle('is-muted', a.muted); volv.style.width = (a.muted ? 0 : a.volume * 100) + '%'; mute.setAttribute('aria-label', a.muted ? 'ביטול השתקה' : 'השתקה'); });
    });
  })();
})();

// account → orders: "הורדת כל הקבצים" of a bundle – one signed download after another
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-dl-all]'); if (!b) return;
  e.preventDefault();
  var ids = (b.getAttribute('data-dl-all') || '').split(',').filter(Boolean);
  ids.forEach(function (id, i) { setTimeout(function () { var f = document.createElement('iframe'); f.style.display = 'none'; f.src = '/api/download/' + id; (document.getElementById('gt-overlays') || document.body).appendChild(f); setTimeout(function () { f.remove(); }, 60000); }, i * 1500); });
});

// checkout: the submit button names the chosen payment method (lib/payMethods.ts)
(function () {
  var box = document.querySelector('[data-gt-pay]'); if (!box) return;
  var btn = document.querySelector('[data-gt-pay-submit]'); var t = {};
  try { t = JSON.parse(box.getAttribute('data-submit') || '{}'); } catch (e) {}
  function upd() { var c = box.querySelector('input[name="paymentMethod"]:checked'); if (btn && c && t[c.value]) btn.textContent = t[c.value]; }
  box.addEventListener('change', upd); upd();
})();

// checkout: "מוצר קופה" offer – add at the special price and reload the summary
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-gt-offer]'); if (!b) return;
  b.disabled = true;
  fetch('/api/cart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: +b.getAttribute('data-gt-offer'), mode: 'checkout' }) })
    .then(function () { location.reload(); }).catch(function () { b.disabled = false; });
});

/* checkout: changing the shipping method or the country updates the methods and the totals in place –
   no page reload, so the page does not jump to the top and what the customer typed stays (owner 2026-12-21) */
window.gtCheckoutGo = function (q, el) {
  var url = location.pathname + (String(q || '').charAt(0) === '?' ? q : '?' + (q || ''));
  if (el) { var all = document.querySelectorAll('.gt-ship'); for (var i = 0; i < all.length; i++) all[i].classList.remove('is-sel'); var c = el.closest('.gt-ship'); if (c) c.classList.add('is-sel'); }
  var sum = document.querySelector('.card-summary'); if (sum) sum.style.opacity = '.55';
  fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } }).then(function (r) { if (!r.ok) throw 0; return r.text(); }).then(function (html) {
    var d = new DOMParser().parseFromString(html, 'text/html');
    var nb = d.getElementById('gtShipBox'), ob = document.getElementById('gtShipBox');
    var ns = d.querySelector('.card-summary'), os = document.querySelector('.card-summary');
    if (!ns || !os) throw 0;
    if (nb && ob) ob.replaceWith(nb); else if (nb || ob) throw 0;
    os.replaceWith(ns);
    history.replaceState(null, '', url);
  }).catch(function () { location.href = url; });
};

/* checkout and sign-up: "התכוונת ל־…@gmail.com?" when the address looks mistyped (owner 2026-12-25; about 200 accounts of the old site have such an address).
   Only a suggestion: nothing changes by itself. A form sent with an open question stops once and shows it; sending again always goes through. */
window.gtMailFix = function (raw) {
  var m = String(raw || '').trim().match(/^([^@\s]+)@([^@\s]+)$/); if (!m) return '';
  var d = m[2].toLowerCase().replace(/,/g, '.').replace(/\.{2,}/g, '.').replace(/^\.|\.$/g, '');
  var OK = ['gmail.com', 'walla.com', 'walla.co.il', 'yahoo.com', 'hotmail.com', 'hotmail.co.il', 'outlook.com', 'outlook.co.il', 'icloud.com', 'live.com', 'mail.com', 'email.com', 'ymail.com', 'googlemail.com', 'gmx.com', 'aol.com', 'me.com', 'msn.com', 'okmail.co.il', 'jmail.co.il', 'jmail.com']; // the first 9 are also what a mistyped one is compared with
  // letters added, missing, replaced or swapped between two words
  function dist(a, b) {
    var t = [], i, j; for (i = 0; i <= a.length; i++) t[i] = [i]; for (j = 0; j <= b.length; j++) t[0][j] = j;
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
      t[i][j] = Math.min(t[i - 1][j] + 1, t[i][j - 1] + 1, t[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) t[i][j] = Math.min(t[i][j], t[i - 2][j - 2] + 1);
    }
    return t[a.length][b.length];
  }
  function fix() {
    if (OK.indexOf(d) >= 0) return d;
    var dot = d.indexOf('.'), name = dot < 0 ? d : d.slice(0, dot), end = dot < 0 ? '' : d.slice(dot + 1);
    if (name === 'gmail' || d === 'gmailcom') return 'gmail.com'; // Gmail has no other ending
    if (['mail', 'email', 'ymail'].indexOf(name) < 0 && dist(name, 'gmail') <= 1 && (!end || end === 'co.il' || dist(end, 'com') <= 1)) return 'gmail.com';
    for (var i = 1; i < 9; i++) if (dist(d, OK[i]) <= (/^(hot|out).*\.com$/.test(OK[i]) ? 2 : 1)) return OK[i];
    return d.replace(/\.(con|comm|vom|xom)$/, '.com').replace(/\.co\.(li|ol|i|l|ill|iil|il\w)$/, '.co.il');
  }
  var f = fix(); return f && f !== m[2].toLowerCase() ? m[1] + '@' + f : '';
};
(function () {
  var box = document.querySelector('[data-gt-mailfix]'); if (!box) return;
  var form = box.closest('form'), inp = form && form.querySelector('input[name="email"]'); if (!inp) return;
  var kept = '', asked = '';
  function hide() { box.hidden = true; box.textContent = ''; box.classList.remove('is-stop', 'is-done'); }
  function show() {
    var to = window.gtMailFix(inp.value); if (!to || inp.value.trim() === kept) { hide(); return false; }
    if (!box.hidden && box.getAttribute('data-to') === to) return true;
    hide(); box.setAttribute('data-to', to);
    var q = document.createElement('p'), a = document.createElement('bdi'), acts = document.createElement('div'), yes = document.createElement('button'), no = document.createElement('button');
    a.dir = 'ltr'; a.textContent = to; q.appendChild(document.createTextNode('התכוונת ל־')); q.appendChild(a); q.appendChild(document.createTextNode('?'));
    acts.className = 'gt-mailfix-a'; yes.type = no.type = 'button'; yes.className = 'gt-mailfix-yes'; no.className = 'gt-mailfix-no'; yes.textContent = 'כן, לתקן'; no.textContent = 'לא, הכתובת שלי נכונה';
    yes.addEventListener('click', function () { inp.value = to; hide(); box.classList.add('is-done'); box.textContent = 'הכתובת תוקנה'; box.hidden = false; });
    no.addEventListener('click', function () { kept = inp.value.trim(); hide(); });
    acts.appendChild(yes); acts.appendChild(no); box.appendChild(q); box.appendChild(acts); box.hidden = false; return true;
  }
  inp.addEventListener('change', show);
  inp.addEventListener('input', function () { if (!box.hidden) hide(); });
  form.addEventListener('submit', function (e) {
    var v = inp.value.trim(); if (asked === v || !show()) return;
    asked = v; e.preventDefault(); box.classList.add('is-stop'); box.scrollIntoView({ block: 'center' }); var y = box.querySelector('button'); if (y) y.focus({ preventScroll: true });
  });
  window.addEventListener('load', function () { setTimeout(function () { if (inp.value && document.activeElement !== inp) show(); }, 300); }); // filled in from the account
})();
