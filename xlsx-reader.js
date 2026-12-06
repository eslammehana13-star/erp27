/**
 * قارئ ملفات Excel (.xlsx) من غير مكتبات: بيفك الـzip بـDecompressionStream (موجود في كل المتصفحات الحديثة) ويقرا الشيتات.
 * readXlsx(arrayBuffer) <i class="ic" data-ic="left"></i> { sheets: [{ name, rows }] } حيث rows مصفوفة صفوف، كل صف مصفوفة خلايا:
 * نص، أو رقم، أو تاريخ بصيغة 'YYYY-MM-DD' (لو الخلية منسقة كتاريخ)، أو '' للفاضي.
 */
async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
function readZip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let e = buf.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('الملف مش xlsx صالح (مفيش بنية zip)');
  const count = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const files = new Map(), td = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    files.set(td.decode(buf.subarray(p + 46, p + 46 + nlen)), { method, csize, lho });
    p += 46 + nlen + xlen + clen;
  }
  return {
    async text(name) {
      const f = files.get(name);
      if (!f) return null;
      const start = f.lho + 30 + dv.getUint16(f.lho + 26, true) + dv.getUint16(f.lho + 28, true);
      const data = buf.subarray(start, start + f.csize);
      return td.decode(f.method === 0 ? data : await inflateRaw(data));
    },
  };
}
const unesc = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const attr = (s, name) => { const m = new RegExp(`${name}="([^"]*)"`).exec(s); return m ? unesc(m[1]) : null; };
const colIdx = (ref) => { let n = 0; for (const ch of /^[A-Z]+/.exec(ref)[0]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

export async function readXlsx(arrayBuffer) {
  const zip = readZip(new Uint8Array(arrayBuffer));
  const wbXml = await zip.text('xl/workbook.xml');
  if (!wbXml) throw new Error('الملف مش xlsx صالح (مفيش workbook)');
  const relsXml = (await zip.text('xl/_rels/workbook.xml.rels')) || '';
  const targets = new Map([...relsXml.matchAll(/<Relationship\b([^>]*?)\/?>/g)].map((m) => [attr(m[1], 'Id'), attr(m[1], 'Target')]));
  const sstXml = await zip.text('xl/sharedStrings.xml');
  const sst = sstXml ? [...sstXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unesc(t[1])).join('')) : [];
  // أنماط الخلايا: أي نمط بتنسيق تاريخ
  const stXml = (await zip.text('xl/styles.xml')) || '';
  const custom = new Map([...stXml.matchAll(/<numFmt\b([^>]*?)\/?>/g)].map((m) => [Number(attr(m[1], 'numFmtId')), attr(m[1], 'formatCode') || '']));
  const cx = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stXml);
  const dateStyle = (cx ? [...cx[1].matchAll(/<xf\b([^>]*?)\/?>/g)] : []).map((m) => {
    const id = Number(attr(m[1], 'numFmtId')) || 0;
    if (BUILTIN_DATE.has(id)) return true;
    const code = (custom.get(id) || '').replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '');
    return /[dmyhs]/i.test(code) && !/^(general|0|#)/i.test(code);
  });
  const iso = (serial) => new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86400000)).toISOString().slice(0, 10);
  const sheets = [];
  for (const m of wbXml.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const name = attr(m[1], 'name'), rid = attr(m[1], 'r:id') || attr(m[1], 'id');
    let t = targets.get(rid) || '';
    t = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
    const xml = await zip.text(t);
    if (xml === null) continue;
    const rows = [];
    for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const rIdx = Number(attr(rm[1], 'r')) - 1, row = [];
      for (const cm of (rm[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(cm[1], 'r'), ty = attr(cm[1], 't'), sIdx = Number(attr(cm[1], 's')) || 0, body = cm[2] || '';
        const vm = /<v>([\s\S]*?)<\/v>/.exec(body);
        let val = '';
        if (ty === 'inlineStr') val = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => unesc(x[1])).join('');
        else if (vm) {
          if (ty === 's') val = sst[Number(vm[1])] ?? '';
          else if (ty === 'str' || ty === 'e') val = unesc(vm[1]);
          else if (ty === 'b') val = vm[1] === '1' ? 1 : 0;
          else { const num = Number(vm[1]); val = Number.isFinite(num) ? (dateStyle[sIdx] ? iso(num) : num) : unesc(vm[1]); }
        }
        row[colIdx(ref)] = val;
      }
      for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
      rows[rIdx] = row;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    sheets.push({ name, rows });
  }
  return { sheets };
}
