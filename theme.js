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
  const PINNED = ['index.html', 'invoices.html', 'customers.html', 'inventory.html', 'targets-month.html', 'targets.html'];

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

    // توست جديد بيستبدل اللي قبله بدل ما يتكوّم فوقه: نتيجة استيراد نضيفة ما تظهرش تحت تحذير قديم
    [...box.querySelectorAll('.toast')].forEach((old) => old.remove());

    // اللون بياخد أقوى درجة موجودة في الرسالة نفسها، مش أول عبارة تطابقها:
    // علامة تحذير/خطأ جوّه الرسالة (زي «تم استيراد ١ حركة ⚠ ٢ حركة اتخطّت») تخلّي التوست تحذير،
    // عشان رسالة نجاح فيها تحذير ما تتقراش كأن كل حاجة تمام.
    const hasWarnMark = /data-ic="(warn|ban|error)"/i.test(s) || /[\u26A0\u26D4]/.test(s);
    const kind = type || (
      hasWarnMark
        ? 'warn'
        : /تم|اتحفظ|نجح|خلص|اتسجل|اتظبط|اتضاف|اتحذف/.test(s)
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
    x.innerHTML = (window.erpIcon ? window.erpIcon('x') : 'x');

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

  // تطبيع التواريخ القديمة اللي اتخزّنت خام (مرة واحدة على الجهاز): العدد بيتعرض على الشاشة
  window.addEventListener('erp:dates-normalised', (e) => {
    const d = (e && e.detail) || {};
    if (!d.changed) return;
    toast(`تم تطبيع ${d.changed} تاريخ قديم كان متخزّن خام${d.unreadable ? ` ⚠ ${d.unreadable} تاريخ مش مقروء اتساب زي ما هو` : ''}`, 'ok');
  });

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


  document.addEventListener('DOMContentLoaded', () => {
    const nav = document.querySelector('nav');
    if (!nav) return;
    nav.innerHTML = ''; // القايمة بتتبني من هنا بس — أي ناف متكوّد في الصفحة بيتشال

    // ===== قايمة التنقل المركزية: نفس الصفحات ونفس ترتيبها =====
    // ===== قايمة التنقل المبسّطة (معاينة): مجموعتين =====
    // صفحات مخفية من القايمة بس لسه بتفتح بالرابط (مش محذوفة)
    const HIDDEN = []; // مفيش صفحات مخفية — كل صفحة في القايمة
    const NAV_GROUPS = [
      ['الشغل اليومي', [
        ['index.html', ' الرئيسية'],
        ['invoices.html', ' الفواتير والأوردرات'],
        ['customers.html', ' التجار'],
        ['statement.html', ' كشف الحساب'],
        ['checks.html', ' الشيكات'],
      ]],
      ['المخزون', [
        ['inventory.html', ' مخزون الشركة'],
        ['dealer-stock.html', ' مخزون التجار'],
      ]],
      ['التحليل والتارجت', [
        ['manager.html', ' لوحة المدير'],
        ['targets.html', ' تارجت 2027'],
      ]],
      ['إعدادات', [
        ['sap-accounts.html#balancesSection', ' أرصدة البداية'],
        ['backup.html', ' إعدادات'],
      ]],
    ];

    // ===== تابات جوه الشاشة: الصفحات اللي اندمجت بتفضل صفحاتها زي ما هي،
    // وبتتفتح من شريط تابات فوق الشاشة الأم بدل ما تاخد سطر في القايمة =====
    const SUB_TABS = {
      'index.html': [['index.html', 'الرئيسية']],
      'customers.html': [['customers.html', 'التجار'], ['contracts.html', 'عقود التجار'], ['visit.html', 'زيارة تاجر']],
      'statement.html': [['statement.html', 'كشف الحساب'], ['sap-accounts.html', 'حسابات الساب']],
      'sap-accounts.html': [['statement.html', 'كشف الحساب'], ['sap-accounts.html', 'حسابات الساب']],
      'inventory.html': [['inventory.html', 'مخزون الشركة'], ['promos.html', 'العروض'], ['prices.html', 'قايمة الأسعار']],
      'promos.html': [['inventory.html', 'مخزون الشركة'], ['promos.html', 'العروض'], ['prices.html', 'قايمة الأسعار']],
      'prices.html': [['inventory.html', 'مخزون الشركة'], ['promos.html', 'العروض'], ['prices.html', 'قايمة الأسعار']],
      'dealer-stock.html': [['dealer-stock.html', 'مخزون التجار'], ['sellout.html', 'سيل أوت']],
      'sellout.html': [['dealer-stock.html', 'مخزون التجار'], ['sellout.html', 'سيل أوت']],
      'manager.html': [['manager.html', 'لوحة المدير'], ['reports.html', 'التقارير'], ['targets-month.html', 'تارجت الشهر']],
      'reports.html': [['manager.html', 'لوحة المدير'], ['reports.html', 'التقارير'], ['targets-month.html', 'تارجت الشهر']],
      'targets-month.html': [['manager.html', 'لوحة المدير'], ['reports.html', 'التقارير'], ['targets-month.html', 'تارجت الشهر']],
      'backup.html': [['backup.html', 'الإعدادات']],
    };
    const NAV = NAV_GROUPS.flatMap(([, items]) => items).filter(([h]) => !HIDDEN.includes(h));

    const here = (
      location.pathname.split('/').pop() || 'index.html'
    ).toLowerCase();

    nav.querySelectorAll(':scope > a').forEach((a) => a.remove());

    // ===== أيقونات SVG بدل الإيموجي: بترسم في كل الأجهزة ومش بتطلع مربع فاضي =====
    const SVG_PATHS = {
      'index.html': '<path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 10.5V20h11v-9.5"/>',
      'invoices.html': '<path d="M6 3.5h9l3.5 3.5V20.5H6z"/><path d="M9 9h6M9 12.5h6M9 16h4"/>',
      'customers.html': '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><path d="M16 6.5a3 3 0 0 1 0 6"/><path d="M17.5 15.5c2 .7 3.5 2.4 3.5 4.5"/>',
      'contracts.html': '<path d="M6 3.5h9l3.5 3.5V20.5H6z"/><path d="M9 9h6M9 12.5h6"/><path d="M9 16h3"/><path d="M17.5 14.5l1.5 1.5 2.5-3"/>',
      'visit.html': '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5 13 13l-4.5 2.5L11 11z"/>',
      'sap-accounts.html': '<path d="M4.5 12a7.5 7.5 0 0 1 12.8-5.3"/><path d="M19.5 12a7.5 7.5 0 0 1-12.8 5.3"/><path d="M17.5 4v3.5H14"/><path d="M6.5 20v-3.5H10"/>',
      'dealer-stock.html': '<path d="M4 9.5V20h16V9.5"/><path d="M3 9.5 5 4.5h14l2 5"/><path d="M3 9.5h18"/><path d="M9 20v-5h6v5"/>',
      'inventory.html': '<path d="M12 3.5 20 7.5v9L12 20.5 4 16.5v-9z"/><path d="M4 7.5 12 11.5l8-4"/><path d="M12 11.5v9"/>',
      'checks.html': '<path d="M3.5 7h17v10h-17z"/><path d="M7 11.5h6M7 14h4"/><path d="M15.5 13.5l1.5 1.5 3-3"/>',
      'promos.html': '<path d="M12.5 3.5H20v7.5l-9 9-7.5-7.5z"/><circle cx="16.5" cy="7" r="1.4"/>',
      'prices.html': '<path d="M12 4v16"/><path d="M15.5 8.5c0-1.7-1.6-2.5-3.5-2.5s-3.5.8-3.5 2.5S10 11 12 11.5s3.5 1.3 3.5 3-1.6 2.5-3.5 2.5-3.5-.8-3.5-2.5"/>',
      'reports.html': '<path d="M6 3.5h12v17H6z"/><path d="M9 8h6M9 12h6M9 16h4"/><path d="M9 3.5V6"/>',
      'statement.html': '<path d="M6 3.5h12V20l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5z"/><path d="M9 8h6M9 11.5h6M9 15h4"/>',
      'sellout.html': '<path d="M12 16V4"/><path d="M8 8l4-4 4 4"/><path d="M4 15v5h16v-5"/>',
      'backup.html': '<ellipse cx="12" cy="6.5" rx="7.5" ry="3"/><path d="M4.5 6.5v11c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-11"/><path d="M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3"/>',
      'targets.html': '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
      'targets-month.html': '<path d="M4 19h16"/><path d="M7 19v-6M12 19V8M17 19v-4"/>',
      'manager.html': '<path d="M4 16l5-5 3 3 7-7"/><path d="M15 7h4v4"/>',
      _default: '<circle cx="12" cy="12" r="3"/>' };
    const svgIcon = (href) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (SVG_PATHS[href] || SVG_PATHS._default) + '</svg>';

    function decorateLink(a, href, label) {
      const icon = document.createElement('span');
      icon.className = 'nav-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = svgIcon(href);

      const text = document.createElement('span');
      text.className = 'nav-label';
      text.textContent = label;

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
        decorateLink(a, h, t.replace(/^[^\p{L}\p{N}]+\s*/u, ''));
        nav.appendChild(a);
      });
    });

    // ===== شريط تابات الصفحة (للصفحات اللي اندمجت) =====
    const subs = SUB_TABS[here];
    if (subs && subs.length > 1) {
      if (!document.getElementById('erpSubtabsCss')) {
        const st = document.createElement('style');
        st.id = 'erpSubtabsCss';
        st.textContent = '.erp-subtabs{display:flex;gap:6px;flex-wrap:wrap;margin:4px 0 14px;padding:0 2px}.erp-subtabs a{padding:6px 13px;border:1px solid var(--border,#E4E7EA);border-radius:10px;background:var(--card,#fff);font-size:13px;font-weight:600;text-decoration:none;color:inherit;line-height:1.4}.erp-subtabs a:hover{border-color:#B9A9F5}.erp-subtabs a.on{background:#6C4CF1;border-color:#6C4CF1;color:#fff}';
        document.head.appendChild(st);
      }
      const strip = document.createElement('div');
      strip.className = 'erp-subtabs';
      strip.setAttribute('role', 'tablist');
      subs.forEach(([h, label]) => {
        const a = document.createElement('a');
        a.href = h;
        a.textContent = label;
        if (h === here) { a.className = 'on'; a.setAttribute('aria-current', 'page'); }
        strip.appendChild(a);
      });
      const h1 = document.querySelector('h1');
      if (h1 && h1.parentNode) h1.parentNode.insertBefore(strip, h1.nextSibling);
      else document.body.insertBefore(strip, document.body.children[1] || null);
    }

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
      moreIcon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14"/></svg>';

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
        '<span class="tool-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="M8 11l4 4 4-4"/><path d="M4 19h16"/></svg></span>' +
        '<span class="nav-tool-text">نسخة احتياطية</span>' +
      '</button>' +

      '<button type="button" class="nav-tool" id="navRestore" title="الاستعادة من صفحة النسخة الاحتياطية">' +
        '<span class="tool-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V8"/><path d="M8 12l4-4 4 4"/><path d="M4 5h16"/></svg></span>' +
        '<span class="nav-tool-text">استعادة</span>' +
      '</button>' +

      '<button type="button" class="nav-tool" id="navBackupPage" title="النسخة الاحتياطية والرجوع للنسخة القديمة">' +
        '<span class="tool-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h11l3 3v13H5z"/><path d="M9 4v5h6V4"/><path d="M8 14h8v6H8z"/></svg></span>' +
        '<span class="nav-tool-text">النسخة الاحتياطية</span>' +
      '</button>' +

      '<button type="button" class="nav-tool theme-toggle" id="navThemeToggle" title="تبديل الوضع الفاتح والداكن">' +
        '<span class="tool-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 4v16a8 8 0 0 0 0-16z" fill="currentColor" stroke="none"/></svg></span>' +
        '<span class="nav-tool-text">الوضع الداكن</span>' +
      '</button>';

    nav.appendChild(tools);

    const backupPageBtn = document.getElementById('navBackupPage');
    if (backupPageBtn) {
      backupPageBtn.addEventListener('click', () => { location.href = 'backup.html'; });
    }

    // Dark mode uses one new, isolated localStorage key.
    const THEME_KEY = 'erp_theme_mode';
    const themeButton = document.getElementById('navThemeToggle');

    function applyTheme(mode) {
      const dark = mode === 'dark';

      document.body.classList.toggle('theme-dark', dark);

      const icon = themeButton.querySelector('.tool-icon');
      const label = themeButton.querySelector('.nav-tool-text');

      icon.innerHTML = dark
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 4v16a8 8 0 0 0 0-16z" fill="currentColor" stroke="none"/></svg>';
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

    const load = () => import('./erp-data-layer.js?v=rz2');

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

    // الاستعادة من مكان واحد بس: صفحة backup.html (فيها التحذير، والنسخة الأمان بتتنزّل جوه ضغطة المستخدم)
    document.getElementById('navRestore').addEventListener('click', () => {
      location.href = 'backup.html';
    });
  });
})();
/* ===== النسخة الحقيقية: لينك الرجوع + تنبيه النسخة الاحتياطية (مش موجودين في المعاينة) ===== */


/* ===== استبدال الإيموجي بأيقونات SVG =====
   الجهاز بتاعه مش بيرندر خط الإيموجي، فكل إيموجي في أي مكان في الصفحة
   (عناوين، أزرار، تابات، جداول، رسائل) بيتحوّل لأيقونة SVG مرسومة inline.
   بيشتغل على الـ DOM بعد التحميل وبرضه على أي حاجة بتتضاف بعد كده.
   ============================================================ */
(function () {
  var P = {
    home: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 10.5V20h11v-9.5"/>',
    doc: '<path d="M6 3.5h9l3.5 3.5V20.5H6z"/><path d="M9 9h6M9 12.5h6M9 16h4"/>',
    receipt: '<path d="M3.5 7h17v10h-17z"/><path d="M7 11.5h6M7 14h4"/><path d="M15.5 13.5l1.5 1.5 3-3"/>',
    clipboard: '<path d="M8.5 5H6v15.5h12V5h-2.5"/><path d="M8.5 4.5h7V7h-7z"/><path d="M9 11.5h6M9 15h6"/>',
    pencil: '<path d="M4 20l4-1 9-9-3-3-9 9z"/><path d="M14 6l3 3"/>',
    money: '<path d="M9 7h6l1.5-3h-9z"/><path d="M8.5 7C6.5 9.5 5 11.6 5 14a7 7 0 0 0 14 0c0-2.4-1.5-4.5-3.5-7z"/>',
    bill: '<rect x="3" y="6.5" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.6"/>',
    dollar: '<path d="M12 4v16"/><path d="M15.5 8.2c0-1.6-1.6-2.4-3.5-2.4s-3.5.8-3.5 2.4 1.5 2.3 3.5 2.8 3.5 1.3 3.5 3-1.6 2.4-3.5 2.4-3.5-.8-3.5-2.4"/>',
    spend: '<circle cx="12" cy="12" r="8"/><path d="M8 12h7"/><path d="M12.5 9l3 3-3 3"/>',
    card: '<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="M3.5 10h17"/>',
    scale: '<path d="M12 4v16"/><path d="M6 8h12"/><path d="M6 8 3 14h6z"/><path d="M18 8l-3 6h6z"/><path d="M8 20h8"/>',
    box: '<path d="M12 3.5 20 7.5v9L12 20.5 4 16.5v-9z"/><path d="M4 7.5 12 11.5l8-4"/><path d="M12 11.5v9"/>',
    folder: '<path d="M4 7h6l1.5 2H20v10H4z"/>',
    store: '<path d="M4 9.5V20h16V9.5"/><path d="M3 9.5 5 4.5h14l2 5"/><path d="M3 9.5h18"/><path d="M9 20v-5h6v5"/>',
    compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5 13 13l-4.5 2.5L11 11z"/>',
    refresh: '<path d="M4.5 12a7.5 7.5 0 0 1 12.8-5.3"/><path d="M19.5 12a7.5 7.5 0 0 1-12.8 5.3"/><path d="M17.5 4v3.5H14"/><path d="M6.5 20v-3.5H10"/>',
    save: '<path d="M5 4.5h11l3.5 3.5V19.5H5z"/><path d="M8 4.5v5h7v-5"/><path d="M8 19.5v-5h8v5"/>',
    out: '<path d="M12 16V4"/><path d="M8 8l4-4 4 4"/><path d="M4 15v5h16v-5"/>',
    in: '<path d="M12 4v12"/><path d="M8 12l4 4 4-4"/><path d="M4 15v5h16v-5"/>',
    down: '<path d="M12 4v13"/><path d="M6.5 11.5 12 17l5.5-5.5"/><path d="M4 20h16"/>',
    up: '<path d="M12 20V7"/><path d="M6.5 12.5 12 7l5.5 5.5"/><path d="M4 4h16"/>',
    left: '<path d="M20 12H5"/><path d="M11 6 5 12l6 6"/>',
    right: '<path d="M4 12h15"/><path d="M13 6l6 6-6 6"/>',
    upright: '<path d="M6 18 18 6"/><path d="M9 6h9v9"/>',
    back: '<path d="M9 14 4 9l5-5"/><path d="M4 9h9a6.5 6.5 0 0 1 0 13H8"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20.5 20.5"/>',
    warn: '<path d="M12 3.8 21 19.5H3z"/><path d="M12 9.5v4.5"/><path d="M12 17h.01"/>',
    block: '<circle cx="12" cy="12" r="8"/><path d="M6.5 12h11"/>',
    ban: '<circle cx="12" cy="12" r="8"/><path d="M6.5 17.5 17.5 6.5"/>',
    check: '<path d="M4.5 12.5 9.5 17.5 19.5 6.5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
    fire: '<path d="M12 3.5c3 4 6 5.5 6 9.5a6 6 0 0 1-12 0c0-2.5 1.5-4.2 3-5.7.4 1.6 1.4 2.6 2.5 3.1.5-2.5.5-4.4.5-6.9z"/>',
    bars: '<path d="M4 20V13M9 20V9M14 20V15M19 20V6"/><path d="M3 20h18"/>',
    trendup: '<path d="M4 18l5-5 3.5 3 7-8"/><path d="M15 8h4.5v4.5"/>',
    trenddown: '<path d="M4 6l5 5 3.5-3 7 8"/><path d="M15 16h4.5v-4.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    trash: '<path d="M5 7h14"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7l1 13h9l1-13"/><path d="M10 11v5M14 11v5"/>',
    person: '<circle cx="12" cy="8" r="3.2"/><path d="M5.5 20c.7-3.3 3.3-5.2 6.5-5.2s5.8 1.9 6.5 5.2"/>',
    people: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><path d="M16 6.5a3 3 0 0 1 0 6"/><path d="M17.5 15.5c2 .7 3.5 2.4 3.5 4.5"/>',
    case: '<path d="M4 8.5h16V19H4z"/><path d="M9 8.5V6h6v2.5"/><path d="M4 13h16"/>',
    tag: '<path d="M12.5 3.5H20v7.5l-9 9-7.5-7.5z"/><circle cx="16.5" cy="7" r="1.4"/>',
    truck: '<path d="M3.5 6.5h10v9h-10z"/><path d="M13.5 10h4l3 3v2.5h-7z"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
    pin: '<path d="M12 20s6-5.5 6-10a6 6 0 1 0-12 0c0 4.5 6 10 6 10z"/><circle cx="12" cy="10" r="2.2"/>',
    cart: '<circle cx="9.5" cy="18.5" r="1.6"/><circle cx="17" cy="18.5" r="1.6"/><path d="M3.5 5h2.5l2.5 9h10l2-7H7"/>',
    calendar: '<path d="M4.5 6.5h15V20h-15z"/><path d="M4.5 10.5h15"/><path d="M8.5 4v4M15.5 4v4"/>',
    party: '<path d="M4 20l4.5-11 6.5 6.5z"/><path d="M14 4.5v2M18.5 7l-1.5 1.5M20 12h-2M16.5 3.5l.7 1.6"/>',
    printer: '<path d="M7 9V4h10v5"/><path d="M5 9h14v7h-3v4H8v-4H5z"/><path d="M8 13h8"/>',
    spark: '<path d="M12 3.5 13.8 8l4.5 2-4.5 2-1.8 4.5L10.2 12 5.7 10l4.5-2z"/>',
    sleep: '<circle cx="12" cy="12" r="8"/><path d="M9 14.5c1 1.2 2 1.8 3 1.8s2-.6 3-1.8"/><path d="M9 9.5h.01M15 9.5h.01"/>',
    shield: '<path d="M12 3.5 19 6v6c0 4-3 7-7 8.5-4-1.5-7-4.5-7-8.5V6z"/><path d="M9 12l2 2 4-4"/>',
    turtle: '<ellipse cx="11" cy="14" rx="7" ry="4.5"/><path d="M18 12.5h2.5"/><circle cx="7" cy="19" r="1.3"/><circle cx="12" cy="19" r="1.3"/><circle cx="16" cy="19" r="1.3"/>',
    star: '<path d="M12 4l2.5 5 5.5.8-4 3.9.9 5.4-4.9-2.6-4.9 2.6.9-5.4-4-3.9L9.5 9z"/>',
    siren: '<path d="M7 17a5 5 0 0 1 10 0"/><path d="M4.5 17h15v2.5h-15z"/><path d="M12 5v2.5"/><path d="M5.5 8 7 9.5M18.5 8 17 9.5"/>',
    tools: '<path d="M14.5 4.5a4 4 0 0 1 5 5L10 19l-4.5 1L6.5 15z"/><path d="M13 6l5 5"/>',
    trophy: '<path d="M8 4h8v4a4 4 0 0 1-8 0z"/><path d="M8 5.5H5.5V7a3 3 0 0 0 3 3"/><path d="M16 5.5h2.5V7a3 3 0 0 1-3 3"/><path d="M12 12v4"/><path d="M8.5 20h7"/><path d="M10 16.5h4l.5 3.5h-5z"/>',
    wave: '<path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12"/><path d="M11 12V5.5a1.5 1.5 0 0 1 3 0V12"/><path d="M14 12V7.5a1.5 1.5 0 0 1 3 0V15a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5v-3.5"/>',
    puzzle: '<rect x="4.5" y="4.5" width="6.5" height="6.5" rx="1.2"/><rect x="13" y="4.5" width="6.5" height="6.5" rx="1.2"/><rect x="4.5" y="13" width="6.5" height="6.5" rx="1.2"/><rect x="13" y="13" width="6.5" height="6.5" rx="1.2"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
    mail: '<path d="M3.5 6.5h17v11h-17z"/><path d="M4 7l8 6 8-6"/>',
    scissors: '<circle cx="7" cy="7" r="2.4"/><circle cx="7" cy="17" r="2.4"/><path d="M9 8.5 19 17M9 15.5 19 7"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 0 0-5.7-5.7L11.4 7"/><path d="M14 10a4 4 0 0 0-5.7 0l-2.6 2.6a4 4 0 0 0 5.7 5.7L12.6 17"/>',
    broom: '<path d="M14.5 3.5 20 9"/><path d="M12.5 7.5l-4 4-4.5 6.5 4 .8 4-.8 4-4z"/>',
    wand: '<path d="M4.5 19.5 15 9"/><path d="M14.5 4l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1L11.5 7l2.1-.9z"/>',
    question: '<circle cx="12" cy="12" r="8"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7"/><path d="M12 17h.01"/>',
    seedling: '<path d="M12 20v-6"/><path d="M12 14c0-3-2-5-5-5 0 3 2 5 5 5z"/><path d="M12 14c0-3 2-5 5-5 0 3-2 5-5 5z"/>',
    steth: '<path d="M6 4v5a4 4 0 0 0 8 0V4"/><path d="M10 13v3a4 4 0 0 0 8 0v-2"/><circle cx="18" cy="11" r="2"/>',
    flask: '<path d="M9 4h6"/><path d="M10 4v5l-4 8a2 2 0 0 0 1.8 3h8.4A2 2 0 0 0 18 17l-4-8V4"/><path d="M7.5 15h9"/>',
    boom: '<path d="M6 14.5 12 8.5l3.5 3.5-6 6z"/><path d="M15 7c.8-2 3-2.5 4.5-1"/><path d="M4.5 12.5 3 11"/>',
    map: '<path d="M4 6.5l5-2 6 2 5-2v13l-5 2-6-2-5 2z"/><path d="M9 4.5v13M15 6.5v13"/>',
    abacus: '<rect x="4" y="4.5" width="16" height="15" rx="2"/><path d="M8 8v8M12 8v8M16 8v8"/><path d="M6 10.5h12M6 14h12"/>',
    bolt: '<path d="M13 3 6 13h5l-1 8 7-10h-5z"/>',
    bricks: '<rect x="4" y="6" width="16" height="12" rx="1"/><path d="M4 12h16M12 6v6M8 12v6M16 12v6"/>',
    dot: '<circle cx="12" cy="12" r="5" fill="currentColor" stroke="none"/>',
    grid: '<rect x="4.5" y="4.5" width="15" height="15" rx="2"/><path d="M9.5 8v8M14.5 8v8M4.5 12h15"/>',
    eye: '<path d="M3.5 12S6.5 6.5 12 6.5 20.5 12 20.5 12 17.5 17.5 12 17.5 3.5 12 3.5 12z"/><circle cx="12" cy="12" r="2.5"/>',
    ball: '<circle cx="12" cy="11" r="6"/><path d="M6.5 19.5h11"/><path d="M9.5 9a3.2 3.2 0 0 1 4-1.6"/>',
    full: '<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>',
    info: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
    stop: '<path d="M8 3.5h8l4.5 4.5v8L16 20.5H8L3.5 16V8z"/><path d="M8.5 12h7"/>',
    _def: '<circle cx="12" cy="12" r="3"/>'
  };

  var M = {
    '\u{1F3E0}':'home', '\u{1F4C4}':'doc', '\u{1F4DC}':'doc', '\u{1F9FE}':'receipt',
    '\u{1F4CB}':'clipboard', '\u{1F4DD}':'pencil', '\u{270F}':'pencil',
    '\u{1F4B0}':'money', '\u{1F4B5}':'bill', '\u{1F4B2}':'dollar', '\u{1F4B8}':'spend', '\u{1F4B3}':'card',
    '\u{2696}':'scale', '\u{1F4E6}':'box', '\u{1F5C2}':'folder', '\u{1F4C1}':'folder',
    '\u{1F3EC}':'store', '\u{1F3EA}':'store', '\u{1F9ED}':'compass',
    '\u{1F504}':'refresh', '\u{1F501}':'refresh', '\u{1F4BE}':'save',
    '\u{1F4E4}':'out', '\u{1F4E5}':'in', '\u{2B07}':'down', '\u{2B06}':'up',
    '\u{2190}':'left', '\u{2192}':'right', '\u{2197}':'upright', '\u{21AA}':'right', '\u{21A9}':'back',
    '\u{1F50D}':'search', '\u{1F50E}':'search',
    '\u{26A0}':'warn', '\u{26D4}':'block', '\u{1F6AB}':'ban', '\u{1F6D1}':'stop',
    '\u{2705}':'check', '\u{2714}':'check', '\u{2713}':'check', '\u{1F44C}':'check',
    '\u{274C}':'x', '\u{2715}':'x',
    '\u{1F3AF}':'target', '\u{1F525}':'fire', '\u{1F4CA}':'bars', '\u{1F4C8}':'trendup', '\u{1F4C9}':'trenddown',
    '\u{2795}':'plus', '\u{2796}':'minus', '\u{1F5D1}':'trash',
    '\u{1F9D1}':'person', '\u{1F464}':'person', '\u{1F465}':'people', '\u{1F4BC}':'case',
    '\u{1F3F7}':'tag', '\u{1F69A}':'truck', '\u{1F4CC}':'pin', '\u{1F6D2}':'cart',
    '\u{1F4C5}':'calendar', '\u{1F389}':'party', '\u{1F5A8}':'printer', '\u{1F195}':'spark',
    '\u{1F634}':'sleep', '\u{1F6E1}':'shield', '\u{1F422}':'turtle', '\u{2B50}':'star',
    '\u{1F6A8}':'siren', '\u{1F6E0}':'tools', '\u{1F3C6}':'trophy', '\u{1F44B}':'wave',
    '\u{1F9E9}':'puzzle', '\u{2699}':'gear', '\u{2709}':'mail', '\u{2702}':'scissors',
    '\u{1F517}':'link', '\u{1F9F9}':'broom', '\u{1FA84}':'wand', '\u{2754}':'question',
    '\u{1F331}':'seedling', '\u{1FA7A}':'steth', '\u{1F9EA}':'flask', '\u{1F9E8}':'boom',
    '\u{1F5FA}':'map', '\u{1F9EE}':'abacus', '\u{26A1}':'bolt', '\u{1F9F1}':'bricks',
    '\u{1F534}':'dot', '\u{1F7E1}':'dot', '\u{1F522}':'grid', '\u{1F441}':'eye',
    '\u{1F52E}':'ball', '\u{26F6}':'full', '\u{2139}':'info'
  };

  function svgFor(key) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
      + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
      + (P[key] || P._def) + '</svg>';
  }

  function cps(str) {
    if (Array.from) return Array.from(str);
    var out = [], i, c;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) { out.push(str.substr(i, 2)); i++; }
      else out.push(str[i]);
    }
    return out;
  }

  function parts(str) {
    var out = [], buf = '', arr = cps(str), i, ch, k;
    for (i = 0; i < arr.length; i++) {
      ch = arr[i];
      if (ch === '\uFE0F' || ch === '\u20E3') continue;
      k = M[ch];
      if (k) {
        if (buf) { out.push({ t: buf }); buf = ''; }
        out.push({ i: k });
      } else {
        buf += ch;
      }
    }
    if (buf) out.push({ t: buf });
    return out;
  }

  function hasEmoji(str) {
    var arr = cps(str), i;
    for (i = 0; i < arr.length; i++) {
      if (M[arr[i]]) return true;
    }
    return false;
  }

  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, TITLE: 1, SVG: 1, PATH: 1, CIRCLE: 1, RECT: 1, LINE: 1, POLYLINE: 1, POLYGON: 1, ELLIPSE: 1, G: 1, NOSCRIPT: 1 };

  function stripOnly(str) {
    var ps = parts(str), out = '', j;
    for (j = 0; j < ps.length; j++) out += (ps[j].t || '');
    return out;
  }

  function fixNode(node) {
    var val = node.nodeValue;
    if (!val || !hasEmoji(val)) return;
    var parent = node.parentNode;
    if (!parent) return;
    var tag = (parent.nodeName || '').toUpperCase();

    if (tag === 'TITLE') {
      parent.textContent = stripOnly(val);
      return;
    }
    if (tag === 'OPTION' || SKIP_TAGS[tag]) return;

    var ps = parts(val), frag = document.createDocumentFragment(), j, sp;
    for (j = 0; j < ps.length; j++) {
      if (ps[j].t) {
        frag.appendChild(document.createTextNode(ps[j].t));
      } else {
        sp = document.createElement('span');
        sp.className = 'ic-wrap';
        sp.setAttribute('aria-hidden', 'true');
        sp.innerHTML = svgFor(ps[j].i);
        frag.appendChild(sp);
      }
    }
    parent.replaceChild(frag, node);
  }

  function fixAttrs(el) {
    var attrs = ['placeholder', 'title', 'aria-label', 'alt'], i, a, v;
    for (i = 0; i < attrs.length; i++) {
      a = attrs[i];
      v = el.getAttribute && el.getAttribute(a);
      if (v && hasEmoji(v)) {
        el.setAttribute(a, stripOnly(v).replace(/\s+/g, ' ').trim());
      }
    }
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { fixNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;

    if (root.nodeType === 1) fixAttrs(root);

    var tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: function (n) {
        if (n.nodeType === 1) {
          if (SKIP_TAGS[(n.nodeName || '').toUpperCase()]) return NodeFilter.FILTER_REJECT;
          if (n.hasAttribute && (n.hasAttribute('placeholder') || n.hasAttribute('title') || n.hasAttribute('alt') || n.hasAttribute('aria-label'))) {
            fixAttrs(n);
          }
          return NodeFilter.FILTER_SKIP;
        }
        return hasEmoji(n.nodeValue || '') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });

    var found = [], n;
    while ((n = tw.nextNode())) found.push(n);
    found.forEach(fixNode);
  }

  function run() {
    if (document.body) walk(document.body);
    if (document.title && hasEmoji(document.title)) document.title = stripOnly(document.title).trim();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }

  var pending = [], queued = false;
  function flush() {
    queued = false;
    var list = pending;
    pending = [];
    list.forEach(function (nd) {
      try { walk(nd); } catch (e) {}
    });
  }
  function queue(nd) {
    pending.push(nd);
    if (!queued) {
      queued = true;
      (window.requestAnimationFrame || function (f) { setTimeout(f, 16); })(flush);
    }
  }

  try {
    var mo = new MutationObserver(function (muts) {
      var i, j, m, nd;
      for (i = 0; i < muts.length; i++) {
        m = muts[i];
        if (m.type === 'characterData') {
          if (hasEmoji(m.target.nodeValue || '')) queue(m.target);
        } else {
          for (j = 0; j < m.addedNodes.length; j++) {
            nd = m.addedNodes[j];
            if (nd.nodeType === 3) {
              if (hasEmoji(nd.nodeValue || '')) queue(nd);
            } else if (nd.nodeType === 1) {
              queue(nd);
            }
          }
        }
      }
    });
    document.addEventListener('DOMContentLoaded', function () {
      if (document.body) mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    if (document.body) mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  } catch (e) {}

  window.erpIcon = svgFor;
  window.erpIconSweep = run;
})();

/* ===== رسم <i class="ic" data-ic="..."> كأيقونة SVG ===== */
(function () {
  function paint(el) {
    var k = el.getAttribute && el.getAttribute('data-ic');
    if (!k) return;
    el.innerHTML = (window.erpIcon ? window.erpIcon(k) : '');
    el.removeAttribute('data-ic');
    el.setAttribute('aria-hidden', 'true');
  }
  var MARK = /(?:<i class="ic" data-ic="([a-z_]+)"><\/i>)|(?:&lt;i class="ic" data-ic="([a-z_]+)"&gt;&lt;\/i&gt;)/g;

  // بعض الرسائل بتتحط كنص (textContent) فالماركب بيظهر زي ما هو — بنحوّله لأيقونة هنا
  function cleanText(node) {
    var v = node.nodeValue;
    if (!v || v.indexOf('class="ic"') < 0) return;
    var frag = document.createDocumentFragment(), last = 0, m;
    MARK.lastIndex = 0;
    while ((m = MARK.exec(v))) {
      if (m.index > last) frag.appendChild(document.createTextNode(v.slice(last, m.index)));
      var k = m[1] || m[2];
      var sp = document.createElement('i');
      sp.className = 'ic';
      sp.innerHTML = (window.erpIcon ? window.erpIcon(k) : '');
      sp.setAttribute('aria-hidden', 'true');
      frag.appendChild(sp);
      last = m.index + m[0].length;
    }
    if (!last) return;
    if (last < v.length) frag.appendChild(document.createTextNode(v.slice(last)));
    if (node.parentNode) node.parentNode.replaceChild(frag, node);
  }

  function run(root) {
    if (!root) return;
    if (root.nodeType === 3) { cleanText(root); return; }
    if (!root.querySelectorAll) return;
    if (root.nodeType === 1 && root.matches && root.matches('i.ic[data-ic]')) paint(root);
    var list = root.querySelectorAll('i.ic[data-ic]');
    for (var i = 0; i < list.length; i++) paint(list[i]);
    var tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        return (n.nodeValue && n.nodeValue.indexOf('class="ic"') >= 0) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    var found = [], n2;
    while ((n2 = tw.nextNode())) found.push(n2);
    for (var j = 0; j < found.length; j++) cleanText(found[j]);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { run(document.body); });
  } else {
    run(document.body);
  }
  try {
    var mo = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var add = muts[i].addedNodes;
        for (var j = 0; j < add.length; j++) if (add[j].nodeType === 1 || add[j].nodeType === 3) run(add[j]);
      }
    });
    document.addEventListener('DOMContentLoaded', function () {
      if (document.body) mo.observe(document.body, { childList: true, subtree: true });
    });
    if (document.body) mo.observe(document.body, { childList: true, subtree: true });
  } catch (e) {}
})();


/* ===== تبديل تاب مشترك: بيطفي بانلات مجموعته بس، ومايلمسش مجموعات تانية في نفس الصفحة ===== */
window.erpSwitchTab = function (btn, attr) {
  if (!btn) return null;
  attr = attr || 'data-tab';
  const bar = btn.closest('#tabs, #tabs_m, #sm_tabs, #hTabs, #ovTabs, .page-tabs') || btn.parentElement;
  const val = btn.getAttribute(attr);
  bar.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === btn)); // كل أزرار المجموعة، مش بس .fbtn
  const ids = new Set([...bar.querySelectorAll('[' + attr + ']')].map((x) => x.getAttribute(attr)));
  document.querySelectorAll('.panel').forEach((p) => { if (ids.has(p.id)) p.classList.toggle('on', p.id === val); });
  return val;
};
/* فتح تاب بالاسم من أي مكان في الصفحة (مش لازم تعرف اسم حاوية التابات) */
window.erpOpenTab = function (id) {
  const b = document.querySelector('[data-tab="' + id + '"], [data-htab="' + id + '"]');
  if (b) b.click();
  return !!b;
};

/* ===== تابات الصفحة: أي <div data-tabbed> جواه <section data-tab="اسم"> بيطلع بار تابات ===== */
(function pageTabs() {
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-tabbed]').forEach((box) => {
      const tabs = [...box.children].filter((el) => el.tagName === 'SECTION' && el.dataset.tab);
      if (tabs.length < 2) return;
      const bar = document.createElement('div');
      bar.className = 'page-tabs';
      bar.setAttribute('role', 'tablist');
      tabs.forEach((sec, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = sec.dataset.tab;
        b.className = 'page-tab' + (i === 0 ? ' active' : '');
        b.addEventListener('click', () => {
          tabs.forEach((x, k) => { x.style.display = k === i ? '' : 'none'; });
          bar.querySelectorAll('.page-tab').forEach((x, k) => x.classList.toggle('active', k === i));
          if (location.hash.slice(1) !== sec.id && sec.id) history.replaceState(null, '', '#' + sec.id);
          // أي صفحة فيها رسم جوه تاب مخفي تسمع الحدث ده وترسم تاني لما التاب يفتح
          window.dispatchEvent(new CustomEvent('erp:tabshown', { detail: { id: sec.id, index: i } }));
          window.dispatchEvent(new Event('resize'));
        });
        bar.appendChild(b);
      });
      box.insertBefore(bar, box.firstChild);
      tabs.forEach((x, k) => { x.style.display = k === 0 ? '' : 'none'; });
      // فتح تاب معيّن من اللينك (#id)
      const openHash = () => {
        const want = location.hash.slice(1);
        if (!want) return;
        const idx = tabs.findIndex((x) => x.id === want);
        if (idx >= 0) bar.querySelectorAll('.page-tab')[idx].click();
      };
      openHash();
      // اللينكات جوه الصفحة والتقدّم/الرجوع بيغيّروا الـhash — التاب لازم يتبع
      window.addEventListener('hashchange', openHash);
    });
  });
})();

/* ===== PWA: تسجيل الـservice worker + سطر «ثبّت البرنامج» =====
   الـservice worker شبكة أولًا: أي تحديث بينزل بيوصل على طول، والكاش للاحتياط لو النت قطع.
   البيانات نفسها (localStorage) زي ما هي — مفيش أي نقل أو تغيير في مكانها. */
(function () {
  const isStandalone = () => (
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true
  );

  const isChromium = () => {
    const brands = navigator.userAgentData && navigator.userAgentData.brands;
    if (brands && brands.length) {
      return brands.some((b) => /Chromium|Google Chrome|Microsoft Edge|Opera/i.test(b.brand));
    }
    return /Chrome\/|Edg\/|OPR\//.test(navigator.userAgent);
  };

  let installPrompt = null;
  let installBtn = null;

  function removeBtn() {
    if (installBtn && installBtn.parentNode) installBtn.parentNode.removeChild(installBtn);
    installBtn = null;
  }

  function render() {
    if (isStandalone()) { removeBtn(); return; }
    if (!installPrompt && !isChromium()) { removeBtn(); return; }
    if (installBtn) return;

    const nav = document.querySelector('body > nav');
    if (!nav) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nav-install';
    btn.title = 'ثبّت البرنامج على الجهاز — يفتح في نافذة لوحده';
    btn.innerHTML =
      '<span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v10"/><path d="M8 10l4 4 4-4"/><path d="M5 17v2a1 1 0 001 1h12a1 1 0 001-1v-2"/></svg></span>' +
      '<span class="nav-label">ثبّت البرنامج</span>';

    btn.addEventListener('click', async () => {
      if (!installPrompt) {
        if (window.toast) {
          window.toast('التثبيت من قائمة المتصفح: النقاط التلاتة فوق، بعدين «تثبيت التطبيق» / Install app', 'info');
        }
        return;
      }
      const prompt = installPrompt;
      installPrompt = null;
      btn.disabled = true;
      try {
        prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          if (window.toast) window.toast('اتثبت البرنامج على الجهاز', 'ok');
          removeBtn();
          return;
        }
      } catch (err) { /* لو المتصفح رفض، بنسيب السطر مكانه */ }
      btn.disabled = false;
    });

    const head = nav.querySelector('.nav-sidebar-head');
    if (head && head.nextSibling) nav.insertBefore(btn, head.nextSibling);
    else nav.insertBefore(btn, nav.firstChild);

    installBtn = btn;
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    render();
  });

  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    removeBtn();
  });

  const start = () => {
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
    render();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
