/* 培雅端｜後台設定集中所有設定
 *
 * 護理人員名單、照護指引、病人備註、訓練 AI 原本各在自己的頁面；後台設定也要能改，而且要是「同一份」。
 * 做法：畫面上只有一張卡片，打開後台設定的那一區時把卡片搬進去，回到原本的頁面時再搬回來。
 * 所以兩邊用的是同一個表單、同一份資料，不會有兩套不同步。
 */
(function () {
  // 卡片 id → 它原本所在的分頁
  const HOME_TAB = { staffRosterCard: "tab-schedule", guideCard: "tab-guide", notesCard: "tab-overview", aiRulesCard: "tab-ai" };
  const homeMark = {};   // 卡片原本位置的記號（搬回來時放回這裡）

  // 把卡片放進後台設定那一區
  function moveIn(id) {
    const card = document.getElementById(id);
    const slot = document.querySelector(`[data-portal-slot="${id}"]`);
    if (!card || !slot || slot.contains(card)) return;
    if (!homeMark[id]) { homeMark[id] = document.createComment("portal:" + id); card.parentNode.insertBefore(homeMark[id], card); }
    slot.appendChild(card);
    card.classList.add("in-settings");
  }
  // 把卡片搬回原本的位置
  function moveHome(id) {
    const card = document.getElementById(id), mark = homeMark[id];
    if (!card || !mark || !mark.parentNode || mark.nextSibling === card) return;
    mark.parentNode.insertBefore(card, mark.nextSibling);
    card.classList.remove("in-settings");
    // 總覽的卡片可以自己排順序：放回去後照存好的順序重排一次
    if (card.classList.contains("ov-card") && typeof window.refreshOverviewLayout === "function") window.refreshOverviewLayout();
  }

  // 後台設定各區右邊的小標籤：目前有幾筆
  function refreshBadges() {
    const DB = typeof CareMasterDB !== "undefined" ? CareMasterDB : {};
    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    set("setStaffSecBadge", `${(DB.staffProfiles || []).filter(p => p.active).length} 位在職`);
    set("setGuideSecBadge", `${(DB.houseworks || []).length} 項`);
    set("setAiSecBadge", `${(DB.aiTrainingRules || []).length} 筆`);
    const nc = document.getElementById("pdNotesCount");
    set("setNotesSecBadge", nc ? nc.textContent : "");
  }

  // 換分頁：回到卡片原本的頁面就搬回去；打開後台設定就把已展開那幾區的卡片搬進來
  const origSwitch = window.switchAdminTab;
  window.switchAdminTab = function (tabId) {
    origSwitch(tabId);
    Object.keys(HOME_TAB).forEach(id => { if (HOME_TAB[id] === tabId) moveHome(id); });
    if (tabId === "tab-settings") {
      document.querySelectorAll("details[data-portal]").forEach(d => { if (d.open) moveIn(d.dataset.portal); });
      refreshBadges();
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("details[data-portal]").forEach(d => {
      d.addEventListener("toggle", () => { if (d.open) { moveIn(d.dataset.portal); refreshBadges(); } });
    });
    refreshBadges();
    if (window.Cloud && Cloud.ready) Cloud.ready.then(refreshBadges).catch(() => {});
    // 在後台設定裡新增／刪除後，標籤上的數字也要跟著變
    setInterval(() => { const t = document.getElementById("tab-settings"); if (t && !t.classList.contains("hidden")) refreshBadges(); }, 1500);
  });
  window.SettingsPortal = { refreshBadges };
})();
