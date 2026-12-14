import { localToday, getPromos, getPromoPerformance, getFactRows, previewPromoPrices } from './erp-data-layer.js?v=rz1';

import { VAT_PCT as VAT } from './erp-constants.js?v=r2'; // صافي ÷1.14
const rd = (n) => Math.round((Number(n) || 0) * 100) / 100;
const today = () => localToday();

/** أداء كل عرض (من getPromoPerformance الموجودة) + نسبة العرض من إجمالي المبيعات في نفس فترته (صافي، بتاريخ الطلب) */
export function loadPromoPerformance() {
  const sales = getFactRows({ basis: 'order', vatRate: VAT }).filter((r) => r.kind === 'بيع');
  return getPromoPerformance({ vatRate: VAT }).map((p) => {
    const to = p.to || today();
    const total = sales.filter((r) => r.date >= p.from && r.date <= to).reduce((s, r) => s + r.net, 0);
    // التجار اللي اشتروا الصنف أكتر من مرة في فترة العرض — مقياس إن العرض بيعمل تكرار مش بيعة واحدة
    const perDealer = new Map();
    sales.filter((r) => String(r.sku || '').toLowerCase() === String(p.sku || '').toLowerCase() && r.date >= p.from && r.date <= to)
      .forEach((r) => perDealer.set(r.customerId, (perDealer.get(r.customerId) || 0) + 1));
    const repeat = [...perDealer.values()].filter((n) => n > 1).length;
    return { ...p, totalNet: rd(total), share: total > 0 ? Math.round((p.net / total) * 1000) / 10 : null, repeat, dealersBought: perDealer.size };
  });
}

/** كل العروض مرتبة (الأحدث أول) بحالتها */
export function loadPromoList() {
  const t = today();
  return getPromos().slice().sort((a, b) => b.from.localeCompare(a.from) || a.sku.localeCompare(b.sku))
    .map((p) => ({ ...p, status: p.from > t ? 'قادم' : (p.to && p.to < t ? 'منتهي' : 'نشط'), discountPct: p.rrp > 0 ? Math.round((1 - p.promo / p.rrp) * 1000) / 10 : null }));
}

/** معاينة تطبيق أسعار العروض على الأصناف المسلَّمة جوه شهر واحد بس (YYYY-MM). كل عرض بيتعالج لوحده وبتواريخ فترته هو (مش الشهر كله)، فعرضين لنفس الصنف ورا بعض مبيتخبطوش. السطور التاريخية (من الساب) والسطور اللي عليها مرتجع بتظهر للعلم بس وبتفضل من غير خانة اختيار. من غير ما يتغيّر أي حاجة */
export function previewMonthPromoPrices(month) {
  const mFrom = `${month}-01`, mTo = `${month}-31`;
  const list = getPromos().filter((p) => p.from <= mTo && (!p.to || p.to >= mFrom)).sort((a, b) => b.from.localeCompare(a.from));
  const res = { promoCount: list.length, rows: [], notInCatalog: [], noItems: [], skippedHistorical: 0, skippedReturn: 0 };
  if (!list.length) return res;
  const seen = new Set(), nic = new Set(), noi = new Set();
  list.forEach((p) => {
    const from = p.from > mFrom ? p.from : mFrom, to = p.to && p.to < mTo ? p.to : mTo;
    const r = previewPromoPrices(`${p.sku}\t${p.rrp}\t${p.promo}`, { fromDate: from, includeUndelivered: false });
    r.notInCatalog.forEach((x) => nic.add(x)); r.noItems.forEach((x) => noi.add(x));
    r.rows.filter((x) => x.date >= from && x.date <= to).forEach((x) => {
      const key = `${x.orderId}|${x.itemIdx}`;
      if (seen.has(key)) return; // لو عرضين بينهم تداخل، الأحدث بداية هو اللي بيكسب
      seen.add(key);
      if (x.historical) { res.skippedHistorical++; res.rows.push({ ...x, status: 'hist' }); return; }
      if (x.hasReturn) { res.skippedReturn++; res.rows.push({ ...x, status: 'ret' }); return; }
      res.rows.push(x);
    });
  });
  res.notInCatalog = [...nic]; res.noItems = [...noi].filter((x) => !res.rows.some((r) => r.sku.toLowerCase() === x.toLowerCase()));
  res.rows.sort((a, b) => a.customerName.localeCompare(b.customerName, 'ar') || a.date.localeCompare(b.date));
  return res;
}
