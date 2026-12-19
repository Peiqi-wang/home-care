/* 護理師端｜補登以前的照護紀錄
 *
 * 照護登錄上面的「紀錄日期」平常是今天。選以前的日期，時間軸和表單就換成那一天的紀錄，
 * 按儲存會記在那一天（學姊把以前紙本的資料 key 進來用）。
 * 補登中離開照護登錄、或重新整理，都會自動回到今天，避免今天的紀錄不小心存到別天。
 */

// 現在是不是在補登別天的紀錄
function isBackfill() {
  return !!(window.Cloud && typeof Cloud.isBackfill === "function" && Cloud.isBackfill());
}

// 照護登錄現在記的是哪一天（YYYY-MM-DD）
function getRecordDateStr() {
  return isBackfill() ? Cloud.recordDate() : getTodayDateStr();
}

// 換紀錄日期；傳空字串＝回到今天
async function changeRecordDate(dateStr) {
  const input = document.getElementById("recordDateInput");
  const today = getTodayDateStr();
  const target = dateStr || today;
  if (target > today) {
    showToast("不能選未來的日期");
    renderRecordDateBar();
    return;
  }
  if (target === getRecordDateStr()) { renderRecordDateBar(); return; }
  // 有填了還沒按儲存的卡片，換日期會不見
  if (typeof dirtyItems !== "undefined" && dirtyItems.size) {
    showToast("還有填了沒按「儲存」的項目，先儲存再換日期");
    renderRecordDateBar();
    return;
  }
  // 示範模式沒有資料庫，沒辦法存到別天
  if (!(window.Cloud && typeof Cloud.setRecordDate === "function" && Cloud.patient)) {
    showToast("示範模式不能補登，請用正式帳號登入");
    renderRecordDateBar();
    return;
  }
  if (input) input.disabled = true;
  try {
    await Cloud.setRecordDate(target);
    const firstEmpty = Object.keys(CareMasterDB.hourlyRecords).sort().find(h => !CareMasterDB.hourlyRecords[h].isCompleted);
    if (typeof jumpToHour === "function") jumpToHour(target === today ? String(new Date().getHours()).padStart(2, "0") : (firstEmpty || "08"));
    showToast(target === today ? "已回到今天的紀錄" : `開始補登 ${target.slice(5).replace("-", "/")} 的紀錄`);
  } catch (e) {
    showToast(e.message || "換日期失敗，請再試一次");
  } finally {
    if (input) input.disabled = false;
    renderRecordDateBar();
  }
}

// 日期列和提示文字跟著目前的紀錄日期
function renderRecordDateBar() {
  const bar = document.getElementById("recordDateBar");
  const input = document.getElementById("recordDateInput");
  const hint = document.getElementById("recordDateHint");
  const btn = document.getElementById("recordDateTodayBtn");
  if (!bar || !input) return;
  const today = getTodayDateStr(), day = getRecordDateStr(), back = day !== today;
  input.max = today;
  input.value = day;
  if (hint) {
    const w = "日一二三四五六"[new Date(`${day}T00:00:00`).getDay()];
    hint.textContent = back ? `補登中：存的紀錄會記在 ${day.replace(/-/g, "/")}（週${w}）` : "今天的紀錄；要補登以前的資料，選以前的日期";
    hint.className = back ? "text-xs font-bold text-plum-700" : "text-xs text-walnut-400";
  }
  if (btn) btn.classList.toggle("hidden", !back);
  bar.className = `rounded-2xl px-4 py-3 border warm-card flex flex-wrap items-center gap-2 ${back ? "bg-plum-50 border-plum-300" : "bg-white border-walnut-300"}`;
  const top = document.getElementById("topSelectedHourText");
  if (top) top.textContent = back ? `${day.slice(5).replace("-", "/")} ${activeHour}:00` : `${activeHour}:00`;
}

// 補登中離開照護登錄 → 自動回到今天
function leaveBackfillIfNeeded(tabId) {
  if (tabId !== "tab-record" && isBackfill()) changeRecordDate("");
}

document.addEventListener("DOMContentLoaded", renderRecordDateBar);
