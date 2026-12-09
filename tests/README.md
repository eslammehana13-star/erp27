# اختبارات erp27

كل اختبار بيشتغل لوحده على سيرفر محلي: `python3 -m http.server 8801` من جذر المشروع، وبعدين `node tests/<name>.js`.
**شغّلهم واحد ورا التاني مش كله مرة واحدة** — كل اختبار بيفتح كروم، والتشغيل المتوازي بيقتل العمليات.

## الملفات الحالية
| الملف | بيختبر إيه |
| --- | --- |
| `nav-sweep.js` | كل صفحات البرنامج الـ16 بتفتح، القايمة فيها 16 لينك، وزرار الرئيسية شغال |
| `backup-keys.js` | النسخة الاحتياطية: erp_settings (قايمة الأسعار/تاريخها/تاريخ المبيعات جواه)، سيل أوت الساب ككائن، استبدال مش دمج، وذرّية الاستعادة عند فشل الكتابة |
| `reports.js` | أرقام التقارير |
| `sap-sync-link.js` | ربط أوردر محلي بمستند الساب بدل نسخة مكررة (قواعد الـ30 يوم والحمايات) |
| `atp-double-count.js` | عدم عدّ نفس الكمية مرتين في ATP |
| `credit-covered.js` / `credit-limit.js` | تغطية الشيك للحد الائتماني والحد نفسه |
| `checks-close.js` | إغلاق الشيك (الأسباب والأرصدة) |
| `sap-rate-audit.js` | تدقيق نسب/أسعار الساب |
| `price-list-headers.mjs` / `price-list-real-file.js` | قراءة قايمة الأسعار (رفض الهيدر الناقص + الملف الحقيقي) |
| `promo-trade-filter.js` / `promo-report-2.js` / `promo-live-shot.js` | فلتر تجار البرومو وتقريره |
| `partial-month-fixture.js` | الشهر الناقص |
| `nav-icons.js` / `no-emoji.js` | أيقونات القايمة ومنع الإيموجي |
| `review-fixes.js` / `review-round-2.js` / `tonight-six.js` | حزم مراجعة اتسجلت وقت الإصلاحات (بتراجع سلوك الصفحات المدمجة) |
| `alerts.js` | تنبيهات المخزون |

## اللي اتشال
اختبارات الصفحات اللي اتدفنت في صفحات تانية (balances-import، balances-page، balances-zero-undo، balances-statement، slow-models، promo-review-page) — الصفحات دي مابقاش لها وجود لوحدها، واتغطّت في `nav-sweep` (الصفحة الأم بتفتح وتابها شغال) و`backup-keys`/`reports`.
