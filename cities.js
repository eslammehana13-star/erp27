/* قايمة مدن الغربية الرسمية (٦ مدن) — المصدر: قايمة المستخدم.
   مفيش تخمين مدينة من اسم التاجر: المدينة بتيجي من حقل «المدينة» بس.
   اللي مش من الستة بيتسجّل زي ما هو (اختيار «أخرى»)، واللي مالوش مدينة بيتحسب «غير محدد». */
(function () {
  var CITIES = ['طنطا', 'المحلة الكبرى', 'كفر الزيات', 'زفتى', 'السنطة', 'سمنود'];
  var ALIAS = {
    'المحلة': 'المحلة الكبرى',
    'محلة': 'المحلة الكبرى',
    'المحلة الكبرى': 'المحلة الكبرى',
    'المحله': 'المحلة الكبرى',
    'طنطا': 'طنطا',
    'كفرالزيات': 'كفر الزيات',
    'كفر الزيات': 'كفر الزيات',
    'زفتي': 'زفتى',
    'زفتى': 'زفتى',
    'سنطة': 'السنطة',
    'السنطة': 'السنطة',
    'سمنود': 'سمنود'
  };

  function canon(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    if (ALIAS[s]) return ALIAS[s];
    return s;
  }

  function label(raw) {
    var s = canon(raw);
    return s || 'غير محدد';
  }

  function isListed(raw) {
    var s = canon(raw);
    return !!s && CITIES.indexOf(s) >= 0;
  }

  function escAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function optionsHtml(current) {
    var cur = canon(current);
    var isOther = !!cur && CITIES.indexOf(cur) < 0;
    var h = '<option value="">— اختر المدينة —</option>';
    CITIES.forEach(function (c) {
      h += '<option value="' + c + '"' + (cur === c ? ' selected' : '') + '>' + c + '</option>';
    });
    h += '<option value="__other__"' + (isOther ? ' selected' : '') + '>أخرى…</option>';
    return h;
  }

  // حقل كامل: قايمة + خانة كتابة حرّة بتظهر لما يختار «أخرى»
  function fieldHtml(current, cls) {
    var c = canon(current);
    var isOther = !!c && CITIES.indexOf(c) < 0;
    var base = cls || 'city';
    return '<select class="' + base + '">' + optionsHtml(current) + '</select>'
      + '<input class="' + base + '-other" placeholder="اسم المدينة" value="' + (isOther ? escAttr(current) : '') + '"'
      + ' style="display:' + (isOther ? 'block' : 'none') + ';margin-top:4px;">';
  }

  function read(selectEl, otherEl) {
    if (!selectEl) return '';
    var v = String(selectEl.value || '');
    if (v === '__other__') return otherEl ? String(otherEl.value || '').trim() : '';
    return v;
  }

  function toggle(selectEl, otherEl) {
    if (!selectEl || !otherEl) return;
    otherEl.style.display = String(selectEl.value || '') === '__other__' ? 'block' : 'none';
    if (String(selectEl.value || '') === '__other__') otherEl.focus();
  }

  window.ERP_CITIES = CITIES;
  window.erpCityCanon = canon;
  window.erpCityLabel = label;
  window.erpCityListed = isListed;
  window.erpCityOptionsHtml = optionsHtml;
  window.erpCityFieldHtml = fieldHtml;
  window.erpCityRead = read;
  window.erpCityToggle = toggle;
})();
