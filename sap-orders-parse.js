/** قارئ تصدير طلبيات الساب (شيت Format) — مشترك بين مطابقة الساب وتقرير البرومو */
export const norm = (v) => String(v == null ? '' : v).trim().replace(/\.0+$/, '');

export function parseSapOrders(wb) {
  const sh = (wb.sheets || []).find((s) => s.name === 'Format');
  if (!sh) throw new Error('مفيش شيت اسمه Format');
  const H = sh.rows[0].map((x) => String(x).trim());
  const ix = (n) => H.findIndex((h) => h.toLowerCase().startsWith(n.toLowerCase()));
  const c = { doc: ix('Sales Document'), acc: ix('Sold-to Party'), name: ix('Sold-To Party Name'), mat: ix('Material'), desc: ix('Material Description'), qty: ix('Order Quantity'), st: ix('Overall Delivery'), rej: ix('Reason for Rejection'), val: ix('Net Value'), dt: ix('Document Date') };
  if (c.doc < 0 || c.mat < 0 || c.qty < 0 || c.val < 0) throw new Error('أعمدة ناقصة في شيت Format');
  const orders = new Map(); const rejected = [];
  sh.rows.slice(1).forEach((r) => {
    const doc = norm(r[c.doc]); if (!doc) return;
    const line = { doc, acc: norm(r[c.acc]), name: String(r[c.name] || ''), mat: norm(r[c.mat]), desc: String(r[c.desc] || ''), qty: Number(r[c.qty]) || 0, st: String(r[c.st] || ''), rej: String(r[c.rej] || '').trim(), val: Number(r[c.val]) || 0, dt: String(r[c.dt] || '') };
    if (line.rej) { rejected.push(line); return; }
    if (!orders.has(doc)) orders.set(doc, { doc, acc: line.acc, name: line.name, dt: line.dt, lines: new Map(), val: 0 });
    const o = orders.get(doc); const l = o.lines.get(line.mat) || { qty: 0, val: 0, desc: line.desc }; l.qty += line.qty; l.val += line.val; o.lines.set(line.mat, l); o.val += line.val;
  });
  return { orders, rejected };
}
