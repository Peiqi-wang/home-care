/* 培雅端｜總覽儀表板（風險分數、決策節點…）
 *
 * 依設計稿做的總覽卡片：健康風險分數、AI 風險預警、近期提醒等。
 * 風險分數是依管路、傷口、生命徵象、I/O 用規則算出來的「示意」值，不是醫療診斷。
 */

// 今天的 Intake／Output／Total（和總表、圖表同一份每日數值）供 AI 提醒使用
function peiyaLastMonthlyRow() {
  const row = CareModel.dayStats(getTodayDateStr());
  const intake = CareModel.intakeOf(row);
  const output = CareModel.outputOf(row);
  const t = intake - output;
  const d = new Date();
  return { date: `${d.getMonth() + 1}/${d.getDate()}`, intake, output, total: t > 0 ? `+${t}` : String(t) };
}

/* ==================================================================
   培雅首頁：共用區塊（病人資料、風險、關鍵提醒）
   由 js/shared/care-model.js 畫，和護理師頁同一套資料與算法；這裡只補培雅頁的稱呼與風險建議
   ================================================================== */
function renderPeiyaDashboard() {
  if (!document.getElementById("pdRiskScore")) return;
  const p = CareMasterDB.patient || {};
  const setText = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
  CareModel.renderDashboardCommon("pd", { alertClick: () => "switchAdminTab('tab-carelog')" });
  setText("pdUserName", CareModel.me() || p.supervisor || "");
  const score = CareModel.risks(0).score;
  setText("pdRiskAdvice", score >= 55 ? "需要加強觀察與介入" : score >= 35 ? "建議持續觀察" : "目前狀況穩定");
  safeCreateIcons();
}

// 存一則補充資訊
function savePeiyaSupplementNote() {
  const val = document.getElementById("peiyaSupplementNote").value.trim();
  if (!val) { showToast("請先輸入補充資訊"); return; }
  const now = new Date();
  const time = `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`;
  peiyaSupplementNotes.unshift({ time, text: val });
  renderSupplementList();
  document.getElementById("peiyaSupplementNote").value = "";
  showToast("已儲存補充資訊，AI 對話將於相關問題中納入參考");
}

let peiyaSupplementNotes = []; // { time, text } — 真正會被 generateAiResponse() 讀取引用

// 列出補充資訊
function renderSupplementList() {
  const el = document.getElementById("supplementNoteList");
  if (!el) return;
  el.innerHTML = peiyaSupplementNotes.length === 0
    ? ''
    : `<p class="text-xs font-bold text-walnut-500 mt-2 mb-1">已儲存的補充資訊：</p>` +
      peiyaSupplementNotes.map(n => `
        <div class="text-xs text-walnut-600 bg-white/70 border border-plum-100 rounded-lg px-2.5 py-1.5 mt-1">
          <span class="font-mono text-plum-600 font-bold">${escHtml(n.time)}</span> ${escHtml(n.text)}
        </div>`).join('');
}
