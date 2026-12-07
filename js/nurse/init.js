/* 護理師端｜頁面載入時的初始化
 *
 * 頁面一打開要做的事都在這裡：套用培雅指定的排程、套用後台設定的項目分類、
 * 畫出時間軸、載入目前時段、啟動提醒…。上方的總覽數字（完成幾個時段、待辦幾件）也在這裡算。
 */

// 今日照護總覽統計
function refreshOverviewStats() {
  const hours = Object.values(CareMasterDB.hourlyRecords);
  const completedCount = hours.filter(r => r.isCompleted).length;
  const peiyaCount = hours.filter(r => r.peiyaNotice).length;
  const todayStrForStats = getTodayDateStr();
  const pendingTasks = CareMasterDB.todayTasks.filter(t => !t.done && (t.date || todayStrForStats) === todayStrForStats).length;
  // 首頁 4 張統計卡已依 09/14 會議紀錄移除，DOM 不一定存在 → 一律先取節點再判斷（避免 null.innerText）
  const setStat = (id, text) => { const el = document.getElementById(id); if (el) el.innerText = text; };
  setStat("statCompletedHours", `${completedCount}/24`);
  setStat("statPendingTasks", pendingTasks);
  setStat("statPeiyaHours", peiyaCount);
  refreshDisposalDates();   // 固定處置頁仍使用同一組重新計算後的結果（保留原本行為）
  const soonest = CareMasterDB.disposals.slice().sort((a, b) => a.daysLeft - b.daysLeft)[0];
  setStat("statNextDisposal", soonest ? `${soonest.name}（${disposalDaysText(soonest)}）` : "—");
}

// 培雅在「指定測量／攝取數值」選了不是今天的日期時，會先存進 CareMasterDB.pendingHourAssignments 排隊，
// 等 nurse.html 開啟、系統日期正好走到那一天時，這裡把它們真的寫進當天的 hourlyRecords，並從排隊清單移除
function applyPendingHourAssignmentsForToday() {
  if (!CareMasterDB.pendingHourAssignments || CareMasterDB.pendingHourAssignments.length === 0) return false;
  const todayStr = getTodayDateStr();
  const dueList = CareMasterDB.pendingHourAssignments.filter(p => p.date === todayStr);
  if (dueList.length === 0) return false;
  dueList.forEach(p => {
    const rec = CareMasterDB.hourlyRecords[p.hour];
    if (!rec) return;
    if (p.type === "water") {
      rec.water.peiyaAssigned = Number(p.value) || p.value;
      rec.water.peiyaAssignedAt = p.assignedAt;
    } else if (p.type === "milk") {
      rec.milk.peiyaAssigned = Number(p.value) || p.value;
      rec.milk.peiyaAssignedAt = p.assignedAt;
    } else if (p.type === "iv" && rec.iv) {
      rec.iv.peiyaAssigned = p.value;
      rec.iv.peiyaAssignedAt = p.assignedAt;
    } else if (p.type === "meds" && rec.meds) {
      rec.meds.peiyaAssigned = p.value;
      rec.meds.peiyaAssignedAt = p.assignedAt;
    } else {
      const line = `${p.hour}:00 ${p.value}`;
      if (!String(rec.peiyaNotice || "").split("\n").includes(line)) rec.peiyaNotice = rec.peiyaNotice ? `${rec.peiyaNotice}\n${line}` : line;
    }
  });
  CareMasterDB.pendingHourAssignments = CareMasterDB.pendingHourAssignments.filter(p => p.date !== todayStr);
  return true;
}
// 培雅在別的裝置剛指定了今天的內容（即時同步收到）→ 套用並重畫
function applyNewHourAssignments() {
  if (!applyPendingHourAssignmentsForToday()) return;
  if (typeof renderTimeline === "function") renderTimeline();
  if (typeof activeHour !== "undefined" && typeof loadHourData === "function") loadHourData(activeHour);
  if (typeof refreshReminderBadge === "function") refreshReminderBadge();
  showToast("培雅指定了新的照護內容，已加到對應時段");
}

document.addEventListener("DOMContentLoaded", () => {
  // 只有從培雅端點進來（網址帶 ?admin=1）才顯示「返回培雅管理頁」按鈕；
  // 護理師平常直接開這個頁面（沒有這個參數）完全看不到這顆按鈕，不會被導去培雅端
  if (new URLSearchParams(location.search).get("admin") === "1") {
    const backBtn = document.getElementById("backToPeiyaBtn");
    if (backBtn) backBtn.classList.remove("hidden");
  }
  initAdminAssignPanel();       // 從培雅端進來（?admin=1）才顯示「培雅指定任務」面板
  reseedMonthlyTableDates(); // 每月總表：先依「今天」即時回填日期欄，再渲染任何畫面
  refreshDisposalDates(); // 固定處置：先依 lastDate + cycleDays + 今天重新計算，再渲染任何畫面
  applyPendingHourAssignmentsForToday(); // 培雅指定給「今天」的測量／攝取數值排隊項目，先套用進今天的紀錄
  syncStaffSlotUI(); // 先依 CareMasterDB.staffSlots 同步三個人員時段，再渲染其餘畫面
  renderTimeline();
  renderHourJumpSelect();
  initExecTimePickers();   // 先建立執行時間選擇器（含同 id 的 hidden input），再載入時段資料
  loadHourData(activeHour);
  initTimelineDrag();
  initSaveStateWatchers();   // 儲存狀態提示：監看使用者編輯（純 UI）
  renderWoundsList();
  renderHandoverUI();
  // 家務清單已自護理師端移除，不再呼叫 renderHouseworks()（CareMasterDB.houseworks 資料保留）
  renderTodayTasks();
  renderShopping();
  // 每分鐘檢查一次，讓打勾滿 48 小時的項目就算沒人再點也會自動消失
  setInterval(() => {
    renderTodayTasks();
    renderShopping();
  }, 60 * 1000);
  renderDisposals();
  renderCareGuide();
  renderMonthlyTable();
  renderPreviewList();
  syncTodayHistoryFromRecords();   // 今天已保存的紀錄納入歷史（不是新造的假資料）
  renderChatMessages();
  initCharts();
  initReminderEngine();
  initDeviceNotifications();   // 瀏覽器/裝置通知中心：要有使用者授權才會真的跳出系統通知
  refreshOverviewStats();
  lucide.createIcons();
  // 一進頁面就把 24H 時間軸捲動到「現在時段」按鈕的位置，讓 activeHour（已預設為目前小時）在畫面上看得到，
  // 不用使用者自己滑動或手動點「現在時段」按鈕；用 setTimeout 是因為時間軸按鈕剛由 renderTimeline() 建立，
  // 要等瀏覽器完成排版（layout）後 scrollIntoView 的位置才準確
  setTimeout(() => {
    const nowBtn = document.getElementById(`btn-timeline-${activeHour}`);
    if (nowBtn) nowBtn.scrollIntoView({ behavior: "auto", block: "nearest", inline: "center" });
  }, 0);
  // 頂部「值班中」與三個時段的圓形選取鈕都依現在真實時間判定，跨過 08:00／20:00 交班點時要一起自動更新
  // （先前只更新了文字、沒有一併更新選取鈕，導致跨過交班點後兩邊顯示的護理師對不上）
  setInterval(syncStaffSlotUI, 60000);
});

