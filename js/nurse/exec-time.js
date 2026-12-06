/* 護理師端｜「執行時間」選擇器
 *
 * 每張卡片都有一個執行時間，可以選這個小時內的幾分。
 * 沒選的話存檔時就用現在的時間（如果是補登，就用該時段的整點）。
 */

// ================= 每小時照護紀錄的「執行時間」選擇器（純 UI） =================
// 規則：小時固定為 activeHour（不可修改），使用者只選分鐘 00～59，按「完成」關閉選單
// 「完成」只是確認畫面上的分鐘並關閉選單，絕不寫入 CareMasterDB／history／isCompleted，
// 也不呼叫 appendCareHistory()；正式儲存仍只有各卡片下方原本的「儲存○○紀錄」
// 值一律存在同 id 的 hidden input，格式維持 HH:mm，
// 因此 getRecordExecTime() 與 loadHourData() 原本的 .value 讀寫方式完全不用改

function initExecTimePickers() {
  document.querySelectorAll(".exec-time-field").forEach(box => {
    if (box.dataset.execReady) return;
    const id = box.dataset.execId;
    const mm = box.dataset.execDefault || "00";
    box.innerHTML = `
      <input type="hidden" id="${id}" value="00:${mm}">
      <button type="button" onclick="toggleExecTimePicker('${id}')"
        class="w-full flex items-center justify-center gap-1 px-2 py-1.5 bg-white border border-walnut-300 rounded-xl text-xs font-mono font-bold text-walnut-800 hover:border-honey-400 transition-colors">
        <span id="${id}Text">00:${mm}</span>
        <i data-lucide="clock" class="w-3.5 h-3.5 text-walnut-400"></i>
      </button>`;
    box.dataset.execReady = "1";
  });
  // 點選其他地方時收起選單（只做關閉，不影響任何資料）；面板本身跟觸發按鈕都不算「外面」
  document.addEventListener("click", e => {
    if (e.target.closest(".exec-time-field")) return;
    if (e.target.closest("#execTimePanelHost")) return;
    closeAllExecTimePickers();
  });
  // 捲動或縮放視窗時，浮動面板的座標會失準，直接收起（跟人員清單那個浮動選單同一套做法）
  window.addEventListener("scroll", () => closeAllExecTimePickers(), true);
  window.addEventListener("resize", () => closeAllExecTimePickers());
}

// 時間選單改用「單一共用浮動面板」（跟人員打勾清單 #staffDropdownHost 同一套做法）：
// 面板用 position:fixed、依觸發按鈕在畫面上的實際座標定位，不再是每個欄位自己內嵌一個選單
// 這樣不管觸發按鈕本身多窄（例如排尿卡片裡「時間:」那個小按鈕），選單都是浮在最上層、
// 貼齊按鈕本身定位，不會被旁邊的欄位擠壓、也不會蓋住鄰近欄位的文字
let openExecTimeId = null;

// 把執行時間的選單收起來
function closeAllExecTimePickers() {
  const host = document.getElementById("execTimePanelHost");
  if (host) host.classList.add("hidden");
  openExecTimeId = null;
}

// 點執行時間按鈕：開或關選單
function toggleExecTimePicker(id) {
  if (openExecTimeId === id) { closeAllExecTimePickers(); return; }
  openExecTimeId = id;
  renderExecTimePanel(id);
}

// 畫執行時間選單（可選的幾個時間點）
function renderExecTimePanel(id) {
  const host = document.getElementById("execTimePanelHost");
  const input = document.getElementById(id);
  const btn = input ? input.nextElementSibling : null; // hidden input 後面緊接著就是觸發按鈕
  if (!host || !input || !btn) return;

  const min = (input.value || "").split(":")[1] || "00";
  const minuteOptions = Array.from({ length: 60 }, (_, i) => {
    const v = i.toString().padStart(2, "0");
    return `<option value="${v}" ${v === min ? "selected" : ""}>${v}</option>`;
  }).join("");
  host.innerHTML = `
    <p class="text-[10px] text-walnut-400 font-bold leading-snug">本時段固定小時，只能調整分鐘</p>
    <div class="flex items-center justify-center gap-1 text-sm font-mono font-bold text-walnut-800">
      <span class="px-2 py-1 bg-walnut-100 rounded-lg text-walnut-500">${activeHour}</span>
      <span>:</span>
      <select id="execTimeMinSelect" class="px-2 py-1 border border-walnut-300 rounded-lg font-mono font-bold focus:outline-none">${minuteOptions}</select>
    </div>
    <button type="button" onclick="confirmExecTimePicker('${id}')"
      class="w-full bg-honey-600 hover:bg-honey-700 text-white font-bold text-xs py-1.5 rounded-lg transition-colors">完成</button>`;

  // 依觸發按鈕在畫面上的實際座標定位（fixed，以視窗為準，不受任何父層 overflow 或版面擠壓影響）
  const rect = btn.getBoundingClientRect();
  const hostWidth = 176; // w-44
  let left = Math.round(rect.left);
  if (left + hostWidth > window.innerWidth - 8) left = Math.max(8, window.innerWidth - hostWidth - 8);
  host.style.left = `${left}px`;
  host.style.top = `${Math.round(rect.bottom + 6)}px`;
  host.classList.remove("hidden");
}

// 「完成」：只確認分鐘、更新畫面文字並關閉選單，不做任何正式儲存
function confirmExecTimePicker(id) {
  const sel = document.getElementById("execTimeMinSelect");
  const min = sel ? sel.value : "00";
  setExecTimeValue(id, `${activeHour}:${min}`);
  closeAllExecTimePickers();
}

// 選好執行時間後，寫回隱藏欄位和按鈕文字
function setExecTimeValue(id, value) {
  const input = document.getElementById(id);
  const text = document.getElementById(`${id}Text`);
  if (input) input.value = value;
  if (text) text.innerText = value;
}

// 切換時段後：小時一律固定成 activeHour，分鐘沿用該筆紀錄回填的值（純畫面同步）
function syncExecTimePickers(hour) {
  document.querySelectorAll(".exec-time-field").forEach(box => {
    const id = box.dataset.execId;
    const input = document.getElementById(id);
    if (!input) return;
    const min = (input.value || "").split(":")[1] || box.dataset.execDefault || "00";
    setExecTimeValue(id, `${hour}:${min}`);
  });
  closeAllExecTimePickers();
}

// 3. 單項即時儲存核心機制 (Item-by-Item Saving)
// ===== 照護紀錄的執行時間與執行護理師（統一處理）=====
// 統一原則：一次儲存 = 一筆照護紀錄 = 一組執行時間 + 一位執行護理師
// 同一筆紀錄的多個欄位（例如生命徵象 BP/HR/BT/RR/SpO2）共用同一組 execTime / operator，
// 不為個別欄位另外建立時間與護理師

// 取得這筆紀錄的執行時間：
//   有獨立時間輸入欄位的項目（水／牛奶／排便／引流／翻身）→ 用護理師實際輸入的值
//   其餘項目 → 沿用程式既有做法（原精神活動紀錄）：紀錄小時 + 目前分鐘
function getRecordExecTime(hour, inputId) {
  if (inputId) {
    const el = document.getElementById(inputId);
    if (el && el.value) return el.value;
  }
  return `${hour}:${new Date().getMinutes().toString().padStart(2, "0")}`;
}

// 把「執行時間 + 執行護理師」蓋在同一筆紀錄的資料物件上
// 護理師一律由 getNurseForHour() 依紀錄時間取得，不使用任何全域班別
function stampRecordMeta(target, time, nurse) {
  if (!target) return target;
  target.execTime = time;
  target.operator = nurse;
  if ("time" in target) target.time = time; // 既有 time 欄位一併同步，避免兩個時間不一致
  return target;
}

// 撈出某一群勾選框裡有勾的值
const checkedValues = (selector) =>
  Array.from(document.querySelectorAll(selector)).filter(el => el.checked).map(el => el.value);
