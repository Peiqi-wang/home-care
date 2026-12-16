/* 護理師端｜培雅內嵌時才出現的「指定任務」面板
 *
 * 培雅帳號登入時，交班頁會多一個面板，培雅可以直接新增／刪除任務。
 * 登入後只看帳號角色（資料庫裡的身分），網址加 ?admin=1 沒有用；網址參數只在沒登入的示範模式有效。
 */

// ===== 培雅指定任務（0914 會議：刪除培雅端「任務指定」分頁，改從管理端的護理師頁面直接新增）=====
const ADMIN_URL_FLAG = new URLSearchParams(location.search).get("admin") === "1";
// 是不是培雅：登入了就只看帳號角色；示範模式（沒登入）才看網址參數
function isPeiyaUser() {
  if (window.Cloud && Cloud.me) return Cloud.me.role === "admin";
  return ADMIN_URL_FLAG && !(window.CareModel && CareModel.loggedIn && CareModel.loggedIn());
}
// 培雅才看得到指派面板
function initAdminAssignPanel() {
  const panel = document.getElementById("adminAssignPanel");
  if (!panel || !isPeiyaUser()) return;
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
  TempTask.initDate("admin");   // 預設今天、不能選過去的日期
}
// 管理者從這裡加一筆今日待辦
function addTaskFromAdmin() {
  // 檢查和新增跟培雅頁「臨時指定」共用（js/shared/temp-task.js）
  if (!TempTask.add("admin")) return;
  renderTodayTasks();
  refreshReminderBadge();
  refreshOverviewStats();
  if (typeof renderDashboard === "function") renderDashboard();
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

