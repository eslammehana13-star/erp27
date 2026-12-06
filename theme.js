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

    const iconFor = {
      'index.html': '🏠',
      'invoices.html': '📄',
      'customers.html': '💰',
      'inventory.html': '📦',
      'dealer-targets.html': '🎯',
      'targets.html': '🎯',
      'analytics.html': '📊',
      'dealer360.html': '🧑‍💼',
      'manager.html': '📈',
      'promos.html': '🏷️',
      'dealer-stock.html': '🏬',
      'visit.html': '🧭',
      'followups.html': '📝',
      'sap-accounts.html': '🔄',
      'checks.html': '🧾',
      'sellout.html': '📤',
      'supply.html': '🚚',
      'analysis.html': '🔎',
      'price-protection.html': '🛡',
      'present.html': '📊'
    };

    function decorateLink(a, href, label) {
      const icon = document.createElement('span');
      icon.className = 'nav-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = iconFor[href] || '•';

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
      moreIcon.textContent = '☷';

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
        '<span class="tool-icon" aria-hidden="true">⬇</span>' +
        '<span class="nav-tool-text">نسخة احتياطية</span>' +
      '</button>' +

      '<button type="button" class="nav-tool" id="navRestore" title="استعادة نسخة احتياطية">' +
        '<span class="tool-icon" aria-hidden="true">⬆</span>' +
        '<span class="nav-tool-text">استعادة</span>' +
      '</button>' +

      '<button type="button" class="nav-tool" id="navBackupPage" title="النسخة الاحتياطية والرجوع للنسخة القديمة">' +
        '<span class="tool-icon" aria-hidden="true">💾</span>' +
        '<span class="nav-tool-text">النسخة الاحتياطية</span>' +
      '</button>' +

      '<button type="button" class="nav-tool theme-toggle" id="navThemeToggle" title="تبديل الوضع الفاتح والداكن">' +
        '<span class="tool-icon" aria-hidden="true">◐</span>' +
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

      icon.textContent = dark ? '☀' : '◐';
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
      a.textContent = '↩ النسخة القديمة';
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
