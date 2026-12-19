/* 護理師端｜共用小工具
 *
 * 整頁都會用到的東西放這裡：目前選到的時段（activeHour）、今天日期、跳出提示（showToast）、
 * 切換左邊選單分頁、展開／收合卡片、勾選完成後的滑動動畫、過期已完成項目的清除。
 */

let activeHour = new Date().getHours().toString().padStart(2, "0"); // 預設為「現在時段」，一進頁面就顯示當下小時，不再固定停在 00:00

// 紀錄時段：00-08、08-20、20-24（夜班跨日被切成兩段，可以是不同人）
// 每筆紀錄的護理師看那筆紀錄的時間（getNurseForHour）
const STAFF_SLOT_KEYS = ["00-08", "08-20", "20-24"];

// 登出前先確認，避免手滑離開正在填的畫面
function confirmNurseLogout() {
  showAppModal({
    icon: 'log-out', tone: 'red', title: '確定要登出嗎？',
    body: '將返回角色選擇首頁若還有資料正在填寫但尚未按「儲存」，離開後不會保留',
    confirmLabel: '確定登出', cancelLabel: '取消',
    onConfirm: () => { window.location.href = 'index.html'; }
  });
}

// 浮動提示 Toast
function showToast(msg) {
  const toast = document.getElementById("saveToast");
  document.getElementById("toastMsg").innerText = msg;
  toast.classList.remove("opacity-0", "pointer-events-none", "-translate-y-4");
  toast.classList.add("opacity-100", "translate-y-0");
  setTimeout(() => {
    toast.classList.remove("opacity-100", "translate-y-0");
    toast.classList.add("opacity-0", "pointer-events-none", "-translate-y-4");
  }, 2400);
}

// 5. 手風琴開合
function toggleAccordion(accId) {
  const content = document.getElementById(accId);
  const isExpanded = content.classList.contains("expanded");

  if (isExpanded) {
    content.classList.remove("expanded");
    const icon = document.getElementById(`icon-${accId}`);
    const label = document.getElementById(`label-${accId}`);
    if (icon) icon.style.transform = "rotate(0deg)";
    if (label) label.innerText = "展開填寫";
  } else {
    content.classList.add("expanded");
    const icon = document.getElementById(`icon-${accId}`);
    const label = document.getElementById(`label-${accId}`);
    if (icon) icon.style.transform = "rotate(180deg)";
    if (label) label.innerText = "收合欄位";
  }
}

// 全部展開
function expandAllSections() {
  document.querySelectorAll('.acc-panel').forEach(p => {
    p.classList.add('expanded');
    const id = p.id;
    const icon = document.getElementById(`icon-${id}`);
    const label = document.getElementById(`label-${id}`);
    if (icon) icon.style.transform = "rotate(180deg)";
    if (label) label.innerText = "收合欄位";
  });
}

// 全部收合
function collapseAllSections() {
  document.querySelectorAll('.acc-panel').forEach(p => {
    p.classList.remove('expanded');
    const id = p.id;
    const icon = document.getElementById(`icon-${id}`);
    const label = document.getElementById(`label-${id}`);
    if (icon) icon.style.transform = "rotate(0deg)";
    if (label) label.innerText = "展開填寫";
  });
}

// 傷口與藥膏：標成已癒合當天還看得到，隔天起從清單拿掉（資料不刪）

// 今天的日期字串（YYYY-MM-DD，取本機日期）
function getTodayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// 9. 頁籤切換
function switchMainTab(tabId) {
  if (typeof leaveBackfillIfNeeded === "function") leaveBackfillIfNeeded(tabId);
  ['tab-dashboard', 'tab-record', 'tab-handover', 'tab-disposal', 'tab-charts', 'tab-monthly', 'tab-preview', 'tab-history', 'tab-care-guide'].forEach(id => {
    document.getElementById(id).classList.add('hidden');
    document.getElementById(`btn-${id}`).className = "flex-shrink-0 whitespace-nowrap px-4 py-2 rounded-xl text-walnut-600 font-bold border border-transparent hover:border-honey-200 hover:bg-honey-50 hover:text-honey-700 flex items-center gap-1.5 transition-all";
  });
  document.getElementById(tabId).classList.remove('hidden');
  document.getElementById(`btn-${tabId}`).className = "flex-shrink-0 whitespace-nowrap px-4 py-2 rounded-xl bg-honey-600 text-white warm-card flex items-center gap-1.5 transition-all";
  // 進入歷史資料頁時，依目前資料重新產生日曆／摘要／時間軸（重複進入不會產生重複歷史）
  if (tabId === 'tab-history') renderHistoryView();
  if (tabId === 'tab-care-guide') renderCareGuide();
  if (tabId === 'tab-dashboard') renderDashboard();
  if (tabId === 'tab-charts' && typeof renderCharts === "function") renderCharts();   // 剛存的紀錄（含藥物）馬上反映在圖表
  // 其他分頁切過去也重畫一次，剛存的紀錄馬上看得到（示範模式沒有雲端同步幫忙重畫）
  const onShow = { 'tab-monthly': "renderMonthlyTable", 'tab-preview': "renderPreviewList", 'tab-handover': "renderHandoverUI", 'tab-disposal': "renderDisposals" }[tabId];
  if (onShow && typeof window[onShow] === "function") window[onShow]();
  if (tabId === 'tab-record' && typeof centerActiveHour === "function") requestAnimationFrame(() => centerActiveHour(false));   // 打開紀錄頁時時間軸對準選取的時段
  try { sessionStorage.setItem("nurse_active_tab", tabId); } catch (e) {}   // 重新整理後回到同一頁
  window.scrollTo({ top: 0, behavior: 'auto' });
}

// 重新整理後回到上次看的那一頁（只記在這個瀏覽器分頁，關掉再開就從首頁開始）
function restoreMainTab() {
  let tabId = null;
  try { tabId = sessionStorage.getItem("nurse_active_tab"); } catch (e) {}
  if (tabId && document.getElementById(tabId) && document.getElementById(`btn-${tabId}`)) switchMainTab(tabId);
}

// 通用收合／展開：點按鈕切換內容區塊顯示，箭頭圖示同步翻轉
function toggleCollapse(contentId, iconId) {
  const box = document.getElementById(contentId);
  if (!box) return;
  box.classList.toggle("hidden");
  const icon = iconId && document.getElementById(iconId);
  if (icon) icon.classList.toggle("rotate-180");
}

// ── 通用 FLIP 排序動畫：勾選完成的項目會平滑滑到清單最下方 ──
function flipRerender(containerId, renderFn) {
  const container = document.getElementById(containerId);
  if (!container) { renderFn(); return; }
  const firstRects = {};
  Array.from(container.children).forEach(el => {
    const key = el.dataset && el.dataset.key;
    if (key) firstRects[key] = el.getBoundingClientRect();
  });
  renderFn();
  Array.from(container.children).forEach(el => {
    const key = el.dataset && el.dataset.key;
    const first = key && firstRects[key];
    if (!first) return;
    const last = el.getBoundingClientRect();
    const dx = first.left - last.left;
    const dy = first.top - last.top;
    if (dx || dy) {
      el.style.transform = `translate(${dx}px, ${dy}px)`;
      el.style.transition = 'transform 0s';
      requestAnimationFrame(() => {
        el.style.transition = 'transform 0.4s cubic-bezier(0.4,0,0.2,1)';
        el.style.transform = '';
      });
    }
  });
}

// 打勾後自動從清單移除的保留時間：今日待辦（與家務）維持 48 小時
const DONE_ITEM_EXPIRE_MS = 48 * 60 * 60 * 1000;
// 採購清單另行確認為「保留一週」＝ 7 天，不與今日待辦共用同一個常數
const SHOPPING_DONE_EXPIRE_MS = 7 * 24 * 60 * 60 * 1000;

// 清掉「已打勾超過保留時間」的項目；expireMs 未傳時沿用原本的 48 小時
// 回傳是否有真的移除任何一筆
function purgeExpiredDoneItems(list, expireMs = DONE_ITEM_EXPIRE_MS) {
  const now = Date.now();
  let removed = false;
  for (let i = list.length - 1; i >= 0; i--) {
    const it = list[i];
    if (it.done && it.doneAt && (now - it.doneAt > expireMs)) {
      list.splice(i, 1);
      // 只是從畫面拿掉，資料庫裡還是「已完成」，不能被當成刪除
      if (window.Cloud && Cloud.forgetTask) Cloud.forgetTask(it.id);
      removed = true;
    }
  }
  return removed;
}
