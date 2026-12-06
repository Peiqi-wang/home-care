/* 護理師端｜培雅內嵌時才出現的「指定任務」面板
 *
 * 培雅端的「護理紀錄」分頁是把這一頁用 iframe 嵌進去（網址帶 ?admin=1）。
 * 這時交班頁會多一個面板，培雅可以直接新增／刪除任務，或指定某個時段要喝多少水、要量什麼。
 */

// ===== 培雅指定任務（0914 會議：刪除培雅端「任務指定」分頁，改從管理端的護理師頁面直接新增）=====
const IS_ADMIN_MODE = new URLSearchParams(location.search).get("admin") === "1";
// 管理者登入時才把指派面板打開
function initAdminAssignPanel() {
  const panel = document.getElementById("adminAssignPanel");
  if (!panel || !IS_ADMIN_MODE) return;
  panel.classList.remove("hidden");
  const today = getTodayDateStr();
  ["adminTaskDate", "adminAssignDate"].forEach(id => { const el = document.getElementById(id); if (el) el.value = today; });
  const sel = document.getElementById("adminAssignHour");
  if (sel) {
    sel.innerHTML = Array.from({ length: 24 }, (_, i) => { const h = String(i).padStart(2, "0"); return `<option value="${h}">${h}:00</option>`; }).join("");
    sel.value = String(new Date().getHours()).padStart(2, "0");
  }
  onAdminAssignTypeChange();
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
    icon: '🗑️', tone: 'red', title: '確定刪除任務？',
    body: `【${t.title}】（指定時間 ${t.time}）刪除後護理師將不會再看到`,
    confirmLabel: '確定刪除', cancelLabel: '取消',
    onConfirm: () => {
      CareMasterDB.todayTasks = CareMasterDB.todayTasks.filter(x => x.id !== id);
      renderTodayTasks(); refreshReminderBadge(); refreshOverviewStats();
      showToast(`已刪除任務【${t.title}】`);
    }
  });
}
// 指派類型換了，輸入框的提示字跟著換
function onAdminAssignTypeChange() {
  const type = document.getElementById("adminAssignType");
  const input = document.getElementById("adminAssignValue");
  if (!type || !input) return;
  input.placeholder = type.value === "notice" ? "例如：量體溫、驗飯前血糖" : "c.c.，例如：100";
}
// 把「某個時段要做什麼」指派下去
function submitHourAssignmentFromAdmin() {
  const type = document.getElementById("adminAssignType").value;
  const hour = document.getElementById("adminAssignHour").value;
  const date = document.getElementById("adminAssignDate").value || getTodayDateStr();
  const value = document.getElementById("adminAssignValue").value.trim();
  if (!value) { showToast("請輸入指定內容"); return; }
  const labels = { water: "水分額外指定", milk: "牛奶額外指定", notice: "測量／處置提醒" };
  const at = adminNowStr();
  if (date === getTodayDateStr()) {
    const rec = CareMasterDB.hourlyRecords[hour];
    if (!rec) return;
    if (type === "water") { rec.water.peiyaAssigned = Number(value) || value; rec.water.peiyaAssignedAt = at; }
    else if (type === "milk") { rec.milk.peiyaAssigned = value; rec.milk.peiyaAssignedAt = at; }
    else rec.peiyaNotice = rec.peiyaNotice ? `${rec.peiyaNotice}\n${hour}:00 ${value}` : `${hour}:00 ${value}`;
    renderTimeline();
    if (hour === activeHour) loadHourData(activeHour);
    showToast(`已指定 ${hour}:00 ${labels[type]}：${value}`);
  } else {
    CareMasterDB.pendingHourAssignments.push({ id: "pa" + Date.now(), date, hour, type, typeLabel: labels[type], value, assignedAt: at, applied: false });
    showToast(`已排定 ${date} ${hour}:00 ${labels[type]}，當天開啟時自動套用`);
  }
  document.getElementById("adminAssignValue").value = "";
  refreshReminderBadge();
}
