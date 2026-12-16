/* 護理師端｜今日待辦與照護指引
 *
 * 今日待辦：培雅指定的任務＋管路到期自動加入的換管任務，打勾完成；換管任務完成時順便重設管路日期。
 * 照護指引：培雅寫的注意事項，這裡只能看不能改。
 */

// 護理師端已不顯示家務清單；函式保留但加上存在檢查，避免其他呼叫造成 null error
function renderHouseworks() {
  const container = document.getElementById("houseworkContainer");
  const countEl = document.getElementById("houseworkCount");
  if (!container || !countEl) return;
  const sorted = CareMasterDB.houseworks.slice().sort((a, b) => (a.done === b.done) ? 0 : (a.done ? 1 : -1));
  container.innerHTML = sorted.map(h => `
    <div data-key="${escHtml(h.id)}" class="flex items-center space-x-2 p-2 rounded-xl border text-xs transition-colors ${h.done ? 'bg-honey-50/60 border-honey-100' : 'bg-walnut-50 border-walnut-200'}">
      <label class="flex items-center space-x-2 flex-1 cursor-pointer min-w-0">
        <input type="checkbox" ${h.done ? 'checked' : ''} onchange="toggleHousework('${escJsAttr(h.id)}')" class="rounded text-honey-600 flex-shrink-0">
        <span class="truncate ${h.done ? 'line-through text-walnut-400' : 'text-walnut-700'}">${escHtml(h.task)}</span>
      </label>
    </div>
  `).join('');
  const remain = CareMasterDB.houseworks.filter(h => !h.done).length;
  countEl.innerText = `${remain} 項未完成`;
  lucide.createIcons();
}

// 家務打勾／取消（登入時存進資料庫，每天重新開始；示範模式只在這一頁有效）
async function toggleHousework(id) {
  const h = CareMasterDB.houseworks.find(x => x.id === id);
  if (!h) return;
  h.done = !h.done;
  h.doneAt = h.done ? Date.now() : null;
  flipRerender("houseworkContainer", renderHouseworks);
  refreshReminderBadge();
  if (window.Cloud && Cloud.enabled && Cloud.setGuideCheck) {
    const duty = typeof window.getNurseForNow === "function" ? window.getNurseForNow() : "";
    const ok = await Cloud.setGuideCheck(h.id, h.done, duty);
    if (!ok) {
      // 沒存成功就改回去，免得畫面跟資料庫不一樣
      h.done = !h.done;
      h.doneAt = h.done ? Date.now() : null;
      flipRerender("houseworkContainer", renderHouseworks);
      refreshReminderBadge();
      showToast("家務打勾沒存成功，請再按一次");
      return;
    }
  }
  showToast(h.done ? `已完成【${h.task}】` : `已取消完成【${h.task}】`);
}

// 照護指引（護理師頁只看，不能改；跟培雅頁同一份）
function renderCareGuide() {
  const box = document.getElementById("careGuideList");
  if (!box) return;
  const list = Array.isArray(CareMasterDB.houseworks) ? CareMasterDB.houseworks : [];
  if (list.length === 0) {
    box.innerHTML = `<li class="text-walnut-400 italic">目前尚無照護指引</li>`;
    return;
  }
  box.innerHTML = list.map(h => `
    <li class="flex items-start gap-2 p-2.5 rounded-xl bg-walnut-50 border border-walnut-200 text-walnut-700">
      <span class="text-honey-600 font-bold flex-shrink-0">・</span>
      <span class="leading-relaxed">${escHtml(h.task)}</span>
    </li>`).join('');
}

// 管路快到期就自動加進今日待辦（只有下面 6 項）
const DISPOSAL_AUTO_TASK_NAMES = new Set(["尿管", "鼻胃管", "造口", "PICC", "PICC CD", "PICC Cap"]);

// 同一個 disposal 在同一天只會有一筆自動待辦（以 date + disposalId 判斷，不比對中文標題）
function syncDisposalTasks() {
  refreshDisposalDates();   // 到期判斷一律沿用既有的 daysLeft
  const today = getTodayDateStr();
  CareMasterDB.disposals.forEach(d => {
    if (!d || !DISPOSAL_AUTO_TASK_NAMES.has(d.name)) return;
    if (typeof d.daysLeft !== "number" || d.daysLeft > 0) return;   // 今天到期或已逾期才加入
    const exists = CareMasterDB.todayTasks.some(t =>
      t.source === "disposal" && t.disposalId === d.id && (t.date || today) === today);
    if (exists) return;
    const title = /^[A-Za-z]/.test(d.name) ? `更換 ${d.name}` : `更換${d.name}`;
    CareMasterDB.todayTasks.push({
      id: `auto-disposal-${d.id}-${today}`,
      date: today,
      // 本輪未確認實際應於幾點更換，因此不自行創造醫療排程時間；
      // 「--:--」不會被 renderTodayTasks／提醒邏輯判定為逾時
      time: "--:--",
      title,
      note: "固定處置到期，自動加入",
      assignedAt: null,
      source: "disposal",
      disposalId: d.id,
      done: false
    });
  });
}

// 今日待辦勾選完成的自動換管任務 → 以今天為實際更換日期重設管路倒數（保留歷史）
function completeDisposalFromTask(task) {
  const d = CareMasterDB.disposals.find(x => x.id === task.disposalId);
  if (!d) return;
  const today = getTodayDateStr();
  const nurse = getNurseForNow();
  const now = new Date();
  const nowStr = `${today} ${now.getHours().toString().padStart(2, "0")}:${now.getMinutes().toString().padStart(2, "0")}`;
  if (!Array.isArray(d.history)) d.history = [];
  d.history.push({ changedAt: nowStr, operator: nurse, note: "由今日待辦完成換管" });
  d.lastDate = today;
  delete d.demoDaysLeft;   // 已實際完成換管，之後不可再被 demo 目標值反推覆蓋
  const { nextDate, daysLeft } = calcNextDisposal(today, d.cycleDays);
  d.nextDate = nextDate;
  d.daysLeft = daysLeft;
  renderDisposals();
  showToast(`已完成【${d.name}】更換，下次更換：${nextDate}（${disposalDaysText(d)}）`);
}

// 畫今日待辦
function renderTodayTasks() {
  syncDisposalTasks();   // 先補齊今天到期的管路待辦（同一天同一項不會重複新增）
  purgeExpiredDoneItems(CareMasterDB.todayTasks);
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const todayStr = getTodayDateStr();
  // 只顯示今天的待辦（沒有日期的當成今天）
  const todaysOnly = CareMasterDB.todayTasks.filter(t => (t.date || todayStr) === todayStr);
  const sorted = todaysOnly.slice().sort((a, b) => (a.done === b.done) ? 0 : (a.done ? 1 : -1));
  document.getElementById("todayTasksContainer").innerHTML = sorted.map(t => {
    const [th, tm] = t.time.split(":").map(Number);
    const taskMinutes = th * 60 + tm;
    const isOverdue = !t.done && nowMinutes >= taskMinutes;
    return `
    <div data-key="${escHtml(t.id)}" class="p-2.5 rounded-xl ${t.done ? 'bg-honey-50/60 border border-honey-100' : (isOverdue ? 'bg-red-50 border border-red-300' : (t.isUrgent ? 'bg-red-50 border border-red-200' : 'bg-walnut-50 border'))} text-xs space-y-1 transition-colors">
      <div class="flex items-center justify-between">
        <span class="font-bold ${t.done ? 'line-through text-walnut-400' : 'text-walnut-800'}">${escHtml(t.title)}</span>
        <span class="flex items-center gap-1">
          ${isOverdue ? '<span class="text-xs font-bold text-white bg-red-600 px-1.5 py-0.5 rounded-full animate-pulse">已逾時</span>' : ''}
          <span class="text-xs font-mono text-red-600 font-bold">${escHtml(t.time)}</span>
        </span>
      </div>
      ${(t.note && t.source !== 'disposal') ? `<p class="text-xs text-walnut-500">${escHtml(t.note)}</p>` : ''}
      <p class="text-xs text-peiyaGray flex items-center justify-between gap-2"><span>${escHtml(t.source === 'disposal' ? '固定處置到期，自動加入' : `培雅於 ${t.assignedAt || '--'} 指定`)}</span>${(isPeiyaUser() && t.source !== 'disposal') ? `<button type="button" onclick="deleteTaskFromAdmin('${escJsAttr(t.id)}')" class="text-xs font-bold text-walnut-400 hover:text-red-600">刪除</button>` : ''}</p>
      <label class="flex items-center space-x-1.5 pt-1 cursor-pointer">
        <input type="checkbox" ${t.done ? 'checked' : ''} onchange="toggleTodayTask('${escJsAttr(t.id)}')" class="rounded text-honey-600">
        <span class="text-xs font-semibold text-walnut-600">標記完成</span>
      </label>
    </div>
  `;
  }).join('');
  const remain = todaysOnly.filter(t => !t.done).length;
  document.getElementById("todayTasksCount").innerText = `${remain} 項待處理`;
}

// 待辦打勾／取消
function toggleTodayTask(id) {
  const t = CareMasterDB.todayTasks.find(x => x.id === id);
  if (!t) return;
  t.done = !t.done;
  t.doneAt = t.done ? Date.now() : null;
  // 只有自動產生的換管待辦才會重設管路日期，一般培雅指定待辦維持原本行為
  if (t.done && t.source === "disposal" && t.disposalId) completeDisposalFromTask(t);
  flipRerender("todayTasksContainer", renderTodayTasks);
  showToast(t.done ? `已完成【${t.title}】` : `已取消完成【${t.title}】`);
  refreshReminderBadge();
  refreshOverviewStats();
}
