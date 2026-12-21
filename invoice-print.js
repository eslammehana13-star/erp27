// نموذج ٤ للفاتورة: فاتورة ورقية احترافية (ليتر هيد + بيانات التاجر + جدول + إجماليات + شروط وتوقيع)
// بتتبني كصفحة طباعة لوحدها، وبتطبع لوحدها من غير باقي الشاشة.
import { esc, fmtNum, getAll, STORAGE_KEYS, getLatestAtpPerProduct, localDay } from './erp-data-layer.js?v=rz2';

const COMPANY_DEFAULT = {
  name: 'BSH — للأجهزة المنزلية — الدلتا',
  line1: 'فرع الدلتا — طنطا — الغربية',
  line2: 'الرقم الضريبي 000-000-000 · سجل تجاري 00000',
};

const money = (n) => fmtNum(n, { mode: 'fixed2' });
const day = (v) => localDay(v) || '—';

function companyOf() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEYS.SETTINGS) || '{}') || {};
    const c = s.company || {};
    return { name: c.name || COMPANY_DEFAULT.name, line1: c.line1 || COMPANY_DEFAULT.line1, line2: c.line2 || COMPANY_DEFAULT.line2 };
  } catch (e) { return COMPANY_DEFAULT; }
}

function dueDateOf(order, customer) {
  const days = Number(order.creditDays) || (Number(customer && customer.checkDays) || 0) || (order.hasCooker ? 60 : 30);
  const base = localDay(order.date);
  if (!base || !days) return '—';
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return localDay(d);
}

/** HTML الفاتورة كامل — بيستخدم في الطباعة وفي أي معاينة */
export function buildInvoiceHtml(orderId) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId);
  if (!order) throw new Error('الفاتورة مش موجودة');
  const customer = getAll(STORAGE_KEYS.CUSTOMERS).find((c) => c.id === order.customerId) || {};
  const products = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  let atp = new Map();
  try { atp = getLatestAtpPerProduct() || new Map(); } catch (e) { atp = new Map(); }
  const company = companyOf();
  const items = Array.isArray(order.items) ? order.items : [];
  const disc = Number(order.discountRate) || 0;
  const before = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), 0);
  const after = before * (1 - disc / 100);
  const rows = items.map((it) => {
    const p = products.get(it.productId) || {};
    const a = atp.get(it.productId);
    const value = (Number(it.qty) || 0) * (Number(it.unitPrice) || 0);
    return `<tr>
      <td dir="ltr" style="text-align:right;">${esc(p.sku || '')}</td>
      <td style="text-align:right;">${esc(p.name || '(صنف محذوف)')}</td>
      <td class="c">${Number(it.qty) || 0}</td>
      <td class="c" style="color:#1B8A5A;">${a && a.atp !== undefined && a.atp !== null ? Math.round(Number(a.atp)) : '—'}</td>
      <td class="c">${money(Number(it.unitPrice) || 0)}</td>
      <td class="c">${disc ? disc + '%' : '—'}</td>
      <td class="c"><b>${money(value)}</b></td>
    </tr>`;
  }).join('');

  return `
<div class="ip-doc" dir="rtl">
  <div class="ip-top">
    <div class="ip-brand">
      <div class="ip-logo">BSH</div>
      <div class="ip-brand-txt">
        <div class="ip-company">${esc(company.name)}</div>
        <div class="ip-small">${esc(company.line1)}</div>
        <div class="ip-small">${esc(company.line2)}</div>
      </div>
    </div>
    <div class="ip-title">
      <div class="ip-h">فاتورة مبيعات</div>
      <div class="ip-small" dir="ltr">TAX INVOICE</div>
      <table class="ip-meta">
        <tr><td>رقم الفاتورة</td><td dir="ltr">${esc(order.invoiceNo || order.id)}</td></tr>
        <tr><td>التاريخ</td><td dir="ltr">${esc(day(order.date))}</td></tr>
        <tr><td>أمر الساب</td><td dir="ltr">${esc(order.orderNumber || '—')}</td></tr>
      </table>
    </div>
  </div>

  <div class="ip-boxes">
    <div class="ip-box">
      <div class="ip-box-h">بيانات التاجر</div>
      <table class="ip-kv">
        <tr><td>الاسم</td><td><b>${esc(customer.name || '—')}</b></td></tr>
        <tr><td>كود العميل</td><td dir="ltr" style="text-align:right;">${esc(customer.code || '—')}</td></tr>
        <tr><td>العنوان</td><td>${esc(customer.address || customer.phone || '—')}</td></tr>
        <tr><td>النوع</td><td>${esc(customer.category || '—')}</td></tr>
        <tr><td>المندوب</td><td>إسلام مهنا</td></tr>
      </table>
    </div>
    <div class="ip-box">
      <div class="ip-box-h">الشروط</div>
      <table class="ip-kv">
        <tr><td>السداد</td><td><b>${Number(order.creditDays) || Number(customer.checkDays) || 30} يوم</b></td></tr>
        <tr><td>خصم التاجر</td><td><b style="color:#C0392B;">${disc}%</b></td></tr>
        <tr><td>العملة</td><td>ج.م</td></tr>
        <tr><td>الاستحقاق</td><td dir="ltr" style="text-align:right;">${esc(dueDateOf(order, customer))}</td></tr>
      </table>
    </div>
  </div>

  <table class="ip-items">
    <thead><tr><th>الكود</th><th>الوصف</th><th>الكمية</th><th>المتاح</th><th>سعر السنة</th><th>خصم</th><th>القيمة</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="7" class="c">مفيش أصناف</td></tr>'}</tbody>
  </table>

  <div class="ip-foot">
    <div class="ip-terms">
      <div class="ip-small">الأسعار شاملة ض.ق.م ١٤٪. البضاعة المسلَّمة لا تُرد ولا تُستبدل بعد ٧ أيام من الاستلام.</div>
      <div class="ip-small">المرتجعات بموافقة كتابية مسبقة، وبسعر الفاتورة الأصلية.</div>
      <div class="ip-small">أي فروق في الأسعار تُراجع على لسنة الشهر وقت البيع.</div>
      <div class="ip-signs"><span>توقيع المستلم</span><span>الختم</span></div>
    </div>
    <div class="ip-totals">
      <div class="ip-trow"><span>الإجمالي قبل الخصم</span><b>${money(before)}</b></div>
      <div class="ip-trow"><span>خصم التاجر ${disc}%</span><b style="color:#C0392B;">-${money(before - after)}</b></div>
      <div class="ip-trow ip-grand"><span>الصافي المستحق</span><b>${money(after)}</b></div>
    </div>
  </div>

  <div class="ip-page"><span>فاتورة رقم ${esc(order.invoiceNo || order.id)} — ${esc(day(order.date))}</span><span>${items.length} صنف</span></div>
</div>`;
}

const PRINT_CSS = `
#invPrintRoot{position:fixed;left:0;top:0;z-index:9999;box-sizing:border-box;background:#fff;overflow:auto;padding:18px 22px;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-family:'Cairo','Dubai','Segoe UI',Tahoma,Arial,sans-serif;color:#1B1F23;}
#invPrintRoot .ip-doc{width:1000px;max-width:100%;margin:0 auto;box-sizing:border-box;direction:rtl;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
#invPrintRoot .ip-top{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;border-bottom:3px solid #1B1F23;padding-bottom:10px;}
#invPrintRoot .ip-brand{display:flex;gap:10px;align-items:flex-start;}
#invPrintRoot .ip-logo{width:46px;height:46px;border-radius:10px;background:#C8102E;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;}
#invPrintRoot .ip-company{font-weight:800;font-size:16px;}
#invPrintRoot .ip-h{font-weight:800;font-size:26px;}
#invPrintRoot .ip-small{font-size:11.5px;color:#5F6A73;}
#invPrintRoot .ip-meta{font-size:11.5px;margin-top:6px;border-collapse:collapse;}
#invPrintRoot .ip-meta td{padding:1px 6px;}
#invPrintRoot .ip-meta td:first-child{color:#5F6A73;}
#invPrintRoot .ip-boxes{display:flex;gap:12px;margin:12px 0;}
#invPrintRoot .ip-box{flex:1;border:1px solid #D8DDE3;border-radius:8px;padding:8px 10px;}
#invPrintRoot .ip-box-h{font-size:11.5px;color:#5F6A73;margin-bottom:4px;}
#invPrintRoot .ip-kv{width:100%;font-size:12.5px;border-collapse:collapse;}
#invPrintRoot .ip-kv td{padding:2px 0;}
#invPrintRoot .ip-kv td:first-child{color:#5F6A73;width:90px;}
#invPrintRoot .ip-items{width:100%;border-collapse:collapse;font-size:12.5px;margin:6px 0 12px;table-layout:fixed;}
#invPrintRoot .ip-items th:nth-child(1),#invPrintRoot .ip-items td:nth-child(1){width:12%;}
#invPrintRoot .ip-items th:nth-child(2),#invPrintRoot .ip-items td:nth-child(2){width:34%;word-break:break-word;}
#invPrintRoot .ip-items th:nth-child(3),#invPrintRoot .ip-items td:nth-child(3),
#invPrintRoot .ip-items th:nth-child(4),#invPrintRoot .ip-items td:nth-child(4){width:9%;}
#invPrintRoot .ip-items th:nth-child(5),#invPrintRoot .ip-items td:nth-child(5){width:14%;}
#invPrintRoot .ip-items th:nth-child(6),#invPrintRoot .ip-items td:nth-child(6){width:8%;}
#invPrintRoot .ip-items th:nth-child(7),#invPrintRoot .ip-items td:nth-child(7){width:14%;}
#invPrintRoot .ip-items th{background:#1B1F23;color:#fff;padding:7px 6px;font-size:12px;}
#invPrintRoot .ip-items td{border-bottom:1px solid #E7EAEE;padding:6px;}
#invPrintRoot .ip-items .c{text-align:center;}
#invPrintRoot .ip-foot{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;}
#invPrintRoot .ip-terms{flex:1;}
#invPrintRoot .ip-signs{display:flex;gap:40px;margin-top:26px;font-size:12px;color:#5F6A73;}
#invPrintRoot .ip-signs span{border-top:1px solid #B9C0C7;padding-top:4px;min-width:150px;text-align:center;}
#invPrintRoot .ip-totals{width:300px;border:1px solid #D8DDE3;border-radius:8px;overflow:hidden;}
#invPrintRoot .ip-trow{display:flex;justify-content:space-between;padding:7px 10px;font-size:13px;border-bottom:1px solid #E7EAEE;}
#invPrintRoot .ip-grand{background:#1B1F23;color:#fff;font-size:15px;border:0;}
#invPrintRoot .ip-page{display:flex;justify-content:space-between;font-size:11px;color:#5F6A73;border-top:1px solid #E7EAEE;margin-top:14px;padding-top:6px;}
#invPrintRoot .ip-close{position:fixed;top:10px;left:10px;background:#1B1F23;color:#fff;border:0;border-radius:8px;padding:6px 12px;cursor:pointer;font-size:13px;}
@media print{
  body>*:not(#invPrintRoot){display:none !important;}
  #invPrintRoot{position:static !important;padding:0 !important;overflow:visible !important;}
  #invPrintRoot .ip-close{display:none !important;}
  @page{size:A4;margin:12mm;}
}
`;

/** يفتح الفاتورة في طبقة كاملة ويطبعها (بعد ما يقفل الطبقة يرجع الشاشة زي ما كانت) */
export function printInvoice(orderId, { preview = false } = {}) {
  document.getElementById('invPrintRoot')?.remove();
  document.getElementById('invPrintCss')?.remove();
  const st = document.createElement('style');
  st.id = 'invPrintCss';
  st.textContent = PRINT_CSS;
  document.head.appendChild(st);
  const root = document.createElement('div');
  root.id = 'invPrintRoot';
  // المقاس من الشاشة نفسها — عشان لو فيه أب بـtransform الطبقة تغطي الشاشة كلها
  root.style.width = `${window.innerWidth}px`;
  root.style.height = `${window.innerHeight}px`;
  root.style.left = '0';
  root.style.top = '0';
  root.innerHTML = buildInvoiceHtml(orderId);
  const btn = document.createElement('button');
  btn.className = 'ip-close';
  btn.type = 'button';
  btn.textContent = preview ? 'إغلاق' : 'إغلاق والرجوع';
  btn.addEventListener('click', () => { root.remove(); st.remove(); });
  root.appendChild(btn);
  document.body.appendChild(root);
  if (preview) return root;
  setTimeout(() => window.print(), 350);
  return root;
}
