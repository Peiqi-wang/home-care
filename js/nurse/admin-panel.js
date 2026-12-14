/* 護理師端｜培雅內嵌時才出現的「指定任務」面板
 *
 * 培雅端的「護理紀錄」分頁是把這一頁用 iframe 嵌進去（網址帶 ?admin=1）。
 * 這時交班頁會多一個面板，培雅可以直接新增／刪除任務，或指定某個時段要喝多少水、要量什麼。
 */

// ===== 培雅指定任務（0914 會議：刪除培雅端「任務指定」分頁，改從管理端的護理師頁面直接新增）=====
const IS_ADMIN_MODE = new URLSearchParams(location.search).get("admin") === "1";
// 培雅才看得到指派面板：從培雅頁進來（?admin=1），或用培雅的帳號登入
function initAdminAssignPanel() {
  const panel = document.getElementById("adminAssignPanel");
  const isAdmin = IS_ADMIN_MODE || !!(window.Cloud && Cloud.me && Cloud.me.role === "admin");
  if (!panel || !isAdmin) return;
  panel.classList.remove("hidden");
  // 從培雅頁「護理紀錄」進來：直接打開照護登錄
  if (location.hash === "#record") {
    setTimeout(() => {
      if (typeof switchMainTab === "function") switchMainTab("tab-record");
      history.replaceState(null, "", location.pathname + location.search);
    }, 300);
  }
  // 從培雅頁「指定待辦」進來：直接到交班與待辦，游標放在任務內容
  if (location.hash === "#assign") {
    setTimeout(() => {
      if (typeof switchMainTab === "function") switchMainTab("tab-handover");
      panel.scrollIntoView({ block: "start" });
      const input = document.getElementById("adminTaskTitle");
      if (input) input.focus();
      history.replaceState(null, "", location.pathname + location.search);
    }, 300);
  }
  const today = getTodayDateStr();
  const d = document.getElementById("adminTaskDate");
  if (d) d.value = getTodayDateStr();
}
// 現在幾點幾分，寫紀錄時用
function adminNowStr() {
  const n = new Date();
  return `${String(n.getHours()).padStart(2, "0")}:${String(n.getMinutes()).padStart(2, "0")}`;
}
// 管理者從這裡加一筆今日待辦
function addTaskFromAdmin() {
  const title = document.getElementById("adminTaskTitle").value.trim();
  const time = document.getElementById("adminTaskTime").value;
  const date = document.getElementById("adminTaskDate").value || getTodayDateStr();
  const urgent = document.getElementById("adminTaskUrgent").checked;
  const note = document.getElementById("adminTaskNote").value.trim();
  if (!title || !time) { showToast("請輸入任務內容與指定時間"); return; }
  CareMasterDB.todayTasks.push({ id: "t" + Date.now(), title, time, date, note, done: false, isUrgent: urgent, assignedAt: adminNowStr(), notified: false });
  ["adminTaskTitle", "adminTaskTime", "adminTaskNote"].forEach(id => { document.getElementById(id).value = ""; });
  document.getElementById("adminTaskUrgent").checked = false;
  renderTodayTasks();
  refreshReminderBadge();
  refreshOverviewStats();
  if (typeof renderDashboard === "function") renderDashboard();
  showToast(date === getTodayDateStr() ? `已指定任務【${title}】${time}` : `已排定 ${date} ${time}【${title}】`);
}
// 刪掉管理者加的待辦，先跳確認
function deleteTaskFromAdmin(id) {
  const t = CareMasterDB.todayTasks.find(x => x.id === id);
  if (!t) return;
  showAppModal({
    icon: 'trash-2', tone: 'red', title: '確定刪除任務？',
    body: `【${t.title}】（指定時間 ${t.time}）刪除後護理師將不會再看到`,
    confirmLabel: '確定刪除', cancelLabel: '取消',
    onConfirm: () => {
      CareMasterDB.todayTasks = CareMasterDB.todayTasks.filter(x => x.id !== id);
      renderTodayTasks(); refreshReminderBadge(); refreshOverviewStats();
      showToast(`已刪除任務【${t.title}】`);
    }
  });
}

