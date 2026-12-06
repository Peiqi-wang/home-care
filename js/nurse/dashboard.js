/* 護理師端｜總覽儀表板
 *
 * 依培雅學姊的設計稿做的首頁：健康風險分數、AI 風險預警、近期提醒、返診、病人資料、
 * 近 7 天生理數據小圖、決策節點、照護偏好、家庭共享決策、趨勢分析、照護團隊、快速行動。
 * 標「示意」的區塊是寫死的範例，還沒有真的資料來源。
 */

// ===================== 總覽儀表板（tab-dashboard）=====================
// 生理數據與趨勢：讀 CareMasterDB.chartData.history30d（最後一筆＝今天）與 monthlyTable（最後一筆＝今天）
// 近期關鍵提醒：讀 disposals／todayTasks／wounds／chatMessages 的實際狀態
// AI 風險分數：以上述資料做簡單規則加權的「示意」評估，不是醫療診斷
const dashCharts = [];

// 取陣列最後 n 筆
function dashLastN(arr, n) { return (arr || []).slice(-n); }
// 算平均，只算數字
function dashAvg(arr) { const v = (arr || []).filter(x => typeof x === "number"); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; }
// 做出最近 n 天的日期標籤
function dashDayLabels(n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); out.push(`${d.getMonth() + 1}/${d.getDate()}`); }
  return out;
}
// 把文字裡的 < > & 這些轉掉，避免塞進畫面出事
function dashEsc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

// 規則式風險評估（示意）：offset=1 代表「昨天」的資料視窗，用來算「較昨日」
function dashComputeRisks(offset) {
  const h = (CareMasterDB.chartData && CareMasterDB.chartData.history30d) || {};
  // 切出要看的那 7 天資料
  const win = (arr) => { const a = arr || []; return a.slice(Math.max(0, a.length - 7 - offset), a.length - offset); };
  const mt = CareMasterDB.monthlyTable || [];
  const mtWin = mt.slice(Math.max(0, mt.length - 7 - offset), mt.length - offset);
  const hasCatheter = (CareMasterDB.disposals || []).some(d => d.name === "尿管");
  const openWounds = (CareMasterDB.wounds || []).filter(w => w.status !== "已癒合").length;
  const sugarAvg = dashAvg(win(h.sugar));
  const sysAvg = dashAvg(win(h.bpSystolic));
  const pulseAvg = dashAvg(win(h.pulse));
  const intakeRecent = dashAvg(mtWin.slice(-3).map(r => (r.water || 0) + (r.milk || 0) + (r.ivf || 0)));
  const outputRecent = dashAvg(mtWin.slice(-3).map(r => (r.u || 0) + (r.s || 0)));
  const milkAvg = dashAvg(mtWin.map(r => r.milk || 0));

  // 分數換成高／中高／中／低
  const lv = (p) => p >= 75 ? "高" : p >= 55 ? "中高" : p >= 35 ? "中" : "低";
  const risks = [];
  const uti = (hasCatheter ? 55 : 15) + (openWounds ? 10 : 0) + (pulseAvg > 85 ? 10 : 0);
  risks.push({ name: "泌尿道感染風險", p: uti, why: hasCatheter ? "尿管留置中" : "" });
  const wound = 20 + openWounds * 20;
  risks.push({ name: "壓傷／傷口惡化風險", p: wound, why: `${openWounds} 處傷口未癒合` });
  const dehyd = 25 + (intakeRecent < outputRecent ? 25 : 0) + (sysAvg < 105 ? 10 : 0);
  risks.push({ name: "脫水風險", p: dehyd, why: `近 3 日入 ${Math.round(intakeRecent)}／出 ${Math.round(outputRecent)} c.c.` });
  const sugar = 20 + (sugarAvg > 140 ? 30 : sugarAvg > 130 ? 18 : 0);
  risks.push({ name: "血糖控制不佳風險", p: sugar, why: `近 7 日平均 ${Math.round(sugarAvg)} mg/dL` });
  const nutri = 20 + (milkAvg < 300 ? 25 : 0);
  risks.push({ name: "營養攝取不足風險", p: nutri, why: `近 7 日牛奶平均 ${Math.round(milkAvg)} c.c.` });
  risks.forEach(r => { r.p = Math.min(95, r.p); r.level = lv(r.p); });
  risks.sort((a, b) => b.p - a.p);
  const score = Math.min(98, Math.round(risks.slice(0, 3).reduce((t, r) => t + r.p, 0) / 3 + openWounds * 4 + (hasCatheter ? 4 : 0)));
  return { risks, score };
}

// 風險等級的小標籤（顏色依等級）
function dashLevelBadge(level) {
  const map = { "高": "bg-red-50 text-red-600 border-red-200", "中高": "bg-orange-50 text-orange-600 border-orange-200", "中": "bg-amber-50 text-amber-600 border-amber-200", "低": "bg-emerald-50 text-emerald-600 border-emerald-200" };
  return `<span class="px-2.5 py-0.5 rounded-full border text-xs font-bold ${map[level] || map["中"]}">${level}</span>`;
}

// 畫護理師首頁的儀表板
function renderDashboard() {
  const host = document.getElementById("tab-dashboard");
  if (!host) return;
  const p = CareMasterDB.patient || {};
  const now = new Date();
  const hr = now.getHours();
  // 小工具：塞文字進某個元素、日期格式
  const setText = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
  const week = ["日", "一", "二", "三", "四", "五", "六"];
  const fmtDate = (d) => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}（${week[d.getDay()]}）`;

  setText("dashGreeting", hr < 11 ? "早安" : hr < 14 ? "午安" : hr < 18 ? "午安" : "晚安");
  const nurseLabel = document.getElementById("currentNurseLabel");
  setText("dashNurseName", `${nurseLabel ? nurseLabel.textContent : "護理師"} 護理師`.replace("護理師 護理師", "護理師"));
  setText("dashToday", fmtDate(now));
  ["dashPatientName1", "dashPatientName2", "dashPatientName3"].forEach(id => setText(id, p.name || "—"));
  setText("dashPatientBed", p.bed || "—");
  setText("dashSupervisor", p.supervisor || "—");
  setText("dashOnDuty", nurseLabel ? nurseLabel.textContent : "—");
  setText("dashTubes", (CareMasterDB.disposals || []).filter(d => ["尿管", "鼻胃管", "造口", "PICC"].includes(d.name)).map(d => d.name).join("、") || "無");
  const openW = (CareMasterDB.wounds || []).filter(w => w.status !== "已癒合");
  setText("dashWounds", openW.length ? openW.map(w => w.location).join("、") + "（未癒合）" : "無");
  const nv = new Date(now); nv.setDate(nv.getDate() + 8);
  setText("dashNextVisit", `${fmtDate(nv)} 14:00`);
  const dd = new Date(now); dd.setDate(dd.getDate() - 1);
  setText("dashDecisionDate", fmtDate(dd));

  // ---- AI 風險（示意）----
  const today = dashComputeRisks(0), yest = dashComputeRisks(1);
  const level = today.score >= 75 ? "高風險" : today.score >= 55 ? "中高風險" : today.score >= 35 ? "中風險" : "低風險";
  const levelColor = today.score >= 55 ? "text-red-500" : today.score >= 35 ? "text-amber-500" : "text-emerald-600";
  setText("dashRiskScore", today.score);
  const lvEl = document.getElementById("dashRiskLevel");
  if (lvEl) { lvEl.textContent = level; lvEl.className = levelColor; }
  const delta = today.score - yest.score;
  const dEl = document.getElementById("dashRiskDelta");
  if (dEl) { dEl.textContent = delta === 0 ? "持平" : `${delta > 0 ? "↑" : "↓"} ${Math.abs(delta)} 分`; dEl.className = delta > 0 ? "text-red-500" : "text-emerald-600"; }
  const arc = document.getElementById("dashRiskArc");
  if (arc) requestAnimationFrame(() => arc.setAttribute("stroke-dashoffset", String(314.16 * (1 - today.score / 100))));
  const riskIcon = { "高": "triangle-alert", "中高": "triangle-alert", "中": "circle-alert", "低": "circle-check" };
  const riskColor = { "高": "text-red-500", "中高": "text-orange-500", "中": "text-amber-500", "低": "text-emerald-500" };
  const rl = document.getElementById("dashRiskList");
  if (rl) rl.innerHTML = today.risks.slice(0, 4).map(r => `
    <li class="flex items-center gap-2" title="${dashEsc(r.why)}">
      <i data-lucide="${riskIcon[r.level]}" class="w-4 h-4 flex-shrink-0 ${riskColor[r.level]}"></i>
      <span class="flex-1 min-w-0"><span class="font-bold text-walnut-800">${dashEsc(r.name)}</span><span class="block text-xs text-walnut-400 truncate">${dashEsc(r.why)}</span></span>
      ${dashLevelBadge(r.level)}
    </li>`).join("");

  // ---- 近期關鍵提醒（實際資料）----
  const todayStr = getTodayDateStr();
  const alerts = [];
  (CareMasterDB.disposals || []).filter(d => typeof d.daysLeft === "number" && d.daysLeft <= 2)
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .forEach(d => alerts.push({ icon: "calendar-clock", color: d.daysLeft < 0 ? "text-red-500" : "text-amber-500", text: `${d.name}${d.verb || "更換"}`, right: disposalDaysText(d), rightCls: d.daysLeft < 0 ? "text-red-500" : "text-amber-600", go: "tab-disposal" }));
  (CareMasterDB.todayTasks || []).filter(t => !t.done && (t.date || todayStr) === todayStr)
    .forEach(t => alerts.push({ icon: "clipboard-list", color: "text-plum-500", text: `培雅交辦：${t.title}`, right: t.time || "", rightCls: "text-walnut-400", go: "tab-handover" }));
  openW.forEach(w => alerts.push({ icon: "bandage", color: "text-rose-500", text: `${w.location}傷口未癒合，持續追蹤`, right: (w.history && w.history.length ? w.history[w.history.length - 1].time : ""), rightCls: "text-walnut-400", go: "tab-record" }));
  const al = document.getElementById("dashAlertList");
  if (al) al.innerHTML = alerts.length ? alerts.slice(0, 4).map(a => `
    <li class="flex items-center gap-2 cursor-pointer hover:bg-walnut-50 rounded-lg -mx-1 px-1 py-0.5" onclick="switchMainTab('${a.go}')">
      <i data-lucide="${a.icon}" class="w-4 h-4 flex-shrink-0 ${a.color}"></i>
      <span class="flex-1 min-w-0 truncate font-semibold text-walnut-800">${dashEsc(a.text)}</span>
      <span class="text-xs font-mono font-bold flex-shrink-0 ${a.rightCls}">${dashEsc(a.right)}</span>
    </li>`).join("") : `<li class="text-walnut-400">目前沒有需要注意的提醒</li>`;

  // ---- 照護團隊 ----
  const nurses = [];
  STAFF_SLOT_KEYS.forEach(k => { const n = CareMasterDB.staffSlots[k] && CareMasterDB.staffSlots[k].nurse; if (n && !nurses.includes(n)) nurses.push(n); });
  const team = [
    { name: "陳醫師", role: "主治醫師", av: "醫", cls: "bg-sky-100 text-sky-700", chat: false },
    { name: p.supervisor || "培雅", role: "照護主管", av: (p.supervisor || "培")[0], cls: "bg-plum-100 text-plum-700", chat: true },
    ...nurses.slice(0, 3).map(n => ({ name: n, role: "護理師", av: n[0], cls: "bg-honey-100 text-honey-700", chat: false }))
  ];
  const tl = document.getElementById("dashTeamList");
  if (tl) tl.innerHTML = team.map(m => `
    <li class="flex items-center gap-2">
      <span class="dash-avatar ${m.cls}">${dashEsc(m.av)}</span>
      <span class="flex-1 min-w-0 truncate"><b class="text-walnut-800">${dashEsc(m.name)}</b> <span class="text-walnut-400">（${dashEsc(m.role)}）</span></span>
      <button type="button" class="w-7 h-7 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center justify-center" title="傳訊息" onclick="${m.chat ? "toggleChatDrawer()" : "showToast('示意功能：即時通訊目前僅開放聯絡培雅')"}"><i data-lucide="message-circle-more" class="w-3.5 h-3.5"></i></button>
      <button type="button" class="w-7 h-7 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center justify-center" title="撥打電話" onclick="showToast('示意功能：撥打電話')"><i data-lucide="phone" class="w-3.5 h-3.5"></i></button>
    </li>`).join("");

  // ---- 生理數據概覽（近 7 天）----
  dashCharts.splice(0).forEach(c => { try { c.destroy(); } catch (e) {} });
  const h = (CareMasterDB.chartData && CareMasterDB.chartData.history30d) || {};
  const mt7 = dashLastN(CareMasterDB.monthlyTable, 7);
  const labels = dashDayLabels(7);
  // 取最後一筆，沒有就顯示破折號
  const last = (a) => { const v = dashLastN(a, 1)[0]; return v == null ? "—" : v; };
  const tiles = [
    { key: "bt", title: "體溫", icon: "thermometer", color: "#EF4444", unit: "°C", type: "line", data: [dashLastN(h.bt, 7)], value: last(h.bt), min: 35.5, max: 38 },
    { key: "pulse", title: "心率", icon: "heart-pulse", color: "#22A35A", unit: "bpm", type: "line", data: [dashLastN(h.pulse, 7)], value: last(h.pulse) },
    { key: "spo2", title: "血氧", icon: "droplet", color: "#2563EB", unit: "%", type: "line", data: [dashLastN(h.spo2, 7)], value: last(h.spo2), min: 90, max: 100 },
    { key: "bp", title: "血壓", icon: "gauge", color: "#7C3AED", unit: "mmHg", type: "line", data: [dashLastN(h.bpSystolic, 7), dashLastN(h.bpDiastolic, 7)], value: `${last(h.bpSystolic)}/${last(h.bpDiastolic)}` },
    { key: "water", title: "飲水量", icon: "glass-water", color: "#60A5FA", unit: "ml/天", type: "bar", data: [mt7.map(r => r.water)], value: last(mt7.map(r => r.water)) },
    { key: "urine", title: "尿量", icon: "flask-round", color: "#F59E0B", unit: "ml/天", type: "bar", data: [mt7.map(r => r.u)], value: last(mt7.map(r => r.u)) },
    { key: "milk", title: "牛奶量", icon: "milk", color: "#16A34A", unit: "ml/天", type: "bar", data: [mt7.map(r => r.milk)], value: last(mt7.map(r => r.milk)) },
    { key: "sugar", title: "血糖", icon: "syringe", color: "#A855F7", unit: "mg/dL", type: "line", data: [dashLastN(h.sugar, 7)], value: last(h.sugar) }
  ];
  const grid = document.getElementById("dashVitalGrid");
  if (grid) {
    grid.innerHTML = tiles.map(t => `
      <div class="rounded-xl border border-walnut-100 bg-white p-2.5">
        <div class="flex flex-wrap items-center justify-between gap-x-1">
          <span class="flex items-center gap-1 text-xs font-bold text-walnut-700 whitespace-nowrap"><i data-lucide="${t.icon}" class="w-3.5 h-3.5" style="color:${t.color}"></i>${t.title}</span>
          <span class="text-sm font-extrabold font-mono whitespace-nowrap ml-auto" style="color:${t.color}">${t.value}<span class="text-xs font-semibold text-walnut-500 ml-0.5">${t.unit}</span></span>
        </div>
        <div class="h-24 mt-1"><canvas id="dashChart-${t.key}"></canvas></div>
      </div>`).join("");
    if (window.Chart) tiles.forEach(t => {
      const ctx = document.getElementById(`dashChart-${t.key}`);
      if (!ctx) return;
      const datasets = t.data.map((d, i) => ({
        data: d,
        borderColor: i === 0 ? t.color : t.color + "99",
        backgroundColor: t.type === "bar" ? t.color + "CC" : t.color,
        borderWidth: t.type === "bar" ? 0 : 2,
        borderRadius: 4,
        pointRadius: t.type === "bar" ? 0 : 2.5,
        pointBackgroundColor: "#fff",
        tension: 0.35,
        barPercentage: 0.7
      }));
      dashCharts.push(new Chart(ctx, {
        type: t.type,
        data: { labels, datasets },
        options: {
          responsive: true, maintainAspectRatio: false, animation: false,
          plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: { label: (c) => `${c.formattedValue} ${t.unit}` } } },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: chartFont(9) }, color: "#7793B0", maxRotation: 0, autoSkip: true, maxTicksLimit: 4 } },
            y: { grid: { color: "#EEF3F8" }, border: { display: false }, ticks: { font: { size: chartFont(9) }, color: "#9FBDD9", maxTicksLimit: 3 }, suggestedMin: t.min, suggestedMax: t.max, beginAtZero: t.type === "bar" }
          }
        }
      }));
    });
  }

  // ---- 趨勢分析（近 30 天，真實 history30d）----
  const trendOf = (arr) => {
    const a = arr || [];
    const first = dashAvg(a.slice(0, 7)), lastA = dashAvg(a.slice(-7));
    const pct = first ? (lastA - first) / first : 0;
    return pct > 0.03 ? "上升" : pct < -0.03 ? "下降" : "平穩";
  };
  const trends = [
    { key: "sugar", title: "血糖趨勢", data: h.sugar, color: "#EF4444" },
    { key: "pulse", title: "心率趨勢", data: h.pulse, color: "#F59E0B" },
    { key: "sys", title: "收縮壓趨勢", data: h.bpSystolic, color: "#16A34A" }
  ];
  const trendCls = { "上升": "text-red-500", "下降": "text-emerald-600", "平穩": "text-blue-600" };
  const tg = document.getElementById("dashTrendGrid");
  if (tg) {
    tg.innerHTML = trends.map(t => {
      const dir = trendOf(t.data);
      return `<div class="min-w-0 border-l first:border-l-0 border-walnut-100 pl-3 first:pl-0">
        <p class="text-xs font-bold text-walnut-600">${t.title}</p>
        <p class="text-sm font-extrabold ${trendCls[dir]}">${dir}</p>
        <div class="h-24 mt-1"><canvas id="dashTrend-${t.key}"></canvas></div>
      </div>`;
    }).join("");
    if (window.Chart) trends.forEach(t => {
      const ctx = document.getElementById(`dashTrend-${t.key}`);
      if (!ctx) return;
      dashCharts.push(new Chart(ctx, {
        type: "line",
        data: { labels: dashDayLabels((t.data || []).length), datasets: [{ data: t.data || [], borderColor: t.color, backgroundColor: t.color + "22", fill: true, borderWidth: 2, pointRadius: 0, tension: 0.35 }] },
        options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: { displayColors: false } }, scales: { x: { display: false }, y: { display: false } } }
      }));
    });
  }

  const upd = document.getElementById("navLastSync");
  if (upd) upd.textContent = `${fmtDate(now).slice(0, 10)} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  if (window.lucide) lucide.createIcons();
}

// 按「同步」就重畫一次
function syncDashboardNow() {
  renderDashboard();
  showToast("儀表板資料已同步更新");
}
