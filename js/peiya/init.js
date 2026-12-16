/* 培雅端｜頁面載入時的初始化
 *
 * 頁面一打開要做的事：畫出輪班狀態、總覽、通知、圖表，啟動提醒。
 */

document.addEventListener("DOMContentLoaded", () => {
  renderShiftStatus();
  renderOverviewAll();
  initSettingsTabs();   // 總覽、照護指引、後台設定
  initScheduleTab();
  renderRiskAlerts();
  renderGlucoseAnalysis();
  seedAiChatDemoMessages();
  renderAiChat();
  renderAiTrainingRules();
  if (window.Cloud && Cloud.ready) Cloud.ready.then(switchAiChatToReal).catch(() => {});
  renderPeiyaChatMessages();
  refreshOverviewStats();
  initPeiyaReminderEngine();
  restoreAdminTab();   // 重新整理後回到上次看的那一頁
  simulateIncomingNurseMessageDemo();
  safeCreateIcons();
});

/* ------------------------------------------------------------
   共用：Toast / Tab 切換
   ------------------------------------------------------------ */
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
