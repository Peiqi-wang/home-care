/* 培雅端｜總覽儀表板（風險分數、決策節點…）
 *
 * 依設計稿做的總覽卡片：健康風險分數、AI 風險預警、近期提醒、照護團隊等。
 * 風險分數是依管路、傷口、生命徵象、I/O 用規則算出來的「示意」值，不是醫療診斷。
 */

// 每月總表只存原始數值（沒有日期／Intake／Total），這裡依公式算出最後一筆（＝今天）供 AI 提醒使用
function peiyaLastMonthlyRow() {
  const row = CareMasterDB.monthlyTable[CareMasterDB.monthlyTable.length - 1];
  if (!row) return null;
  const intake = (row.water || 0) + (row.milk || 0) + (row.ivf || 0);
  const output = (row.u || 0) + (row.s || 0) + (row.drain || 0);
  const t = intake - output;
  const d = new Date();
  return { date: `${d.getMonth() + 1}/${d.getDate()}`, intake, output, total: t > 0 ? `+${t}` : String(t) };
}

/* ==================================================================
   培雅首頁：共用區塊（病人資料、風險、關鍵提醒、決策節點、照護意願、家庭共享決策）
   由 js/shared/care-model.js 畫，和護理師頁同一套資料與算法；這裡只畫培雅頁獨有的照護團隊
   ================================================================== */
function renderPeiyaDashboard() {
  if (!document.getElementById("pdRiskScore")) return;
  const p = CareMasterDB.patient || {};
  const setText = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
  CareModel.renderDashboardCommon("pd", { alertClick: () => "switchAdminTab('tab-carelog')" });
  setText("pdUserName", CareModel.me() || p.supervisor || "");
  const score = CareModel.risks(0).score;
  setText("pdRiskAdvice", score >= 55 ? "需要加強觀察與介入" : score >= 35 ? "建議持續觀察" : "目前狀況穩定");

  // 照護團隊：照護主管＋今天排班的護理師
  const onDuty = CareModel.onDutyNow();
  const team = [
    { name: p.supervisor || "", role: "照護主管", av: (p.supervisor || "培")[0], cls: "bg-plum-100 text-plum-700", self: true, phone: CareMasterDB.supervisorPhone || "" },
    ...CareModel.scheduledNurses().slice(0, 4).map(n => ({ name: n, role: n === onDuty ? "值班中" : "護理師", av: n[0], cls: "bg-honey-100 text-honey-700", chat: n === onDuty, phone: CareMasterDB.staffPhone(n) }))
  ];
  const tl = document.getElementById("pdTeamList");
  if (tl) tl.innerHTML = team.map(m => `
    <li class="flex items-center gap-2">
      <span class="dash-avatar ${m.cls}">${pEsc(m.av)}</span>
      <span class="flex-1 min-w-0 truncate"><b class="text-walnut-800">${pEsc(m.name)}</b> <span class="text-walnut-400">（${pEsc(m.role)}）</span></span>
      ${m.self ? '<span class="w-9 flex-shrink-0"></span>' : `<button type="button" class="w-9 h-9 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center justify-center flex-shrink-0" title="傳訊息" aria-label="傳訊息" onclick="${m.chat ? "togglePeiyaChatDrawer()" : "showToast('即時通訊目前只開放聯絡值班護理師')"}"><i data-lucide="message-circle-more" class="w-4 h-4"></i></button>`}
      ${CareMasterDB.phoneButtonHtml(m.name, m.phone)}
    </li>`).join("");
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
          <span class="font-mono text-plum-600 font-bold">${n.time}</span> ${n.text}
        </div>`).join('');
}
