if (location.protocol === 'file:') {
  document.addEventListener('DOMContentLoaded', () => {
    const d = document.createElement('div');
    d.style.cssText = 'background:#FFF3CD;border:2px solid #FFB100;border-radius:14px;padding:12px;margin-bottom:14px;font-weight:700';
    d.textContent = '⚠ الصفحة مفتوحة كملف مباشر، والمتصفح بيمنع تشغيل الـ modules كده. شغّل المجلد بسيرفر محلي (مثلاً: python -m http.server) أو ارفعه على استضافة.';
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
      /✅/.test(s)
        ? 'ok'
        : /⚠|⛔|مينفعش|لازم|اكتب|الصق|أدخل|اختار|أضف|حدد/.test(s)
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
    x.textContent = '✕';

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


  document.addEventListener('DOMContentLoaded', () => {
    const nav = document.querySelector('nav');
    if (!nav) return;

    // ===== قايمة التنقل المركزية: نفس الصفحات ونفس ترتيبها =====
    // ===== قايمة التنقل المبسّطة (معاينة): مجموعتين =====
    // صفحات مخفية من القايمة بس لسه بتفتح بالرابط (مش محذوفة)
    const HIDDEN = ['analytics.html', 'manager.html', 'supply.html', 'dealer360.html'];
    const NAV_GROUPS = [
      ['الشغل اليومي', [
        ['index.html', '🏠 الرئيسية'],
        ['invoices.html', '📄 الفواتير'],
        ['customers.html', '💰 العملاء'],
        ['balances.html', '⚖️ أرصدة البداية'],
        ['visit.html', '🧭 زيارة تاجر'],
        ['followups.html', '📝 سجل المتابعة'],
        ['sap-accounts.html', '🔄 حسابات الساب'],
        ['dealer-stock.html', '🏬 مخزون التجار'],
        ['inventory.html', '📦 المخزون'],
        ['checks.html', '🧾 الشيكات'],
        ['promos.html', '🏷 العروض'],
        ['prices.html', '💲 قايمة الأسعار'],
        ['history.html', '📊 تاريخ المبيعات'],
        ['sap-orders.html', '🔄 مطابقة الساب'],
        ['statement.html', '🧾 كشف الحساب'],
        ['sellout.html', '📤 سيل أوت'],
      ]],
      ['إعدادات', [
        ['backup.html', '💾 نسخة احتياطية'],
      ]],
      ['التحليل والأرقام', [
        ['analysis.html', '🔎 نقاط الضعف'],
        ['price-protection.html', '🛡 حماية السعر'],
        ['targets.html', '📊 KPIs الشهر'],
        ['dealer-targets.html', '🎯 تارجت التجار'],
        ['present.html', '📊 عرض سريع'],
      ]],
    ];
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
      'balances.html': '<path d="M12 4v16"/><path d="M6 8h12"/><path d="M6 8 3 14h6z"/><path d="M18 8l-3 6h6z"/><path d="M8 20h8"/>',
      'visit.html': '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5 13 13l-4.5 2.5L11 11z"/>',
      'followups.html': '<path d="M4 20l4-1 9-9-3-3-9 9z"/><path d="M14 6l3 3"/><path d="M4 20h4"/>',
      'sap-accounts.html': '<path d="M4.5 12a7.5 7.5 0 0 1 12.8-5.3"/><path d="M19.5 12a7.5 7.5 0 0 1-12.8 5.3"/><path d="M17.5 4v3.5H14"/><path d="M6.5 20v-3.5H10"/>',
      'dealer-stock.html': '<path d="M4 9.5V20h16V9.5"/><path d="M3 9.5 5 4.5h14l2 5"/><path d="M3 9.5h18"/><path d="M9 20v-5h6v5"/>',
      'inventory.html': '<path d="M12 3.5 20 7.5v9L12 20.5 4 16.5v-9z"/><path d="M4 7.5 12 11.5l8-4"/><path d="M12 11.5v9"/>',
      'checks.html': '<path d="M3.5 7h17v10h-17z"/><path d="M7 11.5h6M7 14h4"/><path d="M15.5 13.5l1.5 1.5 3-3"/>',
      'promos.html': '<path d="M12.5 3.5H20v7.5l-9 9-7.5-7.5z"/><circle cx="16.5" cy="7" r="1.4"/>',
      'prices.html': '<path d="M12 4v16"/><path d="M15.5 8.5c0-1.7-1.6-2.5-3.5-2.5s-3.5.8-3.5 2.5S10 11 12 11.5s3.5 1.3 3.5 3-1.6 2.5-3.5 2.5-3.5-.8-3.5-2.5"/>',
      'history.html': '<path d="M4 20V13M9 20V9M14 20V15M19 20V6"/><path d="M3 20h18"/>',
      'sap-orders.html': '<path d="M8 4v12"/><path d="M4.5 7.5 8 4l3.5 3.5"/><path d="M16 20V8"/><path d="M12.5 16.5 16 20l3.5-3.5"/>',
      'statement.html': '<path d="M6 3.5h12V20l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5z"/><path d="M9 8h6M9 11.5h6M9 15h4"/>',
      'sellout.html': '<path d="M12 16V4"/><path d="M8 8l4-4 4 4"/><path d="M4 15v5h16v-5"/>',
      'backup.html': '<ellipse cx="12" cy="6.5" rx="7.5" ry="3"/><path d="M4.5 6.5v11c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-11"/><path d="M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3"/>',
      'analysis.html': '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20.5 20.5"/><path d="M8 12.5v-2M10.5 12.5v-4M13 12.5v-3"/>',
      'price-protection.html': '<path d="M12 3.5 19 6v6c0 4-3 7-7 8.5-4-1.5-7-4.5-7-8.5V6z"/><path d="M9 12l2 2 4-4"/>',
      'targets.html': '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
      'dealer-targets.html': '<circle cx="11" cy="13" r="7"/><circle cx="11" cy="13" r="3.5"/><path d="M11 13 20 4"/><path d="M20 4v5h-5"/>',
      'present.html': '<path d="M3.5 5h17v11h-17z"/><path d="M12 16v3.5"/><path d="M8 20h8"/>',
      'analytics.html': '<path d="M4 19l5-6 4 3 6-8"/><path d="M3 20.5h18"/>',
      'manager.html': '<path d="M4 16l5-5 3 3 7-7"/><path d="M15 7h4v4"/>',
      'supply.html': '<path d="M3.5 6.5h10v9h-10z"/><path d="M13.5 10h4l3 3v2.5h-7z"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
      'dealer360.html': '<path d="M4 4.5h16V20H4z"/><circle cx="12" cy="10" r="2.6"/><path d="M8 16.5c.6-2 2-3 4-3s3.4 1 4 3"/>',
      'slow-models.html': '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.5l3.5 2"/>',
      _default: '<circle cx="12" cy="12" r="3"/>',
    };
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

      '<button type="button" class="nav-tool" id="navRestore" title="استعادة نسخة احتياطية">' +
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
      '</button>' +

      '<input type="file" id="navRestoreFile" accept=".json" style="display:none">';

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

    const load = () => import('./erp-data-layer.js?v=fu8');

    document.getElementById('navBackup').addEventListener(
      'click',
      async () => {
        try {
          (await load()).downloadBackup();
          toast('تم تنزيل النسخة الاحتياطية ✅');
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
            '📤 اتسحب ' +
            r.added +
            ' عملية جديدة من شيت البروموتر ✅'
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
            toast('تم استعادة النسخة الاحتياطية بنجاح ✅');

            setTimeout(() => location.reload(), 900);
          }
        } catch (err) {
          toast('⚠ ملف غير صالح');
        }

        fileInput.value = '';
      };

      reader.readAsText(file);
    });
  });
})();
/* ===== النسخة الحقيقية: لينك الرجوع + تنبيه النسخة الاحتياطية (مش موجودين في المعاينة) ===== */
(function liveVersion() {
  document.addEventListener('DOMContentLoaded', () => {
    const nav = document.querySelector('nav');
    if (nav && !document.getElementById('navOldVersion')) {
      const a = document.createElement('a');
      a.id = 'navOldVersion';
      a.href = 'old/index.html';
      a.innerHTML = '<span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7H5v-4"/><path d="M5 7a9 9 0 1 1 2.5 9"/></svg></span><span class="nav-label">النسخة القديمة</span>';
      a.style.cssText = 'margin-inline-start:auto;opacity:.85';
      nav.appendChild(a);
    }
    let mark = null;
    try { mark = localStorage.getItem('erp_backup_preupdate_20261206_at'); } catch (e) {}
    let seen = null;
    try { seen = localStorage.getItem('erp_preupdate_notice_seen'); } catch (e) {}
    if (mark && !seen) {
      const bar = document.createElement('div');
      bar.id = 'preupdateBar';
      bar.style.cssText = 'position:sticky;top:0;z-index:9998;background:#0F5132;color:#fff;padding:8px 12px;font:600 13px Cairo,sans-serif;text-align:center;display:flex;gap:10px;justify-content:center;align-items:center;flex-wrap:wrap';
      const when = new Date(mark).toLocaleString('en-GB');
      bar.innerHTML = '<span>✅ أخدنا نسخة احتياطية من بياناتك قبل التحديث (' + when + ') — تقدر ترجّعها في أي وقت.</span>'
        + '<a href="backup.html" style="color:#fff;text-decoration:underline;">استعادة النسخة الاحتياطية</a>'
        + '<a href="old/index.html" style="color:#fff;text-decoration:underline;">رجوع للنسخة القديمة</a>'
        + '<button type="button" id="preupdateOk" style="background:#fff;color:#0F5132;border:none;border-radius:6px;padding:4px 10px;font-weight:700;cursor:pointer;">تم</button>';
      document.body.insertBefore(bar, document.body.firstChild);
      const ok = bar.querySelector('#preupdateOk');
      if (ok) ok.addEventListener('click', () => {
        try { localStorage.setItem('erp_preupdate_notice_seen', '1'); } catch (e) {}
        bar.remove();
      });
    }
  });
})();
