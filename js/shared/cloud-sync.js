/* ==========================================================================
   安心居家照護 — 雲端資料層（Supabase）
   載入順序：supabase-js → demo-data.js → js/shared/cloud-sync.js → 頁面自己的 <script>

   ・沒有登入：維持「示範模式」，畫面用 demo-data.js 的假資料，重新整理就回到原狀
   ・已登入  ：頁面開始前先從資料庫載入真實資料，蓋掉 demo-data.js 的假資料；
               之後每隔 1 秒比對一次資料，有變動就寫回資料庫（存檔按鈕按下時立即寫）

   目前已接上資料庫的項目：
     每小時照護紀錄（20 項）、歷史紀錄、生命徵象圖表、每日 I/O 總表、
     今日待辦／培雅指定任務、交班紀錄、固定處置（換管）、照護指引、後台設定
   尚未接上（仍為示範資料、重新整理會還原）：
     排班表、採購清單、聊天室、AI 訓練規則、傷口塗藥歷程
   ========================================================================== */
(function () {
  "use strict";

  const CONFIG = {
    url: "https://gdtraptwrjsmkceulvpi.supabase.co",
    key: "sb_publishable_dZoDjxFyfBdX_bQego9wWA_jaCbwVTo"
  };
  const AUTH_STORAGE_KEY = "sb-gdtraptwrjsmkceulvpi-auth-token";
  const PAGE = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  const IS_FRAME = window.parent !== window;

  const Cloud = window.Cloud = {
    enabled: false,
    sb: null,
    me: null,          // { id, display_name, role }
    patient: null,     // patients 列
    ready: Promise.resolve(),
    lastError: null
  };

  const hasLib = !!(window.supabase && window.supabase.createClient);
  if (hasLib) {
    Cloud.sb = window.supabase.createClient(CONFIG.url, CONFIG.key, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: AUTH_STORAGE_KEY }
    });
  }

  let hasStoredSession = false;
  try { hasStoredSession = !!localStorage.getItem(AUTH_STORAGE_KEY); } catch (e) {}

  // ---------------- 示範模式：沒有登入就什麼都不做，只顯示提示條 ----------------
  if (!hasLib || !hasStoredSession) {
    if (!IS_FRAME && (PAGE === "nurse.html" || PAGE === "peiya.html")) {
      document.addEventListener("DOMContentLoaded", () => showDemoBanner(!hasLib));
    }
    return;
  }

  Cloud.enabled = true;

  // ---------------- 載入中：先把畫面藏起來，資料到了才顯示 ----------------
  const style = document.createElement("style");
  style.textContent = `
    html.cloud-loading body { visibility: hidden; }
    html.cloud-loading::after { content: "正在載入雲端資料…"; position: fixed; inset: 0; display: flex;
      align-items: center; justify-content: center; font: 600 15px system-ui, sans-serif; color: #5B4636; background: #FBF7F2; }
    .cloud-pill { position: fixed; z-index: 9999; left: 50%; transform: translateX(-50%); bottom: 10px; white-space: nowrap; padding: 6px 12px; border-radius: 9999px;
      font: 600 12px system-ui, sans-serif; box-shadow: 0 4px 14px rgba(0,0,0,.15); transition: opacity .3s; }
    .cloud-pill.ok { background: #ECFDF5; color: #047857; } .cloud-pill.saving { background: #EFF6FF; color: #1D4ED8; }
    .cloud-pill.err { background: #FEF2F2; color: #B91C1C; }`;
  document.head.appendChild(style);
  document.documentElement.classList.add("cloud-loading");

  // ---------------- 頁面的 DOMContentLoaded 先排隊，等雲端資料載入完再執行 ----------------
  const queued = [];
  let released = false;
  const origAdd = document.addEventListener.bind(document);
  document.addEventListener = function (type, fn, opts) {
    if (type === "DOMContentLoaded" && !released) { queued.push(fn); return; }
    return origAdd(type, fn, opts);
  };
  const domReady = new Promise(r => origAdd("DOMContentLoaded", r));

  // 雲端資料載完了，把剛剛排隊的頁面初始化放行
  function release() {
    released = true;
    document.addEventListener = origAdd;
    installPageHooks();
    queued.forEach(fn => { try { fn.call(document, new Event("DOMContentLoaded")); } catch (e) { console.error(e); } });
    document.documentElement.classList.remove("cloud-loading");
    takeSnapshots();
    setInterval(tick, 1000);
    origAdd("visibilitychange", () => { if (document.visibilityState === "hidden") tick(); });
    subscribeRealtime();
    if (!IS_FRAME) setPill("ok", `雲端同步中・${Cloud.me.display_name}`);
  }

  Cloud.ready = (async () => {
    try {
      const { data: { session } } = await Cloud.sb.auth.getSession();
      if (!session) return goLogin("登入已過期，請重新登入");
      const uid = session.user.id;
      const prof = await q(Cloud.sb.from("profiles").select("id, display_name, role, title").eq("id", uid).maybeSingle());
      if (!prof) return goLogin("找不到帳號資料");
      Cloud.me = prof;
      if (prof.role === "pending") return goLogin("帳號尚未開通，請管理者指定角色");
      if (PAGE === "peiya.html" && prof.role !== "admin") { location.replace("nurse.html"); return; }
      if (PAGE === "nurse.html" && prof.role === "family") { location.replace("family.html"); return; }

      const pats = await q(Cloud.sb.from("patients").select("*").is("archived_at", null).order("created_at").limit(1));
      if (!pats.length) throw new Error("目前沒有可存取的病人資料（請管理者先建立病人資料，或把你指派給病人）");
      Cloud.patient = pats[0];

      await loadAll();
    } catch (e) {
      console.error(e);
      Cloud.lastError = e;
      await domReady;
      document.documentElement.classList.remove("cloud-loading");
      document.body.innerHTML = `<div style="max-width:520px;margin:15vh auto;padding:24px;font:15px/1.7 system-ui,sans-serif;color:#5B4636">
        <h2 style="font-size:18px;font-weight:800;margin-bottom:8px">無法載入雲端資料</h2>
        <p>${esc(e.message || e)}</p>
        <p style="margin-top:16px"><a href="login.html" style="color:#2563EB;font-weight:700">重新登入</a>
        <a href="#" onclick="Cloud.signOut();return false" style="color:#B91C1C;font-weight:700">登出</a></p></div>`;
      return;
    }
    await domReady;
    release();
  })();

  /* ======================================================================
     共用小工具
     ====================================================================== */
  async function q(builder) {
    const { data, error } = await builder;
    if (error) throw new Error(error.message);
    return data;
  }
  // 小工具：轉義、補零、日期字串、判斷 uuid、深拷貝、時段轉時間
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  const pad = n => String(n).padStart(2, "0");
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayStr = () => ymd(new Date());
  const isUuid = s => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ""));
  const clone = o => JSON.parse(JSON.stringify(o === undefined ? null : o));
  const slotIso = (dateStr, hh) => new Date(`${dateStr}T${hh}:00:00`).toISOString();
  const dayStartIso = (offsetDays) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offsetDays); return d.toISOString(); };
  // 從「120 c.c.」這種字串抓出數字
  function num(v) {
    if (v === null || v === undefined) return null;
    const m = String(v).match(/-?\d+(\.\d+)?/);
    return m ? Number(m[0]) : null;
  }
  // 只接受純數字；時間轉成幾點幾分
  function pureNum(v) { const s = String(v == null ? "" : v).trim(); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null; }
  function localHm(iso) { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }

  // 沒登入或登入過期，送回登入頁
  function goLogin(msg) {
    try { sessionStorage.setItem("login_msg", msg || ""); } catch (e) {}
    if (IS_FRAME) return;
    location.replace(`login.html?next=${encodeURIComponent(PAGE)}`);
  }

  Cloud.signOut = async function () {
    try { await tick(); } catch (e) {}
    try { await Cloud.sb.auth.signOut(); } catch (e) {}
    try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (e) {}
    location.href = "login.html";
  };

  let pillTimer = null;
  // 畫面下方的小膠囊，顯示雲端儲存狀態
  function setPill(kind, text) {
    if (IS_FRAME) return;
    let el = document.getElementById("cloudPill");
    if (!el) { el = document.createElement("div"); el.id = "cloudPill"; document.body && document.body.appendChild(el); }
    el.className = `cloud-pill ${kind}`;
    el.textContent = (kind === "ok" ? "☁️ " : kind === "saving" ? "⏳ " : "⚠️ ") + text;
    el.style.opacity = "1";
    clearTimeout(pillTimer);
    if (kind === "ok") pillTimer = setTimeout(() => { el.style.opacity = "0.55"; }, 2500);
  }
  // 借用頁面自己的提示框
  function toast(msg) { try { if (typeof window.showToast === "function") window.showToast(msg); } catch (e) {} }

  // 沒登入時顯示「示範模式」提示
  function showDemoBanner(libFailed) {
    const bar = document.createElement("div");
    bar.style.cssText = "position:fixed;z-index:9999;left:50%;bottom:12px;transform:translateX(-50%);background:#FFFBEB;color:#92400E;border:1px solid #FCD34D;border-radius:9999px;padding:6px 14px;font:600 12px system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.12);white-space:nowrap";
    bar.innerHTML = libFailed
      ? "⚠️ 無法連線雲端，目前為示範模式（資料不會儲存）"
      : `示範模式・資料不會儲存　<a href="login.html?next=${PAGE}" style="color:#1D4ED8;text-decoration:underline">登入使用正式資料</a>`;
    document.body.appendChild(bar);
  }

  /* ======================================================================
     每小時照護紀錄：欄位對照
     ====================================================================== */
  const ITEM_FIELDS = {
    water: ["water"], milk: ["milk"], iv: ["iv"], meds: ["meds"], sugar: ["glucose"], vitals: ["vitals"],
    urine: ["urine"], stool: ["stool"], drain: ["drainage"], turn: ["turn"], clean: ["clean"], wounds: ["wounds"],
    mental: ["mental"], sleep: ["sleep"], belly: ["belly"], procMassage: ["procMassage"], edema: ["edema"],
    chest: ["chest"], symptoms: ["symptoms"], note: ["note", "noteMeta"],
    _hour: ["isCompleted", "peiyaNotice"]          // 時段本身的狀態（已完成、培雅指定提示）
  };
  const ITEM_KEYS = Object.keys(ITEM_FIELDS);
  const KEEP_KEYS = new Set(["hour", "plan", "planDM", "planLowRes", "isRegular", "time"]);

  // 把 demo-data.js 的示範內容清空，只留下「常規設定」（固定時段、常規量）
  function blankValue(v, key) {
    if (KEEP_KEYS.has(key)) return v;
    if (Array.isArray(v)) return [];
    if (v === null || v === undefined) return v;
    if (typeof v === "object") { const o = {}; Object.keys(v).forEach(k => { o[k] = blankValue(v[k], k); }); return o; }
    if (typeof v === "string") return "";
    if (typeof v === "number") return null;
    if (typeof v === "boolean") return false;
    return v;
  }
  // 把示範用的假資料清空，等一下用雲端的填
  function blankHourRecords() {
    const H = CareMasterDB.hourlyRecords;
    Object.keys(H).forEach(h => {
      const b = blankValue(H[h], "");
      b.hour = h;
      b.isCompleted = false;
      b.peiyaNotice = null;
      ["water", "milk", "iv", "meds"].forEach(f => { if (b[f]) { b[f].peiyaAssigned = null; b[f].peiyaAssignedAt = null; } });
      H[h] = b;
    });
  }
  // 把某個照護項目目前的內容記下來，之後比對有沒有改
  function itemSnapshot(rec, itemKey) {
    const o = {};
    ITEM_FIELDS[itemKey].forEach(f => { o[f] = rec[f] === undefined ? null : rec[f]; });
    return JSON.stringify(o);
  }
  // 把雲端讀到的資料塞回該時段
  function applyItem(rec, itemKey, data) {
    ITEM_FIELDS[itemKey].forEach(f => {
      if (!(f in data)) return;
      const v = clone(data[f]);
      if (v && typeof v === "object" && !Array.isArray(v) && rec[f] && typeof rec[f] === "object") rec[f] = Object.assign(rec[f], v);
      else rec[f] = v;
    });
  }

  /* ======================================================================
     載入全部資料
     ====================================================================== */
  const PID = () => Cloud.patient.id;
  const profileName = {};   // uuid → 顯示名稱
  const care = { rowByKey: {} };   // `${hh}|${itemKey}` → care_records.id（今天）

  // 一次把這位病人需要的資料全部抓下來
  async function loadAll() {
    const sb = Cloud.sb, pid = PID();
    const since30 = dayStartIso(-29), since31 = dayStartIso(-30), todayStart = dayStartIso(0), tomorrow = dayStartIso(1);

    const [members, careRows, vitals, io, cfg, guides, tasks, handovers, tubes, meds] = await Promise.all([
      q(sb.from("patient_members").select("relation, profiles(id, display_name, role, title)").eq("patient_id", pid)),
      q(sb.from("care_records").select("id, item_key, performed_at, data, recorded_by, created_at")
        .eq("patient_id", pid).is("voided_at", null).gte("performed_at", since31).lt("performed_at", tomorrow)
        .order("created_at")),
      q(sb.from("vitals").select("measured_at, bt, hr, rr, spo2, sbp, dbp, glucose, insulin_units")
        .eq("patient_id", pid).is("voided_at", null).gte("measured_at", since30).lt("measured_at", tomorrow).order("measured_at")),
      q(sb.from("intake_output").select("occurred_at, kind, amount_ml")
        .eq("patient_id", pid).is("voided_at", null).gte("occurred_at", since30).lt("occurred_at", tomorrow)),
      q(sb.from("patient_config").select("config").eq("patient_id", pid).maybeSingle()),
      q(sb.from("care_guides").select("id, content, sort_order").eq("patient_id", pid).order("sort_order").order("created_at")),
      q(sb.from("tasks").select("*").eq("patient_id", pid).neq("status", "cancelled").gte("due_at", dayStartIso(-2)).order("due_at")),
      q(sb.from("handover_notes").select("note_date, shift_label, special_note, created_at")
        .eq("patient_id", pid).gte("note_date", ymd(new Date(Date.now() - 31 * 864e5))).order("created_at")),
      q(sb.from("tubes").select("*").eq("patient_id", pid).order("inserted_on")),
      q(sb.from("medication_orders").select("*").eq("patient_id", pid).eq("active", true).order("created_at"))
    ]);
    const DB = CareMasterDB;

    // ---- 病人、人員 ----
    const p = Cloud.patient;
    DB.patient = Object.assign({}, DB.patient, { name: p.name, bed: p.bed_no || "", supervisor: DB.patient && DB.patient.supervisor });
    members.forEach(m => { if (m.profiles) profileName[m.profiles.id] = m.profiles.display_name; });
    profileName[Cloud.me.id] = Cloud.me.display_name;
    const admin = members.find(m => m.profiles && m.profiles.role === "admin");
    if (admin) DB.patient.supervisor = admin.profiles.display_name;
    const nurseNames = members.filter(m => m.profiles && m.profiles.role === "nurse").map(m => m.profiles.display_name);
    nurseNames.forEach(n => { if (!DB.staffList.includes(n)) { DB.staffList.push(n); if (DB.staffProfiles) DB.staffProfiles.push({ id: "st-" + n, name: n, active: true }); } });

    // ---- 今天的每小時紀錄 ----
    blankHourRecords();
    const today = todayStr();
    const historyByDate = {};
    careRows.forEach(r => {
      const d = new Date(r.performed_at);
      const dateStr = ymd(d), hh = pad(d.getHours());
      if (dateStr === today) {
        const rec = DB.hourlyRecords[hh];
        if (rec && ITEM_FIELDS[r.item_key]) {
          applyItem(rec, r.item_key, (r.data && r.data.rec) || {});
          if (r.item_key !== "_hour") rec.isCompleted = true;
          care.rowByKey[`${hh}|${r.item_key}`] = r.id;
        }
      } else {
        (r.data && r.data.history || []).forEach(ev => {
          (historyByDate[dateStr] = historyByDate[dateStr] || []).push(Object.assign({}, ev, { date: dateStr }));
        });
      }
    });
    DB.historyByDate = historyByDate;

    // ---- 生命徵象：今天（每小時）＋ 近 30 天每日代表值 ----
    buildChartData(vitals);

    // ---- 每日 I/O 總表（近 30 天，最後一筆＝今天） ----
    buildMonthlyTable(io);

    // ---- 後台設定、照護指引 ----
    const conf = (cfg && cfg.config) || {};
    ["ivPresetOptions", "peiyaMedications", "extraSymptomOptions", "itemCategoryOverrides"].forEach(f => {
      if (conf[f] !== undefined) DB[f] = conf[f];
    });
    if (!conf.peiyaMedications) DB.peiyaMedications = [];
    DB.houseworks = guides.map(g => ({ id: g.id, task: g.content, done: false }));

    // ---- 藥物醫囑（資料庫的醫囑 ＋ 培雅在後台設定的藥物） ----
    if (meds.length) {
      DB.medicationOrders = meds.filter(m => m.source !== "peiya" && !m.is_prn).map(m => ({
        name: [m.name, m.dose].filter(Boolean).join(" "), freq: m.frequency || "",
        hours: (m.scheduled_hours || []).map(pad), dbId: m.id
      }));
    }
    DB.medicationOrders = DB.medicationOrders.filter(m => !m.addedByPeiya)
      .concat((DB.peiyaMedications || []).map(m => Object.assign({}, m, { addedByPeiya: true })));

    // ---- 今日待辦／指定任務 ----
    DB.todayTasks = tasks.map(taskFromRow);

    // ---- 交班紀錄 ----
    DB.handover = DB.handover || {};
    DB.handover.nurseNotes = {};
    DB.handover.aiSummary = "";
    DB.handoverByDate = {};
    handovers.forEach(h => {
      if (!h.note_date || !h.shift_label) return;
      if (h.note_date === today) DB.handover.nurseNotes[h.shift_label] = h.special_note || "";
      else {
        const day = DB.handoverByDate[h.note_date] = DB.handoverByDate[h.note_date] || { nurseNotes: {}, aiSummary: "" };
        day.nurseNotes[h.shift_label] = h.special_note || "";
      }
    });

    // ---- 固定處置（換管） ----
    if (tubes.length) {
      const current = tubes.filter(t => !t.removed_on);
      DB.disposals = current.map(t => {
        const hist = tubes.filter(x => x.kind === t.kind).map(x => ({
          changedAt: `${x.inserted_on} ${localHm(x.created_at)}`, operator: profileName[x.created_by] || "", note: x.note || "常規更換"
        }));
        return {
          id: t.id, dbId: t.id, name: t.kind, cycle: t.cycle_label || `每 ${t.change_interval_days} 天`,
          cycleDays: t.change_interval_days, verb: t.verb || "更換", lastDate: t.inserted_on,
          nextDate: t.next_change_on, daysLeft: null, history: hist
        };
      });
    }

    // 示範用的聊天室、培雅調整紀錄先清空，避免和真實資料混在一起
    DB.peiyaAdjustmentHistory = [];
    DB.pendingHourAssignments = [];
  }

  // 用量測紀錄組出圖表要的資料
  function buildChartData(vitals) {
    const DB = CareMasterDB, today = todayStr();
    const keys = { bt: "bt", pulse: "hr", resp: "rr", spo2: "spo2", bpSystolic: "sbp", bpDiastolic: "dbp", sugar: "glucose", insulin: "insulin_units" };
    // 今天：依實際量測時段
    const byHour = {};
    vitals.forEach(v => {
      const d = new Date(v.measured_at);
      if (ymd(d) !== today) return;
      const hh = `${pad(d.getHours())}:00`;
      (byHour[hh] = byHour[hh] || []).push(v);
    });
    const hours = Object.keys(byHour).sort();
    const cd = DB.chartData;
    cd.hours = hours;
    Object.keys(keys).forEach(k => {
      cd[k] = hours.map(h => {
        const vals = byHour[h].map(v => v[keys[k]]).filter(x => x !== null && x !== undefined).map(Number);
        if (!vals.length) return k === "insulin" ? 0 : null;
        if (k === "insulin") return vals.reduce((a, b) => a + b, 0);
        return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length * 10) / 10;
      });
    });
    // 近 30 天：每日平均（胰島素為當日總量）
    const byDay = {};
    vitals.forEach(v => { const ds = ymd(new Date(v.measured_at)); (byDay[ds] = byDay[ds] || []).push(v); });
    const h30 = {};
    Object.keys(keys).forEach(k => { h30[k] = []; });
    for (let i = 29; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const rows = byDay[ymd(d)] || [];
      Object.keys(keys).forEach(k => {
        const vals = rows.map(v => v[keys[k]]).filter(x => x !== null && x !== undefined).map(Number);
        if (!vals.length) { h30[k].push(k === "insulin" ? (rows.length ? 0 : null) : null); return; }
        const sum = vals.reduce((a, b) => a + b, 0);
        h30[k].push(k === "insulin" ? sum : (k === "bt" ? Math.round(sum / vals.length * 10) / 10 : Math.round(sum / vals.length)));
      });
    }
    cd.history30d = h30;
  }

  // 用進出量紀錄組出每月總表
  function buildMonthlyTable(io) {
    const byDay = {};
    io.forEach(r => {
      const ds = ymd(new Date(r.occurred_at));
      const row = byDay[ds] = byDay[ds] || { water: 0, milk: 0, ivf: 0, u: 0, s: 0, drain: 0 };
      const a = Number(r.amount_ml) || 0;
      if (r.kind === "water") row.water += a;
      else if (r.kind === "milk" || r.kind === "tube_feed") row.milk += a;
      else if (r.kind === "ivf") row.ivf += a;
      else if (r.kind === "urine") row.u += a;
      else if (r.kind === "stool") row.s += a;
      else if (r.kind.indexOf("drain") === 0) row.drain += a;
    });
    const rows = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const r = byDay[ymd(d)] || { water: 0, milk: 0, ivf: 0, u: 0, s: 0, drain: 0 };
      rows.push(Object.assign({ date: `${d.getMonth() + 1}/${pad(d.getDate())}` }, r));
    }
    CareMasterDB.monthlyTable = rows;
  }

  // 資料庫的待辦轉成頁面用的格式
  function taskFromRow(t) {
    const due = t.due_at ? new Date(t.due_at) : null;
    return {
      id: t.id, title: t.title, note: t.detail || "",
      date: due ? ymd(due) : todayStr(), time: due ? localHm(t.due_at) : "--:--",
      done: t.status === "done", doneAt: t.done_at ? new Date(t.done_at).getTime() : null,
      isUrgent: !!t.is_urgent, assignedAt: localHm(t.created_at), notified: true
    };
  }

  /* ======================================================================
     比對與寫回
     ====================================================================== */
  const snap = { items: {}, tasks: {}, disposals: {}, handover: {}, config: "", guides: {} };

  // 待辦內容的比對用字串
  function taskKey(t) { return JSON.stringify([t.title, t.note || "", t.date || "", t.time, !!t.done, !!t.isUrgent]); }
  // 培雅設定的內容，比對有沒有改用
  function configPayload() {
    const DB = CareMasterDB;
    return JSON.stringify({
      ivPresetOptions: DB.ivPresetOptions || [], peiyaMedications: (DB.peiyaMedications || []).map(m => { const o = Object.assign({}, m); delete o.addedByPeiya; return o; }),
      extraSymptomOptions: DB.extraSymptomOptions || [], itemCategoryOverrides: DB.itemCategoryOverrides || {}
    });
  }

  // 把目前所有資料拍一張「快照」，下次比對差異
  function takeSnapshots() {
    const DB = CareMasterDB;
    snap.items = {};
    Object.keys(DB.hourlyRecords).forEach(h => ITEM_KEYS.forEach(k => { snap.items[`${h}|${k}`] = itemSnapshot(DB.hourlyRecords[h], k); }));
    snap.tasks = {};
    (DB.todayTasks || []).forEach(t => { if (t.source !== "disposal") snap.tasks[t.id] = taskKey(t); });
    snap.disposals = {};
    (DB.disposals || []).forEach(d => { if (d.dbId) snap.disposals[d.id] = d.lastDate; });
    snap.handover = Object.assign({}, (DB.handover && DB.handover.nurseNotes) || {});
    snap.config = configPayload();
    snap.guides = {};
    (DB.houseworks || []).forEach(g => { snap.guides[g.id] = g.task; });
  }

  let busy = null, pending = false;
  // 還有沒有改了但沒上傳的（離開頁面前要警告）
  function hasUnsynced() {
    try {
      const DB = CareMasterDB;
      for (const h of Object.keys(DB.hourlyRecords)) for (const k of ITEM_KEYS) if (snap.items[`${h}|${k}`] !== itemSnapshot(DB.hourlyRecords[h], k)) return true;
    } catch (e) {}
    return false;
  }
  // 每秒跑一次：找出改過的地方，存上雲端
  async function tick() {
    if (!released) return;
    if (busy) { pending = true; return busy; }
    busy = (async () => {
      try {
        await syncItems();
        await syncTasks();
        await syncDisposals();
        await syncHandover();
        if (Cloud.me.role === "admin") { await syncConfig(); await syncGuides(); }
      } catch (e) {
        console.error(e);
        setPill("err", "雲端儲存失敗，稍後自動重試：" + (e.message || e));
      }
    })();
    await busy;
    busy = null;
    if (pending) { pending = false; return tick(); }
  }
  Cloud.flush = tick;

  // 包一層：存檔中、成功、失敗都更新狀態膠囊
  async function guarded(label, fn) {
    setPill("saving", "儲存中…");
    try { await fn(); setPill("ok", `已儲存到雲端・${label}`); return true; }
    catch (e) {
      const msg = e.message || String(e);
      // 資料庫拒絕（例如數值超出合理範圍）→ 不再重試，直接提醒
      if (/violates|invalid input|check constraint|permission denied|row-level security/i.test(msg)) {
        setPill("err", `雲端拒絕儲存（${label}）：${translateErr(msg)}`);
        toast(`⚠️ 雲端未儲存：${translateErr(msg)}`);
        return true;
      }
      throw e;
    }
  }
  // 資料庫的錯誤訊息翻成看得懂的中文
  function translateErr(msg) {
    if (/vitals_bt_check/.test(msg)) return "體溫超出合理範圍（30–45°C）";
    if (/vitals_hr_check/.test(msg)) return "心率超出合理範圍";
    if (/vitals_rr_check/.test(msg)) return "呼吸次數超出合理範圍";
    if (/vitals_spo2_check/.test(msg)) return "血氧超出合理範圍（50–100%）";
    if (/vitals_sbp_check|vitals_dbp_check/.test(msg)) return "血壓超出合理範圍";
    if (/vitals_glucose_check/.test(msg)) return "血糖超出合理範圍";
    if (/row-level security|permission denied/.test(msg)) return "沒有權限";
    return msg;
  }

  // ---- 每小時照護紀錄 ----
  async function syncItems() {
    const DB = CareMasterDB, today = todayStr();
    for (const h of Object.keys(DB.hourlyRecords)) {
      const rec = DB.hourlyRecords[h];
      for (const k of ITEM_KEYS) {
        const key = `${h}|${k}`, now = itemSnapshot(rec, k);
        if (snap.items[key] === now) continue;
        const ok = await guarded(k === "_hour" ? `${h}:00` : `${h}:00 ${itemLabel(k)}`, () => persistItem(today, h, k, rec));
        if (ok) snap.items[key] = now;
      }
    }
  }
  // 照護項目的中文名稱
  function itemLabel(k) {
    try { return (typeof CARE_ITEM_LABELS !== "undefined" && CARE_ITEM_LABELS[k]) || k; } catch (e) { return k; }
  }

  // 存一個照護項目：先寫新的，再把舊的作廢
  async function persistItem(dateStr, hh, itemKey, rec) {
    const sb = Cloud.sb, pid = PID(), at = slotIso(dateStr, hh);
    const data = { rec: {} };
    ITEM_FIELDS[itemKey].forEach(f => { data.rec[f] = clone(rec[f]); });
    if (itemKey !== "_hour" && typeof window.buildRecordEntries === "function") {
      try {
        data.history = window.buildRecordEntries(rec).filter(e => e.itemKey === itemKey).map(e => ({
          time: e.execTime, type: e.label, category: e.category, content: e.text, operator: e.operator, source: "nurse", itemKey: e.itemKey
        }));
      } catch (e) { data.history = []; }
    }
    // 生命徵象、血糖、I/O 先寫進結構化資料表（圖表、統計用；數值不合理會在這一步被擋下，照護紀錄就不會寫入）
    if (itemKey === "vitals" || itemKey === "sugar") await persistVitals(at, itemKey, rec);
    if (IO_ITEMS[itemKey]) await persistIO(at, itemKey, rec);

    // 先新增新版本，成功後才把舊版本作廢（舊版本保留在資料庫與稽核紀錄裡）
    // → 任何時候中斷，這個時段都至少有一個有效版本
    const prevId = care.rowByKey[`${hh}|${itemKey}`];
    const row = await q(sb.from("care_records").insert({ patient_id: pid, item_key: itemKey, performed_at: at, data, recorded_by: Cloud.me.id }).select("id").single());
    care.rowByKey[`${hh}|${itemKey}`] = row.id;
    if (prevId) await q(sb.from("care_records").update({ voided_at: new Date().toISOString(), void_reason: "更新為新版本" }).eq("id", prevId).is("voided_at", null));
  }

  // 生命徵象另外存一份到 vitals 表，畫圖才查得到
  async function persistVitals(at, itemKey, rec) {
    const sb = Cloud.sb, tag = `hourly:${itemKey}`;
    let row = null;
    if (itemKey === "vitals") {
      const v = rec.vitals || {}, bp = String(v.bp || "").split("/");
      row = { bt: num(v.bt), hr: num(v.hr), rr: num(v.rr), spo2: num(v.spo2), sbp: num(bp[0]), dbp: num(bp[1]) };
    } else {
      const g = rec.glucose || {};
      row = { glucose: num(g.sugar), insulin_units: num(g.insulin) };
    }
    let newId = null;
    if (!Object.values(row).every(x => x === null)) {
      newId = (await q(sb.from("vitals").insert(Object.assign(row, { patient_id: PID(), measured_at: at, note: tag, recorded_by: Cloud.me.id })).select("id").single())).id;
    }
    let upd = sb.from("vitals").update({ voided_at: new Date().toISOString(), void_reason: "更新為新版本" })
      .eq("patient_id", PID()).eq("measured_at", at).eq("note", tag).is("voided_at", null);
    if (newId) upd = upd.neq("id", newId);
    await q(upd);
  }

  const IO_ITEMS = {
    water: r => [["water", pureNum(r.water && r.water.actual)]],
    milk: r => {
      const m = r.milk || {};
      let v = pureNum(m.actual);
      if (v === null && (pureNum(m.actualDM) !== null || pureNum(m.actualLowRes) !== null)) v = (pureNum(m.actualDM) || 0) + (pureNum(m.actualLowRes) || 0);
      return [["milk", v]];
    },
    iv: r => [["ivf", num(r.iv && r.iv.ml)]],
    urine: r => [["urine", num(r.urine && r.urine.amount)]],
    stool: r => {
      const s = r.stool || {};
      const m = String(s.amount || "").match(/(\d+(?:\.\d+)?)\s*(g|c\.?c\.?|ml)/i);
      const main = m ? Number(m[1]) : pureNum(s.amount);
      return [["stool", main], ["stool", s.anal && s.anal.checked ? num(s.anal.amount) : null]];
    },
    drain: r => {
      const d = r.drainage || {};
      return [["drain_ptcd", pureNum(d.amount)],
        ["drain_gastric", d.gastric && d.gastric.checked ? num(d.gastric.amount) : null],
        ["drain_ptcd", d.ptcd && d.ptcd.checked ? num(d.ptcd.amount) : null]];
    }
  };

  // 水、牛奶、尿量這些存到進出量表
  async function persistIO(at, itemKey, rec) {
    const sb = Cloud.sb;
    const rows = IO_ITEMS[itemKey](rec).filter(([, v]) => v !== null && v >= 0).map(([kind, v]) => ({
      patient_id: PID(), occurred_at: at, kind, amount_ml: v, detail: { src: "hourly", item: itemKey }, recorded_by: Cloud.me.id
    }));
    const ids = rows.length ? (await q(sb.from("intake_output").insert(rows).select("id"))).map(r => r.id) : [];
    let upd = sb.from("intake_output").update({ voided_at: new Date().toISOString(), void_reason: "更新為新版本" })
      .eq("patient_id", PID()).eq("occurred_at", at).eq("detail->>item", itemKey).is("voided_at", null);
    if (ids.length) upd = upd.not("id", "in", `(${ids.join(",")})`);
    await q(upd);
    await refreshTodayIO();
  }

  // 重新算今天的進出量合計
  async function refreshTodayIO() {
    const rows = await q(Cloud.sb.from("intake_output").select("occurred_at, kind, amount_ml")
      .eq("patient_id", PID()).is("voided_at", null).gte("occurred_at", dayStartIso(0)).lt("occurred_at", dayStartIso(1)));
    const keep = CareMasterDB.monthlyTable, last = keep[keep.length - 1];
    buildMonthlyTable(rows);
    const fresh = CareMasterDB.monthlyTable[CareMasterDB.monthlyTable.length - 1];
    CareMasterDB.monthlyTable = keep;
    Object.assign(last, fresh);
  }

  // ---- 待辦／任務 ----
  const taskIdMap = {};   // 本地 id → 資料庫 uuid
  // 待辦同步：新的新增、改的更新、刪的標成取消
  async function syncTasks() {
    const list = (CareMasterDB.todayTasks || []).filter(t => t.source !== "disposal");
    const seen = new Set();
    for (const t of list) {
      seen.add(t.id);
      const k = taskKey(t);
      if (snap.tasks[t.id] === k) continue;
      const dbId = isUuid(t.id) ? t.id : taskIdMap[t.id];
      const time = /^\d{1,2}:\d{2}$/.test(t.time || "") ? t.time : "00:00";
      const row = {
        title: t.title, detail: t.note || null, is_urgent: !!t.isUrgent,
        due_at: new Date(`${t.date || todayStr()}T${time.padStart(5, "0")}:00`).toISOString(),
        status: t.done ? "done" : "open", done_at: t.done ? new Date(t.doneAt || Date.now()).toISOString() : null,
        done_by: t.done ? Cloud.me.id : null
      };
      const ok = await guarded(`任務【${t.title}】`, async () => {
        if (dbId) await q(Cloud.sb.from("tasks").update(row).eq("id", dbId));
        else {
          const ins = await q(Cloud.sb.from("tasks").insert(Object.assign(row, { patient_id: PID(), created_by: Cloud.me.id })).select("id").single());
          taskIdMap[t.id] = ins.id;
        }
      });
      if (ok) snap.tasks[t.id] = k;
    }
    // 被刪除的任務 → 標記為取消（不真的刪除）
    for (const id of Object.keys(snap.tasks)) {
      if (seen.has(id)) continue;
      const dbId = isUuid(id) ? id : taskIdMap[id];
      const ok = !dbId || await guarded("刪除任務", () => q(Cloud.sb.from("tasks").update({ status: "cancelled" }).eq("id", dbId)));
      if (ok) delete snap.tasks[id];
    }
  }

  // ---- 固定處置（換管）：舊的一筆標記移除，新增一筆（歷史完整保留） ----
  async function syncDisposals() {
    for (const d of CareMasterDB.disposals || []) {
      if (!d.dbId || snap.disposals[d.id] === d.lastDate) continue;
      const lastHist = (d.history || [])[d.history.length - 1];
      const ok = await guarded(`${d.name} 更換日期`, async () => {
        await q(Cloud.sb.from("tubes").update({ removed_on: d.lastDate }).eq("id", d.dbId));
        const ins = await q(Cloud.sb.from("tubes").insert({
          patient_id: PID(), kind: d.name, inserted_on: d.lastDate, change_interval_days: d.cycleDays,
          cycle_label: d.cycle, verb: d.verb || "更換", note: (lastHist && lastHist.note) || null, created_by: Cloud.me.id
        }).select("id").single());
        d.dbId = ins.id;
      });
      if (ok) snap.disposals[d.id] = d.lastDate;
    }
  }

  // ---- 交班紀錄：每次儲存新增一筆（舊的保留） ----
  async function syncHandover() {
    const notes = (CareMasterDB.handover && CareMasterDB.handover.nurseNotes) || {};
    for (const slot of Object.keys(notes)) {
      if ((snap.handover[slot] || "") === (notes[slot] || "")) continue;
      const ok = await guarded(`${slot} 交班`, () => q(Cloud.sb.from("handover_notes").insert({
        patient_id: PID(), note_date: todayStr(), shift_label: slot, special_note: notes[slot] || "", written_by: Cloud.me.id
      })));
      if (ok) snap.handover[slot] = notes[slot] || "";
    }
  }

  // ---- 後台設定（管理者） ----
  async function syncConfig() {
    const now = configPayload();
    if (snap.config === now) return;
    const ok = await guarded("後台設定", () => q(Cloud.sb.from("patient_config").upsert({ patient_id: PID(), config: JSON.parse(now), updated_by: Cloud.me.id })));
    if (ok) snap.config = now;
  }

  // ---- 照護指引（管理者） ----
  async function syncGuides() {
    const list = CareMasterDB.houseworks || [];
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const g = list[i];
      seen.add(g.id);
      if (snap.guides[g.id] === g.task) continue;
      const ok = await guarded("照護指引", async () => {
        if (isUuid(g.id)) await q(Cloud.sb.from("care_guides").update({ content: g.task, sort_order: i }).eq("id", g.id));
        else {
          const ins = await q(Cloud.sb.from("care_guides").insert({ patient_id: PID(), content: g.task, sort_order: i, created_by: Cloud.me.id }).select("id").single());
          delete snap.guides[g.id];
          g.id = ins.id;
          seen.add(g.id);
        }
      });
      if (ok) snap.guides[g.id] = g.task;
    }
    for (const id of Object.keys(snap.guides)) {
      if (seen.has(id)) continue;
      const ok = !isUuid(id) || await guarded("刪除照護指引", () => q(Cloud.sb.from("care_guides").delete().eq("id", id)));
      if (ok) delete snap.guides[id];
    }
  }

  /* ======================================================================
     頁面掛鉤
     ====================================================================== */
  function installPageHooks() {
    // 紀錄的執行者一律是「登入的人」
    if (typeof window.getNurseForHour === "function") window.getNurseForHour = () => Cloud.me.display_name;
    if (typeof window.getNurseForNow === "function") window.getNurseForNow = () => Cloud.me.display_name;

    // 生命徵象、血糖：按下儲存時先檢查數值是否合理，不合理就不存（和資料庫的檢查一致）
    const RANGES = [
      ["inputBT", "體溫", 30, 45], ["inputHR", "心率", 20, 250], ["inputRR", "呼吸", 4, 80], ["inputSPO2", "血氧", 50, 100],
      ["inputBPSys", "收縮壓", 40, 300], ["inputBPDia", "舒張壓", 20, 200]
    ];
    const origSave = window.saveSingleItem;
    if (typeof origSave === "function") {
      window.saveSingleItem = function (itemKey) {
        if (itemKey === "vitals") {
          for (const [id, label, lo, hi] of RANGES) {
            const el = document.getElementById(id);
            const v = el ? num(el.value) : null;
            if (v !== null && (v < lo || v > hi)) { toast(`${label} ${v} 超出合理範圍（${lo}–${hi}），請確認後再儲存`); return; }
          }
        }
        if (itemKey === "sugar") {
          const el = document.getElementById("inputSugar1");
          const v = el ? num(el.value) : null;
          if (v !== null && (v < 10 || v > 800)) { toast(`血糖 ${v} 超出合理範圍（10–800），請確認後再儲存`); return; }
        }
        return origSave.apply(this, arguments);
      };
    }

    // 還有資料在儲存中就要離開 → 瀏覽器會先詢問
    origAdd("beforeunload", (e) => {
      if (busy || hasUnsynced()) { tick(); e.preventDefault(); e.returnValue = ""; }
    });

    // 存檔後立刻寫入雲端（不用等下一秒的自動比對）
    ["saveSingleItem", "saveHandoverNote", "toggleTodayTask", "addTaskFromAdmin", "addTodayTaskAdmin", "saveSharedConfig"].forEach(name => {
      const fn = window[name];
      if (typeof fn !== "function") return;
      window[name] = function () { const r = fn.apply(this, arguments); setTimeout(tick, 0); return r; };
    });

    // 設定只存在雲端，不再讀寫這台瀏覽器的 localStorage
    if (window.CareShared) {
      CareShared.load = function () {
        CareMasterDB.medicationOrders = CareMasterDB.medicationOrders.filter(m => !m.addedByPeiya)
          .concat((CareMasterDB.peiyaMedications || []).map(m => Object.assign({}, m, { addedByPeiya: true })));
      };
      CareShared.save = function () { this.load(); setTimeout(tick, 0); };
      CareShared.savedAt = () => lastRemoteConfigAt;
    }

    // 登出 → 真的登出帳號
    if (typeof window.confirmNurseLogout === "function") {
      window.confirmNurseLogout = function () {
        window.showAppModal({
          icon: "🚪", tone: "red", title: "確定要登出嗎？", body: "已儲存的紀錄都在雲端，下次登入會看到",
          confirmLabel: "確定登出", cancelLabel: "取消", onConfirm: () => Cloud.signOut()
        });
      };
    }
    origAdd("click", (e) => {
      const a = e.target.closest && e.target.closest('a[href="index.html"][title="登出"]');
      if (a) { e.preventDefault(); Cloud.signOut(); }
    }, true);
  }

  /* ======================================================================
     即時同步：別人改了資料，這裡自動更新
     ====================================================================== */
  let lastRemoteConfigAt = 0;
  let reloadTimer = null;
  // 別人改了資料，這邊即時收到
  function subscribeRealtime() {
    const pid = PID();
    const ch = Cloud.sb.channel(`patient-${pid}-${PAGE}-${Math.random().toString(36).slice(2, 7)}`);
    const tables = PAGE === "peiya.html"
      ? ["care_records", "tasks", "handover_notes", "tubes", "vitals", "intake_output"]
      : ["tasks", "patient_config", "care_guides"];
    tables.forEach(t => ch.on("postgres_changes", { event: "*", schema: "public", table: t, filter: `patient_id=eq.${pid}` }, (payload) => {
      const row = payload.new || {};
      const actor = row.recorded_by || row.written_by || row.updated_by || row.done_by || row.created_by;
      if (actor && actor === Cloud.me.id) return;   // 自己剛寫的，不用重新載入
      if (t === "patient_config") lastRemoteConfigAt = Date.now();
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => remoteReload(t), 800);
    }));
    ch.subscribe();
  }

  // 收到別人的改動後，重新抓資料再重畫
  async function remoteReload(table) {
    try {
      await tick();
      if (PAGE === "nurse.html") {
        if (table === "tasks") {
          const tasks = await q(Cloud.sb.from("tasks").select("*").eq("patient_id", PID()).neq("status", "cancelled").gte("due_at", dayStartIso(-2)).order("due_at"));
          const auto = (CareMasterDB.todayTasks || []).filter(t => t.source === "disposal");
          CareMasterDB.todayTasks = tasks.map(taskFromRow).concat(auto);
          snap.tasks = {};
          CareMasterDB.todayTasks.forEach(t => { if (t.source !== "disposal") snap.tasks[t.id] = taskKey(t); });
          callAll(["renderTodayTasks", "refreshReminderBadge", "refreshOverviewStats", "renderDashboard"]);
          toast("培雅更新了任務");
        } else {
          const [cfg, guides] = await Promise.all([
            q(Cloud.sb.from("patient_config").select("config").eq("patient_id", PID()).maybeSingle()),
            q(Cloud.sb.from("care_guides").select("id, content, sort_order").eq("patient_id", PID()).order("sort_order").order("created_at"))
          ]);
          const conf = (cfg && cfg.config) || {};
          ["ivPresetOptions", "peiyaMedications", "extraSymptomOptions", "itemCategoryOverrides"].forEach(f => { if (conf[f] !== undefined) CareMasterDB[f] = conf[f]; });
          CareMasterDB.houseworks = guides.map(g => ({ id: g.id, task: g.content, done: false }));
          CareShared.load();
          snap.config = configPayload();
          snap.guides = {}; CareMasterDB.houseworks.forEach(g => { snap.guides[g.id] = g.task; });
          callAll(["renderHouseworks", "renderGuideList", "renderIvPresetOptions"]);
          toast("培雅更新了照護指引／設定，重新整理後完整套用");
        }
      } else {
        await loadAll();
        takeSnapshots();
        callAll(["renderOverviewAll", "renderAdminTasks"]);
      }
    } catch (e) { console.error(e); }
  }
  // 一次呼叫好幾個重畫函式，沒有的就跳過
  function callAll(names) { names.forEach(n => { try { if (typeof window[n] === "function") window[n](); } catch (e) { console.error(e); } }); }
})();
