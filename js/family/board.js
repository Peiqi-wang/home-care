/* 家屬端｜家屬關心頁
 *
 * 只回答家屬最常問的兩件事：「這週睡得好不好」「今天狀況怎麼樣」。
 * 沒登入時用 js/shared/demo-data.js 的示範資料；登入後用資料庫算好的每日統計（CareMasterDB.familyDaily），
 * 家屬只拿得到次數，看不到護理紀錄原文。
 */

// ==========================================================================
// 家屬關心頁：只回答家屬真正會問的兩件事——「睡得好不好」「今天狀況怎麼樣」
//
// 重要原則：頁面上每一句話都是「用資料組出來的白話句子」，絕對不會直接顯示
// 護理師寫給接班同仁看的原始交班文字——因為那些文字本來就不是寫給家屬看的，
// 裡面常有「請接班同仁留意...」之類的交接指示，或「薦椎傷口換藥」這種專業字眼，
// 就算用關鍵字過濾也很難濾乾淨，容易讓家屬看不懂所以乾脆完全不借用那段文字，
// 這頁的每一句話都是自己組的固定樣板，只用資料判斷該講哪一句，不會外洩任何原始內容
// ==========================================================================
function getTodayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// 今天的資料在 hourlyRecords（即時，只算真的有存檔、execTime 有值的），
// 過去的資料在 historyByDate（示範歷史種子）；統一整理成 { sleep, activity } 天數統計
function getMentalCounts(dateStr) {
  // 登入後：直接用資料庫算好的次數
  if (CareMasterDB.familyDaily) {
    const d = CareMasterDB.familyDaily[dateStr] || {};
    return { sleep: d.sleep || 0, activity: d.activity || 0 };
  }
  const today = getTodayDateStr();
  if (dateStr === today) {
    // 睡眠看護理師的「睡眠」紀錄（熟睡／淺眠），活動看「精神活動」在客廳的紀錄
    const recs = Object.values(CareMasterDB.hourlyRecords || {});
    const sleep = recs.filter(r => r.sleep && r.sleep.execTime && Array.isArray(r.sleep.states)
      && r.sleep.states.some(a => a === "熟睡" || a === "淺眠")).length;
    const activity = recs.filter(r => r.mental && r.mental.execTime && r.mental.place === "客廳" &&
      Array.isArray(r.mental.activities) && r.mental.activities.length > 0).length;
    return { sleep, activity };
  }
  const events = (CareMasterDB.historyByDate && CareMasterDB.historyByDate[dateStr]) || [];
  return {
    sleep: events.filter(e => e.itemKey === "sleep" && /熟睡|淺眠/.test(e.content)).length,
    activity: events.filter(e => e.itemKey === "mental" && e.content.includes("客廳")).length
  };
}

// 最新照護決策（培雅在後台設定填的），看到就記成已讀
function renderFamilyDecision() {
  const card = document.getElementById("familyDecisionCard");
  if (!card) return;
  const d = (CareMasterDB.careDecisions || []).slice().sort((a, b) => String(b.decidedAt).localeCompare(String(a.decidedAt)))[0];
  card.classList.toggle("hidden", !d);
  if (!d) return;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dt = new Date(d.decidedAt);
  const when = isNaN(dt) ? "" : `${dt.getFullYear()}/${dt.getMonth() + 1}/${dt.getDate()}`;
  document.getElementById("familyDecisionBox").innerHTML = `
    <p class="text-xs text-walnut-400">${esc(when)}</p>
    <p><b>${esc(d.topic)}</b></p>
    ${d.result ? `<p>${esc(d.result)}</p>` : ""}
    ${d.basis ? `<p class="text-xs text-walnut-500">依據：${esc(d.basis)}</p>` : ""}`;
  if (window.Cloud && Cloud.profile && Cloud.me && !(d.readBy || []).includes(Cloud.me.id)) Cloud.profile.markRead(d.id);
}

function renderFamilyView() {
  const p = CareMasterDB.patient;
  document.getElementById("patientNameLabel").innerText = p.name;
  renderFamilyDecision();
  const now = new Date();
  document.getElementById("dateLabel").innerText =
    `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日`;

  const todayCounts = getMentalCounts(getTodayDateStr());
  const recs = Object.values(CareMasterDB.hourlyRecords || {});
  const hasFood = CareMasterDB.familyDaily
    ? ((CareMasterDB.familyDaily[getTodayDateStr()] || {}).foodMl || 0) > 0
    : recs.some(r => (r.water && Number(r.water.actual) > 0) || (r.milk && (Number(r.milk.actualDM) > 0 || Number(r.milk.actualLowRes) > 0)));

  // ── 今日一句話摘要：純粹用資料組句子，不引用任何原始交班文字 ──
  let summary;
  if (todayCounts.activity >= 2) summary = `今天整體狀況很不錯，精神好、也有跟大家互動，居家護理團隊持續照顧中`;
  else if (todayCounts.sleep >= 1 && todayCounts.activity === 0) summary = `今天大部分時間在休息，狀況平穩，居家護理團隊持續照顧中`;
  else summary = `今天整體照護狀況平穩，居家護理團隊持續照顧中`;
  document.getElementById("todaySummaryText").innerText = summary;

  // ── 睡眠：一句話講今天，再一句話講這幾天的大致趨勢（純文字，不用看不懂的圖示）──
  let sleepText;
  if (todayCounts.sleep === 0) sleepText = "今天的休息紀錄還在更新中，晚點再回來看看喔";
  else if (todayCounts.sleep >= 2) sleepText = "昨晚到今天休息得算安穩，中途沒有明顯不安的情形";
  else sleepText = "有休息，但時間不算長，居家護理師會持續留意";
  document.getElementById("sleepText").innerText = sleepText;

  if (!window.__sleepPicker) window.__sleepPicker = CareModel.rangePicker("sleepRangePicker", {
    presets: ["7", "14", "30", "90", "custom"], value: "7", tone: "plum",
    onChange: r => { sleepRange = r; renderSleepChart(); }
  });
  else renderSleepChart();

  // ── 精神與食慾：一段話帶過 ──
  let moodText;
  if (todayCounts.activity >= 2) moodText = "今天精神特別好，有在客廳跟大家互動，食慾也維持穩定";
  else if (hasFood) moodText = "今天精神平穩，飲食狀況正常，食慾維持穩定";
  else moodText = "今天的狀況還在更新中，晚點再回來看看喔";
  document.getElementById("moodText").innerText = moodText;
}

document.addEventListener("DOMContentLoaded", renderFamilyView);

// 休息次數長條圖：可選時間區間
let sleepRange = null, sleepChartInstance = null;
function renderSleepChart() {
  if (!sleepRange || !window.Chart) return;
  const today = getTodayDateStr();
  const days = CareModel.range(sleepRange.start, sleepRange.end);
  if (sleepChartInstance) { sleepChartInstance.destroy(); sleepChartInstance = null; }
  sleepChartInstance = new Chart(document.getElementById("sleepChart").getContext("2d"), {
    type: "bar",
    data: {
      labels: days.map(d => d.date === today ? "今天" : d.label),
      datasets: [{ label: "休息次數", data: days.map(d => getMentalCounts(d.date).sleep), backgroundColor: "#B269A2", borderRadius: 6, maxBarThickness: 28 }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: chartFont(10) }, autoSkip: true, maxRotation: 0 } },
        y: { beginAtZero: true, ticks: { stepSize: 1, font: { size: chartFont(10) } }, grid: { color: "#F5F2EE" }, title: { display: true, text: "次數", font: { size: chartFont(10) } } }
      }
    }
  });
}
