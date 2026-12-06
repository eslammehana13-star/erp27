// قايمة الأسعار: عمود إلزامي ناقص = رفض بصوت عالي، مش قراءة صامتة بأعمدة ناقصة.
// التشغيل: node tests/price-list-headers.mjs
import { parseWorkbook } from '../price-list.js';

let refused = '';
try {
  parseWorkbook([{ name: 'Main', rows: [['Model', 'Description'], ['BGS412234', 'غلاية']] }]);
} catch (e) { refused = e.message; }
console.log('REFUSED_WITHOUT_PRICE:', refused || '(مرفضش — غلط)');

let refused2 = '';
try {
  parseWorkbook([{ name: 'Main', rows: [['Description', 'Price'], ['غلاية', 1000]] }]);
} catch (e) { refused2 = e.message; }
console.log('REFUSED_WITHOUT_MODEL:', refused2 || '(مرفضش — غلط)');

const ok = parseWorkbook([{ name: 'Main', rows: [['Model', 'Price'], ['BGS412234', 1000], ['BGS412234A', 1100]] }]);
console.log('GOOD_HEADER:', ok.entries.map((e) => e.model + '=' + e.price).join(', '), '| warnings:', ok.warnings.length);
