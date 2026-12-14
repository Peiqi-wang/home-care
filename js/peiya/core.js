/* 培雅端｜共用小工具
 *
 * 整頁都會用到的：重畫圖示、今天日期、依時間找值班護理師、跳出提示、切換左邊選單分頁、勾選完成後的滑動動畫。
 */

/* ==================================================================
   安全呼叫 lucide 圖示渲染：CDN 若一時載入失敗／被瀏覽器擴充功能封鎖／網路不穩，
   直接呼叫 lucide.createIcons() 會丟出例外，導致呼叫它的函式後面所有程式碼
   （包含開啟通知面板等關鍵互動）整個中斷執行，畫面看起來像是「按了沒反應」。
   全部改呼叫這個安全版本，圖示畫不出來頂多樣式差一點，但功能不會被打斷。
   ================================================================== */
function safeCreateIcons() {
  try {
    if (typeof lucide !== "undefined" && lucide && typeof lucide.createIcons === "function") {
      lucide.createIcons();
    }
  } catch (e) { /* 忽略圖示渲染失敗，不影響其他功能 */ }
}

/* ==================================================================
   共用工具函式（與 nurse.html 相同邏輯，確保兩端對「今天」「哪個人員時段」
   「哪些欄位算有值」的判斷完全一致）
   ================================================================== */

function getTodayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// 幾點屬於哪一班（大夜／白班／小夜）
function getStaffSlotKeyByHour(hour) {
  const h = parseInt(String(hour).trim().slice(0, 2), 10);
  if (isNaN(h)) return "08-20";
  if (h < 8) return "00-08";
  if (h < 20) return "08-20";
  return "20-24";
}
// 某個時段是誰值班
function getNurseForHour(hour) {
  const slot = CareMasterDB.staffSlots[getStaffSlotKeyByHour(hour)];
  return slot ? slot.nurse : "";
}
// 現在是誰值班
function getNurseForNow() {
  return getNurseForHour(new Date().getHours().toString().padStart(2, "0"));
}

let activeAdminTab = "tab-overview";
let assignedItemsLog = []; // {hour, type, value, note, assignedAt}

// 指定今日待辦：直接打開護理紀錄的「交班與待辦」，停在培雅新增任務的那一塊
function openAssignTask() {
  location.href = "nurse.html?admin=1#assign";
}

// 切換左邊的分頁
function switchAdminTab(tabId) {
  // 已刪除的分頁（任務指定／家務與採購）一律導到「護理紀錄」，舊的通知連結點了也不會壞
  if (tabId === "tab-assign" || tabId === "tab-household") tabId = "tab-carelog";
  // 護理紀錄：直接換成完整的護理師畫面（培雅也會值班，直接寫紀錄；上方有「返回培雅管理」）
  if (tabId === "tab-carelog") { location.href = "nurse.html?admin=1#record"; return; }
  activeAdminTab = tabId;
  try { sessionStorage.setItem("peiya_active_tab", tabId); } catch (e) {}   // 重新整理後回到同一頁
  if (tabId === "tab-overview") setTimeout(() => { renderOverviewVitals(); renderPeiyaDashboard(); }, 0);
  ["tab-overview", "tab-carelog", "tab-schedule", "tab-guide", "tab-ai", "tab-settings"].forEach(id => {
    document.getElementById(id).classList.toggle("hidden", id !== tabId);
    const btn = document.getElementById(`btn-${id}`);
    if (!btn) return;
    btn.className = (id === tabId)
      ? "px-4 py-2 rounded-xl bg-plum-600 text-white warm-card flex items-center gap-1.5 transition-all"
      : "px-4 py-2 rounded-xl text-walnut-600 font-bold border border-transparent hover:border-plum-200 hover:bg-plum-50 hover:text-plum-700 flex items-center gap-1.5 transition-all";
  });
  safeCreateIcons();
}

// 重新整理後回到上次看的那一頁（只記在這個瀏覽器分頁，關掉再開就從總覽開始）
function restoreAdminTab() {
  let tabId = null;
  try { tabId = sessionStorage.getItem("peiya_active_tab"); } catch (e) {}
  if (tabId && tabId !== activeAdminTab && document.getElementById(tabId)) switchAdminTab(tabId);
}

// 清單重畫時加一點滑動動畫，看得出哪一項移動了
function flipRerender(containerId, renderFn) {
  const el = document.getElementById(containerId);
  if (!el) return;   // 對應的分頁已刪除就不需要重畫
  const first = el.getBoundingClientRect();
  renderFn();
  safeCreateIcons();
  if (!el || !first) return;
  const last = el.getBoundingClientRect();
  const dy = first.top - last.top;
  if (dy) {
    el.style.transform = `translateY(${dy}px)`;
    el.style.transition = "transform 0s";
    requestAnimationFrame(() => {
      el.style.transition = "transform 0.28s cubic-bezier(.4,0,.2,1)";
      el.style.transform = "translateY(0)";
    });
  }
}
