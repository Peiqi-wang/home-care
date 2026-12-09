/* 護理師端｜自己做的彈出視窗
 *
 * 瀏覽器內建的 confirm／alert 在平板上很難看也不好按，所以自己做一個。
 * showAppModal() 傳入標題、內容、按鈕文字和按下確定要做的事就能用；也可以帶一個輸入框（例如選日期）。
 */

// ================= 平板專用自訂彈窗（取代醜醜的瀏覽器 confirm/alert/prompt） =================
let _appModalConfirmCb = null;
let _appModalCancelCb = null;

const appModalTones = {
  honey: { grad: 'from-honey-600 to-honey-700', btn: 'bg-honey-600 hover:bg-honey-700' },
  plum:  { grad: 'from-plum-600 to-plum-700',   btn: 'bg-plum-600 hover:bg-plum-700' },
  red:   { grad: 'from-red-600 to-red-700',     btn: 'bg-red-600 hover:bg-red-700' }
};

// 共用的彈窗，確認、提示、要輸入東西都用這個
function showAppModal(opts) {
  const {
    icon = 'triangle-alert', tone = 'honey', title, body = '',
    confirmLabel = '確定', cancelLabel = '取消', showCancel = true,
    withInput = false, multiline = false, inputType = 'text', inputValue = '', inputPlaceholder = '',
    onConfirm = null, onCancel = null
  } = opts;

  _appModalConfirmCb = onConfirm;
  _appModalCancelCb = onCancel;
  const style = appModalTones[tone] || appModalTones.honey;

  // 轉義，避免文字被當成 HTML
  const esc = (str) => String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const inputHtml = withInput
    ? (multiline
        ? `<textarea id="appModalInput" rows="3" placeholder="${esc(inputPlaceholder)}" class="w-full text-xs p-3 bg-walnut-50 border border-walnut-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-honey-300 mt-3">${esc(inputValue)}</textarea>`
        : `<input type="${esc(inputType)}" id="appModalInput" value="${esc(inputValue)}" placeholder="${esc(inputPlaceholder)}" class="w-full text-xs p-3 bg-walnut-50 border border-walnut-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-honey-300 mt-3">`)
    : '';

  document.getElementById("appModalWrap").innerHTML = `
    <div class="fixed inset-0 z-[70] flex items-start justify-center pt-16 sm:pt-24 px-4 bg-walnut-900/40 backdrop-blur-[2px]" id="appModalOverlay">
      <div class="w-full max-w-sm bg-white rounded-2xl warm-card-lg overflow-hidden fade-anim">
        <div class="bg-gradient-to-br ${style.grad} text-white p-4 flex items-center gap-2.5">
          <span class="w-9 h-9 rounded-2xl bg-white/20 flex items-center justify-center flex-shrink-0">${UiIcon.html(icon, "w-5 h-5")}</span>
          <p class="font-bold text-sm leading-snug">${esc(title)}</p>
        </div>
        <div class="p-4">
          ${body ? `<p class="text-xs text-walnut-600 leading-relaxed whitespace-pre-line">${esc(body)}</p>` : ''}
          ${inputHtml}
        </div>
        <div class="p-3 border-t border-walnut-100 flex gap-2">
          ${showCancel ? `<button onclick="cancelAppModal()" class="flex-1 bg-walnut-100 hover:bg-walnut-200 text-walnut-700 text-xs font-bold py-2.5 rounded-xl transition-all">${esc(cancelLabel)}</button>` : ''}
          <button onclick="confirmAppModal()" class="flex-1 ${style.btn} text-white text-xs font-bold py-2.5 rounded-xl transition-all">${esc(confirmLabel)}</button>
        </div>
      </div>
    </div>
  `;
  lucide.createIcons();
  if (withInput) {
    setTimeout(() => {
      const el = document.getElementById("appModalInput");
      if (el) { el.focus(); if (el.select) el.select(); }
    }, 60);
  }
}

// 按確定
function confirmAppModal() {
  const inputEl = document.getElementById("appModalInput");
  const value = inputEl ? inputEl.value : undefined;
  const cb = _appModalConfirmCb;
  closeAppModalInternal();
  if (cb) cb(value);
}

// 按取消
function cancelAppModal() {
  const cb = _appModalCancelCb;
  closeAppModalInternal();
  if (cb) cb();
}

// 關掉彈窗，順便清掉回呼
function closeAppModalInternal() {
  document.getElementById("appModalWrap").innerHTML = "";
  _appModalConfirmCb = null;
  _appModalCancelCb = null;
}

// ── 提醒中心鈴鐺：彙整所有待處理事項數量與清單 ──
let bellViewed = false;       // 使用者是否已經點開看過目前這批提醒
let bellLastSeenCount = 0;    // 上次點開當下的提醒數量，用來判斷之後是否有「新的」提醒
