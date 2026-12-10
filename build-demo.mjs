// بناء نسخة تجريبية بتفتح من file:// : كل موديولات الصفحة بتتحوّل لسكريبت كلاسيكي واحد، والـCSS والـJS الخارجي بيتحطوا جوه الـHTML.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = '/tmp/erp27';
const OUT = '/tmp/demo';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const stripV = (s) => s.replace(/(from\s*['"][^'"]+?)\?v=[^'"]*(['"])/g, '$1$2').replace(/(import\s*\(\s*['"][^'"]+?)\?v=[^'"]*(['"])/g, '$1$2');


// بيانات تجريبية للنسخة دي بس (مش في البرنامج الحقيقي): أول فتح بيحط داتا عشان الصفحات تبان مليانة
const DEMO_SEED = `(function(){ try {
  if (localStorage.getItem('erp_demo_seeded')) return;
  var now = new Date().toISOString();
  var cust = [
    { id:'c1', createdAt:now, name:'تاجر النور', code:'8200100014', payType:'credit', creditLimit:80000, openingBalance:25000, openingBalanceDate:'2026-01-01', category:'تجارة', discountRate:2, checkDays:60, phone:'01000000001', changeLog:[] },
    { id:'c2', createdAt:now, name:'تاجر الأمل', code:'8200100015', payType:'credit', creditLimit:50000, openingBalance:12000, openingBalanceDate:'2026-01-01', category:'تجارة', discountRate:0, checkDays:45, phone:'01000000002', changeLog:[] },
    { id:'c3', createdAt:now, name:'تاجر المستقبل', code:'8200100016', payType:'credit', creditLimit:30000, openingBalance:0, openingBalanceDate:'2026-01-01', category:'تجارة', discountRate:3, checkDays:30, phone:'01000000003', changeLog:[] }
  ];
  var prod = [
    { id:'p1', createdAt:now, name:'بوتاجاز 5 شعلة', sku:'BGS412234', category:'MDA | بوتاجازات', unit:'قطعة', reorderLevel:10, basePrice:12999 },
    { id:'p2', createdAt:now, name:'بوتاجاز 4 شعلة', sku:'BGS412235', category:'MDA | بوتاجازات', unit:'قطعة', reorderLevel:10, basePrice:9999 },
    { id:'p3', createdAt:now, name:'ثلاجة 16 قدم', sku:'REF1670', category:'MDA | ثلاجات', unit:'قطعة', reorderLevel:5, basePrice:24999 }
  ];
  function ord(id,c,sku,qty,price,date,status){ return { id:id, createdAt:now, customerId:c, repId:null, items:[{productId:sku, qty:qty, unitPrice:price, status:status, deliveredAt: status==='delivered'?date:null, listPriceAtSale:price}], subtotal:qty*price, cashDiscount:false, discountRate:0, discountAmount:0, total:qty*price, date:date, invoiceNo:id.slice(1), orderNumber:null, sentByEmail:false, archived:false, status:status, deliveredAt: status==='delivered'?date:null }; }
  var orders = [
    ord('o1','c1','p1',6,12999,'2026-09-12','delivered'),
    ord('o2','c1','p3',2,24999,'2026-10-03','delivered'),
    ord('o3','c2','p2',5,9999,'2026-10-21','delivered'),
    ord('o4','c3','p1',3,12999,'2026-11-08','delivered'),
    ord('o5','c2','p1',4,12999,'2026-12-02','confirmed')
  ];
  var rets = [{ id:'r1', createdAt:now, orderId:'o3', customerId:'c2', items:[{productId:'p2', qty:1, unitPrice:9999}], totalValue:9999, date:'2026-11-01' }];
  var checks = [{ id:'k1', customerId:'c1', amount:20000, checkNumber:'77120', bankName:'بنك مصر', dueDate:'2026-12-18', status:'holding', deliveryType:'office', receivedAt:'2026-10-01' }];
  var receipts = [{ id:'d1', customerId:'c1', amount:15000, method:'bank_transfer', date:'2026-11-15' }];
  var stock = [{ customerId:'c1', productId:'p1', qty:4, date:'2026-11-30' }, { customerId:'c2', productId:'p2', qty:2, date:'2026-11-30' }];
  var sellout = [{ id:'s1', date:'2026-11-10', cc:'8200100014', code:'BGS412234', qty:3, promoter:'أحمد' }, { id:'s2', date:'2026-11-18', cc:'8200100015', code:'BGS412235', qty:2, promoter:'محمود' }];
  localStorage.setItem('erp_customers', JSON.stringify(cust));
  localStorage.setItem('erp_products', JSON.stringify(prod));
  localStorage.setItem('erp_sales_orders', JSON.stringify(orders));
  localStorage.setItem('erp_sales_returns', JSON.stringify(rets));
  localStorage.setItem('erp_checks', JSON.stringify(checks));
  localStorage.setItem('erp_receipts', JSON.stringify(receipts));
  localStorage.setItem('erp_dealer_stock', JSON.stringify(stock));
  localStorage.setItem('erp_sellout', JSON.stringify(sellout));
  localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['8200100014','8200100015','8200100016'] }));
  localStorage.setItem('erp_demo_seeded', '1');
} catch (e) {} })();`;

const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
let built = 0;

for (const page of pages) {
  let html = fs.readFileSync(path.join(ROOT, page), 'utf8');
  const tmpDir = ROOT; // لازم جوه المشروع عشان الاستيرادات النسبية تتحل
  let n = 0;

  // 1) سكريبتات الموديول الداخلية → bundle واحد
  const modBlocks = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
  for (const m of modBlocks) {
    const src = stripV(m[1]);
    const entry = path.join(ROOT, `.demo-entry-${page.replace('.html','')}-${n}.mjs`);
    fs.writeFileSync(entry, src);
    let out;
    try {
      out = execFileSync('npx', ['--yes', 'esbuild', entry, '--bundle', '--format=iife', '--target=es2020', '--log-level=error'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    } catch (e) {
      console.error(`FAIL ${page} module ${n + 1}: ${String(e.stderr || e.message).slice(0, 300)}`);
      process.exitCode = 1;
      n++;
      continue;
    }
    html = html.replace(m[0], `<script>\n${out}\n</script>`);
    n++;
  }

  // 2) سكريبتات خارجية كلاسيكية — برضه بتتبنّد، لأن فيها import() ديناميكي بيتحجب من file://
  html = html.replace(/<script src="([^"?]+)(\?[^"]*)?"><\/script>/g, (all, src) => {
    const p = path.join(ROOT, src);
    if (!fs.existsSync(p)) return all;
    try {
      // ننسخ الملف من غير ?v=... جوه المشروع عشان esbuild يحل الاستيرادات
      const tmp = path.join(ROOT, `.demo-lib-${path.basename(src, '.js')}.js`);
      fs.writeFileSync(tmp, stripV(fs.readFileSync(p, 'utf8')));
      const out = execFileSync('npx', ['--yes', 'esbuild', tmp, '--bundle', '--format=iife', '--target=es2020', '--log-level=error'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      fs.unlinkSync(tmp);
      return `<script>\n${out}\n</script>`;
    } catch (e) {
      console.error(`FAIL ${page} script ${src}: ${String(e.stderr || e.message).slice(0, 200)}`);
      process.exitCode = 1;
      return `<script>\n${fs.readFileSync(p, 'utf8')}\n</script>`;
    }
  });

  // 3) الـCSS
  html = html.replace(/<link rel="stylesheet" href="([^"?]+)(\?[^"]*)?">/g, (all, href) => {
    const p = path.join(ROOT, href);
    if (!fs.existsSync(p)) return all;
    return `<style>\n${fs.readFileSync(p, 'utf8')}\n</style>`;
  });

  // نسخة الديمو بتحط بيانات تجريبية أول مرة (البرنامج الحقيقي ما بيعملش كده)
  // التنبيه بتاع «الصفحة مفتوحة كملف مباشر» مالوش لازمة في الديمو (كل حاجة جوه الملف)
  html = html.split("location.protocol === 'file:'").join("location.protocol === 'file-demo:'");
  html = html.split('location.protocol === "file:"').join('location.protocol === "file-demo:"');
  html = html.replace('</head>', `<script>\n${DEMO_SEED}\n</script>\n</head>`);
  fs.writeFileSync(path.join(OUT, page), html);
  built++;
}

// أي أصل تاني (صور/ملفات) ننسخه زي ما هو
for (const f of fs.readdirSync(ROOT)) {
  const p = path.join(ROOT, f);
  if (fs.statSync(p).isFile() && !/\.(html|js|mjs|css|md|patch)$/.test(f)) fs.copyFileSync(p, path.join(OUT, f));
}
console.log(`built ${built}/${pages.length} pages into ${OUT}`);
