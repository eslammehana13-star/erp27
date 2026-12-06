if (location.protocol === 'file:') {
  document.addEventListener('DOMContentLoaded', () => {
    const d = document.createElement('div');
    d.style.cssText = 'background:#FFF3CD;border:2px solid #FFB100;border-radius:14px;padding:12px;margin-bottom:14px;font-weight:700';
    d.textContent = ' الصفحة مفتوحة كملف مباشر، والمتصفح بيمنع تشغيل الـ modules كده. شغّل المجلد بسيرفر محلي (مثلاً: python -m http.server) أو ارفعه على استضافة.';
    document.body.prepend(d);
  });
}

(function () {
  // ===== إعداد شريط التنقل: الصفحات اللي تفضل ظاهرة، والباقي تحت "المزيد" =====
  const PINNED = ['index.html', 'invoices.html', 'customers.html', 'inventory.html', 'dealer-targets.html'];

  // ===== إشعارات صغيرة بدل نوافذ alert =====
  const nativeAlert = window.alert.bind(window);

  function toast(msg, type) {
    const s = String(msg == null ? '' : msg);

    if (!document.body) {
      nativeAlert(s);
      return;
    }

    let box = document.getElementById('toastBox');

    if (!box) {
      box = document.createElement('div');
      box.id = 'toastBox';
      document.body.appendChild(box);
    }

    const kind = type || (
      /تم|اتحفظ|نجح|خلص|اتسجل|اتظبط|اتضاف|اتحذف/.test(s)
        ? 'ok'
        : /مينفعش|لازم|اكتب|الصق|أدخل|اختار|أضف|حدد|تعذّر|مقدرتش|غلط|خطأ/.test(s)
          ? 'warn'
          : 'info'
    );

    const t = document.createElement('div');
    t.className = 'toast ' + kind;

    const txt = document.createElement('div');
    txt.className = 'toast-txt';
    txt.textContent = s;

    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'toast-x';
    x.textContent = '\u00d7';

    const close = () => {
      t.classList.add('out');
      setTimeout(() => t.remove(), 250);
    };

    x.addEventListener('click', close);

    t.append(txt, x);
    box.appendChild(t);

    setTimeout(
      close,
      Math.min(Math.max(3500, 1800 + s.length * 60), 15000)
    );
  }

  window.toast = toast;

  // رسائل الفشل المهمة (حفظ/نسخ) بتفضل نافذة حقيقية عشان متفوتش
  window.alert = function (m) {
    const s = String(m == null ? '' : m);

    if (/تعذّر|مقدرتش/.test(s) || !document.body) {
      return nativeAlert(s);
    }

    toast(s);
  };


/* ================= معاينة: شريط + قفل الكتابة =================
   نسخة المعاينة بتقرا نفس بيانات البرنامج (نفس الأوريجين) بس مش بتكتب فيها.
   ============================================================ */
(function previewMode() {
  try {
    const note = () => {
      let el = document.getElementById('previewNote');
      if (!el) {
        el = document.createElement('div');
        el.id = 'previewNote';
        el.style.cssText = 'position:fixed;inset-inline-start:16px;bottom:16px;z-index:10000;background:#C8102E;color:#fff;padding:10px 14px;border-radius:10px;font:600 13px Cairo,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.2)';
        document.body.appendChild(el);
      }
      el.textContent = ' معاينة: التعديلات مقفولة — بياناتك الحقيقية ما اتغيّرتش';
      el.style.display = 'block';
      clearTimeout(note._t);
      note._t = setTimeout(() => { el.style.display = 'none'; }, 2600);
    };
    // قفل كتابة صارم على مستوى التخزين نفسه: أي محاولة كتابة/حذف/تصفير في المعاينة بتتلغي،
    // مش بس أزرار الواجهة. بيغطي المسارات اللي مش ظاهرة: التهيئة، الاستيراد، الاسترجاع، التصفير، إقفال الشهر.
    const set = Storage.prototype.setItem, rem = Storage.prototype.removeItem, clr = Storage.prototype.clear;
    const rawLS = window.localStorage;
    const isLocal = (ctx) => ctx === rawLS;
    let blockedSinceAlert = false;
    Storage.prototype.setItem = function (k, v) { if (!isLocal(this)) return set.call(this, k, v); blockedSinceAlert = true; note(); return; };
    Storage.prototype.removeItem = function (k) { if (!isLocal(this)) return rem.call(this, k); blockedSinceAlert = true; note(); return; };
    Storage.prototype.clear = function () { if (!isLocal(this)) return clr.call(this); blockedSinceAlert = true; note(); return; };
    // كتابة مباشرة على الكائن نفسه (بعض المكتبات بتستخدم localStorage.key = value)
    try {
      const raw = window.localStorage;
      const proxy = new Proxy(raw, {
        get(t, prop) { const v = t[prop]; return typeof v === 'function' ? v.bind(t) : v; },
        set() { blockedSinceAlert = true; note(); return true; },
        deleteProperty() { blockedSinceAlert = true; note(); return true; },
        defineProperty() { blockedSinceAlert = true; note(); return true; }
      });
      Object.defineProperty(window, 'localStorage', { configurable: true, get: () => proxy });
    } catch (e) { /* لو المتصفح منع، القفل فوق شغال على Storage.prototype */ }
    // أي رسالة «تم الحفظ» من الصفحة لازم تقول الحقيقة في المعاينة
    const origAlert = window.alert.bind(window);
    window.alert = function (m) {
      const msg = blockedSinceAlert ? ' معاينة — التعديل مش اتحفظ (النسخة دي للعرض بس).\n\n' + m : m;
      blockedSinceAlert = false;
      return origAlert(msg);
    };

    document.addEventListener('DOMContentLoaded', () => {
      const bar = document.createElement('div');
      bar.id = 'previewBanner';
      bar.style.cssText = 'position:sticky;top:0;z-index:9998;background:#111;color:#fff;padding:8px 12px;font:600 13px Cairo,sans-serif;text-align:center';
      bar.innerHTML = ' <b>معاينة</b> — نسخة تجريبية للعرض بس، التعديلات مقفولة وبياناتك زي ما هي. <a href="../index.html" style="color:#fff;text-decoration:underline;">رجوع للنسخة الشغالة</a>';
      document.body.insertBefore(bar, document.body.firstChild);
    });
  } catch (e) { /* المعاينة ما تكسرش الصفحة لو الحماية فشلت */ }
})();

  document.addEventListener('DOMContentLoaded', () => {
    const nav = document.querySelector('nav');
    if (!nav) return;

    // ===== قايمة التنقل المركزية: نفس الصفحات ونفس ترتيبها =====
    // ===== قايمة التنقل المبسّطة (معاينة): مجموعتين =====
    // صفحات مخفية من القايمة بس لسه بتفتح بالرابط (مش محذوفة)
    const HIDDEN = ['targets.html', 'analytics.html', 'manager.html', 'supply.html', 'dealer360.html'];
    const NAV_GROUPS = [
      ['الشغل اليومي', [
        ['index.html', ' الرئيسية'],
        ['invoices.html', ' الفواتير'],
        ['customers.html', ' العملاء'],
        ['visit.html', ' زيارة تاجر'],
        ['dealer-stock.html', ' مخزون التجار'],
        ['inventory.html', ' المخزون'],
        ['checks.html', ' الشيكات'],
        ['promos.html', ' العروض'],
        ['sellout.html', ' سيل أوت'],
      ]],
      ['التحليل والأرقام', [
        ['analysis.html', ' نقاط الضعف'],
        ['price-protection.html', ' حماية السعر'],
        ['dealer-targets.html', ' تارجت التجار'],
        ['present.html', ' عرض سريع'],
      ]],
    ];
    const NAV = NAV_GROUPS.flatMap(([, items]) => items).filter(([h]) => !HIDDEN.includes(h));

    const here = (
      location.pathname.split('/').pop() || 'index.html'
    ).toLowerCase();

    nav.querySelectorAll(':scope > a').forEach((a) => a.remove());

    const iconFor = {
      'index.html': '',
      'invoices.html': '',
      'customers.html': '',
      'inventory.html': '',
      'dealer-targets.html': '',
      'targets.html': '',
      'analytics.html': '',
      'dealer360.html': '‍',
      'manager.html': '',
      'promos.html': '',
      'dealer-stock.html': '',
      'visit.html': '',
      'checks.html': '',
      'sellout.html': '',
      'supply.html': '',
      'analysis.html': '',
      'price-protection.html': '',
      'present.html': ''
    };

    function decorateLink(a, href, label) {
      const icon = document.createElement('span');
      icon.className = 'nav-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = iconFor[href] || '';

      const text = document.createElement('span');
      text.className = 'nav-label';
      text.textContent = String(label || '').trim();

      a.textContent = '';
      a.append(icon, text);
      a.title = label;
    }

    NAV_GROUPS.forEach(([groupName, items]) => {
      const visible = items.filter(([h]) => !HIDDEN.includes(h));
      if (!visible.length) return;
      const groupHead = document.createElement('div');
      groupHead.className = 'nav-group-title';
      groupHead.textContent = groupName;
      nav.appendChild(groupHead);
      visible.forEach(([h, t]) => {
        const a = document.createElement('a');
        a.href = h;
        a.className = h === here ? 'active' : '';
        decorateLink(a, h, t.replace(/^\S+\s*/, ''));
        nav.appendChild(a);
      });
    });

    const cur = (
      location.pathname.split('/').pop() || 'index.html'
    ).toLowerCase();

    const links = [...nav.querySelectorAll(':scope > a')];

    const hrefOf = (a) => (
      a.getAttribute('href') || ''
    ).toLowerCase();

    // ----- رأس الشريط وزر الطي -----
    const head = document.createElement('div');
    head.className = 'nav-sidebar-head';

    head.innerHTML =
      '<div class="nav-brand">' +
        '<span class="nav-brand-mark">B</span>' +
        '<span class="nav-brand-text">BSH · ERP</span>' +
      '</div>';

    const collapse = document.createElement('button');
    collapse.type = 'button';
    collapse.className = 'nav-collapse-btn';
    collapse.textContent = '‹';
    collapse.title = 'طي / توسيع القائمة';
    collapse.setAttribute(
      'aria-label',
      'طي أو توسيع القائمة'
    );

    head.appendChild(collapse);
    nav.insertBefore(head, nav.firstChild);

    // ----- حالة الطي (بدون تخزين بيانات إضافية) -----
    collapse.addEventListener('click', () => {
      document.body.classList.toggle('nav-collapsed');
    });

    // ----- "المزيد" -----
    const rest = []; // المعاينة: مفيش «المزيد»، كل حاجة في مجموعتها

    if (rest.length) {
      const wrap = document.createElement('div');
      wrap.className = 'nav-more';

      const btn = document.createElement('button');
      btn.type = 'button';

      btn.className =
        'nav-more-btn' +
        (
          rest.some((a) => hrefOf(a) === cur)
            ? ' active'
            : ''
        );

      const moreIcon = document.createElement('span');
      moreIcon.className = 'nav-icon';
      moreIcon.setAttribute('aria-hidden', 'true');
      moreIcon.textContent = '';

      const moreLabel = document.createElement('span');
      moreLabel.className = 'nav-label';
      moreLabel.textContent = 'المزيد';

      btn.append(moreIcon, moreLabel);

      const menu = document.createElement('div');
      menu.className = 'nav-more-menu';

      rest.forEach((a) => menu.appendChild(a));

      wrap.append(btn, menu);
      nav.appendChild(wrap);

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        wrap.classList.toggle('open');
      });

      document.addEventListener('click', (e) => {
        if (!wrap.contains(e.target)) {
          wrap.classList.remove('open');
        }
      });
    }

    // ----- النسخة الاحتياطية والاستعادة + إعدادات المظهر -----
    const tools = document.createElement('div');
    tools.className = 'nav-tools';

    tools.innerHTML =
      '<button type="button" class="nav-tool" id="navBackup" title="تنزيل نسخة احتياطية من كل البيانات">' +
        '<span class="tool-icon" aria-hidden="true"></span>' +
        '<span class="nav-tool-text">نسخة احتياطية</span>' +
      '</button>' +

      '<button type="button" class="nav-tool" id="navRestore" title="استعادة نسخة احتياطية">' +
        '<span class="tool-icon" aria-hidden="true"></span>' +
        '<span class="nav-tool-text">استعادة</span>' +
      '</button>' +

      '<button type="button" class="nav-tool theme-toggle" id="navThemeToggle" title="تبديل الوضع الفاتح والداكن">' +
        '<span class="tool-icon" aria-hidden="true">◐</span>' +
        '<span class="nav-tool-text">الوضع الداكن</span>' +
      '</button>' +

      '<input type="file" id="navRestoreFile" accept=".json" style="display:none">';

    nav.appendChild(tools);

    // Dark mode uses one new, isolated localStorage key.
    const THEME_KEY = 'erp_theme_mode';
    const themeButton = document.getElementById('navThemeToggle');

    function applyTheme(mode) {
      const dark = mode === 'dark';

      document.body.classList.toggle('theme-dark', dark);

      const icon = themeButton.querySelector('.tool-icon');
      const label = themeButton.querySelector('.nav-tool-text');

      icon.textContent = dark ? '' : '◐';
      label.textContent = dark ? 'الوضع الفاتح' : 'الوضع الداكن';

      themeButton.title = dark
        ? 'التبديل إلى الوضع الفاتح'
        : 'التبديل إلى الوضع الداكن';

      themeButton.setAttribute(
        'aria-pressed',
        dark ? 'true' : 'false'
      );
    }

    let savedTheme = 'light';

    try {
      savedTheme =
        localStorage.getItem(THEME_KEY) === 'dark'
          ? 'dark'
          : 'light';
    } catch (e) {}

    applyTheme(savedTheme);

    themeButton.addEventListener('click', () => {
      const next = document.body.classList.contains('theme-dark')
        ? 'light'
        : 'dark';

      applyTheme(next);

      try {
        localStorage.setItem(THEME_KEY, next);
      } catch (e) {}
    });

    const load = () => import('./erp-data-layer.js');

    document.getElementById('navBackup').addEventListener(
      'click',
      async () => {
        try {
          (await load()).downloadBackup();
          toast('تم تنزيل النسخة الاحتياطية ');
        } catch (e) {
          nativeAlert('تعذّر تنزيل النسخة الاحتياطية');
        }
      }
    );

    // ----- سحب سيل أوت تلقائي من شيت البروموتر: مرة كل 5 دقايق على الأكتر -----
    (async () => {
      try {
        const m = await load();

        const cfg = m.getSetting('selloutCfg', {}) || {};

        if (!cfg.url || !cfg.rkey) return;

        const last = m.getSetting('selloutLastPull', '');

        if (
          last &&
          Date.now() - new Date(last).getTime() < 300000
        ) {
          return;
        }

        const r = await m.pullSellout();

        if (r.ok && (r.added || r.voids)) {
          toast(
            ' اتسحب ' +
            r.added +
            ' عملية جديدة من شيت البروموتر '
          );

          window.dispatchEvent(
            new Event('sellout-pulled')
          );
        } else if (!r.ok) {
          console.warn('sellout pull failed:', r.reason);
        }
      } catch (e) {
        console.warn('sellout pull error', e);
      }
    })();

    const fileInput = document.getElementById('navRestoreFile');

    document.getElementById('navRestore').addEventListener(
      'click',
      () => fileInput.click()
    );

    fileInput.addEventListener('change', (e) => {
      const file = e.target.files[0];

      if (!file) return;

      const reader = new FileReader();

      reader.onload = async () => {
        try {
          const mod = await load();

          if (mod.importBackup(JSON.parse(reader.result))) {
            toast('تم استعادة النسخة الاحتياطية بنجاح ');

            setTimeout(() => location.reload(), 900);
          }
        } catch (err) {
          toast(' ملف غير صالح');
        }

        fileInput.value = '';
      };

      reader.readAsText(file);
    });
  });
})();