/* 護理師端｜「執行時間」選擇器
 *
 * 每張卡片都有一個執行時間，小時和分鐘都可以選，也可以按「現在」直接帶入目前時間。
 * 還沒存過的項目：看的是現在這個時段，時間就跟著時鐘走（每 20 秒更新）；補登以前的時段，預設是該時段的整點。
 * 護理師自己選過時間，或存檔之後，就不再跟著時鐘動。
 */

// ================= 每小時照護紀錄的「執行時間」選擇器（純 UI） =================
// 規則：小時 00～23、分鐘 00～59 都可以選，按「完成」關閉選單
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
    // 點下去後圖示可能被重畫，用點擊當下的路徑判斷是不是點在選單或按鈕上
    if (e.composedPath().some(n => n.classList && (n.classList.contains("exec-time-field") || n.id === "execTimePanelHost"))) return;
    closeAllExecTimePickers();
  });
  // 捲動或縮放視窗時，浮動面板的座標會失準，直接收起（跟人員清單那個浮動選單同一套做法）
  window.addEventListener("scroll", () => closeAllExecTimePickers(), true);
  window.addEventListener("resize", () => closeAllExecTimePickers());
  // 還沒存、也沒手動選過的時間，跟著時鐘走
  setInterval(followClock, 20000);
}

// 現在幾點幾分（HH:mm）
function nowHm() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// 切換時段時填入執行時間：有存過就用存的；沒存過就看是不是現在這個時段（是 → 現在時間並跟著時鐘走；否 → 整點）
function fillExecTime(id, saved, hour) {
  const input = document.getElementById(id);
  if (!input) return;
  const box = input.closest(".exec-time-field");
  const isNowHour = hour === String(new Date().getHours()).padStart(2, "0");
  if (saved) { input.value = saved; if (box) box.dataset.follow = ""; return; }
  input.value = isNowHour ? nowHm() : `${hour}:00`;
  if (box) box.dataset.follow = isNowHour ? "1" : "";
}

// 每 20 秒：跟著時鐘走的欄位更新成現在時間（選單開著的那一個先不動）
function followClock() {
  document.querySelectorAll('.exec-time-field[data-follow="1"]').forEach(box => {
    const id = box.dataset.execId;
    if (id === openExecTimeId) return;
    setExecTimeValue(id, nowHm());
  });
}

// 這個欄位不再跟著時鐘走（手動選過或已經存檔）
function stopFollowClock(id) {
  const input = document.getElementById(id);
  const box = input && input.closest(".exec-time-field");
  if (box) box.dataset.follow = "";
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

  const [hr, min] = (input.value || `${activeHour}:00`).split(":");
  const hourOptions = Array.from({ length: 24 }, (_, i) => {
    const v = i.toString().padStart(2, "0");
    return `<option value="${v}" ${v === hr ? "selected" : ""}>${v}</option>`;
  }).join("");
  const minuteOptions = Array.from({ length: 60 }, (_, i) => {
    const v = i.toString().padStart(2, "0");
    return `<option value="${v}" ${v === min ? "selected" : ""}>${v}</option>`;
  }).join("");
  host.innerHTML = `
    <p class="text-xs text-walnut-400 font-bold leading-snug">選擇執行時間</p>
    <div class="flex items-center justify-center gap-1 text-sm font-mono font-bold text-walnut-800">
      <select id="execTimeHourSelect" aria-label="時" class="px-2 py-1 border border-walnut-300 rounded-lg font-mono font-bold focus:outline-none">${hourOptions}</select>
      <span>:</span>
      <select id="execTimeMinSelect" aria-label="分" class="px-2 py-1 border border-walnut-300 rounded-lg font-mono font-bold focus:outline-none">${minuteOptions}</select>
    </div>
    <div class="flex gap-1.5">
      <button type="button" onclick="setExecTimeNow('${id}')"
        class="flex-1 border border-honey-300 text-honey-700 hover:bg-honey-50 font-bold text-xs py-1.5 rounded-lg transition-colors">現在</button>
      <button type="button" onclick="confirmExecTimePicker('${id}')"
        class="flex-1 bg-honey-600 hover:bg-honey-700 text-white font-bold text-xs py-1.5 rounded-lg transition-colors">完成</button>
    </div>`;

  // 依觸發按鈕在畫面上的實際座標定位（fixed，以視窗為準，不受任何父層 overflow 或版面擠壓影響）
  const rect = btn.getBoundingClientRect();
  const hostWidth = 176; // w-44
  let left = Math.round(rect.left);
  if (left + hostWidth > window.innerWidth - 8) left = Math.max(8, window.innerWidth - hostWidth - 8);
  host.style.left = `${left}px`;
  host.style.top = `${Math.round(rect.bottom + 6)}px`;
  host.classList.remove("hidden");
}

// 「完成」：確認選的時間、更新畫面文字並關閉選單，不做任何正式儲存
function confirmExecTimePicker(id) {
  const h = document.getElementById("execTimeHourSelect");
  const m = document.getElementById("execTimeMinSelect");
  setExecTimeValue(id, `${h ? h.value : activeHour}:${m ? m.value : "00"}`);
  stopFollowClock(id);
  closeAllExecTimePickers();
}

// 「現在」：帶入目前時間並關閉選單
function setExecTimeNow(id) {
  setExecTimeValue(id, nowHm());
  stopFollowClock(id);
  closeAllExecTimePickers();
}

// 選好執行時間後，寫回隱藏欄位和按鈕文字
function setExecTimeValue(id, value) {
  const input = document.getElementById(id);
  const text = document.getElementById(`${id}Text`);
  if (input) input.value = value;
  if (text) text.innerText = value;
}

// 切換時段後：按鈕文字跟著隱藏欄位（fillExecTime 填好的值）更新（純畫面同步）
function syncExecTimePickers(hour) {
  document.querySelectorAll(".exec-time-field").forEach(box => {
    const id = box.dataset.execId;
    const input = document.getElementById(id);
    if (!input) return;
    setExecTimeValue(id, input.value || `${hour}:${box.dataset.execDefault || "00"}`);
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
    stopFollowClock(inputId);   // 存了就固定下來，不再跟著時鐘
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
