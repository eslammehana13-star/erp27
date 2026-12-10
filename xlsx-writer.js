/** كاتب ملف Excel (.xlsx) حقيقي من غير مكتبات: ZIP بدون ضغط + XML بسيط. rows: مصفوفة صفوف، الصف الأول عناوين. */
function xlsxCrc(buf) {
  if (!xlsxCrc.t) { xlsxCrc.t = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }); }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = xlsxCrc.t[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function xlsxZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0, cdSize = 0;
  files.forEach((f) => {
    const name = enc.encode(f.name), data = enc.encode(f.text), crc = xlsxCrc(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(12, 0x21, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(14, 0x21, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    cdSize += 46 + name.length; offset += 30 + name.length + data.length;
  });
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
const xlsxName = (n, used) => { let b = String(n || 'Sheet').replace(/[\\\/?*\[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet', k = b, i = 2; while (used.has(k.toLowerCase())) { const suf = ` (${i++})`; k = b.slice(0, 31 - suf.length) + suf; } used.add(k.toLowerCase()); return k; };
/**
 * sheets: [{ name, rows, moneyCols=[], widths=[], totalRow=-1 (فهرس صف الإجمالي), headerRow=0 (فهرس صف العناوين، اللي قبله سطور عنوان), boldRows=[] (صفوف تتكتب عريض، زي إجمالي كل عميل), fitPage=false (الشيت يتظبط على عرض صفحة واحدة في الطباعة) }]
 * بيكتب ملف xlsx واحد فيه كذا شيت (RTL، عناوين ثابتة، فلتر).
 */
export function buildXlsxMulti(sheets) {
  // أي أيقونة HTML جاية من واجهة البرنامج بتتحول لسهم/فاصل بدل ما تطلع كود خام في الخلية
  const plain = (v) => String(v)
    .replace(/<i class="ic" data-ic="left"><\/i>/g, "\u2190")
    .replace(/<i class="ic" data-ic="right"><\/i>/g, "\u2192")
    .replace(/<i class="ic"[^>]*><\/i>/g, "\u00b7")
    .replace(/<[^>]+>/g, "");
  const X = (v) => plain(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const col = (i) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const used = new Set();
  const list = sheets.map((sh) => ({ ...sh, name: xlsxName(sh.name, used) }));
  const sheetXml = (sh) => {
    const rows = sh.rows, money = sh.moneyCols || [], widths = sh.widths || [], totalRow = sh.totalRow === undefined ? -1 : sh.totalRow, hr = sh.headerRow || 0, bolds = sh.boldRows || [];
    const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
      if (v === '' || v === null || v === undefined) return '';
      const ref = col(ci) + (ri + 1);
      if (typeof v === 'number' && !Number.isFinite(v)) return ''; // NaN/Infinity بيكسر ملف إكسل عند الفتح
      const style = ri === hr ? 1 : ri < hr ? 4 : (ri === totalRow || bolds.indexOf(ri) >= 0) ? (money.includes(ci) ? 3 : 4) : (money.includes(ci) ? 2 : 0);
      return typeof v === 'number' ? `<c r="${ref}" s="${style}"><v>${v}</v></c>` : `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${X(v)}</t></is></c>`;
    }).join('')}</row>`).join('');
    const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const last = col(Math.max(1, ...rows.map((r) => r.length)) - 1);
    const lastData = totalRow > 0 ? totalRow : rows.length; // رقم آخر صف بيانات (قبل الإجمالي)
    const filter = rows.length > hr + 1 ? `<autoFilter ref="A${hr + 1}:${last}${Math.max(lastData, hr + 1)}"/>` : '';
    const fitPr = sh.fitPage ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : '';
    const fitSetup = sh.fitPage ? '<pageMargins left="0.25" right="0.25" top="0.4" bottom="0.4" header="0.3" footer="0.3"/><pageSetup paperSize="9" fitToWidth="1" fitToHeight="0"/>' : '';
    return H + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${fitPr}<sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="${hr + 1}" topLeftCell="A${hr + 2}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${body}</sheetData>${filter}${fitSetup}</worksheet>`;
  };
  const n = list.length;
  return xlsxZip([
    { name: '[Content_Types].xml', text: H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: '_rels/.rels', text: H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', text: H + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${list.map((sh, i) => `<sheet name="${X(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', text: H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + `<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', text: H + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE6EA"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>' },
    ...list.map((sh, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, text: sheetXml(sh) })),
  ]);
}
/** شيت واحد (نفس الاستخدام القديم في الفواتير وتاجر 360) */
export function buildXlsx(rows, { sheetName = 'Sheet1', moneyCols = [], widths = [], totalRow = -1 } = {}) {
  return buildXlsxMulti([{ name: sheetName, rows, moneyCols, widths, totalRow }]);
}
