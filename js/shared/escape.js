/* 共用｜把使用者輸入的文字變成安全的畫面文字
 *
 * 任何來自輸入框或資料庫的文字（姓名、備註、聊天、品項…）要放進 innerHTML 前都先過 escHtml，
 * 這樣有人在欄位裡打 <img onerror=…> 之類的程式碼，只會被當成文字顯示，不會被執行。
 * 放在 onclick="…('文字')" 裡面的字串用 escJsAttr。
 */
(function () {
  'use strict';
  const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
  // 文字 → 可放進 HTML 的安全文字
  window.escHtml = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"'`]/g, c => MAP[c]);
  };
  // 文字 → 可放進 onclick="fn('…')" 單引號字串裡的安全文字
  window.escJsAttr = function (v) {
    return window.escHtml(JSON.stringify(String(v == null ? '' : v)).slice(1, -1).replace(/'/g, "\\'"));
  };
})();
