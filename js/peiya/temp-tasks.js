/* 培雅端｜後台設定 → 臨時指定 裡的「臨時待辦」（抽血等非固定時間處置）
 *
 * 跟護理師頁「培雅指定」區塊是同一份待辦，檢查和新增共用 js/shared/temp-task.js。
 * 下面列出還沒完成的臨時待辦，可以刪除（護理師頁就不會再看到）。
 * 從護理師頁按「前往臨時指定」（網址 #assign）進來，會直接打開這一張卡片。
 */

// 新增一筆臨時待辦
function addPeiyaTempTask() {
  if (!TempTask.add("pa")) return;
  renderPeiyaTempTasks();
  if (typeof renderPeiyaDashboard === "function") renderPeiyaDashboard();
}

// 列出還沒完成的臨時待辦（不含管路更換自動產生的）
function renderPeiyaTempTasks() {
  const box = document.getElementById("paTaskList");
  if (!box) return;
  const list = (CareMasterDB.todayTasks || [])
    .filter(t => !t.done && t.source !== "disposal")
    .sort((a, b) => `${a.date || ""} ${a.time || ""}`.localeCompare(`${b.date || ""} ${b.time || ""}`));
  if (!list.length) { box.innerHTML = `<p class="text-xs text-walnut-400">目前沒有未完成的臨時待辦</p>`; return; }
  box.innerHTML = list.map(t => `
    <div class="flex items-start gap-2 p-2.5 rounded-xl border ${t.isUrgent ? "border-red-200 bg-red-50/60" : "border-walnut-200 bg-white"} text-xs">
      <span class="font-mono font-bold text-walnut-600 flex-shrink-0">${escHtml((t.date || TempTask.today()).slice(5).replace("-", "/"))} ${escHtml(t.time || "")}</span>
      <span class="flex-1 min-w-0">
        <span class="font-bold text-walnut-900 break-words">${t.isUrgent ? '<span class="text-red-600">【緊急】</span>' : ""}${escHtml(t.title)}</span>
        ${t.note ? `<span class="block text-walnut-500 break-words">${escHtml(t.note)}</span>` : ""}
      </span>
      <button type="button" onclick="deletePeiyaTempTask('${escJsAttr(t.id)}')" class="flex-shrink-0 p-1 rounded-lg text-walnut-400 hover:text-red-600 hover:bg-red-50" title="刪除" aria-label="刪除"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
    </div>`).join("");
  if (window.lucide) lucide.createIcons();
}

// 刪除一筆臨時待辦，先跳確認
function deletePeiyaTempTask(id) {
  const t = (CareMasterDB.todayTasks || []).find(x => x.id === id);
  if (!t) return;
  showAppModal({
    icon: "trash-2", tone: "red", title: "確定刪除任務？",
    body: `【${t.title}】（${t.date || ""} ${t.time || ""}）刪除後護理師就不會再看到`,
    confirmLabel: "確定刪除", cancelLabel: "取消",
    onConfirm: () => {
      CareMasterDB.todayTasks = CareMasterDB.todayTasks.filter(x => x.id !== id);
      renderPeiyaTempTasks();
      showToast(`已刪除任務【${t.title}】`);
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  TempTask.initDate("pa");
  const card = document.getElementById("peiyaAssignCard");
  if (card) card.addEventListener("toggle", () => { if (card.open) { TempTask.initDate("pa"); renderPeiyaTempTasks(); } });
  if (window.Cloud && Cloud.ready) Cloud.ready.then(renderPeiyaTempTasks).catch(() => {}); else renderPeiyaTempTasks();
  openAssignFromHash();
  window.addEventListener("hashchange", openAssignFromHash);
});

// 網址是 #assign（從護理師頁「前往臨時指定」進來）：直接打開臨時指定
function openAssignFromHash() {
  if (location.hash !== "#assign") return;
  history.replaceState(null, "", location.pathname + location.search);
  setTimeout(() => {
    if (typeof switchAdminTab === "function") switchAdminTab("tab-settings");
    setTimeout(() => {
      const card = document.getElementById("peiyaAssignCard");
      if (!card) return;
      card.open = true;
      card.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  }, 300);
}
