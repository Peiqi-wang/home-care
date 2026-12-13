/* 培雅端｜指定任務
 *
 * 培雅新增／刪除給護理師的任務（內容、日期、時間、是否緊急），護理師端的今日待辦會看到。
 */

/* ==================================================================
   6. 今日臨時任務（培雅指定，管理視角：新增／刪除／查看狀態）
   ================================================================== */
function renderAdminTasks() {
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const todayStr = getTodayDateStr();
  const sorted = CareMasterDB.todayTasks.slice().sort((a, b) => (a.done === b.done) ? 0 : (a.done ? 1 : -1));
  const box = document.getElementById("adminTaskContainer");
  if (!box) return;   // 這一頁沒有待辦清單區塊就不用畫
  box.innerHTML = sorted.length === 0
    ? `<p class="text-xs text-walnut-400 text-center py-4">尚未指定任何臨時任務</p>`
    : sorted.map(t => {
    const taskDate = t.date || todayStr;
    const [th, tm] = t.time.split(":").map(Number);
    const isToday = taskDate === todayStr;
    const isPast = taskDate < todayStr;
    const overdue = !t.done && ((isPast) || (isToday && nowMinutes >= (th * 60 + tm)));
    const statusTag = t.done
      ? `<span class="text-xs font-bold text-white bg-honey-600 px-1.5 py-0.5 rounded-full">已完成</span>`
      : (overdue ? `<span class="text-xs font-bold text-white bg-red-600 px-1.5 py-0.5 rounded-full animate-pulse">逾期未完成</span>`
                 : (isToday ? `<span class="text-xs font-bold text-white bg-amber-500 px-1.5 py-0.5 rounded-full">待執行</span>`
                            : `<span class="text-xs font-bold text-white bg-plum-500 px-1.5 py-0.5 rounded-full">排定中</span>`));
    const dateBadge = isToday ? '' : `<span class="text-xs font-bold text-plum-700 bg-plum-50 px-1.5 py-0.5 rounded-full font-mono">${escHtml(taskDate)}</span>`;
    return `
    <div class="p-2.5 rounded-xl ${t.done ? 'bg-honey-50/60 border border-honey-100' : (overdue ? 'bg-red-50 border border-red-200' : 'bg-walnut-50 border border-walnut-200')} text-xs space-y-1">
      <div class="flex items-center justify-between gap-2">
        <span class="font-bold ${t.done ? 'line-through text-walnut-400' : 'text-walnut-800'} flex-1 min-w-0 truncate">${escHtml(t.title)}</span>
        <span class="flex items-center gap-1.5 flex-shrink-0">
          ${dateBadge}
          ${statusTag}
          <span class="text-xs font-mono text-plum-700 font-bold">${escHtml(t.time)}</span>
        </span>
      </div>
      <p class="text-xs text-walnut-500">${escHtml(t.note || '（無備註）')}</p>
      <div class="flex items-center justify-between pt-1">
        <p class="text-xs text-peiyaGray">培雅於 ${escHtml(t.assignedAt || '--')} 指定</p>
        <button onclick="deleteTodayTaskAdmin('${escJsAttr(t.id)}')" class="text-xs text-walnut-400 hover:text-red-600 font-bold flex items-center gap-0.5"><i data-lucide="trash-2" class="w-3 h-3"></i> 刪除</button>
      </div>
    </div>`;
  }).join('');
  const remain = CareMasterDB.todayTasks.filter(t => !t.done).length;
  document.getElementById("taskStatusCount").innerText = `${remain} 項未完成 ／ 共 ${CareMasterDB.todayTasks.length} 項`;
  safeCreateIcons();
}

// 培雅加一筆待辦
function addTodayTaskAdmin() {
  const title = document.getElementById("newTaskTitle").value.trim();
  const time = document.getElementById("newTaskTime").value;
  const date = document.getElementById("newTaskDate").value || getTodayDateStr();
  const urgent = document.getElementById("newTaskUrgent").value === "1";
  const note = document.getElementById("newTaskNote").value.trim();
  if (!title || !time) { showToast("請輸入任務內容與指定時間"); return; }
  const now = new Date();
  const nowStr = `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`;
  const id = "t" + Date.now();
  CareMasterDB.todayTasks.push({ id, title, time, date, note, done: false, isUrgent: urgent, assignedAt: nowStr, notified: false });
  document.getElementById("newTaskTitle").value = "";
  document.getElementById("newTaskTime").value = "";
  document.getElementById("newTaskDate").value = "";
  document.getElementById("newTaskNote").value = "";
  flipRerender("adminTaskContainer", renderAdminTasks);
  refreshOverviewStats();
  renderNotificationFeed("overviewNotifList", 6);
  refreshBellBadge();
  showToast(`已指定任務【${title}】（${date}），將同步顯示於護理師頁面`);
}

// 刪掉待辦，先跳確認
function deleteTodayTaskAdmin(id) {
  const t = CareMasterDB.todayTasks.find(x => x.id === id);
  if (!t) return;
  showAppModal({
    icon: 'trash-2', tone: 'red', title: `確定刪除任務？`,
    body: `【${t.title}】（指定時間 ${t.time}）刪除後將自護理師頁面移除。`,
    confirmLabel: '確定刪除', cancelLabel: '取消',
    onConfirm: () => {
      CareMasterDB.todayTasks = CareMasterDB.todayTasks.filter(x => x.id !== id);
      flipRerender("adminTaskContainer", renderAdminTasks);
      refreshOverviewStats();
      showToast(`已刪除任務【${t.title}】`);
    }
  });
}
