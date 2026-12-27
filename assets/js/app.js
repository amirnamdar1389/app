/* ============================================================
   زیرا | آموزش برنامه‌نویسی رایگان — اسکریپت اصلی سایت
   ============================================================ */
(function () {
  'use strict';

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };

  /* ---------- منوی موبایل ---------- */
  var toggle = $('.menu-toggle');
  var nav = $('.main-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () { nav.classList.toggle('open'); });
    $$('a', nav).forEach(function (a) {
      a.addEventListener('click', function () { nav.classList.remove('open'); });
    });
  }

  /* ---------- هدر هنگام اسکرول ---------- */
  var header = $('.site-header');
  window.addEventListener('scroll', function () {
    if (header) header.classList.toggle('scrolled', window.scrollY > 10);
    var toTop = $('#to-top');
    if (toTop) toTop.classList.toggle('show', window.scrollY > 500);
    var bar = $('#progress-bar');
    if (bar) {
      var h = document.documentElement;
      var max = h.scrollHeight - h.clientHeight;
      bar.style.width = (max > 0 ? (window.scrollY / max) * 100 : 0) + '%';
    }
  }, { passive: true });

  var toTop = $('#to-top');
  if (toTop) toTop.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });

  /* ---------- انیمیشن ورود هنگام اسکرول ---------- */
  var hasIO = typeof window.IntersectionObserver === 'function';
  var io = hasIO ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('visible'); io.unobserve(e.target); } });
  }, { threshold: 0.08 }) : null;

  function observeReveals(root) {
    var els = $$('.reveal:not(.visible)', root || document);
    els.forEach(function (el) { if (io) io.observe(el); else el.classList.add('visible'); });
  }
  observeReveals();
  // عناصری که بعداً (مثلاً با جاوااسکریپت) به صفحه اضافه می‌شوند
  if (window.MutationObserver) {
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        Array.prototype.forEach.call(m.addedNodes, function (n) {
          if (n.nodeType !== 1) return;
          if (n.classList && n.classList.contains('reveal') && !n.classList.contains('visible')) {
            if (io) io.observe(n); else n.classList.add('visible');
          }
          observeReveals(n);
        });
      });
    }).observe(document.body, { childList: true, subtree: true });
  }

  /* ---------- شمارنده آمار ---------- */
  function animateCounters() {
    $$('[data-count]').forEach(function (el) {
      var target = parseInt(el.getAttribute('data-count'), 10);
      var dur = 1600, start = null;
      function step(ts) {
        if (!start) start = ts;
        var p = Math.min((ts - start) / dur, 1);
        var val = Math.floor(target * (1 - Math.pow(1 - p, 3)));
        el.textContent = val.toLocaleString('fa-IR') + '+';
        if (p < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
  }
  var statsEl = $('.stats');
  if (statsEl) {
    if (typeof window.IntersectionObserver === 'function') {
      var cio = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) { animateCounters(); cio.disconnect(); }
      }, { threshold: 0.3 });
      cio.observe(statsEl);
    } else { animateCounters(); }
  }

  /* ---------- دکمه کپی کد ---------- */
  $$('.copy-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var pre = btn.closest('.code-block').querySelector('pre code');
      var text = pre ? pre.innerText : '';
      function done() { btn.textContent = 'کپی شد ✓'; setTimeout(function () { btn.textContent = 'کپی کد'; }, 1800); }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(function () { fallback(); });
      } else { fallback(); }
      function fallback() {
        var ta = document.createElement('textarea');
        ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch (e) {}
        document.body.removeChild(ta); done();
      }
    });
  });

  /* ---------- اشتراک‌گذاری ---------- */
  var shareBtn = $('#share-btn');
  if (shareBtn) {
    shareBtn.addEventListener('click', function () {
      var data = { title: document.title, text: document.title, url: location.href };
      if (navigator.share) { navigator.share(data).catch(function () {}); }
      else if (navigator.clipboard) { navigator.clipboard.writeText(location.href); shareBtn.textContent = 'لینک کپی شد ✓'; }
    });
  }

  /* ---------- فرم‌ها (نمایشی) ---------- */
  $$('form[data-demo]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var success = form.parentElement.querySelector('.form-success');
      if (success) { form.style.display = 'none'; success.classList.add('show'); }
    });
  });

  /* ============================================================
     رندر آموزش‌ها از داده‌ها (window.TUTORIALS)
     ============================================================ */
  var T = window.TUTORIALS || [];
  var CATS = window.CATEGORIES || {};

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function cardHTML(t, base) {
    var c = CATS[t.cat] || {};
    return '' +
      '<article class="tut-card reveal visible" style="--cat-color:' + (c.color || '#7c5cff') + '">' +
        '<a class="tut-thumb" href="' + base + 'articles/' + t.slug + '.html" aria-label="' + esc(t.title) + '">' + (c.icon || '💻') + '</a>' +
        '<div class="tut-body">' +
          '<div class="tut-meta">' +
            '<span class="tag">' + esc(t.catFa) + '</span>' +
            '<span class="tag level">' + esc(t.level) + '</span>' +
          '</div>' +
          '<h3><a href="' + base + 'articles/' + t.slug + '.html">' + esc(t.title) + '</a></h3>' +
          '<p>' + esc(t.desc) + '</p>' +
          '<div class="tut-foot"><span>⏱ ' + t.time + ' دقیقه مطالعه</span><span class="read">شروع آموزش ←</span></div>' +
        '</div>' +
      '</article>';
  }

  /* ---------- صفحه اصلی: آموزش‌های ویژه و تازه‌ترین‌ها ---------- */
  var featuredEl = $('#featured-list');
  if (featuredEl) {
    var featured = T.filter(function (t) { return t.popular; }).slice(0, 6);
    featuredEl.innerHTML = featured.map(function (t) { return cardHTML(t, ''); }).join('');
  }
  var latestEl = $('#latest-list');
  if (latestEl) {
    var latest = T.slice().sort(function (a, b) { return b.date.localeCompare(a.date); }).slice(0, 6);
    latestEl.innerHTML = latest.map(function (t) { return cardHTML(t, ''); }).join('');
  }

  /* ---------- صفحه دسته‌بندی‌ها: شمارش آموزش‌ها ---------- */
  $$('[data-cat-count]').forEach(function (el) {
    var slug = el.getAttribute('data-cat-count');
    var n = T.filter(function (t) { return t.cat === slug; }).length;
    el.textContent = n.toLocaleString('fa-IR') + ' آموزش';
  });

  /* ---------- صفحه دسته‌بندی تکی ---------- */
  var catListEl = $('#category-list');
  if (catListEl) {
    var catSlug = catListEl.getAttribute('data-category');
    var items = T.filter(function (t) { return t.cat === catSlug; });
    catListEl.innerHTML = items.length
      ? items.map(function (t) { return cardHTML(t, '../'); }).join('')
      : '<div class="empty-state"><div class="big">🔍</div><p>آموزشی یافت نشد.</p></div>';
  }

  /* ---------- صفحه همه آموزش‌ها: جستجو، فیلتر، صفحه‌بندی ---------- */
  var allListEl = $('#all-list');
  if (allListEl) {
    var state = { q: '', cat: 'all', level: 'all', sort: 'new', page: 1, perPage: 24 };
    var searchInput = $('#search-input');
    var levelSelect = $('#level-select');
    var sortSelect = $('#sort-select');
    var chipsWrap = $('#cat-chips');
    var pagWrap = $('#pagination');
    var infoEl = $('#result-info');

    // ساخت چیپ‌های دسته‌بندی
    if (chipsWrap) {
      var allChip = document.createElement('button');
      allChip.className = 'chip active'; allChip.textContent = 'همه';
      allChip.setAttribute('data-cat', 'all');
      chipsWrap.appendChild(allChip);
      Object.keys(CATS).forEach(function (slug) {
        var chip = document.createElement('button');
        chip.className = 'chip'; chip.textContent = CATS[slug].fa;
        chip.setAttribute('data-cat', slug);
        chipsWrap.appendChild(chip);
      });
      $$('.chip', chipsWrap).forEach(function (chip) {
        chip.addEventListener('click', function () {
          $$('.chip', chipsWrap).forEach(function (c) { c.classList.remove('active'); });
          chip.classList.add('active');
          state.cat = chip.getAttribute('data-cat');
          state.page = 1; render();
        });
      });
    }

    function filtered() {
      var q = state.q.trim().toLowerCase();
      var list = T.filter(function (t) {
        if (state.cat !== 'all' && t.cat !== state.cat) return false;
        if (state.level !== 'all' && t.level !== state.level) return false;
        if (q) {
          var hay = (t.title + ' ' + t.desc + ' ' + t.catFa + ' ' + t.tags.join(' ')).toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      });
      if (state.sort === 'new') list.sort(function (a, b) { return b.date.localeCompare(a.date); });
      else if (state.sort === 'old') list.sort(function (a, b) { return a.date.localeCompare(b.date); });
      else if (state.sort === 'short') list.sort(function (a, b) { return a.time - b.time; });
      else if (state.sort === 'long') list.sort(function (a, b) { return b.time - a.time; });
      return list;
    }

    function render() {
      var list = filtered();
      var pages = Math.max(1, Math.ceil(list.length / state.perPage));
      if (state.page > pages) state.page = pages;
      var start = (state.page - 1) * state.perPage;
      var slice = list.slice(start, start + state.perPage);
      allListEl.innerHTML = slice.length
        ? slice.map(function (t) { return cardHTML(t, ''); }).join('')
        : '<div class="empty-state"><div class="big">🔍</div><p>آموزشی با این مشخصات پیدا نشد. جستجو را تغییر دهید.</p></div>';
      if (infoEl) infoEl.textContent = list.length.toLocaleString('fa-IR') + ' آموزش یافت شد';

      // صفحه‌بندی
      if (pagWrap) {
        var html = '<button data-page="prev"' + (state.page === 1 ? ' disabled' : '') + '>قبلی</button>';
        var from = Math.max(1, state.page - 2), to = Math.min(pages, state.page + 2);
        for (var p = from; p <= to; p++) {
          html += '<button data-page="' + p + '"' + (p === state.page ? ' class="active"' : '') + '>' + p.toLocaleString('fa-IR') + '</button>';
        }
        html += '<button data-page="next"' + (state.page === pages ? ' disabled' : '') + '>بعدی</button>';
        pagWrap.innerHTML = html;
        $$('button', pagWrap).forEach(function (btn) {
          btn.addEventListener('click', function () {
            var v = btn.getAttribute('data-page');
            if (v === 'prev') state.page--;
            else if (v === 'next') state.page++;
            else state.page = parseInt(v, 10);
            render();
            window.scrollTo({ top: allListEl.offsetTop - 120, behavior: 'smooth' });
          });
        });
      }
    }

    if (searchInput) {
      // خواندن پارامتر جستجو از URL (از جستجوی صفحه اصلی)
      var params = new URLSearchParams(location.search);
      var q0 = params.get('q');
      if (q0) { searchInput.value = q0; state.q = q0; }
      searchInput.addEventListener('input', function () { state.q = searchInput.value; state.page = 1; render(); });
    }
    if (levelSelect) levelSelect.addEventListener('change', function () { state.level = levelSelect.value; state.page = 1; render(); });
    if (sortSelect) sortSelect.addEventListener('change', function () { state.sort = sortSelect.value; state.page = 1; render(); });

    render();
  }

  /* ---------- جستجوی صفحه اصلی ---------- */
  var heroForm = $('#hero-search-form');
  if (heroForm) {
    heroForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var q = $('#hero-search-input').value.trim();
      location.href = 'tutorials.html' + (q ? '?q=' + encodeURIComponent(q) : '');
    });
  }
})();
