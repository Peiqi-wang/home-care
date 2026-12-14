/* 護理師端｜值班人員
 *
 * 一天分三段記錄人員：00-08、08-20、20-24（夜班被日期切成兩段，所以前後可能是不同人）。
 * 這裡負責：依時間找出這筆紀錄是誰做的、上方「值班中」的顯示、手動切換值班段、更換人員的下拉選單。
 */

// 7. 人員時段：依時間取得護理師 + 三段人員設定 (修改時二次確認)

// 7-1. 依紀錄時間取得所屬人員時段
//      00:00～07:59 → 00-08 ／ 08:00～19:59 → 08-20 ／ 20:00～23:59 → 20-24
//      可接受 "05"、5、"07:59" 等格式，含分鐘時仍以實際小時判定
function getStaffSlotKeyByHour(hour) {
  const h = parseInt(String(hour).trim().slice(0, 2), 10);
  if (isNaN(h)) return "08-20";
  if (h < 8) return "00-08";
  if (h < 20) return "08-20";
  return "20-24";
}

// 7-2. 依紀錄時間取得該筆紀錄的實際執行護理師
function getNurseForHour(hour) {
  const slot = CareMasterDB.staffSlots[getStaffSlotKeyByHour(hour)];
  return slot ? slot.nurse : "";
}

// 7-3. 依「現在真實時間」取得正在值班的護理師（頂部值班中、聊天室、管路更換等即時操作使用）
//      改為看「目前實際顯示為值班中」的時段（有手動選擇就用手動選擇，否則用系統時間），
//      這樣使用者手動切換值班段後，快速操作（聊天發話人、管路更換執行者等）才會跟著切換的人走
function getNurseForNow() {
  const slot = CareMasterDB.staffSlots[getActiveDutySlotKey()];
  return slot ? slot.nurse : "";
}

// 7-4. 頂部「值班中」：依目前實際顯示的值班段顯示（手動選擇優先，否則依系統時間）
function syncOnDutyLabel() {
  // 看排班表；登入後 getNurseForNow() 代表「登入的人」（紀錄執行者），不是值班的人
  const label = document.getElementById("currentNurseLabel");
  if (label) label.innerText = CareModel.onDutyNow();
  const g = document.getElementById("dashNurseName");
  if (g) g.textContent = CareModel.meTitle();
  const od = document.getElementById("dashOnDuty");
  if (od) od.textContent = CareModel.onDutyNow();
}

// 7-4a. 值班段可由使用者手動指定，用來處理「系統時間跟實際交班時間有落差」的情況
//       （例如提早／延後交班、系統時間校時有誤差）手動選擇存在 localStorage，
//       重新整理頁面仍會記住；點「改回自動」或 applyAutoDutySlot() 才會清除，回到完全依系統時間判斷
const DUTY_OVERRIDE_STORAGE_KEY = "careAssist_manualDutySlotKey";
let manualDutySlotKey = localStorage.getItem(DUTY_OVERRIDE_STORAGE_KEY) || null;

// 依系統真實時間判斷「現在應該在哪個人員時段」，不受手動選擇影響
// （用途：拿來跟手動選擇比對，偵測手動選擇是不是已經過期忘記換了）
function getAutoDutySlotKey() {
  return getStaffSlotKeyByHour(new Date().getHours().toString().padStart(2, "0"));
}

// 目前「實際顯示為值班中」的時段：有手動選擇就用手動選擇，否則用系統時間自動判斷
function getActiveDutySlotKey() {
  return manualDutySlotKey || getAutoDutySlotKey();
}

// 使用者點卡片：手動指定「現在值班中」是這一段
function selectDutySlot(key) {
  if (manualDutySlotKey === key) return; // 已經選這段了，不用重複處理
  manualDutySlotKey = key;
  localStorage.setItem(DUTY_OVERRIDE_STORAGE_KEY, key);
  syncStaffSlotUI();
  const slot = CareMasterDB.staffSlots[key];
  showToast(`已手動切換為「${slot ? slot.label : key}」值班中`);
}

// 清除手動選擇，改回完全依系統時間自動判斷（「改回自動」「切換」兩個按鈕共用）
function applyAutoDutySlot() {
  if (!manualDutySlotKey) return;
  manualDutySlotKey = null;
  localStorage.removeItem(DUTY_OVERRIDE_STORAGE_KEY);
  syncStaffSlotUI();
  showToast("已改回依系統時間自動判斷值班段");
}

// 7-5. 三個人員時段的下拉選單同步（資料 → 畫面）
//      三段各自獨立顯示自己的護理師，沒有「選取中／未選取」之分
function syncStaffSlotUI() {
  STAFF_SLOT_KEYS.forEach(key => {
    const slot = CareMasterDB.staffSlots[key];
    const label = document.getElementById(`nurseBtnLabel-${key}`);
    if (!slot || !label) return;
    label.innerText = slot.nurse;
    // 培雅排的班：名字旁邊加鎖頭
    const lock = document.getElementById(`nurseLock-${key}`);
    if (lock) lock.classList.toggle("hidden", !slot.locked);
  });
  updateActiveShiftRadio();
  syncOnDutyLabel();
  if (typeof activeHour !== "undefined") renderHourSlotLabel(activeHour);
}

// 把「目前實際顯示為值班中」的時段卡片圓形選取鈕點亮（手動選擇優先，否則依系統時間），
// 並同步右上角「改回自動」按鈕與忘記換班的提醒橫幅
function updateActiveShiftRadio() {
  const activeKey = getActiveDutySlotKey();
  STAFF_SLOT_KEYS.forEach(key => {
    const card = document.getElementById(`slot-${key}`);
    if (!card) return;
    const isActive = key === activeKey;
    const radio = card.querySelector(".staff-radio");
    const dot = card.querySelector(".staff-radio-dot");
    const shiftLabel = card.querySelector(".staff-shift-label");
    card.classList.toggle("border-honey-400", isActive);
    card.classList.toggle("bg-honey-50", isActive);
    card.classList.toggle("border-walnut-200", !isActive);
    if (radio) {
      radio.classList.toggle("border-honey-500", isActive);
      radio.classList.toggle("border-walnut-300", !isActive);
    }
    if (dot) dot.classList.toggle("hidden", !isActive);
    if (shiftLabel) {
      shiftLabel.classList.toggle("text-honey-700", isActive);
      shiftLabel.classList.toggle("text-walnut-400", !isActive);
    }
  });
  renderDutyMismatchBanner();
}

// 手動選擇的值班段若跟系統目前真實時間對不上（最常見情況：忘記換班），
// 在頂部顯示醒目的紅點提醒＋「切換」按鈕；每分鐘 syncStaffSlotUI() 都會重算一次，
// 所以只要時間走到交班點、還沒手動切過來，提醒會自動跳出，不用使用者自己想起來檢查
function renderDutyMismatchBanner() {
  const resetBtn = document.getElementById("dutyAutoResetBtn");
  const banner = document.getElementById("dutyMismatchBanner");
  const text = document.getElementById("dutyMismatchText");
  const isManual = !!manualDutySlotKey;
  if (resetBtn) resetBtn.classList.toggle("hidden", !isManual);
  if (!banner || !text) return;
  const autoKey = getAutoDutySlotKey();
  const isMismatch = isManual && manualDutySlotKey !== autoKey;
  if (isMismatch) {
    const autoSlot = CareMasterDB.staffSlots[autoKey];
    text.innerText = `目前是手動選擇的值班段，但系統時間已進入「${autoSlot ? autoSlot.label : autoKey}」，記得切換`;
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
  }
}

// 7-5a. 打勾式人員清單（取代原生 select）：同一時段一次只能勾選一位
//       清單用單一共用容器（#staffDropdownHost，fixed 定位）呈現，
//       避免被 staffSlotBox 的 overflow-x-auto（同時會裁切 overflow-y）擋住看不見
let openStaffSlotKey = null;

// 把值班人員下拉選單收起來
function closeAllStaffDropdowns() {
  const host = document.getElementById("staffDropdownHost");
  if (host) host.classList.add("hidden");
  openStaffSlotKey = null;
}

// 護理師共用帳號登入中（培雅、示範模式不算）
function isSharedNurseLogin() {
  return !!(window.Cloud && Cloud.me && Cloud.me.role === "nurse");
}

// 點值班人員按鈕：開或關下拉選單（培雅排好的時段，護理師不能改）
function toggleStaffDropdown(slotKey) {
  if (openStaffSlotKey === slotKey) { closeAllStaffDropdowns(); return; }
  const slot = CareMasterDB.staffSlots[slotKey];
  if (slot && slot.locked && isSharedNurseLogin()) {
    showToast(`${slot.label} 培雅已經排班（${slot.nurse}），如需更改請聯絡培雅`);
    return;
  }
  openStaffSlotKey = slotKey;
  renderStaffDropdown(slotKey);
}

// 畫值班人員下拉選單，位置貼著按鈕
function renderStaffDropdown(slotKey) {
  const host = document.getElementById("staffDropdownHost");
  const btn = document.getElementById(`nurseBtn-${slotKey}`);
  const slot = CareMasterDB.staffSlots[slotKey];
  if (!host || !btn || !slot) return;
  const names = CareMasterDB.staffList.includes(slot.nurse)
    ? CareMasterDB.staffList
    : [slot.nurse, ...CareMasterDB.staffList];
  if (!CareMasterDB.staffList.length) { showToast("護理人員名單是空的，請培雅先在「排班」新增護理師"); return; }
  host.innerHTML = names.map(n => `
    <button type="button" onclick="selectStaffDropdown('${escJsAttr(slotKey)}', '${escJsAttr(n)}')"
      class="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs text-left hover:bg-honey-50 transition-colors ${n === slot.nurse ? 'text-honey-700 font-bold bg-honey-50/60' : 'text-walnut-700 font-medium'}">
      <span>${escHtml(n)}</span>
      ${n === slot.nurse ? '<i data-lucide="check" class="w-3.5 h-3.5 text-honey-600 flex-shrink-0"></i>' : ''}
    </button>
  `).join("");

  // 依觸發按鈕在畫面上的實際座標定位（fixed，以視窗為準，不受任何父層 overflow 影響）
  const rect = btn.getBoundingClientRect();
  const hostWidth = 144; // w-36
  let left = Math.round(rect.left);
  if (left + hostWidth > window.innerWidth - 8) left = Math.max(8, window.innerWidth - hostWidth - 8);
  host.style.left = `${left}px`;
  host.style.top = `${Math.round(rect.bottom + 6)}px`;
  host.classList.remove("hidden");
  if (window.lucide) lucide.createIcons();
}

// 選了別的護理師，換班
function selectStaffDropdown(slotKey, newNurse) {
  closeAllStaffDropdowns();
  const slot = CareMasterDB.staffSlots[slotKey];
  if (!slot || newNurse === slot.nurse) return;
  const prevNurse = slot.nurse;
  // 還沒排班的時段：直接選，不用再確認
  if (prevNurse === "未排班") {
    slot.nurse = newNurse;
    syncStaffSlotUI();
    showToast(`${slot.label} 值班護理師：${newNurse}`);
    return;
  }
  showAppModal({
    icon: 'refresh-cw', tone: 'plum', title: `確定修改 ${slot.label} 上班人員？`,
    body: `原人員：${prevNurse}\n新的人員：${newNurse}\n此時段的照護紀錄將以新人員作為實際執行者，其他時段不受影響`,
    confirmLabel: '確定', cancelLabel: '取消',
    onConfirm: () => {
      slot.nurse = newNurse;  // 按下確定才真正寫入資料
      syncStaffSlotUI();
      showToast(`已將 ${slot.label} 上班護理師改為 ${newNurse}`);
      notifyParentCareEdit('refresh-cw', `調整 ${slot.label} 上班人員`, `${prevNurse} → ${newNurse}`, newNurse);
    },
    onCancel: () => {
      syncStaffSlotUI();      // 取消：資料未變更，畫面還原為原人員
    }
  });
}

// 點擊清單／觸發按鈕以外的地方，自動關閉打開中的打勾式清單；捲動或縮放視窗時位置會失準，直接收起
document.addEventListener("click", (e) => {
  const host = document.getElementById("staffDropdownHost");
  if (!host || host.classList.contains("hidden")) return;
  const insideHost = host.contains(e.target);
  const insideTriggerBtn = STAFF_SLOT_KEYS.some(key => {
    const btn = document.getElementById(`nurseBtn-${key}`);
    return btn && btn.contains(e.target);
  });
  if (!insideHost && !insideTriggerBtn) closeAllStaffDropdowns();
});
window.addEventListener("scroll", () => closeAllStaffDropdowns(), true);
window.addEventListener("resize", () => closeAllStaffDropdowns());

// 7-5b. 照護登錄表單標題：顯示這個小時屬於哪一個紀錄人員時段、由誰執行
function renderHourSlotLabel(hour) {
  const el = document.getElementById("formHourShiftType");
  if (!el) return;
  const slot = CareMasterDB.staffSlots[getStaffSlotKeyByHour(hour)];
  el.innerText = slot ? `(紀錄人員時段 ${slot.label}｜${slot.nurse})` : "";
}

// 7-6. 護理師共用帳號：現在這個時段還沒排班（培雅沒排、也還沒人選），就請護理師先選自己
let dutyPromptedKey = null;
function promptDutyNurseIfNeeded() {
  if (!isSharedNurseLogin() || window.top !== window.self) return;
  const key = getActiveDutySlotKey();
  const slot = CareMasterDB.staffSlots[key];
  if (!slot || slot.nurse !== "未排班" || dutyPromptedKey === key) return;
  dutyPromptedKey = key;
  if (!CareMasterDB.staffList.length) { showToast("護理人員名單是空的，請培雅先在「排班」新增護理師"); return; }
  showToast(`請先選擇 ${slot.label} 的值班護理師（你是哪一位）`);
  openStaffSlotKey = key;
  renderStaffDropdown(key);
}
document.addEventListener("DOMContentLoaded", () => {
  setTimeout(promptDutyNurseIfNeeded, 800);
  // 換班時間到了、下一段還沒人，也會再問一次
  setInterval(promptDutyNurseIfNeeded, 60 * 1000);
});
