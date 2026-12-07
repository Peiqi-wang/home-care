/* 共用｜畫面上的資料一律從這裡算，護理師頁、培雅頁、家屬頁共用同一套
 *
 * 之前同一件事在不同頁各算一次（甚至從別的畫面元素抄文字），兩邊常常對不起來。
 * 這個檔案只讀 CareMasterDB（沒登入＝示範資料；登入後＝資料庫載入的內容），
 * 不讀畫面上的文字，也不自己編數字。
 *
 *   CareModel.onDutyNurse(key)   排班表上那一段的護理師（沒排＝「未排班」）
 *   CareModel.onDutyNow()        現在這個時段的值班護理師
 *   CareModel.me()               正在使用這個頁面的人（登入＝帳號名稱；示範＝現在的值班護理師）
 *   CareModel.refreshDisposals() 依「上次更換日＋週期」重算下次更換日、剩幾天（台灣日期）
 *   CareModel.risks(offset)      風險評估（總覽、AI 分頁、通知共用同一套）
 *   CareModel.decisionNode()     AI 決策節點（由風險算出來）
 *   CareModel.keyAlerts()        近期關鍵提醒
 *   CareModel.render*(prefix)    兩頁首頁共用的區塊（病人資料、照護意願、家庭共享決策…）
 */
(function () {
  // demo-data.js 用 const 宣告 CareMasterDB，不在 window 上，所以直接用名字讀
  const DB = () => (typeof CareMasterDB !== "undefined" ? CareMasterDB : {});
  const pad = n => String(n).padStart(2, "0");
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const WEEK = ["日", "一", "二", "三", "四", "五", "六"];

  // ---------- 日期：一律用這台裝置的本地日期（台灣），不用 toISOString（會變成前一天） ----------
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseYmd = s => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const todayDate = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const fmtDay = d => `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}（${WEEK[d.getDay()]}）`;
  const fmtDateTime = v => { if (!v) return ""; const d = new Date(v); return isNaN(d) ? "" : `${fmtDay(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const avg = a => { const v = (a || []).filter(x => typeof x === "number" && !isNaN(x)); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const lastNum = a => { for (let i = (a || []).length - 1; i >= 0; i--) if (typeof a[i] === "number" && !isNaN(a[i])) return a[i]; return null; };

  // ---------- 人 ----------
  const SLOT_KEYS = ["00-08", "08-20", "20-24"];
  function slotKeyByHour(h) { const n = parseInt(String(h).slice(0, 2), 10); return n < 8 ? "00-08" : n < 20 ? "08-20" : "20-24"; }
  function onDutyNurse(key) {
    const s = (DB().staffSlots || {})[key];
    const n = s && String(s.nurse || "").trim();
    return n && n !== "未排班" ? n : "未排班";
  }
  // 現在的值班段：護理師頁可以手動指定（處理提早／延後交班），其他頁依時間
  function activeSlotKey() {
    if (typeof window.getActiveDutySlotKey === "function") return window.getActiveDutySlotKey();
    return slotKeyByHour(new Date().getHours());
  }
  function onDutyNow() { return onDutyNurse(activeSlotKey()); }
  function scheduledNurses() {
    const out = [];
    SLOT_KEYS.forEach(k => { const n = onDutyNurse(k); if (n !== "未排班" && !out.includes(n)) out.push(n); });
    return out;
  }
  function loggedIn() { return !!(window.Cloud && Cloud.me); }
  function me() {
    if (loggedIn()) return Cloud.me.display_name || "";
    // 示範模式：培雅頁的使用者就是照護主管；護理師頁才是值班護理師
    if (/peiya\.html/.test(location.pathname)) return supervisorName();
    const n = onDutyNow();
    return n === "未排班" ? "" : n;
  }
  // 問候語用：護理師帳號加「護理師」，其他角色只寫名字
  function meTitle() {
    const name = me();
    if (!name) return "您好";
    const role = loggedIn() ? Cloud.me.role : (/peiya\.html/.test(location.pathname) ? "admin" : "nurse");
    return role === "nurse" ? `${name} 護理師` : name;
  }
  function supervisorName() { return (DB().patient && DB().patient.supervisor) || ""; }

  // ---------- 管路與固定處置：下次更換日與剩幾天 ----------
  function calcNext(lastDateStr, cycleDays) {
    const last = parseYmd(lastDateStr);
    if (!last || !cycleDays) return { nextDate: "", daysLeft: null };
    const next = new Date(last); next.setDate(next.getDate() + Number(cycleDays));
    return { nextDate: ymd(next), daysLeft: Math.round((next - todayDate()) / 86400000) };
  }
  function refreshDisposals() {
    const today = todayDate();
    (DB().disposals || []).forEach(d => {
      if (!d || !d.cycleDays) return;
      // 示範資料：讓「剩幾天」不管哪天打開都維持設計時的樣子
      if (typeof d.demoDaysLeft === "number") {
        const seeded = new Date(today); seeded.setDate(seeded.getDate() - (d.cycleDays - d.demoDaysLeft));
        d.lastDate = ymd(seeded);
      }
      const r = calcNext(d.lastDate, d.cycleDays);
      d.nextDate = r.nextDate; d.daysLeft = r.daysLeft;
    });
  }
  function daysText(d) {
    if (!d || typeof d.daysLeft !== "number" || isNaN(d.daysLeft)) return "—";
    if (d.daysLeft < 0) return `已逾期 ${-d.daysLeft} 天`;
    if (d.daysLeft === 0) return "今天到期";
    return `剩 ${d.daysLeft} 天`;
  }

  // ---------- 生命徵象／攝取排出（近幾天） ----------
  const H = () => (DB().chartData && DB().chartData.history30d) || {};
  const win = (arr, n, offset) => { const a = arr || []; return a.slice(Math.max(0, a.length - n - offset), a.length - offset); };
  function ioRows(n, offset) { const mt = DB().monthlyTable || []; return mt.slice(Math.max(0, mt.length - n - (offset || 0)), mt.length - (offset || 0)); }
  const intakeOf = r => (r.water || 0) + (r.milk || 0) + (r.ivf || 0);
  const outputOf = r => (r.u || 0) + (r.s || 0) + (r.drain || 0);
  // 有紀錄的天才算（整天沒紀錄不當成 0）
  const recorded = r => intakeOf(r) + outputOf(r) > 0;

  function openWounds() { return (DB().wounds || []).filter(w => w.status !== "已癒合"); }
  function currentTubes() { return (DB().disposals || []).filter(d => ["尿管", "鼻胃管", "造口", "PICC"].includes(d.name)); }

  // ---------- 風險評估（規則加權，示意，不是醫療診斷） ----------
  // offset = 1 代表往前一天的資料視窗，用來算「較昨日」
  function risks(offset) {
    offset = offset || 0;
    const h = H();
    const hasCatheter = (DB().disposals || []).some(d => d.name === "尿管");
    const wounds = openWounds();
    const sugarAvg = avg(win(h.sugar, 7, offset));
    const sysAvg = avg(win(h.bpSystolic, 7, offset));
    const pulseAvg = avg(win(h.pulse, 7, offset));
    const io3 = ioRows(3, offset).filter(recorded);
    const inAvg = avg(io3.map(intakeOf)), outAvg = avg(io3.map(outputOf));
    const milk7 = ioRows(7, offset).filter(recorded);
    const milkAvg = avg(milk7.map(r => r.milk || 0));
    const lv = p => p >= 75 ? "高" : p >= 55 ? "中高" : p >= 35 ? "中" : "低";
    const out = [];
    out.push({ key: "uti", icon: "🦠", name: "泌尿道感染風險", p: (hasCatheter ? 55 : 15) + (wounds.length ? 10 : 0) + (pulseAvg > 85 ? 10 : 0),
      why: hasCatheter ? "尿管留置中" : "目前沒有尿管" });
    out.push({ key: "wound", icon: "🩹", name: "壓傷／傷口惡化風險", p: 20 + wounds.length * 20,
      why: wounds.length ? `${wounds.map(w => w.location).join("、")} 未癒合` : "目前沒有未癒合的傷口" });
    out.push({ key: "dehydration", icon: "💧", name: "脫水風險", p: inAvg == null ? 20 : 25 + (inAvg < outAvg ? 25 : 0) + (sysAvg != null && sysAvg < 105 ? 10 : 0),
      why: inAvg == null ? "近 3 日沒有攝取／排出紀錄" : `近 3 日平均 入 ${Math.round(inAvg)}／出 ${Math.round(outAvg)} c.c.` });
    out.push({ key: "glucose", icon: "🩸", name: "血糖控制不佳風險", p: sugarAvg == null ? 20 : 20 + (sugarAvg > 140 ? 30 : sugarAvg > 130 ? 18 : 0),
      why: sugarAvg == null ? "近 7 日沒有血糖紀錄" : `近 7 日平均 ${Math.round(sugarAvg)} mg/dL` });
    out.push({ key: "nutrition", icon: "🥛", name: "營養攝取不足風險", p: milkAvg == null ? 20 : 20 + (milkAvg < 300 ? 25 : 0),
      why: milkAvg == null ? "近 7 日沒有牛奶紀錄" : `近 7 日牛奶平均 ${Math.round(milkAvg)} c.c.` });
    out.forEach(r => { r.p = Math.min(95, r.p); r.level = lv(r.p); });
    out.sort((a, b) => b.p - a.p);
    const score = Math.min(98, Math.round(out.slice(0, 3).reduce((t, r) => t + r.p, 0) / 3 + wounds.length * 4 + (hasCatheter ? 4 : 0)));
    const label = score >= 75 ? "高風險" : score >= 55 ? "中高風險" : score >= 35 ? "中風險" : "低風險";
    return { risks: out, score, label };
  }

  // ---------- AI 決策節點：中高以上的風險有兩項以上才算進入決策節點 ----------
  function decisionNode() {
    const r = risks(0).risks.filter(x => x.level === "高" || x.level === "中高");
    const name = (DB().patient && DB().patient.name) || "病人";
    if (r.length < 2) return { active: false, title: "目前沒有需要決策的節點", reason: r.length ? `${r[0].name}（${r[0].why}），持續觀察即可。` : "各項風險都在可觀察範圍內。", suggestions: [] };
    return {
      active: true, title: "目前進入重要決策節點",
      reason: `${r.map(x => `${x.name.replace(/風險$/, "")}（${x.why}）`).join("、")}，需與家屬討論後續照護方向。`,
      suggestions: [`確認${name}原始意願`, "啟動家庭共享討論", "評估舒適照護方案", `通知照護主管${supervisorName()}`.trim()]
    };
  }

  // ---------- 近期關鍵提醒：管路兩天內到期、今天交辦、未癒合傷口 ----------
  function keyAlerts() {
    refreshDisposals();
    const today = ymd(new Date());
    const out = [];
    (DB().disposals || []).filter(d => typeof d.daysLeft === "number" && d.daysLeft <= 2).sort((a, b) => a.daysLeft - b.daysLeft)
      .forEach(d => out.push({ kind: "disposal", icon: "calendar-clock", tone: d.daysLeft < 0 ? "red" : "amber", text: `${d.name}${d.verb || "更換"}`, right: daysText(d) }));
    (DB().todayTasks || []).filter(t => !t.done && (t.date || today) === today)
      .forEach(t => out.push({ kind: "task", icon: "clipboard-list", tone: "plum", text: `培雅交辦：${t.title}`, right: t.time || "" }));
    openWounds().forEach(w => out.push({ kind: "wound", icon: "bandage", tone: "rose", text: `${w.location}傷口未癒合`, right: "" }));
    return out;
  }

  // ---------- 近 7 天生理數據：每格顯示這 7 天內最新的一筆 ----------
  function vitalTiles() {
    const h = H(), mt7 = ioRows(7, 0);
    const v = (a) => { const x = lastNum((a || []).slice(-7)); return x == null ? "—" : x; };
    const io = (k) => { const x = lastNum(mt7.filter(recorded).map(r => r[k])); return x == null ? "—" : x; };
    return { h, mt7, v, io };
  }

  // ---------- 血糖摘要（AI 分頁）：沒資料時不顯示 -Infinity ----------
  function glucoseSummary() {
    const cd = DB().chartData || {};
    const s = (cd.sugar || []).filter(x => typeof x === "number");
    const ins = (cd.insulin || []).filter(x => typeof x === "number");
    if (!s.length) return { has: false, insulin: ins.reduce((a, b) => a + b, 0) };
    const hours = (cd.hours || []);
    const maxIdx = (cd.sugar || []).indexOf(Math.max(...s));
    return { has: true, max: Math.max(...s), min: Math.min(...s), avg: Math.round(s.reduce((a, b) => a + b, 0) / s.length),
      count: s.length, high: s.filter(x => x >= 140).length, low: s.filter(x => x <= 70).length,
      maxAt: hours[maxIdx] || "", insulin: ins.reduce((a, b) => a + b, 0) };
  }

  // ======================================================================
  // 兩頁首頁共用的區塊：prefix = "dash"（護理師頁）或 "pd"（培雅頁）
  // ======================================================================
  const $ = id => document.getElementById(id);
  const setText = (id, t) => { const el = $(id); if (el) el.textContent = t; };
  const empty = t => `<p class="text-xs text-walnut-400">${esc(t)}</p>`;
  const AV_COLORS = ["bg-sky-100 text-sky-700", "bg-pink-100 text-pink-700", "bg-amber-100 text-amber-700", "bg-violet-100 text-violet-700", "bg-emerald-100 text-emerald-700"];
  const avColor = i => AV_COLORS[i % AV_COLORS.length];
  const icon = (n, cls) => `<i data-lucide="${n}" class="${cls}"></i>`;

  function renderProfile(px) {
    const p = DB().patient || {};
    ["PatientName1", "PatientName2", "PatientName3"].forEach(k => setText(px + k, p.name || "—"));
    setText(px + "PatientBed", p.bed || "—");
    setText(px + "CareLevel", p.careLevel || "尚未填寫");
    setText(px + "Supervisor", p.supervisor || "—");
    setText(px + "OnDuty", onDutyNow());
    setText(px + "Tubes", currentTubes().map(d => d.name).join("、") || "無");
    const w = openWounds();
    setText(px + "Wounds", w.length ? w.map(x => x.location).join("、") + "（未癒合）" : "無");
    setText(px + "NextVisit", p.nextVisitAt ? fmtDateTime(p.nextVisitAt) : "尚未安排");
  }

  function renderDecisionNode(px) {
    const box = $(px + "DecisionNode");
    if (!box) return;
    const n = decisionNode();
    box.innerHTML = `
      <p class="text-lg font-extrabold ${n.active ? "text-rose-600" : "text-emerald-600"}">${esc(n.title)}</p>
      <p class="text-xs text-walnut-700 mt-2 leading-relaxed">${esc(n.reason)}</p>
      ${n.suggestions.length ? `<p class="text-xs font-bold text-rose-600 mt-3">系統建議：</p>
      <ul class="mt-1.5 space-y-1.5 text-xs text-walnut-700 font-semibold">
        ${n.suggestions.map(s => `<li class="flex items-center gap-1.5">${icon("circle-check", "w-4 h-4 text-emerald-500 flex-shrink-0")}${esc(s)}</li>`).join("")}
      </ul>` : ""}`;
  }

  function renderValues(px) {
    const p = DB().patient || {};
    const prefs = p.preferences || [];
    const pb = $(px + "Prefs");
    if (pb) pb.innerHTML = prefs.length
      ? `<ul class="space-y-1.5 text-xs text-walnut-700">${prefs.map(t => `<li class="flex gap-1.5">${icon("circle-check", "w-3.5 h-3.5 text-emerald-500 flex-shrink-0 mt-px")}${esc(t)}</li>`).join("")}</ul>`
      : empty("尚未填寫（培雅可在後台設定填寫）");
    const mem = DB().familyMemories || [];
    const mb = $(px + "Memories");
    if (mb) mb.innerHTML = mem.length
      ? `<div class="space-y-2 text-xs">${mem.slice(-4).map((m, i) => `
          <div class="flex items-start gap-2"><span class="dash-avatar ${avColor(i)}">${esc((m.relation || "家")[0])}</span>
            <p class="flex-1 bg-walnut-50 text-walnut-700 rounded-xl rounded-tl-sm px-2.5 py-1.5">${esc(m.body)}<span class="block text-right text-xs text-walnut-400">— ${esc(m.relation || "家屬")}</span></p></div>`).join("")}</div>`
      : empty("目前還沒有家屬回憶");
    const ad = $(px + "AdBox");
    if (ad) ad.innerHTML = p.adSigned
      ? `<p class="text-sm font-extrabold text-emerald-600 leading-snug">已簽署<br>預立醫療決定書</p>
         <p class="text-xs text-walnut-600 mt-2">意願人：${esc(p.name || "—")}</p>
         <p class="text-xs text-walnut-600">簽署日期：${p.adSignedOn ? esc(p.adSignedOn.replace(/-/g, "/")) : "—"}</p>`
      : `<p class="text-sm font-extrabold text-walnut-500 leading-snug">尚未簽署<br>預立醫療決定書</p>
         <p class="text-xs text-walnut-600 mt-2">意願人：${esc(p.name || "—")}</p>`;
  }

  function latestDecision() {
    const list = (DB().careDecisions || []).slice().sort((a, b) => String(b.decidedAt).localeCompare(String(a.decidedAt)));
    return list[0] || null;
  }

  function renderFamily(px) {
    const members = DB().familyMembers || [];
    const dec = latestDecision();
    setText(px + "FamilyCount", `家庭成員（${members.length}）`);
    const fl = $(px + "FamilyList");
    if (fl) fl.innerHTML = members.length ? members.map((m, i) => {
      const read = dec && (dec.readBy || []).includes(m.id);
      const label = m.relation ? `${m.relation}${m.name && m.name !== m.relation ? `（${m.name}）` : ""}` : (m.name || "家屬");
      return `<li class="flex items-center gap-2"><span class="dash-avatar ${avColor(i)}">${esc((m.relation || m.name || "家")[0])}</span>
        <span class="min-w-0 truncate">${esc(label)}${m.isPrimary ? ` <span class="text-xs text-walnut-400">主要聯絡人</span>` : ""}</span>
        ${dec ? `<span class="ml-auto whitespace-nowrap font-bold ${read ? "text-emerald-600" : "text-red-500"}">${read ? "已讀" : "未讀"}</span>` : ""}</li>`;
    }).join("") : `<li class="text-walnut-400">還沒有家屬帳號</li>`;
    const db = $(px + "DecisionBox");
    if (db) db.innerHTML = dec ? `
      <p>日期：${esc(fmtDateTime(dec.decidedAt))}</p>
      <p>議題：<b>${esc(dec.topic)}</b></p>
      ${dec.result ? `<p>決策結果：<b>${esc(dec.result)}</b></p>` : ""}
      ${dec.basis ? `<p>依據：${esc(dec.basis)}</p>` : ""}` : empty("目前還沒有決策紀錄");
  }

  function renderRiskSummary(px) {
    const t = risks(0), y = risks(1);
    setText(px + "RiskScore", t.score);
    const lvEl = $(px + "RiskLevel");
    if (lvEl) { lvEl.textContent = t.label; lvEl.className = t.score >= 55 ? "text-red-500" : t.score >= 35 ? "text-amber-500" : "text-emerald-600"; }
    const delta = t.score - y.score;
    const dEl = $(px + "RiskDelta");
    if (dEl) { dEl.textContent = delta === 0 ? "持平" : `${delta > 0 ? "↑" : "↓"} ${Math.abs(delta)} 分`; dEl.className = delta > 0 ? "text-red-500" : "text-emerald-600"; }
    const arc = $(px + "RiskArc");
    if (arc) requestAnimationFrame(() => arc.setAttribute("stroke-dashoffset", String(314.16 * (1 - t.score / 100))));
    const badge = { "高": "bg-red-50 text-red-600 border-red-200", "中高": "bg-orange-50 text-orange-600 border-orange-200", "中": "bg-amber-50 text-amber-600 border-amber-200", "低": "bg-emerald-50 text-emerald-600 border-emerald-200" };
    const ic = { "高": "triangle-alert", "中高": "triangle-alert", "中": "circle-alert", "低": "circle-check" };
    const col = { "高": "text-red-500", "中高": "text-orange-500", "中": "text-amber-500", "低": "text-emerald-500" };
    const rl = $(px + "RiskList");
    if (rl) rl.innerHTML = t.risks.slice(0, 4).map(r => `
      <li class="flex items-center gap-2" title="${esc(r.why)}">
        ${icon(ic[r.level], `w-4 h-4 flex-shrink-0 ${col[r.level]}`)}
        <span class="flex-1 min-w-0"><span class="font-bold text-walnut-800">${esc(r.name)}</span><span class="block text-xs text-walnut-400 truncate">${esc(r.why)}</span></span>
        <span class="px-2.5 py-0.5 rounded-full border text-xs font-bold ${badge[r.level]}">${r.level}</span>
      </li>`).join("");
  }

  function renderKeyAlerts(px, onClickFor) {
    const al = $(px + "AlertList");
    if (!al) return;
    const list = keyAlerts();
    const tone = { red: ["text-red-500", "text-red-500"], amber: ["text-amber-500", "text-amber-600"], plum: ["text-plum-500", "text-walnut-400"], rose: ["text-rose-500", "text-walnut-400"] };
    al.innerHTML = list.length ? list.slice(0, 4).map(a => `
      <li class="flex items-center gap-2 ${onClickFor ? "cursor-pointer hover:bg-walnut-50 rounded-lg -mx-1 px-1 py-0.5" : ""}" ${onClickFor ? `onclick="${onClickFor(a)}"` : ""}>
        ${icon(a.icon, `w-4 h-4 flex-shrink-0 ${tone[a.tone][0]}`)}
        <span class="flex-1 min-w-0 truncate font-semibold text-walnut-800">${esc(a.text)}</span>
        <span class="text-xs font-mono font-bold flex-shrink-0 ${tone[a.tone][1]}">${esc(a.right)}</span>
      </li>`).join("") : `<li class="text-walnut-400">目前沒有需要注意的提醒</li>`;
  }

  // 畫面上所有寫「病人名字」的地方（class="js-patient-name"）
  function bindNames() {
    const n = (DB().patient && DB().patient.name) || "";
    document.querySelectorAll(".js-patient-name").forEach(el => { if (n) el.textContent = n; });
  }
  document.addEventListener("DOMContentLoaded", bindNames);

  // 首頁共用區塊一次畫完
  function renderDashboardCommon(px, opts) {
    refreshDisposals();
    bindNames();
    const now = new Date(), hr = now.getHours();
    setText(px + "Greeting", hr < 11 ? "早安" : hr < 18 ? "午安" : "晚安");
    setText(px + "Today", fmtDay(now));
    renderProfile(px);
    renderRiskSummary(px);
    renderKeyAlerts(px, opts && opts.alertClick);
    renderDecisionNode(px);
    renderValues(px);
    renderFamily(px);
  }

  window.CareModel = {
    ymd, parseYmd, fmtDay, fmtDateTime, esc, avg, lastNum,
    SLOT_KEYS, slotKeyByHour, onDutyNurse, onDutyNow, scheduledNurses, me, meTitle, loggedIn, supervisorName,
    calcNext, refreshDisposals, daysText, openWounds, currentTubes,
    risks, decisionNode, keyAlerts, vitalTiles, glucoseSummary, latestDecision,
    renderDashboardCommon, bindNames, renderProfile, renderValues, renderFamily, renderDecisionNode
  };
})();
