// فحص ساكن: أي اسم متصدّر من موديول محلي وبيتستخدم جوه سكريبت موديول في صفحة، لازم يكون مستورد أو معرّف فيها.
// بيمسك بالظبط الغلط اللي عدّى كذا جولة: استخدام MONTHS/VAT_PCT بعد ما اتنقلوا لـerp-constants.js من غير import.
const fs = require('fs');
const path = require('path');
const ROOT = '/tmp/erp27';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log('  FAIL', m); } };

// 1) كل الأسماء المصدّرة من ملفات JS المحلية
const exported = new Map(); // name -> module file
for (const f of fs.readdirSync(ROOT).filter((x) => x.endsWith('.js'))) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of src.matchAll(/export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) m[1].split(',').forEach((p) => { const n = p.split(/\s+as\s+/).pop().trim(); if (n) names.add(n); });
  names.forEach((n) => exported.set(n, f));
}

// 2) سكريبتات الموديول الداخلية في كل صفحة
const pages = fs.readdirSync(ROOT).filter((x) => x.endsWith('.html'));
const problems = [];
for (const page of pages) {
  const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
  const scripts = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  scripts.forEach((src, si) => {
    const imported = new Set();
    for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from/g)) m[1].split(',').forEach((p) => { const n = p.split(/\s+as\s+/).pop().trim(); if (n) imported.add(n); });
    for (const m of src.matchAll(/import\s+([A-Za-z_$][\w$]*)\s+from/g)) imported.add(m[1]);
    for (const m of src.matchAll(/import\s*\*\s*as\s+([A-Za-z_$][\w$]*)/g)) imported.add(m[1]);
    const declared = new Set([...imported]);
    for (const m of src.matchAll(/(?:^|\n)\s*(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)) declared.add(m[1]);
    for (const m of src.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g)) declared.add(m[1]);
    for (const m of src.matchAll(/(?:function\s+([A-Za-z_$][\w$]*))/g)) declared.add(m[1]);
    // أسماء معروفة عالمياً
    const globals = new Set(['window', 'document', 'localStorage', 'console', 'Math', 'JSON', 'Date', 'Number', 'String', 'Object', 'Array', 'Set', 'Map', 'Promise', 'Intl', 'URL', 'Blob', 'FileReader', 'navigator', 'alert', 'confirm', 'prompt', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'fetch', 'CustomEvent', 'Event', 'requestAnimationFrame', 'HTMLElement', 'CSS', 'undefined', 'NaN', 'Infinity', 'isNaN', 'parseInt', 'parseFloat', 'encodeURIComponent', 'decodeURIComponent', 'btoa', 'atob', 'Uint8Array', 'ArrayBuffer', 'RegExp', 'Error', 'Boolean', 'Symbol', 'BigInt', 'WeakMap', 'Intl', 'location', 'history', 'File', 'FormData', 'performance']);
    // الأسماء المستخدمة اللي هي أصلاً متصدّرة من موديول محلي
    for (const [name, mod] of exported) {
      if (declared.has(name) || globals.has(name)) continue;
      const used = new RegExp('(^|[^\\w$.])' + name.replace(/[$]/g, '\\$') + '\\s*[(.,;)\\]}`]').test(src);
      if (used) problems.push(`${page} (سكريبت ${si + 1}): بيستخدم ${name} من ${mod} من غير import`);
    }
  });
}
// 2ب) متغيرات حرة: اسم بأحرف كبيرة (زي CK_LABELS) بيتستخدم ومش معرّف ولا مستورد ولا خاصية على كائن
for (const page of pages) {
  const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
  const scripts = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  scripts.forEach((src, si) => {
    const declared = new Set();
    for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from/g)) m[1].split(',').forEach((p2) => { const n = p2.split(/\s+as\s+/).pop().trim(); if (n) declared.add(n); });
    for (const m of src.matchAll(/import\s+([A-Za-z_$][\w$]*)\s+from/g)) declared.add(m[1]);
    for (const m of src.matchAll(/(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)) declared.add(m[1]);
    for (const m of src.matchAll(/(?:const|let|var)\s*\{([^}]+)\}\s*=/g)) m[1].split(',').forEach((p2) => { const n = p2.split(':').pop().trim(); if (n) declared.add(n); });
    for (const m of src.matchAll(/([A-Za-z_$][\w$]*)\s*(?:=|,|\))\s*=>/g)) declared.add(m[1]);
    // let a = 1, b = 2;  ← كل المعرّفات في نفس السطر
    for (const m of src.matchAll(/(?:const|let|var)\s+([^;\n]+)/g)) {
      for (const d of m[1].matchAll(/([A-Za-z_$][\w$]*)\s*(?:=|,|$)/g)) declared.add(d[1]);
    }
    for (const m of src.matchAll(/function\s*[A-Za-z_$]*\s*\(([^)]*)\)/g)) m[1].split(',').forEach((p2) => { const n = p2.split('=')[0].trim(); if (n) declared.add(n); });
    for (const m of src.matchAll(/\(([^)]*)\)\s*=>/g)) m[1].split(',').forEach((p2) => { const n = p2.split('=')[0].trim(); if (n) declared.add(n); });
    for (const m of src.matchAll(/([A-Z][A-Z0-9_]{2,})\s*\[/g)) {
      const name = m[1];
      if (declared.has(name)) continue;
      if (new RegExp('[.\\w$]' + name + '\\s*\\[').test(src) && !new RegExp('(^|[^\\w$.])' + name + '\\s*\\[').test(src)) continue;
      problems.push(`${page} (سكريبت ${si + 1}): بيستخدم ${name} وهو مش معرّف ولا مستورد`);
    }
  });
}
ok(problems.filter((p2) => /مش معرّف/.test(p2)).length === 0, 'مفيش متغير حر غير معرّف');
ok(problems.length === 0, 'مفيش اسم مستخدم من غير import');
if (problems.length) problems.slice(0, 25).forEach((p) => console.log('   -', p));

// 3) كل ملف JS محلي لازم يتحمّل من غير خطأ
(async () => {
  const mods = fs.readdirSync(ROOT).filter((x) => x.endsWith('.js'));
  const bad = [];
  for (const m of mods) {
    try { await import(path.join(ROOT, m) + '?t=' + Date.now()); } catch (e) { if (!/document is not defined|window is not defined|localStorage is not defined|location is not defined|history is not defined|self is not defined|caches is not defined|clients is not defined|importScripts is not defined/.test(e.message)) bad.push(m + ': ' + e.message.slice(0, 60)); }
  }
  ok(bad.length === 0, 'كل ملفات JS بتتحمّل');
  bad.forEach((b) => console.log('   -', b));
  console.log(`\n${pass} passed, ${fail} failed (${problems.length} مشكلة استيراد)`);
  process.exit(fail ? 1 : 0);
})();
