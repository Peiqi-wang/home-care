/* 共用｜畫面上的資料一律從這裡算，護理師頁、培雅頁、家屬頁共用同一套
 *
 * 之前同一件事在不同頁各算一次（甚至從別的畫面元素抄文字），兩邊常常對不起來。
 * 這個檔案只讀 CareMasterDB（沒登入＝示範資料；登入後＝資料庫載入的內容），
 * 不讀畫面上的文字，也不自己編數字。
 *
 *   CareModel.onDutyNurse(key)   排班表上那一段的護理師（沒排＝「未排班」）
 *   CareModel.onDutyNow()        現在這個時段的值班護理師
 *   CareModel.me()               正在使用這個頁面的人（培雅＝帳號名稱；護理師共用帳號、示範＝現在的值班護理師）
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
    // 護理師共用帳號：使用的人＝現在這個時段選的護理師
    if (loggedIn() && Cloud.me.role === "nurse") { const n = onDutyNow(); return n !== "未排班" ? n : (Cloud.me.display_name || ""); }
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
    return role === "nurse" && !/護理師$/.test(name) ? `${name} 護理師` : name;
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

  // ======================================================================
  // 每日數值：所有圖表、表格、風險評估共用同一份
  //   CareMasterDB.daily["2026-12-07"] = { bt, pulse, resp, spo2, bpSystolic, bpDiastolic, sugar, insulin,
  //                                        water, milk, ivf, u, s, drain }
  //   生命徵象＝當天平均（胰島素＝當天總量）；進出量＝當天加總；沒有紀錄＝null（不補 0、不造假）
  //   今天一律即時從每小時紀錄算（護理師剛存的馬上反映）
  //   CareMasterDB.dailyFrom：目前已經載入到哪一天；選更早的區間時 ensureRange 會去資料庫補抓
  // ======================================================================
  const V_KEYS = ["bt", "pulse", "resp", "spo2", "bpSystolic", "bpDiastolic", "sugar", "insulin"];
  const IO_KEYS = ["water", "milk", "ivf", "u", "s", "drain"];
  const toNum = v => { const n = parseFloat(String(v == null ? "" : v).replace(/[^0-9.\-]/g, "")); return isNaN(n) ? null : n; };
  const pureNum = v => { const t = String(v == null ? "" : v).trim(); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
  const filled = v => v != null && String(v).trim() !== "";

  // 一筆每小時紀錄 → 進出量（存資料庫和今天的統計都用這一套規則）
  const IO_ITEMS = {
    water: r => [["water", pureNum(r.water && r.water.actual)]],
    milk: r => {
      const m = r.milk || {};
      let v = pureNum(m.actual);
      if (v === null && (pureNum(m.actualDM) !== null || pureNum(m.actualLowRes) !== null)) v = (pureNum(m.actualDM) || 0) + (pureNum(m.actualLowRes) || 0);
      return [["milk", v]];
    },
    iv: r => [["ivf", toNum(r.iv && r.iv.ml)]],
    urine: r => [["urine", toNum(r.urine && r.urine.amount)]],
    stool: r => {
      const st = r.stool || {};
      const m = String(st.amount || "").match(/(\d+(?:\.\d+)?)\s*(g|c\.?c\.?|ml)/i);
      const main = m ? Number(m[1]) : pureNum(st.amount);
      return [["stool", main], ["stool", st.anal && st.anal.checked ? toNum(st.anal.amount) : null]];
    },
    drain: r => {
      const d = r.drainage || {};
      return [["drain_ptcd", pureNum(d.amount)],
        ["drain_gastric", d.gastric && d.gastric.checked ? toNum(d.gastric.amount) : null],
        ["drain_ptcd", d.ptcd && d.ptcd.checked ? toNum(d.ptcd.amount) : null]];
    }
  };
  // 資料庫 intake_output 的 kind → 每日欄位
  function ioField(kind) {
    if (kind === "water") return "water";
    if (kind === "milk" || kind === "tube_feed") return "milk";
    if (kind === "ivf") return "ivf";
    if (kind === "urine") return "u";
    if (kind === "stool") return "s";
    if (String(kind).indexOf("drain") === 0) return "drain";
    return null;
  }
  // 一天多筆量測怎麼合成一個數：胰島素加總；體溫平均到小數 1 位；其他平均取整數
  function dailyValue(k, a) {
    const sum = a.reduce((x, y) => x + y, 0);
    if (k === "insulin") return Math.round(sum * 10) / 10;
    const m = sum / a.length;
    return k === "bt" ? Math.round(m * 10) / 10 : Math.round(m);
  }
  const blankDay = () => { const o = {}; V_KEYS.concat(IO_KEYS).forEach(k => o[k] = null); return o; };

  // 今天：從每小時紀錄算
  function todayStats() {
    const out = blankDay(), vals = {};
    V_KEYS.forEach(k => vals[k] = []);
    const recs = DB().hourlyRecords || {};
    const addIo = (f, v) => { if (v == null || v < 0) return; out[f] = (out[f] || 0) + v; };
    for (let i = 0; i < 24; i++) {
      const r = recs[pad(i)];
      if (!r) continue;
      const v = r.vitals || {};
      if (filled(v.execTime) || [v.bt, v.hr, v.rr, v.spo2, v.bp].some(filled)) {
        const bp = String(v.bp || "").split("/");
        [["bt", v.bt], ["pulse", v.hr], ["resp", v.rr], ["spo2", v.spo2], ["bpSystolic", bp[0]], ["bpDiastolic", bp[1]]]
          .forEach(([k, x]) => { const n = toNum(x); if (n != null) vals[k].push(n); });
      }
      const g = r.glucose || {};
      const sg = toNum(g.sugar); if (sg != null) vals.sugar.push(sg);
      const ins = toNum(g.insulin); if (ins != null) vals.insulin.push(ins);
      Object.keys(IO_ITEMS).forEach(item => IO_ITEMS[item](r).forEach(([kind, n]) => addIo(ioField(kind), n)));
    }
    V_KEYS.forEach(k => {
      const a = vals[k];
      if (!a.length) return;
      out[k] = dailyValue(k, a);
    });
    return out;
  }

  // 示範資料的引流只寫在歷史紀錄文字裡（「50 c.c.」），從文字取數字
  function drainFromHistory(ds) {
    let sum = 0, any = false;
    ((DB().historyByDate || {})[ds] || []).filter(e => e.itemKey === "drain")
      .forEach(e => String(e.content || "").replace(/(\d+(?:\.\d+)?)\s*c\.c\./g, (m, n) => { sum += Number(n); any = true; return m; }));
    return any ? sum : null;
  }

  // 某一天的數值（沒有紀錄＝null）
  function dayStats(ds) {
    if (ds === ymd(new Date())) return todayStats();
    const d = (DB().daily || {})[ds];
    const out = Object.assign(blankDay(), d || {});
    if (out.drain == null) out.drain = drainFromHistory(ds);
    return out;
  }
  const hasVitals = d => V_KEYS.some(k => d[k] != null);
  const hasIO = d => IO_KEYS.some(k => d[k] != null && d[k] > 0);
  const intakeOf = r => (r.water || 0) + (r.milk || 0) + (r.ivf || 0);
  const outputOf = r => (r.u || 0) + (r.s || 0) + (r.drain || 0);
  const recorded = r => hasIO(r);

  // 起迄日期（含）每一天一筆：[{ date, label, ...數值 }]，由舊到新
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function range(start, end) {
    const out = [];
    let cur = parseYmd(start); const last = parseYmd(end);
    if (!cur || !last) return out;
    let guard = 0;
    while (cur <= last && guard++ < 1200) {
      const ds = ymd(cur);
      out.push(Object.assign({ date: ds, label: `${cur.getMonth() + 1}/${pad(cur.getDate())}` }, dayStats(ds)));
      cur = addDays(cur, 1);
    }
    return out;
  }
  // 近 n 天（含今天），offset = 往前移幾天
  function lastDays(n, offset) {
    const end = addDays(todayDate(), -(offset || 0));
    return range(ymd(addDays(end, -(n - 1))), ymd(end));
  }
  // 選的區間比目前載入的還早：登入模式去資料庫補抓；示範模式就只有示範資料
  async function ensureRange(start) {
    const from = DB().dailyFrom;
    if (!start || (from && start >= from)) return false;
    if (window.Cloud && typeof Cloud.loadHistoryRange === "function" && loggedIn()) {
      try { await Cloud.loadHistoryRange(start); return true; } catch (e) { console.warn("[range] 補抓失敗", e); }
    }
    return false;
  }

  function openWounds() { return (DB().wounds || []).filter(w => w.status !== "已癒合"); }
  function currentTubes() { return (DB().disposals || []).filter(d => ["尿管", "鼻胃管", "造口", "PICC"].includes(d.name)); }

  // ---------- 風險評估（規則加權，示意，不是醫療診斷） ----------
  // offset = 1 代表往前一天的資料視窗，用來算「較昨日」
  function risks(offset) {
    offset = offset || 0;
    const d7 = lastDays(7, offset), d3 = d7.slice(-3);
    const col = k => d7.map(d => d[k]);
    const hasCatheter = (DB().disposals || []).some(d => d.name === "尿管");
    const wounds = openWounds();
    const sugarAvg = avg(col("sugar"));
    const sysAvg = avg(col("bpSystolic"));
    const pulseAvg = avg(col("pulse"));
    const io3 = d3.filter(recorded);
    const inAvg = avg(io3.map(intakeOf)), outAvg = avg(io3.map(outputOf));
    const milk7 = d7.filter(recorded);
    const milkAvg = avg(milk7.map(r => r.milk || 0));
    const lv = p => p >= 75 ? "高" : p >= 55 ? "中高" : p >= 35 ? "中" : "低";
    const out = [];
    out.push({ key: "uti", icon: "bug", name: "泌尿道感染風險", p: (hasCatheter ? 55 : 15) + (wounds.length ? 10 : 0) + (pulseAvg > 85 ? 10 : 0),
      why: hasCatheter ? "尿管留置中" : "目前沒有尿管" });
    out.push({ key: "wound", icon: "bandage", name: "壓傷／傷口惡化風險", p: 20 + wounds.length * 20,
      why: wounds.length ? `${wounds.map(w => w.location).join("、")} 未癒合` : "目前沒有未癒合的傷口" });
    out.push({ key: "dehydration", icon: "droplet", name: "脫水風險", p: inAvg == null ? 20 : 25 + (inAvg < outAvg ? 25 : 0) + (sysAvg != null && sysAvg < 105 ? 10 : 0),
      why: inAvg == null ? "近 3 日沒有攝取／排出紀錄" : `近 3 日平均 入 ${Math.round(inAvg)}／出 ${Math.round(outAvg)} c.c.` });
    out.push({ key: "glucose", icon: "droplets", name: "血糖控制不佳風險", p: sugarAvg == null ? 20 : 20 + (sugarAvg > 140 ? 30 : sugarAvg > 130 ? 18 : 0),
      why: sugarAvg == null ? "近 7 日沒有血糖紀錄" : `近 7 日平均 ${Math.round(sugarAvg)} mg/dL` });
    out.push({ key: "nutrition", icon: "milk", name: "營養攝取不足風險", p: milkAvg == null ? 20 : 20 + (milkAvg < 300 ? 25 : 0),
      why: milkAvg == null ? "近 7 日沒有牛奶紀錄" : `近 7 日牛奶平均 ${Math.round(milkAvg)} c.c.` });
    out.forEach(r => { r.p = Math.min(95, r.p); r.level = lv(r.p); });
    out.sort((a, b) => b.p - a.p);
    const score = Math.min(98, Math.round(out.slice(0, 3).reduce((t, r) => t + r.p, 0) / 3 + wounds.length * 4 + (hasCatheter ? 4 : 0)));
    const label = score >= 75 ? "高風險" : score >= 55 ? "中高風險" : score >= 35 ? "中風險" : "低風險";
    return { risks: out, score, label };
  }

  // ---------- AI 健康判斷：看近 3 天的生理數據有沒有超出範圍，加上中高以上的風險，列出該注意什麼、該做什麼 ----------
  // 每種風險對應的照護建議（示意，不是醫療診斷）
  const RISK_ADVICE = {
    uti: "觀察尿液顏色、混濁、異味，每班量體溫",
    wound: "每 2 小時翻身減壓，依時換藥並記錄傷口大小",
    dehydration: "記錄每次喝水量，入量少於出量時增加水分",
    glucose: "依醫囑監測血糖，連續偏高通知醫師",
    nutrition: "記錄每餐牛奶量，持續偏少諮詢營養師"
  };
  // 生理數據的提醒範圍：[欄位, 名稱, 單位, 偏高, 偏低, 偏高時的建議, 偏低時的建議]
  const VITAL_LIMITS = [
    ["bt", "體溫", "°C", 38, 35.5, "發燒：每 4 小時複量體溫，留意感染來源", "體溫偏低：保暖後 1 小時複量"],
    ["pulse", "心率", "次/分", 100, 50, "心跳偏快：休息後複量，留意發燒、脫水", "心跳偏慢：複量並留意意識狀況"],
    ["resp", "呼吸", "次/分", 24, 10, "呼吸偏快：留意痰液、血氧，必要時抽痰", "呼吸偏慢：留意意識狀況"],
    ["spo2", "血氧", "%", null, 94, "", "血氧偏低：調整姿勢、抽痰後複量，持續偏低通知醫師"],
    ["bpSystolic", "收縮壓", "mmHg", 160, 90, "血壓偏高：休息 15 分鐘後複量", "血壓偏低：留意頭暈、入量是否不足"],
    ["sugar", "血糖", "mg/dL", 200, 70, "血糖過高：依醫囑處理並通知醫師", "血糖過低：依低血糖處置並 15 分鐘後複測"]
  ];
  function vitalFlags() {
    const days = lastDays(3, 0);
    const out = [];
    VITAL_LIMITS.forEach(([k, name, unit, hi, lo, hiTip, loTip]) => {
      const vals = days.map(d => d[k]).filter(v => typeof v === "number" && !isNaN(v));
      if (!vals.length) return;
      const max = Math.max(...vals), min = Math.min(...vals);
      if (hi != null && max >= hi) out.push({ text: `${name}偏高（${Math.round(max * 10) / 10} ${unit}）`, tip: hiTip });
      else if (lo != null && min < lo) out.push({ text: `${name}偏低（${Math.round(min * 10) / 10} ${unit}）`, tip: loTip });
    });
    return out;
  }
  function decisionNode() {
    const flags = vitalFlags();
    const r = risks(0).risks.filter(x => x.level === "高" || x.level === "中高");
    if (!flags.length && !r.length) return { active: false, title: "近 3 天生理數據穩定", reason: "體溫、心率、呼吸、血氧、血壓、血糖都在一般範圍內，持續照常紀錄即可。", suggestions: [] };
    const parts = flags.map(f => f.text).concat(r.map(x => `${x.name.replace(/風險$/, "")}（${x.why}）`));
    const suggestions = flags.map(f => f.tip).concat(r.map(x => RISK_ADVICE[x.key]).filter(Boolean));
    return {
      active: true,
      title: flags.length ? "生理數據有異常，需要留意" : "有中高以上的生病風險，需要留意",
      reason: `${parts.join("、")}。`,
      suggestions: [...new Set(suggestions)].slice(0, 5)
    };
  }

  // ---------- 近期關鍵提醒：管路兩天內到期、今天交辦、未癒合傷口 ----------
  function keyAlerts() {
    refreshDisposals();
    const today = ymd(new Date());
    const out = [];
    const md = v => (v ? String(v).slice(5).replace("-", "/") : "");
    (DB().disposals || []).filter(d => typeof d.daysLeft === "number" && d.daysLeft <= 2).sort((a, b) => a.daysLeft - b.daysLeft)
      .forEach(d => out.push({ kind: "disposal", icon: "calendar-clock", tone: d.daysLeft < 0 ? "red" : "amber",
        text: `${d.name}${d.verb || "更換"}`, sub: [d.lastDate ? `上次 ${md(d.lastDate)}` : "", d.cycle || ""].filter(Boolean).join("・"), right: daysText(d) }));
    (DB().todayTasks || []).filter(t => !t.done && (t.date || today) === today)
      .forEach(t => out.push({ kind: "task", icon: "clipboard-list", tone: "plum", text: t.title, sub: "培雅交辦・今天要完成", right: t.time || "今天" }));
    openWounds().forEach(w => {
      const last = (w.history || [])[0];
      out.push({ kind: "wound", icon: "bandage", tone: "rose", text: `${w.location}傷口`,
        sub: [w.createdDate ? `發現 ${md(w.createdDate)}` : "", last ? `上次換藥 ${md(last.date)}` : "還沒有換藥紀錄"].filter(Boolean).join("・"), right: "未癒合" });
    });
    return out;
  }

  // ======================================================================
  // 時間區間選擇器：每張圖、每個表都用同一個
  //   CareModel.rangePicker("容器 id", { presets: ["day","7","30","90","180","custom"], value: "7",
  //                                      arrows: true, tone: "honey" | "plum", onChange: r => {...} })
  //   r = { key, start, end, days, offset }；選到還沒載入的日期會先去資料庫補抓再呼叫 onChange
  //   每個選擇器記住上次選的區間（同一個分頁工作階段內）
  // ======================================================================
  const RANGE_LABEL = { day: "今日", "7": "7 天", "14": "14 天", "30": "30 天", "90": "3 個月", "180": "半年", "365": "1 年", custom: "自訂" };
  function rangeBounds(key, offset, custom) {
    offset = offset || 0;
    if (key === "custom") {
      if (!custom || !custom.start || !custom.end) return null;
      const a = parseYmd(custom.start), b = parseYmd(custom.end);
      const days = Math.round((b - a) / 86400000) + 1;
      return { key, start: custom.start, end: custom.end, days, offset: 0 };
    }
    const days = key === "day" ? 1 : Number(key) || 7;
    const end = addDays(todayDate(), -offset * days);
    return { key, start: ymd(addDays(end, -(days - 1))), end: ymd(end), days, offset };
  }
  const fmtShort = ds => { const d = parseYmd(ds); return d ? `${d.getMonth() + 1}/${d.getDate()}` : ""; };
  function rangeText(r) {
    if (!r) return "請選擇起迄日期";
    if (r.start === r.end) return `${r.start.replace(/-/g, "/")}${r.end === ymd(new Date()) ? "（今天）" : ""}`;
    return `${r.start.replace(/-/g, "/")} ～ ${fmtShort(r.end)}`;
  }
  const pickers = {};
  function rangePicker(id, opts) {
    const box = typeof id === "string" ? $(id) : id;
    if (!box) return null;
    const key = typeof id === "string" ? id : (box.id || "range");
    const o = Object.assign({ presets: ["day", "7", "30", "90", "180", "custom"], value: "7", arrows: true, tone: "honey" }, opts || {});
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem("range:" + key) || "null"); } catch (e) {}
    const st = { key: (saved && o.presets.includes(saved.key)) ? saved.key : o.value, offset: 0,
      custom: (saved && saved.custom) || { start: ymd(addDays(todayDate(), -29)), end: ymd(new Date()) } };
    const on = o.tone === "plum" ? "bg-plum-600 text-white border-plum-600" : "bg-honey-600 text-white border-honey-600";
    const off = "bg-white text-walnut-600 border-walnut-200 hover:border-walnut-400";
    const todayStr = ymd(new Date());
    box.innerHTML = `
      <div class="flex flex-wrap items-center gap-1.5 text-xs">
        <div class="flex flex-wrap gap-1" data-r="btns">${o.presets.map(p => `<button type="button" data-k="${p}" class="px-2.5 py-1 rounded-lg border font-bold whitespace-nowrap transition-colors">${RANGE_LABEL[p] || p + " 天"}</button>`).join("")}</div>
        <div data-r="custom" class="hidden flex-wrap items-center gap-1">
          <input type="date" data-r="cs" max="${todayStr}" class="px-1 py-0.5 border border-walnut-300 rounded-lg font-mono">
          <span class="text-walnut-400">～</span>
          <input type="date" data-r="ce" max="${todayStr}" class="px-1 py-0.5 border border-walnut-300 rounded-lg font-mono">
          <button type="button" data-r="apply" class="px-2.5 py-1 rounded-lg ${on} border font-bold">套用</button>
          <span data-r="err" class="text-red-600 font-bold empty:hidden"></span>
        </div>
        ${o.arrows ? `<div class="flex items-center gap-1" data-r="nav">
          <button type="button" data-nav="-1" class="w-7 h-7 rounded-lg border border-walnut-200 text-walnut-500 hover:border-walnut-400 font-bold" title="往前">‹</button>
          <span data-r="label" class="font-mono font-bold text-walnut-700 min-w-[8.5rem] text-center"></span>
          <button type="button" data-nav="1" class="w-7 h-7 rounded-lg border border-walnut-200 text-walnut-500 hover:border-walnut-400 font-bold" title="往後">›</button>
        </div>` : `<span data-r="label" class="font-mono font-bold text-walnut-500"></span>`}
        <span data-r="loading" class="hidden text-walnut-400">載入中…</span>
      </div>
`;
    const q = sel => box.querySelector(`[data-r="${sel}"]`);
    let seq = 0;
    async function fire() {
      const r = rangeBounds(st.key, st.offset, st.custom);
      box.querySelectorAll("[data-k]").forEach(b => { b.className = `px-2.5 py-1 rounded-lg border font-bold whitespace-nowrap transition-colors ${b.dataset.k === st.key ? on : off}`; });
      q("custom").classList.toggle("hidden", st.key !== "custom");
      q("custom").classList.toggle("flex", st.key === "custom");
      const nav = q("nav"); if (nav) nav.classList.toggle("hidden", st.key === "custom");   // 自訂時日期欄接在按鈕右邊，不留左右箭頭的空位
      q("label").textContent = rangeText(r);
      q("cs").value = st.custom.start; q("ce").value = st.custom.end;
      try { sessionStorage.setItem("range:" + key, JSON.stringify({ key: st.key, custom: st.custom })); } catch (e) {}
      if (!r) return;
      const my = ++seq;
      q("loading").classList.remove("hidden");
      await ensureRange(r.start);
      q("loading").classList.add("hidden");
      if (my !== seq) return;
      try { o.onChange && o.onChange(r); } catch (e) { console.error(e); }
    }
    box.querySelectorAll("[data-k]").forEach(b => b.addEventListener("click", () => { st.key = b.dataset.k; st.offset = 0; fire(); }));
    box.querySelectorAll("[data-nav]").forEach(b => b.addEventListener("click", () => {
      const next = st.offset - Number(b.dataset.nav);
      if (next < 0) { if (typeof window.showToast === "function") showToast("已經是最新的資料"); return; }
      st.offset = next; fire();
    }));
    q("apply").addEventListener("click", () => {
      const a = q("cs").value, b = q("ce").value;
      const err = q("err");
      if (!a || !b) { err.textContent = "請選開始和結束日期"; return; }
      if (a > b) { err.textContent = "開始日期不能晚於結束日期"; return; }
      if (b > todayStr) { err.textContent = "結束日期不能超過今天"; return; }
      if ((parseYmd(b) - parseYmd(a)) / 86400000 > 1100) { err.textContent = "一次最多看 3 年"; return; }
      err.textContent = ""; st.custom = { start: a, end: b }; fire();
    });
    const ctl = { get: () => rangeBounds(st.key, st.offset, st.custom), refresh: fire };
    pickers[key] = ctl;
    fire();
    return ctl;
  }

  // ---------- 血糖摘要：沒資料時不顯示 -Infinity ----------
  //   不給區間＝今天每小時；給區間 { start, end } ＝區間內每天的平均
  function glucoseSummary(r) {
    let s = [], at = [], insulin = 0;
    const today = ymd(new Date());
    if (!r || (r.key === "day" && r.end === today)) {
      const cd = DB().chartData || {};
      (cd.sugar || []).forEach((x, i) => { if (typeof x === "number") { s.push(x); at.push((cd.hours || [])[i] || ""); } });
      insulin = (cd.insulin || []).filter(x => typeof x === "number").reduce((a, b) => a + b, 0);
    } else {
      range(r.start, r.end).forEach(d => {
        if (typeof d.sugar === "number") { s.push(d.sugar); at.push(d.label); }
        if (typeof d.insulin === "number") insulin += d.insulin;
      });
    }
    if (!s.length) return { has: false, insulin };
    const max = Math.max(...s);
    return { has: true, max, min: Math.min(...s), avg: Math.round(s.reduce((a, b) => a + b, 0) / s.length),
      count: s.length, high: s.filter(x => x >= 140).length, low: s.filter(x => x <= 70).length,
      maxAt: at[s.indexOf(max)] || "", insulin };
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
    // 返診時間已經過了：提醒培雅更新
    const past = p.nextVisitAt && new Date(p.nextVisitAt) < new Date();
    setText(px + "NextVisit", p.nextVisitAt ? fmtDateTime(p.nextVisitAt) + (past ? "（已過，請更新）" : "") : "尚未安排");
  }

  function renderDecisionNode(px) {
    const box = $(px + "DecisionNode");
    if (!box) return;
    const n = decisionNode();
    box.innerHTML = `
      <p class="text-lg font-extrabold ${n.active ? "text-rose-600" : "text-emerald-600"}">${esc(n.title)}</p>
      <p class="text-xs text-walnut-700 mt-2 leading-relaxed">${esc(n.reason)}</p>
      ${n.suggestions.length ? `<p class="text-xs font-bold text-rose-600 mt-3">建議怎麼做：</p>
      <ul class="mt-1.5 space-y-1.5 text-xs text-walnut-700 font-semibold">
        ${n.suggestions.map(s => `<li class="flex items-center gap-1.5">${icon("circle-check", "w-4 h-4 text-emerald-500 flex-shrink-0")}${esc(s)}</li>`).join("")}
      </ul>` : ""}`;
  }

  // 「和培雅／護理師討論」：只打開聊天室，不帶入任何文字
  function discussDecision(px) {
    const nurse = px === "dash";
    const drawer = $(nurse ? "chatDrawer" : "peiyaChatDrawer");
    const toggle = window[nurse ? "toggleChatDrawer" : "togglePeiyaChatDrawer"];
    if (drawer && drawer.classList.contains("hidden") && typeof toggle === "function") toggle();
    const input = $(nurse ? "chatInput" : "peiyaChatInput");
    if (input) input.focus();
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
    // 每種顏色：[底色和框, 圖示底色, 右邊標籤]
    const tone = {
      red: ["bg-red-50/70 border-red-100", "bg-red-100 text-red-600", "bg-red-100 text-red-700"],
      amber: ["bg-amber-50/70 border-amber-100", "bg-amber-100 text-amber-600", "bg-amber-100 text-amber-700"],
      plum: ["bg-plum-50/70 border-plum-100", "bg-plum-100 text-plum-600", "bg-plum-100 text-plum-700"],
      rose: ["bg-rose-50/60 border-rose-100", "bg-rose-100 text-rose-600", "bg-rose-100 text-rose-700"]
    };
    // 上面一排小計：逾期幾項、快到期幾項、交辦幾項、傷口幾處
    const count = f => list.filter(f).length;
    const chips = [
      [count(a => a.tone === "red"), "逾期", "bg-red-100 text-red-700"],
      [count(a => a.kind === "disposal" && a.tone === "amber"), "快到期", "bg-amber-100 text-amber-700"],
      [count(a => a.kind === "task"), "交辦", "bg-plum-100 text-plum-700"],
      [count(a => a.kind === "wound"), "傷口", "bg-rose-100 text-rose-700"]
    ].filter(c => c[0]);
    const head = $(px + "AlertChips");
    if (head) head.innerHTML = chips.map(([n, t, c]) => `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${c}">${t} ${n}</span>`).join("");
    const MAX = 5;
    al.innerHTML = list.length ? list.slice(0, MAX).map(a => `
      <li class="flex items-center gap-3 rounded-xl border px-3 py-2 ${tone[a.tone][0]} ${onClickFor ? "cursor-pointer hover:brightness-[.98] transition" : ""}" ${onClickFor ? `onclick="${onClickFor(a)}"` : ""}>
        <span class="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${tone[a.tone][1]}">${icon(a.icon, "w-4 h-4")}</span>
        <span class="flex-1 min-w-0">
          <span class="block truncate text-sm font-bold text-walnut-800">${esc(a.text)}</span>
          ${a.sub ? `<span class="block truncate text-xs text-walnut-500">${esc(a.sub)}</span>` : ""}
        </span>
        <span class="text-xs font-bold px-2 py-1 rounded-lg whitespace-nowrap flex-shrink-0 ${tone[a.tone][2]}">${esc(a.right)}</span>
      </li>`).join("") + (list.length > MAX ? `<li class="text-xs text-walnut-400 text-center">還有 ${list.length - MAX} 項</li>` : "")
      : `<li class="flex flex-col items-center justify-center text-center py-8 text-walnut-400">
          <span class="w-12 h-12 rounded-full bg-emerald-50 text-emerald-500 flex items-center justify-center mb-2">${icon("check", "w-6 h-6")}</span>
          <span class="text-sm font-bold text-emerald-600">目前沒有需要注意的提醒</span>
          <span class="text-xs mt-0.5">管路、交辦、傷口都沒有待處理的事</span>
        </li>`;
    if (window.lucide) lucide.createIcons();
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
  }

  window.CareModel = {
    ymd, parseYmd, fmtDay, fmtDateTime, esc, avg, lastNum,
    SLOT_KEYS, slotKeyByHour, onDutyNurse, onDutyNow, scheduledNurses, me, meTitle, loggedIn, supervisorName,
    calcNext, refreshDisposals, daysText, openWounds, currentTubes,
    risks, decisionNode, keyAlerts, glucoseSummary,
    V_KEYS, IO_KEYS, IO_ITEMS, dailyValue, ioField, toNum, pureNum, dayStats, todayStats, range, lastDays, ensureRange, addDays, todayDate,
    hasVitals, hasIO, intakeOf, outputOf, rangePicker, rangeBounds,
    renderDashboardCommon, bindNames, renderProfile, renderDecisionNode, discussDecision
  };
})();
