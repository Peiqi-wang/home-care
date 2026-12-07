/* 護理師端｜總覽儀表板
 *
 * 依培雅學姊的設計稿做的首頁：健康風險分數、AI 風險預警、近期提醒、返診、病人資料、
 * 生理數據小圖（可選區間）、決策節點、照護偏好、家庭共享決策、趨勢分析、照護團隊、快速行動。
 * 共用的區塊（病人資料、風險、關鍵提醒、決策節點、照護意願、家庭共享決策）由 js/shared/care-model.js 畫，
 * 和培雅頁同一套資料、同一套算法；這裡只畫護理師頁獨有的生理數據小圖、趨勢、照護團隊。
 */

// ===================== 總覽儀表板（tab-dashboard）=====================
// 生理數據與趨勢：讀 CareModel.range（每日數值，和圖表頁、總表同一份），各自可選時間區間
// 近期關鍵提醒：讀 disposals／todayTasks／wounds／chatMessages 的實際狀態
// AI 風險分數：以上述資料做簡單規則加權的「示意」評估，不是醫療診斷

// 把文字裡的 < > & 這些轉掉，避免塞進畫面出事
function dashEsc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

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

  CareModel.renderDashboardCommon("dash", {
    alertClick: (a) => `switchMainTab('${a.kind === "disposal" ? "tab-disposal" : a.kind === "task" ? "tab-handover" : "tab-record"}')`
  });
  setText("dashNurseName", CareModel.meTitle());
  const score = CareModel.risks(0).score;
  setText("dashRiskAdvice", score >= 55 ? "需要加強觀察與介入" : score >= 35 ? "建議持續觀察" : "目前狀況穩定");

  // ---- 照護團隊 ----
  const nurses = CareModel.scheduledNurses();
  const team = [
    { name: p.supervisor || "培雅", role: "照護主管", av: (p.supervisor || "培")[0], cls: "bg-plum-100 text-plum-700", chat: true, phone: CareMasterDB.supervisorPhone || "" },
    ...nurses.slice(0, 3).map(n => ({ name: n, role: "護理師", av: n[0], cls: "bg-honey-100 text-honey-700", chat: false, phone: CareMasterDB.staffPhone(n) }))
  ];
  const tl = document.getElementById("dashTeamList");
  if (tl) tl.innerHTML = team.map(m => `
    <li class="flex items-center gap-2">
      <span class="dash-avatar ${m.cls}">${dashEsc(m.av)}</span>
      <span class="flex-1 min-w-0 truncate"><b class="text-walnut-800">${dashEsc(m.name)}</b> <span class="text-walnut-400">（${dashEsc(m.role)}）</span></span>
      <button type="button" class="w-9 h-9 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center justify-center flex-shrink-0" title="傳訊息" aria-label="傳訊息" onclick="${m.chat ? "toggleChatDrawer()" : "showToast('示意功能：即時通訊目前僅開放聯絡培雅')"}"><i data-lucide="message-circle-more" class="w-4 h-4"></i></button>
      ${CareMasterDB.phoneButtonHtml(m.name, m.phone)}
    </li>`).join("");

  // ---- 生理數據概覽、趨勢分析：各自有時間區間選擇器 ----
  if (!dashVitalRange) CareModel.rangePicker("dashVitalRange", { presets: ["7", "14", "30", "90", "custom"], value: "7", arrows: false,
    onChange: r => { dashVitalRange = r; renderDashVitals(); } });
  else renderDashVitals();
  if (!dashTrendRange) CareModel.rangePicker("dashTrendRange", { presets: ["30", "90", "180", "custom"], value: "30", arrows: false,
    onChange: r => { dashTrendRange = r; renderDashTrends(); } });
  else renderDashTrends();

  const upd = document.getElementById("navLastSync");
  if (upd) upd.textContent = `${fmtDate(now).slice(0, 10)} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  if (window.lucide) lucide.createIcons();
}

// 按「同步」就重畫一次
function syncDashboardNow() {
  renderDashboard();
  showToast("儀表板資料已同步更新");
}

// ===================== 生理數據概覽（區間內每天一個點；右上角是區間內最新一筆）=====================
let dashVitalRange = null, dashTrendRange = null;
const dashVitalCharts = [], dashTrendCharts = [];
function renderDashVitals() {
  const grid = document.getElementById("dashVitalGrid");
  if (!grid || !dashVitalRange) return;
  dashVitalCharts.splice(0).forEach(c => { try { c.destroy(); } catch (e) {} });
  const days = CareModel.range(dashVitalRange.start, dashVitalRange.end);
  const labels = days.map(d => d.label);
  const col = k => days.map(d => d[k]);
  const last = k => { const v = CareModel.lastNum(col(k)); return v == null ? "—" : v; };
  // 攝取／排出：整天沒紀錄的日子不當成 0
  const io = k => days.map(d => CareModel.hasIO(d) ? (d[k] || 0) : null);
  const ioLast = k => { const v = CareModel.lastNum(io(k)); return v == null ? "—" : v; };
  const tiles = [
    { key: "bt", title: "體溫", icon: "thermometer", color: "#EF4444", unit: "°C", type: "line", data: [col("bt")], value: last("bt"), min: 35.5, max: 38 },
    { key: "pulse", title: "心率", icon: "heart-pulse", color: "#22A35A", unit: "bpm", type: "line", data: [col("pulse")], value: last("pulse") },
    { key: "spo2", title: "血氧", icon: "droplet", color: "#2563EB", unit: "%", type: "line", data: [col("spo2")], value: last("spo2"), min: 90, max: 100 },
    { key: "bp", title: "血壓", icon: "gauge", color: "#7C3AED", unit: "mmHg", type: "line", data: [col("bpSystolic"), col("bpDiastolic")], value: `${last("bpSystolic")}/${last("bpDiastolic")}` },
    { key: "water", title: "飲水量", icon: "glass-water", color: "#60A5FA", unit: "ml/天", type: "bar", data: [io("water")], value: ioLast("water") },
    { key: "urine", title: "尿量", icon: "flask-round", color: "#F59E0B", unit: "ml/天", type: "bar", data: [io("u")], value: ioLast("u") },
    { key: "milk", title: "牛奶量", icon: "milk", color: "#16A34A", unit: "ml/天", type: "bar", data: [io("milk")], value: ioLast("milk") },
    { key: "sugar", title: "血糖", icon: "syringe", color: "#A855F7", unit: "mg/dL", type: "line", data: [col("sugar")], value: last("sugar") }
  ];
  grid.innerHTML = tiles.map(t => `
    <div class="rounded-xl border border-walnut-100 bg-white p-2.5">
      <div class="flex flex-wrap items-center justify-between gap-x-1">
        <span class="flex items-center gap-1 text-xs font-bold text-walnut-700 whitespace-nowrap"><i data-lucide="${t.icon}" class="w-3.5 h-3.5" style="color:${t.color}"></i>${t.title}</span>
        <span class="text-sm font-extrabold font-mono whitespace-nowrap ml-auto" style="color:${t.color}" title="區間內最新一筆">${t.value}<span class="text-xs font-semibold text-walnut-500 ml-0.5">${t.unit}</span></span>
      </div>
      <div class="h-24 mt-1"><canvas id="dashChart-${t.key}"></canvas></div>
    </div>`).join("");
  if (window.lucide) lucide.createIcons();
  if (!window.Chart) return;
  const dense = days.length > 14;
  tiles.forEach(t => {
    const ctx = document.getElementById(`dashChart-${t.key}`);
    if (!ctx) return;
    const datasets = t.data.map((d, i) => ({
      data: d, spanGaps: true,
      borderColor: i === 0 ? t.color : t.color + "99",
      backgroundColor: t.type === "bar" ? t.color + "CC" : t.color,
      borderWidth: t.type === "bar" ? 0 : 2, borderRadius: 4,
      pointRadius: t.type === "bar" || dense ? 0 : 2.5, pointBackgroundColor: "#fff",
      tension: 0.35, barPercentage: 0.7
    }));
    dashVitalCharts.push(new Chart(ctx, {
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

// ===================== 趨勢分析：區間內有紀錄的日子，前段平均 vs 後段平均 =====================
function renderDashTrends() {
  const tg = document.getElementById("dashTrendGrid");
  if (!tg || !dashTrendRange) return;
  dashTrendCharts.splice(0).forEach(c => { try { c.destroy(); } catch (e) {} });
  const days = CareModel.range(dashTrendRange.start, dashTrendRange.end);
  // 只看有紀錄的日子：前段平均 vs 後段平均（各取 1/4，最少 1 天、最多 7 天）；少於 2 天就不判斷
  const trendOf = (all) => {
    const a = all.filter(x => typeof x === "number");
    if (a.length < 2) return "資料不足";
    const seg = Math.max(1, Math.min(7, Math.floor(a.length / 4)));
    const first = CareModel.avg(a.slice(0, seg)), lastA = CareModel.avg(a.slice(-seg));
    const pct = (lastA - first) / first;
    return pct > 0.03 ? "上升" : pct < -0.03 ? "下降" : "平穩";
  };
  const trends = [
    { key: "sugar", title: "血糖趨勢", data: days.map(d => d.sugar), color: "#EF4444" },
    { key: "pulse", title: "心率趨勢", data: days.map(d => d.pulse), color: "#F59E0B" },
    { key: "sys", title: "收縮壓趨勢", data: days.map(d => d.bpSystolic), color: "#16A34A" }
  ];
  const trendCls = { "上升": "text-red-500", "下降": "text-emerald-600", "平穩": "text-blue-600", "資料不足": "text-walnut-400" };
  tg.innerHTML = trends.map(t => {
    const dir = trendOf(t.data);
    return `<div class="min-w-0 border-l first:border-l-0 border-walnut-100 pl-3 first:pl-0">
      <p class="text-xs font-bold text-walnut-600">${t.title}</p>
      <p class="text-sm font-extrabold ${trendCls[dir]}">${dir}</p>
      <div class="h-24 mt-1"><canvas id="dashTrend-${t.key}"></canvas></div>
    </div>`;
  }).join("");
  if (!window.Chart) return;
  trends.forEach(t => {
    const ctx = document.getElementById(`dashTrend-${t.key}`);
    if (!ctx) return;
    dashTrendCharts.push(new Chart(ctx, {
      type: "line",
      data: { labels: days.map(d => d.label), datasets: [{ data: t.data, spanGaps: true, borderColor: t.color, backgroundColor: t.color + "22", fill: true, borderWidth: 2, pointRadius: 0, tension: 0.35 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: { displayColors: false } }, scales: { x: { display: false }, y: { display: false } } }
    }));
  });
}
