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
   0914 會議：培雅端總覽依儀表板參考圖重新設計（與護理師端「總覽儀表板」同一套規則與風格）
   AI 風險分數：讀 disposals／wounds／history30d／monthlyTable 的規則式「示意」評估，不是醫療診斷
   ================================================================== */
function pdAvg(arr) { const v = (arr || []).filter(x => typeof x === "number"); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; }
// 簡單用規則算風險分數（示意用，不是正式評估）；offset=1 代表算昨天的
function pdComputeRisks(offset) {
  const h = (CareMasterDB.chartData && CareMasterDB.chartData.history30d) || {};
  // 切出要看的那 7 天
  const win = (arr) => { const a = arr || []; return a.slice(Math.max(0, a.length - 7 - offset), a.length - offset); };
  const mt = CareMasterDB.monthlyTable || [];
  const mtWin = mt.slice(Math.max(0, mt.length - 7 - offset), mt.length - offset);
  const hasCatheter = (CareMasterDB.disposals || []).some(d => d.name === "尿管");
  const openWounds = (CareMasterDB.wounds || []).filter(w => w.status !== "已癒合").length;
  const sugarAvg = pdAvg(win(h.sugar)), sysAvg = pdAvg(win(h.bpSystolic)), pulseAvg = pdAvg(win(h.pulse));
  const intakeRecent = pdAvg(mtWin.slice(-3).map(r => (r.water || 0) + (r.milk || 0) + (r.ivf || 0)));
  const outputRecent = pdAvg(mtWin.slice(-3).map(r => (r.u || 0) + (r.s || 0)));
  const milkAvg = pdAvg(mtWin.map(r => r.milk || 0));
  // 分數換成高／中高／中／低
  const lv = (p) => p >= 75 ? "高" : p >= 55 ? "中高" : p >= 35 ? "中" : "低";
  const risks = [
    { name: "泌尿道感染風險", p: (hasCatheter ? 55 : 15) + (openWounds ? 10 : 0) + (pulseAvg > 85 ? 10 : 0), why: hasCatheter ? "尿管留置中" : "" },
    { name: "壓傷／傷口惡化風險", p: 20 + openWounds * 20, why: `${openWounds} 處傷口未癒合` },
    { name: "脫水風險", p: 25 + (intakeRecent < outputRecent ? 25 : 0) + (sysAvg < 105 ? 10 : 0), why: `近 3 日入 ${Math.round(intakeRecent)}／出 ${Math.round(outputRecent)} c.c.` },
    { name: "血糖控制不佳風險", p: 20 + (sugarAvg > 140 ? 30 : sugarAvg > 130 ? 18 : 0), why: `近 7 日平均 ${Math.round(sugarAvg)} mg/dL` },
    { name: "營養攝取不足風險", p: 20 + (milkAvg < 300 ? 25 : 0), why: `近 7 日牛奶平均 ${Math.round(milkAvg)} c.c.` }
  ];
  risks.forEach(r => { r.p = Math.min(95, r.p); r.level = lv(r.p); });
  risks.sort((a, b) => b.p - a.p);
  const score = Math.min(98, Math.round(risks.slice(0, 3).reduce((t, r) => t + r.p, 0) / 3 + openWounds * 4 + (hasCatheter ? 4 : 0)));
  return { risks, score };
}

// 畫培雅首頁的儀表板
function renderPeiyaDashboard() {
  if (!document.getElementById("pdRiskScore")) return;
  const p = CareMasterDB.patient || {};
  const now = new Date();
  const hr = now.getHours();
  // 小工具：塞文字、日期格式
  const setText = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
  const week = ["日", "一", "二", "三", "四", "五", "六"];
  const fmtDate = (d) => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}（${week[d.getDay()]}）`;
  setText("pdGreeting", hr < 11 ? "早安" : hr < 18 ? "午安" : "晚安");
  setText("pdUserName", `${p.supervisor || "培雅"}`);
  setText("pdToday", fmtDate(now));
  ["pdPatientName1", "pdPatientName2", "pdPatientName3"].forEach(id => setText(id, p.name || "—"));
  setText("pdPatientBed", p.bed || "—");
  setText("pdSupervisor", p.supervisor || "—");
  setText("pdOnDuty", getNurseForNow());
  setText("pdTubes", (CareMasterDB.disposals || []).filter(d => ["尿管", "鼻胃管", "造口", "PICC"].includes(d.name)).map(d => d.name).join("、") || "無");
  const openW = (CareMasterDB.wounds || []).filter(w => w.status !== "已癒合");
  setText("pdWounds", openW.length ? openW.map(w => w.location).join("、") + "（未癒合）" : "無");
  const nv = new Date(now); nv.setDate(nv.getDate() + 8);
  setText("pdNextVisit", `${fmtDate(nv)} 14:00`);
  const dd = new Date(now); dd.setDate(dd.getDate() - 1);
  setText("pdDecisionDate", fmtDate(dd));

  // AI 風險（示意）
  const today = pdComputeRisks(0), yest = pdComputeRisks(1);
  const level = today.score >= 75 ? "高風險" : today.score >= 55 ? "中高風險" : today.score >= 35 ? "中風險" : "低風險";
  setText("pdRiskScore", today.score);
  const lvEl = document.getElementById("pdRiskLevel");
  if (lvEl) { lvEl.textContent = level; lvEl.className = today.score >= 55 ? "text-red-500" : today.score >= 35 ? "text-amber-500" : "text-emerald-600"; }
  const delta = today.score - yest.score;
  const dEl = document.getElementById("pdRiskDelta");
  if (dEl) { dEl.textContent = delta === 0 ? "持平" : `${delta > 0 ? "↑" : "↓"} ${Math.abs(delta)} 分`; dEl.className = delta > 0 ? "text-red-500" : "text-emerald-600"; }
  const arc = document.getElementById("pdRiskArc");
  if (arc) requestAnimationFrame(() => arc.setAttribute("stroke-dashoffset", String(314.16 * (1 - today.score / 100))));
  const badge = { "高": "bg-red-50 text-red-600 border-red-200", "中高": "bg-orange-50 text-orange-600 border-orange-200", "中": "bg-amber-50 text-amber-600 border-amber-200", "低": "bg-emerald-50 text-emerald-600 border-emerald-200" };
  const icon = { "高": "triangle-alert", "中高": "triangle-alert", "中": "circle-alert", "低": "circle-check" };
  const col = { "高": "text-red-500", "中高": "text-orange-500", "中": "text-amber-500", "低": "text-emerald-500" };
  const rl = document.getElementById("pdRiskList");
  if (rl) rl.innerHTML = today.risks.slice(0, 4).map(r => `
    <li class="flex items-center gap-2">
      <i data-lucide="${icon[r.level]}" class="w-4 h-4 flex-shrink-0 ${col[r.level]}"></i>
      <span class="flex-1 min-w-0"><span class="font-bold text-walnut-800">${pEsc(r.name)}</span><span class="block text-xs text-walnut-400 truncate">${pEsc(r.why)}</span></span>
      <span class="px-2.5 py-0.5 rounded-full border text-xs font-bold ${badge[r.level]}">${r.level}</span>
    </li>`).join("");

  // 近期關鍵提醒：取通知中心尚未處理的前 4 筆（真實資料）
  const lvlIcon = { urgent: ["siren", "text-red-500"], important: ["triangle-alert", "text-orange-500"], reminder: ["bell-ring", "text-amber-500"], general: ["info", "text-blue-500"] };
  const pending = getPeiyaNotifications().filter(n => !n.checkedAt).slice(0, 4);
  const al = document.getElementById("pdAlertList");
  if (al) al.innerHTML = pending.length ? pending.map(n => {
    const [ic, c] = lvlIcon[n.level] || lvlIcon.general;
    return `<li class="flex items-start gap-2" title="${pEsc(n.body || "")}">
      <i data-lucide="${ic}" class="w-4 h-4 flex-shrink-0 mt-px ${c}"></i>
      <span class="flex-1 min-w-0"><span class="block truncate font-semibold text-walnut-800">${pEsc(n.title)}</span><span class="block truncate text-xs text-walnut-400">${pEsc(n.body || "")}</span></span>
    </li>`;
  }).join("") : `<li class="text-walnut-400">目前沒有待處理的提醒</li>`;

  // 照護團隊
  const nurses = [];
  ["00-08", "08-20", "20-24"].forEach(k => { const n = CareMasterDB.staffSlots[k] && CareMasterDB.staffSlots[k].nurse; if (n && n !== "未排班" && !nurses.includes(n)) nurses.push(n); });
  const team = [
    { name: (CareMasterDB.patient && CareMasterDB.patient.supervisor) || "培雅", role: "照護主管", av: ((CareMasterDB.patient && CareMasterDB.patient.supervisor) || "培")[0], cls: "bg-plum-100 text-plum-700", self: true, phone: CareMasterDB.supervisorPhone || "" },
    ...nurses.slice(0, 4).map(n => ({ name: n, role: n === getNurseForNow() ? "值班中" : "護理師", av: n[0], cls: "bg-honey-100 text-honey-700", chat: n === getNurseForNow(), phone: CareMasterDB.staffPhone(n) }))
  ];
  const tl = document.getElementById("pdTeamList");
  if (tl) tl.innerHTML = team.map(m => `
    <li class="flex items-center gap-2">
      <span class="dash-avatar ${m.cls}">${pEsc(m.av)}</span>
      <span class="flex-1 min-w-0 truncate"><b class="text-walnut-800">${pEsc(m.name)}</b> <span class="text-walnut-400">（${pEsc(m.role)}）</span></span>
      ${m.self ? '<span class="w-9 flex-shrink-0"></span>' : `<button type="button" class="w-9 h-9 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center justify-center flex-shrink-0" title="傳訊息" aria-label="傳訊息" onclick="${m.chat ? "togglePeiyaChatDrawer()" : "showToast('示意功能：即時通訊目前僅開放聯絡值班護理師')"}"><i data-lucide="message-circle-more" class="w-4 h-4"></i></button>`}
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
