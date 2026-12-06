/* نسخة احتياطية تلقائية قبل أول تحميل للنسخة الجديدة.
   بتشتغل قبل أي كود تاني في الصفحة، وبتحفظ نسخة من كل مفاتيح erp_* الحالية
   بمفاتيح erp_backup_preupdate_20261206_<الأصل>، وبعدها بتحط علامة إن النسخة اتاخدت.
   لو العلامة موجودة، مفيش أي حاجة بتتعمل تاني. */
(function () {
  try {
    var STAMP = '20261206';
    var mark = 'erp_backup_preupdate_' + STAMP + '_at';
    if (localStorage.getItem(mark)) return;
    var keys = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (!k) continue;
      if (k.indexOf('erp_') !== 0) continue;
      if (k.indexOf('erp_backup_') === 0) continue;
      keys.push(k);
    }
    var n = 0;
    keys.forEach(function (k) {
      try {
        localStorage.setItem('erp_backup_preupdate_' + STAMP + '_' + k, localStorage.getItem(k));
        n++;
      } catch (e) {}
    });
    try { localStorage.setItem('erp_backup_preupdate_' + STAMP + '_count', String(n)); } catch (e) {}
    try { localStorage.setItem(mark, new Date().toISOString()); } catch (e) {}
  } catch (e) { /* لو أي حاجة فشلت، الصفحة بتكمل عادي */ }
})();
