/* 培雅端｜總覽的統計與輪班狀態
 *
 * 總覽上方的數字、目前輪班狀態（哪個時段誰在值班、護理師交班留言），
 * 以及 renderOverviewAll()：總覽頁要重畫時一次把所有區塊重畫。
 */

// 剩餘天數顯示文字：避免直接顯示負數（例如「剩 -1 天」），已逾期改用「已逾期 X 天」，當天到期則顯示「今天到期」
function disposalDaysText(d) {
  if (typeof d.daysLeft !== "number" || isNaN(d.daysLeft)) return "—";
  if (d.daysLeft < 0) return `已逾期 ${-d.daysLeft} 天`;
  if (d.daysLeft === 0) return "今天到期";
  return `剩 ${d.daysLeft} 天`;
}

/* ------------------------------------------------------------
   總覽統計
   ------------------------------------------------------------ */
function refreshOverviewStats() {
  // 4 張統計卡已依 0914 會議移除；保留函式供其他流程呼叫，畫面上沒有節點就直接略過
  if (!document.getElementById("statCompletedHours")) return;
  const hours = Object.values(CareMasterDB.hourlyRecords);
  const completedCount = hours.filter(r => r.isCompleted).length;
  document.getElementById("statCompletedHours").innerText = `${completedCount}/24`;

  const pendingTasks = CareMasterDB.todayTasks.filter(t => !t.done).length;
  document.getElementById("statPendingTasks").innerText = pendingTasks;

  const soonest = CareMasterDB.disposals.slice().sort((a, b) => a.daysLeft - b.daysLeft)[0];
  document.getElementById("statNextDisposal").innerText = soonest ? `${soonest.name}（${disposalDaysText(soonest)}）` : "—";

  document.getElementById("statNotifCount").innerText = getPeiyaNotifications().filter(n => !n.checkedAt).length;
}

// 三個班別現在誰在值班
function renderShiftStatus() {
  const order = ["00-08", "08-20", "20-24"];
  const currentKey = getStaffSlotKeyByHour(new Date().getHours().toString().padStart(2, "0"));
  document.getElementById("shiftStatusBox").innerHTML = order.map(k => {
    const s = CareMasterDB.staffSlots[k];
    const isCurrent = k === currentKey;
    return `
    <div class="flex items-center justify-between p-2.5 rounded-xl ${isCurrent ? 'bg-plum-50 border border-plum-200' : 'bg-walnut-50 border border-walnut-100'}">
      <span class="font-mono font-bold ${isCurrent ? 'text-plum-700' : 'text-walnut-500'}">${s.label}</span>
      <span class="font-bold ${isCurrent ? 'text-plum-800' : 'text-walnut-600'}">${s.nurse}${isCurrent ? ' ・值班中' : ''}</span>
    </div>`;
  }).join('');
  document.getElementById("currentNurseLabel").innerText = getNurseForNow();
  document.getElementById("patientNameLabel").innerText = CareMasterDB.patient.name;
  document.getElementById("chatNurseNameLabel").innerText = getNurseForNow();
}

// 總覽頁全部重畫
function renderOverviewAll() {
  const overviewSlotLabels = { "00-08": "00-08 大夜", "08-20": "08-20 白班", "20-24": "20-24 小夜" };
  const overviewSlotColors = { "00-08": "border-plum-300 text-plum-700", "08-20": "border-honey-400 text-honey-700", "20-24": "border-amber-400 text-amber-700" };
  const overviewNotes = CareMasterDB.handover.nurseNotes || {};
  const noteBox = document.getElementById("overviewNurseNoteBox");
  if (noteBox) {
    noteBox.innerHTML = Object.keys(overviewSlotLabels).map(slot => `
      <div class="bg-walnut-50 rounded-xl p-2.5 border-l-4 ${overviewSlotColors[slot]}">
        <p class="text-[10px] font-bold ${overviewSlotColors[slot].split(' ')[1]} mb-0.5">${overviewSlotLabels[slot]}</p>
        <p class="text-xs text-walnut-700 leading-relaxed">${overviewNotes[slot] || '（尚無交班紀錄）'}</p>
      </div>`).join('');
  }
  document.getElementById("overviewAiSummaryBox").innerText = CareMasterDB.handover.aiSummary;
  document.getElementById("aiSummaryFull").innerText = CareMasterDB.handover.aiSummary;
  renderNotificationFeed("overviewNotifList", 6);
  renderRiskPreview();
  renderPeiyaDashboard();
}
