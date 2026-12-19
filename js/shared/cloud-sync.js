/* 共用｜雲端資料（Supabase）
 *
 * 沒登入：示範模式，用 demo-data.js 的資料，重新整理就還原。
 * 登入後：先從資料庫載入，之後每秒比對一次，有改的就寫回去（按儲存會馬上寫）。
 * 生命徵象、進出量由資料庫從照護紀錄算（vitals／intake_output），歷史文字和姓名在載入時算，不另外存。
 * 載入順序：supabase-js → demo-data.js → 這個檔案 → 各頁自己的程式
 */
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
      font: 600 14px system-ui, sans-serif; box-shadow: 0 4px 14px rgba(0,0,0,.15); transition: opacity .3s; }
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
    if (PAGE === "family.html") {
      // 家屬頁只看不改，不用自動存檔和即時同步
      queued.forEach(fn => { try { fn.call(document, new Event("DOMContentLoaded")); } catch (e) { console.error(e); } });
      document.documentElement.classList.remove("cloud-loading");
      subscribeProfile();
      startFamilyRefresh();
      return;
    }
    installPageHooks();
    applySupplementNotes();
    applyHistoryRows();
    queued.forEach(fn => { try { fn.call(document, new Event("DOMContentLoaded")); } catch (e) { console.error(e); } });
    document.documentElement.classList.remove("cloud-loading");
    takeSnapshots();
    markAppliedAssignments();
    setInterval(tick, 1000);
    origAdd("visibilitychange", () => { if (document.visibilityState === "hidden") tick(); });
    subscribeRealtime();
    window.addEventListener("online", () => { flushOffline(); tick(); });
    window.addEventListener("offline", () => setPill("err", "沒有網路：照護紀錄會先存在這台裝置，有網路自動送出"));
    if (offlineCount()) scheduleOfflineFlush();
    subscribeProfile();
    if (!IS_FRAME) setPill("ok", `雲端同步中・${Cloud.me.display_name}`);
  }

  Cloud.ready = (async () => {
    try {
      const { data: { session } } = await Cloud.sb.auth.getSession();
      if (!session) return goLogin("登入已過期，請重新登入");
      const uid = session.user.id;
      // 帳號、是否停用、病人這三件事互不相干，一起問資料庫（少等兩趟來回）
      const [prof, disabled, patsFirst] = await Promise.all([
        q(Cloud.sb.from("profiles").select("id, display_name, role").eq("id", uid).maybeSingle()),
        isDisabled(),
        soft(Cloud.sb.from("patients").select("*").is("archived_at", null).order("created_at").limit(1))
      ]);
      if (!prof) return goLogin("找不到帳號資料");
      Cloud.me = prof;
      if (prof.role === "pending" || disabled) return goLogin("帳號尚未開通或已停用，請聯絡培雅");
      if (PAGE === "peiya.html" && prof.role !== "admin") { location.replace("nurse.html"); return; }
      if (PAGE === "nurse.html" && prof.role === "family") { location.replace("family.html"); return; }

      // 上次沒網路時暫存在這台裝置的紀錄，先送出去，等一下載入的資料才會包含它們
      if (offlineCount()) await flushOffline();
      const pats = patsFirst || await q(Cloud.sb.from("patients").select("*").is("archived_at", null).order("created_at").limit(1));
      if (!pats.length) throw new Error("目前沒有可存取的病人資料（請管理者先建立病人資料，或把你指派給病人）");
      Cloud.patient = pats[0];

      if (PAGE === "family.html") await loadFamily();
      else await loadAll();
    } catch (e) {
      console.error(e);
      Cloud.lastError = e;
      await domReady;
      document.documentElement.classList.remove("cloud-loading");
      if (OfflineQueue.isNetworkError(e)) {
        // 沒有網路：告訴使用者還有幾筆沒送，網路一回來就自動重新整理（重新整理時會先補送）
        const n = OfflineQueue.list(Cloud.me && Cloud.me.id).length;
        document.body.innerHTML = `<div style="max-width:520px;margin:15vh auto;padding:24px;font:15px/1.7 system-ui,sans-serif;color:#5B4636">
          <h2 style="font-size:18px;font-weight:800;margin-bottom:8px">目前沒有網路</h2>
          <p>${n ? `這台裝置還有 <b>${n}</b> 筆照護紀錄沒送出，資料都還在，` : ""}連上網路後會自動重新整理${n ? "並送出" : ""}。</p></div>`;
        window.addEventListener("online", () => location.reload());
        return;
      }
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

  // ===== 共用小工具 =====
  // 護理師共用帳號：紀錄要另外存「是哪位護理師」
  function isNurseAccount() { return !!(Cloud.me && Cloud.me.role === "nurse"); }
  // 要存進資料庫的護理師名字（培雅存的不用，看帳號就知道）
  function staffNameFor(name) {
    if (!isNurseAccount()) return null;
    const n = String(name || "").trim();
    return n && n !== "未排班" && n !== Cloud.me.display_name ? n : null;
  }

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

  // 這個帳號是不是被培雅改成離職了（資料庫說是 pending 就是不能用）
  async function isDisabled() {
    const { data, error } = await Cloud.sb.rpc("my_role");
    return !error && data === "pending";
  }
  // 存檔被拒絕時看看是不是已經離職，是的話登出
  async function kickIfDisabled() {
    if (!(await isDisabled())) return false;
    try { await Cloud.sb.auth.signOut(); } catch (e) {}
    goLogin("這個帳號已停用（離職），如需復職請聯絡培雅");
    return true;
  }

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
    el.textContent = (kind === "ok" ? "" : kind === "saving" ? "" : "") + text;
    el.style.opacity = "1";
    clearTimeout(pillTimer);
    if (kind === "ok") pillTimer = setTimeout(() => { el.style.opacity = "0.55"; }, 2500);
  }
  // 借用頁面自己的提示框
  function toast(msg) { try { if (typeof window.showToast === "function") window.showToast(msg); } catch (e) {} }

  // 沒登入時顯示「示範模式」提示
  function showDemoBanner(libFailed) {
    const bar = document.createElement("div");
    bar.style.cssText = "position:fixed;z-index:9999;left:50%;bottom:12px;transform:translateX(-50%);background:#FFFBEB;color:#92400E;border:1px solid #FCD34D;border-radius:9999px;padding:8px 16px;font:600 14px system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.12);white-space:nowrap";
    bar.innerHTML = libFailed
      ? "無法連線雲端，目前為示範模式（資料不會儲存）"
      : `示範模式・資料不會儲存　<a href="login.html?next=${PAGE}" style="color:#1D4ED8;text-decoration:underline">登入使用正式資料</a>`;
    document.body.appendChild(bar);
  }

  // ===== 每小時照護紀錄：欄位對照 =====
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

  // ===== 載入全部資料 =====
  const PID = () => Cloud.patient.id;
  // 照護登錄正在看哪一天（null＝今天；補登以前的資料時才是別天）
  let recordDay = null;
  const recDay = () => recordDay || todayStr();
  // 後台設定只剩這兩項；IV／症狀選項在 option_lists、培雅的藥在 medication_orders、培雅的電話在 staff_roster
  const CONFIG_FIELDS = ["aiTrainingRules", "milkNote"];
  const profileName = {};   // uuid → 顯示名稱
  const profileRole = {};   // uuid → 角色（admin／nurse／family）

  // 一次把這位病人需要的資料全部抓下來
  async function loadAll() {
    const sb = Cloud.sb, pid = PID();
    const since30 = dayStartIso(-29), since31 = dayStartIso(-30), todayStart = dayStartIso(0), tomorrow = dayStartIso(1);
    // 病人資料、排班／聊天／傷口…不用等主要資料，先一起送出去抓，下面要用時再拿結果
    const profileP = fetchProfileRow(), extrasP = fetchExtras();
    // 今天家務勾了哪些（還沒跑 017 的資料庫沒有這張表，就當都沒勾）
    const checksP = soft(sb.from("guide_checks").select("guide_id, staff_name, created_by, created_at").eq("patient_id", pid).eq("check_date", todayStr()));

    const [members, careRows, vitals, io, cfg, guides, tasks, handovers, tubes, meds] = await Promise.all([
      q(sb.from("patient_members").select("profiles(id, display_name, role)").eq("patient_id", pid)),
      q(sb.from("care_records").select("id, item_key, performed_at, data, created_by, created_at")
        .eq("patient_id", pid).is("voided_at", null).gte("performed_at", since31).lt("performed_at", tomorrow)
        .order("created_at")),
      // vitals／intake_output 是從照護紀錄算出來的檢視表（只有有效紀錄）
      q(sb.from("vitals").select("measured_at, bt, hr, rr, spo2, sbp, dbp, glucose, insulin_units")
        .eq("patient_id", pid).gte("measured_at", since30).lt("measured_at", tomorrow).order("measured_at")),
      q(sb.from("intake_output").select("occurred_at, kind, amount_ml")
        .eq("patient_id", pid).gte("occurred_at", since30).lt("occurred_at", tomorrow)),
      q(sb.from("patient_config").select("config").eq("patient_id", pid).maybeSingle()),
      q(sb.from("care_guides").select("id, content, sort_order").eq("patient_id", pid).order("sort_order").order("created_at")),
      q(sb.from("tasks").select("*").eq("patient_id", pid).neq("status", "cancelled").gte("due_at", dayStartIso(-2)).order("due_at")),
      q(sb.from("handover_notes").select("note_date, shift_label, special_note, created_at")
        .eq("patient_id", pid).gte("note_date", ymd(new Date(Date.now() - 31 * 864e5))).order("created_at")),
      q(sb.from("tubes").select("*").eq("patient_id", pid).order("inserted_on")),
      q(sb.from("medication_orders").select("*").eq("patient_id", pid).eq("active", true).order("created_at"))
    ]);
    // 資料可能比網頁其他程式（care-model.js 等）還早回來，等網頁程式都載入完再整理
    await domReady;
    const DB = CareMasterDB;

    // ---- 病人、人員 ----
    const p = Cloud.patient;
    DB.patient = Object.assign({}, DB.patient, { name: p.name, bed: p.bed_no || "", supervisor: DB.patient && DB.patient.supervisor });
    members.forEach(m => { if (m.profiles) { profileName[m.profiles.id] = m.profiles.display_name; profileRole[m.profiles.id] = m.profiles.role; } });
    profileName[Cloud.me.id] = Cloud.me.display_name;
    profileRole[Cloud.me.id] = Cloud.me.role;
    const admin = members.find(m => m.profiles && m.profiles.role === "admin");
    if (admin) DB.patient.supervisor = admin.profiles.display_name;
    Cloud.nurseMembers = members.filter(m => m.profiles && m.profiles.role === "nurse").map(m => m.profiles);

    // ---- 今天的每小時紀錄；其他天的紀錄等頁面程式載完再整理成歷史紀錄（applyHistoryRows） ----
    blankHourRecords();
    blankRec = clone(DB.hourlyRecords["00"] || null);
    const today = todayStr(), recD = recDay();
    const past = [];
    // 補登的那天比一個月還早，另外抓那一天的紀錄
    if (recD < ymd(new Date(since31))) {
      const dayRows = await q(sb.from("care_records").select("id, item_key, performed_at, data, created_by, created_at")
        .eq("patient_id", pid).is("voided_at", null).gte("performed_at", new Date(`${recD}T00:00:00`).toISOString())
        .lt("performed_at", new Date(new Date(`${recD}T00:00:00`).getTime() + 864e5).toISOString()).order("created_at"));
      careRows.push(...dayRows);
    }
    careRows.forEach(r => {
      const d = new Date(r.performed_at);
      const dateStr = ymd(d), hh = pad(d.getHours());
      // 補登時，那一天的紀錄放進時段，也照樣放進歷史紀錄
      if (dateStr !== today) past.push(r);
      if (dateStr === recD) {
        const rec = DB.hourlyRecords[hh];
        if (rec && ITEM_FIELDS[r.item_key]) {
          applyItem(rec, r.item_key, (r.data && r.data.rec) || {});
          setOperator(rec, r.item_key, r.created_by, r.data && r.data.by);
          if (r.item_key !== "_hour") rec.isCompleted = true;
        }
      }
    });
    DB.historyByDate = {};
    pendingHistory = past;
    if (released) applyHistoryRows();

    // ---- 生命徵象：今天每小時（「今日」圖表用）；每日數值（所有圖表、表格共用） ----
    buildChartData(vitals);
    DB.daily = {};
    mergeDaily(vitals, io);
    DB.dailyFrom = ymd(new Date(since30));

    // ---- 後台設定、照護指引 ----
    const conf = (cfg && cfg.config) || {};
    CONFIG_FIELDS.forEach(f => {
      if (conf[f] !== undefined) DB[f] = conf[f];
    });
    if (!conf.aiTrainingRules) DB.aiTrainingRules = [];
    if (!conf.milkNote) DB.milkNote = "";
    const checks = (await checksP) || [];
    DB.houseworks = guides.map(g => {
      const c = checks.find(x => x.guide_id === g.id);
      return { id: g.id, task: g.content, done: !!c, doneAt: c ? new Date(c.created_at).getTime() : null, doneBy: c ? (c.staff_name || profileName[c.created_by] || "") : "" };
    });

    // ---- 藥物醫囑（預設常規藥物＋護理師新增的藥物＋培雅在後台新增的藥物，全部在 medication_orders） ----
    buildMedicationOrders(meds);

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
    buildDisposals(tubes);

    // ---- 病人資料、照護意願、家屬、決策紀錄 ----
    await loadProfile(profileP);

    // 排班、採購、聊天室、傷口…（在下面「其他功能」那一段）
    await loadExtras(extrasP);
  }

  // 換管紀錄：每一種管路取還沒移除的那筆當「目前」，同種類的全部當歷史
  // 資料庫的藥物醫囑 → 網站的藥物清單（給藥時間只有培雅指定了才有）
  function buildMedicationOrders(meds) {
    const DB = CareMasterDB;
    DB.medicationOrders = meds.filter(m => m.source !== "peiya" && !m.is_prn).map(m => ({
      name: [m.name, m.dose].filter(Boolean).join(" "), freq: m.frequency || "",
      hours: (m.scheduled_hours || []).map(pad), weekdays: m.weekdays || [],
      addedByNurse: m.source === "nurse", dbId: m.id, origName: [m.name, m.dose].filter(Boolean).join(" ")
    }));
    DB.removedMedIds = DB.removedMedIds || [];
    // 培雅在後台新增的藥（source = peiya）：後台設定頁用 peiyaMedications 編輯，護理師頁接在清單後面
    DB.peiyaMedications = meds.filter(m => m.source === "peiya").map(m => ({
      name: m.name, freq: m.frequency || "", hours: (m.scheduled_hours || []).map(pad), dbId: m.id
    }));
    DB.medicationOrders = DB.medicationOrders.concat(DB.peiyaMedications.map(m => Object.assign({}, m, { addedByPeiya: true })));
  }
  // 換管週期的文字由天數算（7 → 每 1 週；365 → 每 1 年）
  function cycleText(days) {
    const n = Number(days) || 0;
    if (n && n % 365 === 0) return `每 ${n / 365} 年`;
    if (n && n % 7 === 0 && n < 28) return `每 ${n / 7} 週`;
    return `每 ${n} 天`;
  }
  function buildDisposals(tubes) {
    if (!tubes.length) return;
    const current = tubes.filter(t => !t.removed_on);
    CareMasterDB.disposals = current.map(t => {
      // 還沒設定日期的那筆不算歷史
      const hist = tubes.filter(x => x.kind === t.kind && x.inserted_on).map(x => ({
        changedAt: `${x.inserted_on} ${localHm(x.created_at)}`, operator: x.staff_name || profileName[x.created_by] || "", note: x.note || "常規更換"
      }));
      return {
        id: t.id, dbId: t.id, name: t.kind, cycle: cycleText(t.change_interval_days),
        cycleDays: t.change_interval_days, verb: t.verb || "更換", lastDate: t.inserted_on || "",
        nextDate: t.next_change_on || "", daysLeft: null, history: hist
      };
    });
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
  }

  // 量測紀錄＋進出量紀錄 → 每日數值（CareMasterDB.daily；今天不放，CareModel 從每小時紀錄即時算）
  //   生命徵象＝當天平均（胰島素＝當天總量）；進出量＝當天加總
  function mergeDaily(vitals, io) {
    const DB = CareMasterDB, today = todayStr();
    const vkeys = { bt: "bt", pulse: "hr", resp: "rr", spo2: "spo2", bpSystolic: "sbp", bpDiastolic: "dbp", sugar: "glucose", insulin: "insulin_units" };
    const days = {};
    const day = ds => days[ds] = days[ds] || { v: {}, io: {} };
    (vitals || []).forEach(v => {
      const ds = ymd(new Date(v.measured_at));
      if (ds === today) return;
      const d = day(ds);
      Object.keys(vkeys).forEach(k => { const x = v[vkeys[k]]; if (x !== null && x !== undefined) (d.v[k] = d.v[k] || []).push(Number(x)); });
    });
    (io || []).forEach(r => {
      const ds = ymd(new Date(r.occurred_at));
      if (ds === today) return;
      const f = CareModel.ioField(r.kind);
      if (!f) return;
      const d = day(ds);
      d.io[f] = (d.io[f] || 0) + (Number(r.amount_ml) || 0);
    });
    Object.keys(days).forEach(ds => {
      const d = days[ds], out = {};
      Object.keys(vkeys).forEach(k => {
        const a = d.v[k];
        if (!a || !a.length) { out[k] = null; return; }
        out[k] = CareModel.dailyValue(k, a);
      });
      CareModel.IO_KEYS.forEach(k => { out[k] = d.io[k] === undefined ? null : d.io[k]; });
      DB.daily[ds] = out;
    });
  }

  // 圖表選了比目前載入更早的區間：補抓那一段的量測、進出量、照護紀錄（家屬頁一次載好 90 天，不會用到）
  async function loadHistoryRange(start) {
    const DB = CareMasterDB, sb = Cloud.sb, pid = PID();
    const from = DB.dailyFrom || todayStr();
    if (start >= from) return;
    const startIso = new Date(`${start}T00:00:00`).toISOString(), endIso = new Date(`${from}T00:00:00`).toISOString();
    if (PAGE === "family.html") return;
    const [vitals, io, careRows] = await Promise.all([
      q(sb.from("vitals").select("measured_at, bt, hr, rr, spo2, sbp, dbp, glucose, insulin_units")
        .eq("patient_id", pid).gte("measured_at", startIso).lt("measured_at", endIso).order("measured_at")),
      q(sb.from("intake_output").select("occurred_at, kind, amount_ml")
        .eq("patient_id", pid).gte("occurred_at", startIso).lt("occurred_at", endIso)),
      q(sb.from("care_records").select("item_key, performed_at, data, created_by")
        .eq("patient_id", pid).is("voided_at", null).gte("performed_at", startIso).lt("performed_at", endIso).order("created_at"))
    ]);
    mergeDaily(vitals, io);
    const fresh = new Set();   // 這一段的日期先清空再放（避免和第一次載入重疊的那天重複）
    careRows.forEach(r => {
      const ds = ymd(new Date(r.performed_at));
      if (!fresh.has(ds)) { fresh.add(ds); DB.historyByDate[ds] = []; }
    });
    addHistory(careRows);
    DB.dailyFrom = start;
  }

  // ===== 歷史紀錄：由照護紀錄內容＋誰存的（created_by）組出來，資料庫不另外存顯示文字 =====
  let blankRec = null, pendingHistory = null;
  // 操作者：有存護理師名字（共用帳號）就用名字，否則用存這筆紀錄的帳號
  function setOperator(rec, itemKey, userId, by) {
    const name = by || profileName[userId] || "";
    ITEM_FIELDS[itemKey].forEach(f => {
      const v = rec[f];
      if (v && typeof v === "object" && !Array.isArray(v)) v.operator = name;
    });
  }
  // 一筆照護紀錄 → 歷史紀錄的幾筆事件（護理師頁用和「紀錄預覽」同一套文字；其他頁只需要項目和時間）
  function historyEntries(r) {
    const d = new Date(r.performed_at), ds = ymd(d), hh = pad(d.getHours()), k = r.item_key;
    if (!ITEM_FIELDS[k] || k === "_hour") return [];
    const rec = Object.assign(clone(blankRec) || {}, { hour: hh });
    applyItem(rec, k, (r.data && r.data.rec) || {});
    setOperator(rec, k, r.created_by, r.data && r.data.by);
    if (typeof window.buildRecordEntries === "function" && blankRec) {
      try {
        return window.buildRecordEntries(rec).filter(e => e.itemKey === k).map(e => ({
          date: ds, time: e.execTime, type: e.label, category: e.category, content: e.text, operator: e.operator, source: "nurse", itemKey: k
        }));
      } catch (e) { console.warn("[cloud] 歷史紀錄整理失敗：", e.message); }
    }
    const meta = ITEM_FIELDS[k].map(f => rec[f]).find(v => v && typeof v === "object" && v.execTime) || {};
    return [{ date: ds, time: meta.execTime || `${hh}:00`, type: itemLabel(k), category: "", content: "", operator: (r.data && r.data.by) || profileName[r.created_by] || "", source: "nurse", itemKey: k }];
  }
  function addHistory(rows) {
    const H = CareMasterDB.historyByDate = CareMasterDB.historyByDate || {};
    rows.forEach(r => historyEntries(r).forEach(ev => (H[ev.date] = H[ev.date] || []).push(ev)));
  }
  // 頁面程式（紀錄文字的寫法）載完之後才整理
  function applyHistoryRows() {
    if (!pendingHistory) return;
    CareMasterDB.historyByDate = {};
    addHistory(pendingHistory);
    pendingHistory = null;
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

  // ===== 比對與寫回 =====
  const snap = { items: {}, tasks: {}, disposals: {}, handover: {}, config: "", guides: {}, roster: {}, schedule: {}, slots: {}, shop: {}, assign: {}, ointments: "", wounds: {} };

  // 待辦內容的比對用字串
  function taskKey(t) { return JSON.stringify([t.title, t.note || "", t.date || "", t.time, !!t.done, !!t.isUrgent]); }
  // 培雅設定的內容，比對有沒有改用
  function configPayload() {
    const DB = CareMasterDB;
    return JSON.stringify({
      aiTrainingRules: DB.aiTrainingRules || [], milkNote: DB.milkNote || ""
    });
  }

  // 把目前所有資料拍一張「快照」，下次比對差異
  function takeSnapshots() {
    const DB = CareMasterDB;
    snap.medTimes = {};
    (DB.medicationOrders || []).forEach(m => { if (isUuid(m.dbId)) snap.medTimes[m.dbId] = medTimeKey(m); });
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
    takeExtraSnapshots();
  }

  let busy = null, pending = false;
  // 還有沒有改了但沒上傳的（離開頁面前要警告）
  function hasUnsynced() {
    try {
      const DB = CareMasterDB;
      for (const h of Object.keys(DB.hourlyRecords)) for (const k of ITEM_KEYS) if (snap.items[`${h}|${k}`] !== itemSnapshot(DB.hourlyRecords[h], k)) return true;
      if (has.chat && (DB.chatMessages || []).some(m => !m.dbId)) return true;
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
        await syncExtras();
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
    try { await fn(); lastOwnWriteAt = Date.now(); setPill("ok", `已儲存到雲端・${label}`); return true; }
    catch (e) {
      if (e.offline) {
        setPill("err", `沒有網路，已先存在這台裝置（${offlineCount()} 筆），有網路會自動送出`);
        return true;
      }
      const msg = e.message || String(e);
      // 資料庫拒絕（例如數值超出合理範圍）→ 不再重試，直接提醒
      if (/violates|invalid input|check constraint|permission denied|row-level security|超出合理範圍/i.test(msg)) {
        if (/row-level security|permission denied/i.test(msg) && await kickIfDisabled()) return false;
        setPill("err", `雲端拒絕儲存（${label}）：${translateErr(msg)}`);
        toast(`雲端未儲存：${translateErr(msg)}`);
        return true;
      }
      throw e;
    }
  }
  // 資料庫的錯誤訊息翻成看得懂的中文
  function translateErr(msg) {
    if (/超出合理範圍/.test(msg)) return msg.replace(/^.*?超出合理範圍：/, "") + " 超出合理範圍";
    if (/staff_roster_name_uq|staff_roster_profile_uq/.test(msg)) return "人員名單已經有這個人";
    if (/row-level security|permission denied/.test(msg)) return "沒有權限";
    return msg;
  }

  // ---- 每小時照護紀錄 ----
  async function syncItems() {
    const DB = CareMasterDB, day = recDay();
    const tag = recordDay ? `${day.slice(5).replace("-", "/")} ` : "";
    for (const h of Object.keys(DB.hourlyRecords)) {
      const rec = DB.hourlyRecords[h];
      for (const k of ITEM_KEYS) {
        const key = `${h}|${k}`, now = itemSnapshot(rec, k);
        if (snap.items[key] === now) continue;
        const ok = await guarded(k === "_hour" ? `${tag}${h}:00` : `${tag}${h}:00 ${itemLabel(k)}`, () => persistItem(day, h, k, rec));
        if (ok) { snap.items[key] = now; scheduleDerivedRefresh(); }
      }
    }
  }
  // 圖表的「今天」是資料庫從照護紀錄算出來的；自己剛存了紀錄 → 重抓今天的量測，圖表、月表、首頁跟著更新
  let derivedTimer = null;
  function scheduleDerivedRefresh() {
    clearTimeout(derivedTimer);
    derivedTimer = setTimeout(async () => {
      try {
        if (recordDay) { await refreshBackfillDay(recordDay); return; }
        const vitals = await q(Cloud.sb.from("vitals").select("measured_at, bt, hr, rr, spo2, sbp, dbp, glucose, insulin_units")
          .eq("patient_id", PID()).gte("measured_at", dayStartIso(0)).lt("measured_at", dayStartIso(1)).order("measured_at"));
        buildChartData(vitals);
        callAll(["renderCharts", "renderMonthlyTable", "renderDashboard", "renderOverviewVitals", "renderPeiyaDashboard", "renderRiskAlerts", "renderGlucoseAnalysis"]);
      } catch (e) { console.warn("[cloud] 圖表更新失敗：", e.message); }
    }, 1500);
  }
  // 補登存了以前的紀錄：重抓那一天的量測和進出量，圖表、月表的那一天跟著更新
  async function refreshBackfillDay(ds) {
    const from = new Date(`${ds}T00:00:00`), to = new Date(from.getTime() + 864e5);
    const [vitals, io] = await Promise.all([
      q(Cloud.sb.from("vitals").select("measured_at, bt, hr, rr, spo2, sbp, dbp, glucose, insulin_units")
        .eq("patient_id", PID()).gte("measured_at", from.toISOString()).lt("measured_at", to.toISOString())),
      q(Cloud.sb.from("intake_output").select("occurred_at, kind, amount_ml")
        .eq("patient_id", PID()).gte("occurred_at", from.toISOString()).lt("occurred_at", to.toISOString()))
    ]);
    delete CareMasterDB.daily[ds];
    mergeDaily(vitals, io);
  }
  // 照護項目的中文名稱
  function itemLabel(k) {
    try { return (typeof CARE_ITEM_LABELS !== "undefined" && CARE_ITEM_LABELS[k]) || k; } catch (e) { return k; }
  }

  // 存一個照護項目：資料庫用 save_care_record 一次作廢舊的、新增新的
  // 共用帳號另外存 data.by（是哪位護理師）
  async function persistItem(dateStr, hh, itemKey, rec) {
    const data = { rec: {} };
    let operator = "";
    ITEM_FIELDS[itemKey].forEach(f => {
      const v = clone(rec[f]);
      if (v && typeof v === "object" && !Array.isArray(v)) { operator = operator || v.operator || ""; delete v.operator; }
      data.rec[f] = v;
    });
    // 共用帳號：存下這筆是哪位護理師做的
    const by = staffNameFor(operator || (typeof window.getNurseForHour === "function" ? window.getNurseForHour(hh) : ""));
    if (by) data.by = by;
    const args = { p_patient: PID(), p_item: itemKey, p_at: slotIso(dateStr, hh), p_data: data };
    // 先在這台裝置留一份，送成功才刪；沒網路就留著等一下自動補送
    const qid = `${Cloud.me.id}|${args.p_patient}|${itemKey}|${args.p_at}`;
    OfflineQueue.put(qid, { user: Cloud.me.id, label: `${hh}:00 ${itemLabel(itemKey)}`, args });
    try {
      await q(Cloud.sb.rpc("save_care_record", args));
    } catch (e) {
      if (OfflineQueue.isNetworkError(e)) { scheduleOfflineFlush(); throw Object.assign(new Error("offline"), { offline: true }); }
      OfflineQueue.remove(qid);
      throw e;
    }
    OfflineQueue.remove(qid);
  }

  // 把這台裝置暫存的紀錄送上雲端（載入時、恢復網路時、每 30 秒）
  let flushing = null, flushTimer = null;
  function offlineCount() { return Cloud.me ? OfflineQueue.list(Cloud.me.id).length : 0; }
  function scheduleOfflineFlush() {
    if (!flushTimer) flushTimer = setInterval(() => { if (offlineCount()) flushOffline(); else { clearInterval(flushTimer); flushTimer = null; } }, 30000);
  }
  async function flushOffline() {
    if (flushing) return flushing;
    flushing = (async () => {
      let sent = 0;
      for (const item of OfflineQueue.list(Cloud.me.id)) {
        try {
          await q(Cloud.sb.rpc("save_care_record", item.args));
          OfflineQueue.remove(item.id); sent++;
        } catch (e) {
          if (OfflineQueue.isNetworkError(e)) break;
          OfflineQueue.remove(item.id);
          toast(`暫存的紀錄（${item.label || "照護紀錄"}）雲端沒有收下：${translateErr(e.message || String(e))}`);
        }
      }
      const left = offlineCount();
      if (sent && released) {
        setPill(left ? "err" : "ok", left ? `已補送 ${sent} 筆，還有 ${left} 筆等網路` : `恢復連線，已補送 ${sent} 筆暫存紀錄`);
        if (!left) toast(`已補送 ${sent} 筆暫存在這台裝置的紀錄`);
      }
      if (left) scheduleOfflineFlush();
      return sent;
    })();
    try { return await flushing; } finally { flushing = null; }
  }
  Cloud.flushOffline = flushOffline;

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
      // 還沒設定日期的管路：第一次填日期，直接寫在同一筆
      if (!snap.disposals[d.id]) {
        const ok = await guarded(`${d.name} 更換日期`, () => q(Cloud.sb.from("tubes").update({
          inserted_on: d.lastDate, note: (lastHist && lastHist.note) || null, staff_name: staffNameFor(lastHist && lastHist.operator)
        }).eq("id", d.dbId)));
        if (ok) snap.disposals[d.id] = d.lastDate;
        continue;
      }
      const ok = await guarded(`${d.name} 更換日期`, async () => {
        await q(Cloud.sb.from("tubes").update({ removed_on: d.lastDate }).eq("id", d.dbId));
        const ins = await q(Cloud.sb.from("tubes").insert({
          patient_id: PID(), kind: d.name, inserted_on: d.lastDate, change_interval_days: d.cycleDays,
          verb: d.verb || "更換", note: (lastHist && lastHist.note) || null, created_by: Cloud.me.id,
          staff_name: staffNameFor(lastHist && lastHist.operator)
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
        patient_id: PID(), note_date: todayStr(), shift_label: slot, special_note: notes[slot] || ""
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

  // ===== 其他功能：排班、人員名單、採購、聊天室、傷口、藥膏清單、 =====
  // 培雅預排的時段指定、補充資訊
  // 姓名一律從帳號／人員名單來，資料表只存「是哪一位」
  const has = {};   // 哪些功能有成功從資料庫載入（有才會自動存回去）
  const EXTRA_TABLES = new Set(["shifts", "staff_roster", "shopping_items", "wounds", "wound_assessments", "hour_assignments", "option_lists", "team_notes"]);
  const SLOT_HOURS = { "00-08": ["00", "08", 0], "08-20": ["08", "20", 0], "20-24": ["20", "00", 1] };   // 開始、結束、結束是不是隔天
  const SLOT_BY_START = { "00": "00-08", "08": "08-20", "20": "20-24" };
  // 預排指定的顯示文字由種類算
  const ASSIGN_LABEL = { water: "水指定", milk: "牛奶指定", iv: "IV 點滴指定", meds: "藥物／INHL指定", notice: "測量／處置提醒指定" };
  // 選項清單：資料庫的 list_key ↔ 頁面的欄位（藥膏護理師也能改，其他只有管理者能改）
  const OPTION_LISTS = { ointments: "availableOintments", ivPresets: "ivPresetOptions", extraSymptoms: "extraSymptomOptions" };
  const rosterById = {};   // staff_roster.id → { name, ... }（含已移除的，舊排班才查得到名字）
  const rosterDbIdByLocal = {};   // 這次開頁後才新增的人員：畫面用的暫時 id → 資料庫 id（刪除時要用）
  let supervisorRow = null;
  // 聊天室的身分：管理者＝培雅，其他＝護理師
  const chatRole = uid => profileRole[uid] === "admin" ? "peiya" : "nurse";
  let supplementFromCloud = null;
  let loadedAssignments = [];

  // 護理師頁打開時會把「今天」的預排指定套進每小時紀錄（在快照之前就做了），
  // 這裡把那幾個時段標成「有改過」，下一秒才會真的存上去
  function markAppliedAssignments() {
    const left = new Set((CareMasterDB.pendingHourAssignments || []).map(a => a.id));
    loadedAssignments.forEach(a => {
      if (left.has(a.id)) return;
      const item = a.type === "water" ? "water" : a.type === "milk" ? "milk" : "_hour";
      delete snap.items[`${a.hour}|${item}`];
    });
  }

  // 查詢失敗（通常是 patch 還沒跑、表不存在）就回傳 null，不讓整頁壞掉
  async function soft(builder) {
    try { return await q(builder); } catch (e) { console.warn("[cloud] 略過：", e.message); return null; }
  }
  // 「2026-12-06」＋「08:00」→ 資料庫用的時間
  const isoAt = (dateStr, hm) => new Date(`${dateStr}T${hm}:00`).toISOString();
  // 今天的顯示「14:05」，其他天顯示「12/05 14:05」
  function chatTime(iso) {
    const d = new Date(iso);
    return ymd(d) === todayStr() ? localHm(iso) : `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${localHm(iso)}`;
  }
  // 只接受 2026-12-06 這種完整日期
  const validDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? v : null;

  // 其他功能的資料：一次全部送出去抓（回傳 Promise）
  function fetchExtras() {
    const sb = Cloud.sb, pid = PID(), today = todayStr();
    const from = new Date(); from.setDate(from.getDate() - 14); from.setHours(0, 0, 0, 0);
    const to = new Date(); to.setDate(to.getDate() + 90); to.setHours(0, 0, 0, 0);
    const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
    return Promise.all([
      soft(sb.from("staff_roster").select("*, profile:profiles!staff_roster_profile_id_fkey(display_name)").eq("patient_id", pid).order("sort_order").order("created_at")),
      soft(sb.from("shifts").select("id, starts_at, staff_id, created_by, updated_by").eq("patient_id", pid).gte("starts_at", from.toISOString()).lt("starts_at", to.toISOString())),
      soft(sb.from("shopping_items").select("*").eq("patient_id", pid).or(`done_at.is.null,done_at.gte.${weekAgo}`).order("created_at")),
      soft(sb.from("chat_messages").select("id, created_by, staff_name, body, created_at").eq("patient_id", pid).order("created_at", { ascending: false }).limit(200)),
      soft(sb.from("hour_assignments").select("*").eq("patient_id", pid).is("applied_at", null).gte("target_date", today).order("target_date")),
      soft(sb.from("team_notes").select("id, body, data, created_at").eq("patient_id", pid).eq("kind", "supplement").order("created_at", { ascending: false }).limit(100)),
      soft(sb.from("option_lists").select("list_key, items").eq("patient_id", pid)),
      soft(sb.from("wounds").select("id, site, first_noted, healed_on, ointments, created_at").eq("patient_id", pid).order("created_at")),
      soft(sb.from("wound_assessments").select("id, wound_id, assessed_at, ointments, created_by, staff_name").eq("patient_id", pid).is("voided_at", null).order("assessed_at", { ascending: false }).limit(1000))
    ]);
  }
  // 把其他功能的資料放進畫面用的資料；prefetched 是先送出去的 fetchExtras()
  async function loadExtras(prefetched) {
    const DB = CareMasterDB, today = todayStr();
    const [roster, shifts, shop, chat, assigns, supp, opts, wounds, woundLogs] = await (prefetched || fetchExtras());

    // ---- 人員名單：有帳號的人姓名從帳號來；有帳號但還沒在名單上的護理師先列出來（管理者打開時自動存進名單） ----
    has.roster = roster !== null;
    if (has.roster) {
      Object.keys(rosterById).forEach(k => delete rosterById[k]);
      roster.forEach(r => { rosterById[r.id] = Object.assign({}, r, { displayName: r.name || (r.profile && r.profile.display_name) || profileName[r.profile_id] || "（已移除的帳號）" }); });
      const live = roster.filter(r => !r.removed_at);
      supervisorRow = live.find(r => r.role === "supervisor") || null;
      DB.supervisorPhone = (supervisorRow && supervisorRow.phone) || "";
      if (supervisorRow && supervisorRow.profile_id && profileName[supervisorRow.profile_id]) DB.patient.supervisor = profileName[supervisorRow.profile_id];
      // 護理師共用的登入帳號（名單上有連到帳號的那一列）不是一個人：不放進名單、不能排班，另外記起來給名單卡片顯示
      DB.nurseLoginAccounts = live.filter(r => r.role === "nurse" && r.profile_id).map(r => ({ name: rosterById[r.id].displayName, active: r.active }));
      DB.staffProfiles = live.filter(r => r.role === "nurse" && !r.profile_id).map(r => ({
        id: r.id, dbId: r.id, profileId: null, name: rosterById[r.id].displayName, phone: r.phone || "", active: r.active
      }));
      // 下拉選單只放在職的人
      DB.refreshStaffList();
    }

    // ---- 排班：日期 → 三個時段各是誰（時段由開始時間算、姓名從名單來） ----
    has.schedule = shifts !== null && has.roster;
    if (has.schedule) {
      DB.scheduleByDate = {};
      shifts.forEach(r => {
        const d = new Date(r.starts_at), ds = ymd(d), slot = SLOT_BY_START[pad(d.getHours())];
        if (!slot) return;
        const name = (rosterById[r.staff_id] || {}).displayName || "";
        (DB.scheduleByDate[ds] = DB.scheduleByDate[ds] || { "00-08": "", "08-20": "", "20-24": "" })[slot] = name;
      });
      applyTodaySlots();
    }

    // ---- 採購清單（完成超過 7 天的就不載入了） ----
    has.shopping = shop !== null;
    if (has.shopping) {
      DB.shoppingList = shop.map(r => ({
        id: r.id, dbId: r.id, item: r.item, start: r.start_on || "", end: r.end_on || "",
        done: !!r.done_at, doneAt: r.done_at ? new Date(r.done_at).getTime() : null, addedBy: profileName[r.created_by] || ""
      }));
    }

    // ---- 聊天室（最近 200 則） ----
    has.chat = chat !== null;
    if (has.chat) {
      DB.chatMessages = chat.reverse().map(m => ({
        dbId: m.id, sender: chatRole(m.created_by), name: m.staff_name || profileName[m.created_by] || "", time: chatTime(m.created_at), text: m.body, read: true
      }));
    }

    // ---- 培雅預排的時段指定（還沒到那天、還沒套用的） ----
    has.assign = assigns !== null;
    if (has.assign) {
      DB.pendingHourAssignments = assigns.map(r => ({
        id: r.id, dbId: r.id, date: r.target_date, hour: r.hour, type: r.kind, typeLabel: ASSIGN_LABEL[r.kind] || r.kind,
        value: r.value, assignedAt: localHm(r.created_at), applied: false
      }));
      snap.assign = {};
      DB.pendingHourAssignments.forEach(a => { snap.assign[a.id] = a.dbId; });
      loadedAssignments = DB.pendingHourAssignments.slice();
    }

    // ---- 培雅的補充資訊（頁面的變數要等頁面載完才能設，見 applySupplementNotes） ----
    has.supplement = supp !== null;
    if (has.supplement) supplementFromCloud = supp.map(n => ({ dbId: n.id, time: (n.data && n.data.time) || chatTime(n.created_at), text: n.body || "" }));

    // ---- 選項清單：藥膏、IV 選項、症狀選項 ----
    has.options = opts !== null;
    if (has.options) {
      Object.keys(OPTION_LISTS).forEach(key => {
        const row = opts.find(o => o.list_key === key);
        if (row && Array.isArray(row.items)) DB[OPTION_LISTS[key]] = row.items;
        else if (key !== "ointments") DB[OPTION_LISTS[key]] = [];
      });
      const plan = opts.find(o => o.list_key === "regularPlan");
      if (plan && plan.items && !Array.isArray(plan.items)) { DB.regularPlan = plan.items; applyRegularPlan(plan.items); }
      const lay = opts.find(o => o.list_key === "overviewLayout");
      DB.overviewLayout = lay && Array.isArray(lay.items) ? lay.items : null;
      // 培雅打勾「已處理」的通知（手機、電腦共用一份）
      const nc = opts.find(o => o.list_key === "notifChecked");
      DB.notifChecked = nc && nc.items && !Array.isArray(nc.items) ? nc.items : {};
    }

    // ---- 傷口與每次塗藥紀錄（新的在前面） ----
    has.wounds = wounds !== null && woundLogs !== null;
    if (has.wounds) {
      DB.wounds = wounds.map(w => ({
        id: w.id, dbId: w.id, location: w.site, status: w.healed_on ? "已癒合" : "未癒合",
        createdDate: w.first_noted || ymd(new Date(w.created_at)), healedDate: w.healed_on, ointments: w.ointments || [],
        history: woundLogs.filter(a => a.wound_id === w.id).map(a => ({
          dbId: a.id, date: ymd(new Date(a.assessed_at)), time: localHm(a.assessed_at),
          ointments: a.ointments || [], operator: a.staff_name || profileName[a.created_by] || ""
        }))
      }));
    }
  }

  // 補充資訊是培雅頁自己宣告的變數，頁面程式跑完才能把雲端的內容放進去
  function applySupplementNotes() {
    if (!supplementFromCloud) return;
    try { if (typeof peiyaSupplementNotes !== "undefined") peiyaSupplementNotes = supplementFromCloud; } catch (e) {}
  }

  // 今天的排班 → 頂部三個時段（培雅排的標記成鎖住）
  function applyTodaySlots() {
    const DB = CareMasterDB, s = (DB.scheduleByDate || {})[todayStr()] || {};
    // 排到離職或已不在名單的人，當成未排班（紀錄不能用離職的人署名；護理師頁會請值班的人重選）
    Object.keys(DB.staffSlots).forEach(k => {
      const ok = s[k] && DB.staffStatus(s[k]) === "active";
      DB.staffSlots[k].nurse = ok ? s[k] : "未排班";
    });
  }
  // 排班改了今天的人，頂部的值班人員也要跟著換
  function syncStaffSlotsToPage() {
    const DB = CareMasterDB;
    if (!has.schedule) return;
    applyTodaySlots();
    snap.slots = {}; Object.keys(DB.staffSlots).forEach(k => { snap.slots[k] = DB.staffSlots[k].nurse; });
  }

  // ---- 比對用的快照 ----
  const rosterKey = (p, i) => JSON.stringify([p.name, p.phone || "", !!p.active, i]);
  const shopKey = s => JSON.stringify([s.item, s.start || "", s.end || "", !!s.done]);
  const woundKey = w => JSON.stringify([w.location, w.status, w.healedDate || null, w.ointments || []]);
  const peiyaMedKey = m => JSON.stringify([m.name, m.freq || "", (m.hours || []).slice().sort()]);
  function takeExtraSnapshots() {
    const DB = CareMasterDB;
    snap.roster = {}; (DB.staffProfiles || []).forEach((p, i) => { if (p.dbId) snap.roster[p.id] = rosterKey(p, i); });
    snap.schedule = {}; Object.keys(DB.scheduleByDate || {}).forEach(d => { snap.schedule[d] = JSON.stringify(DB.scheduleByDate[d]); });
    snap.slots = {}; Object.keys(DB.staffSlots || {}).forEach(k => { snap.slots[k] = DB.staffSlots[k].nurse; });
    snap.shop = {}; (DB.shoppingList || []).forEach(s => { if (s.dbId) snap.shop[s.id] = shopKey(s); });
    snap.options = {}; Object.keys(OPTION_LISTS).forEach(k => { snap.options[k] = JSON.stringify(DB[OPTION_LISTS[k]] || []); });
    snap.options.regularPlan = JSON.stringify(DB.regularPlan || null);
    snap.options.overviewLayout = JSON.stringify(DB.overviewLayout || null);
    snap.options.notifChecked = JSON.stringify(DB.notifChecked || {});
    snap.peiyaMeds = {}; (DB.peiyaMedications || []).forEach(m => { if (isUuid(m.dbId)) snap.peiyaMeds[m.dbId] = peiyaMedKey(m); });
    snap.supPhone = DB.supervisorPhone || "";
    snap.wounds = {}; (DB.wounds || []).forEach(w => { if (w.dbId) snap.wounds[w.id] = woundKey(w); });
  }

  async function syncExtras() {
    await syncNurseMeds();
    await syncMedTimes();
    if (Cloud.me.role === "admin") await syncPeiyaMeds();
    if (has.roster && Cloud.me.role === "admin") { await syncRoster(); await syncSupervisorPhone(); }
    if (has.schedule) await syncSchedule();
    if (has.shopping) await syncShopping();
    if (has.chat) await syncChat();
    if (has.assign) await syncAssignments();
    if (has.supplement) await syncNotes();
    if (has.options) await syncOptions();
    if (has.wounds) await syncWounds();
  }

  // ---- 醫囑的藥：培雅改的名稱、頻率、給藥時間（整點、星期）寫回 medication_orders；移除＝停用 ----
  const medTimeKey = m => JSON.stringify([m.name, m.freq || "", m.hours || [], m.weekdays || []]);
  async function syncMedTimes() {
    snap.medTimes = snap.medTimes || {};
    for (const m of CareMasterDB.medicationOrders || []) {
      if (!isUuid(m.dbId) || m.addedByPeiya) continue;
      const k = medTimeKey(m);
      if (snap.medTimes[m.dbId] === k) continue;
      const row = { frequency: m.freq || null, scheduled_hours: (m.hours || []).map(Number), weekdays: (m.weekdays || []).map(Number) };
      // 改了藥名：劑量原本跟藥名合在一起顯示，改名後整串存在藥名
      if (m.origName !== undefined && m.name !== m.origName) Object.assign(row, { name: m.name, dose: null });
      const ok = await guarded(`藥物【${m.name}】`, () => q(Cloud.sb.from("medication_orders").update(row).eq("id", m.dbId)));
      if (ok) { snap.medTimes[m.dbId] = k; m.origName = m.name; }
    }
    const removed = CareMasterDB.removedMedIds || [];
    while (removed.length) {
      const id = removed[0];
      const ok = await guarded("移除藥物", () => q(Cloud.sb.from("medication_orders").update({ active: false }).eq("id", id)));
      if (!ok) break;
      removed.shift();
      delete snap.medTimes[id];
    }
  }

  // ---- 培雅在後台新增／改時間／移除的藥：寫回 medication_orders（source = peiya；移除＝停用） ----
  async function syncPeiyaMeds() {
    const list = CareMasterDB.peiyaMedications || [];
    snap.peiyaMeds = snap.peiyaMeds || {};
    const seen = new Set();
    for (const m of list) {
      if (m.dbId === "rejected") continue;
      const row = { name: m.name, frequency: m.freq || null, scheduled_hours: (m.hours || []).map(Number).sort((a, b) => a - b) };
      if (isUuid(m.dbId)) {
        seen.add(m.dbId);
        const k = peiyaMedKey(m);
        if (snap.peiyaMeds[m.dbId] === k) continue;
        const ok = await guarded(`藥物【${m.name}】`, () => q(Cloud.sb.from("medication_orders").update(row).eq("id", m.dbId)));
        if (ok) snap.peiyaMeds[m.dbId] = k;
      } else if (!m.dbId) {
        m.dbId = "saving";
        const ok = await guarded(`藥物【${m.name}】`, async () => {
          m.dbId = (await q(Cloud.sb.from("medication_orders").insert(Object.assign(row, { patient_id: PID(), source: "peiya", created_by: Cloud.me.id })).select("id").single())).id;
          snap.peiyaMeds[m.dbId] = peiyaMedKey(m);
          seen.add(m.dbId);
        });
        if (!ok || !isUuid(m.dbId)) m.dbId = "rejected";
      }
    }
    for (const id of Object.keys(snap.peiyaMeds)) {
      if (seen.has(id)) continue;
      const ok = await guarded("移除藥物", () => q(Cloud.sb.from("medication_orders").update({ active: false }).eq("id", id)));
      if (ok) delete snap.peiyaMeds[id];
    }
  }

  // ---- 培雅的電話：存在人員名單的「照護主管」那一列 ----
  async function syncSupervisorPhone() {
    const phone = (CareMasterDB.supervisorPhone || "").trim();
    if (phone === snap.supPhone) return;
    const ok = await guarded("培雅的電話", async () => {
      if (supervisorRow) await q(Cloud.sb.from("staff_roster").update({ phone: phone || null }).eq("id", supervisorRow.id));
      else supervisorRow = await q(Cloud.sb.from("staff_roster").insert({ patient_id: PID(), profile_id: Cloud.me.id, role: "supervisor", phone: phone || null }).select("*").single());
    });
    if (ok) snap.supPhone = phone;
  }

  // ---- 護理師「＋ 新增藥物」：還沒存過的寫進 medication_orders ----
  async function syncNurseMeds() {
    for (const m of CareMasterDB.medicationOrders || []) {
      if (!m.addedByNurse || m.dbId) continue;
      m.dbId = "saving";
      const ok = await guarded(`藥物【${m.name}】`, async () => {
        m.dbId = (await q(Cloud.sb.from("medication_orders").insert({
          patient_id: PID(), name: m.name, frequency: m.freq || null, scheduled_hours: [], source: "nurse", created_by: Cloud.me.id
        }).select("id").single())).id;
        (snap.medTimes = snap.medTimes || {})[m.dbId] = medTimeKey(m);
      });
      if (!ok) m.dbId = "rejected";
    }
  }

  // ---- 排班：有改的時段寫進 shifts（同一個開始時間只有一筆，所以用 upsert） ----
  async function syncSchedule() {
    const DB = CareMasterDB, today = todayStr();
    // 護理師頁直接換「今天」的值班人員 → 也算是改了今天的排班
    Object.keys(DB.staffSlots || {}).forEach(k => {
      const name = DB.staffSlots[k].nurse;
      if (name === snap.slots[k]) return;
      snap.slots[k] = name;
      const day = DB.scheduleByDate[today] = DB.scheduleByDate[today] || { "00-08": "", "08-20": "", "20-24": "" };
      day[k] = name === "未排班" ? "" : name;
    });
    for (const d of Object.keys(DB.scheduleByDate || {})) {
      const now = JSON.stringify(DB.scheduleByDate[d]);
      if (snap.schedule[d] === now) continue;
      const before = snap.schedule[d] ? JSON.parse(snap.schedule[d]) : {};
      const rows = Object.keys(SLOT_HOURS).filter(k => (DB.scheduleByDate[d][k] || "") !== (before[k] || "")).map(k => {
        const [s, e, nextDay] = SLOT_HOURS[k];
        const end = new Date(`${d}T${e}:00:00`); if (nextDay) end.setDate(end.getDate() + 1);
        return { patient_id: PID(), starts_at: isoAt(d, `${s}:00`), ends_at: end.toISOString(), staff_id: staffIdByName(DB.scheduleByDate[d][k]) };
      });
      const missing = Object.keys(SLOT_HOURS).filter(k => DB.scheduleByDate[d][k] && !staffIdByName(DB.scheduleByDate[d][k]));
      if (missing.length) { toast(`${DB.scheduleByDate[d][missing[0]]} 還沒存進人員名單，排班稍後再存`); continue; }
      const ok = !rows.length || await guarded(`${d} 排班`, () => q(Cloud.sb.from("shifts").upsert(rows, { onConflict: "patient_id,starts_at" })));
      if (ok) snap.schedule[d] = now;
    }
  }

  // 排班上的姓名 → 人員名單的哪一位（名單上的優先，再找已移除的）
  function staffIdByName(name) {
    if (!name) return null;
    const p = (CareMasterDB.staffProfiles || []).find(x => x.name === name && isUuid(x.dbId));
    if (p) return p.dbId;
    const old = Object.values(rosterById).find(r => r.displayName === name);
    return old ? old.id : null;
  }

  // 常規水量、牛奶時段以資料庫為準（option_lists 的 regularPlan；到點推播也讀這一份）
  function applyRegularPlan(plan) {
    const water = plan.water || {}, milk = Array.isArray(plan.milk) ? plan.milk : [];
    Object.keys(CareMasterDB.hourlyRecords).forEach(h => {
      const rec = CareMasterDB.hourlyRecords[h];
      if (rec.water) rec.water.plan = Number(water[h]) > 0 ? Number(water[h]) : null;
      if (rec.milk) {
        rec.milk.isRegular = milk.includes(h);
        if (plan.milkDM != null) rec.milk.planDM = plan.milkDM;
        if (plan.milkLowRes != null) rec.milk.planLowRes = plan.milkLowRes;
      }
    });
  }


  // ---- 人員名單（管理者）：新的新增、改的更新、刪掉的標記移除 ----
  async function syncRoster() {
    const list = CareMasterDB.staffProfiles || [];
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const p = list[i], k = rosterKey(p, i);
      seen.add(p.id);
      if (isUuid(p.dbId)) rosterDbIdByLocal[p.id] = p.dbId;
      if (snap.roster[p.id] === k) continue;
      const ok = await guarded(`人員【${p.name}】`, async () => {
        // 名單上的人都沒有自己的帳號（護理師共用一個帳號），姓名直接存在名單
        const row = { name: p.name, active: !!p.active, sort_order: i, phone: (p.phone || "").trim() || null };
        if (p.dbId) await q(Cloud.sb.from("staff_roster").update(row).eq("id", p.dbId));
        else {
          const ins = await q(Cloud.sb.from("staff_roster").insert(Object.assign(row, { patient_id: PID(), profile_id: null })).select("*").single());
          p.dbId = ins.id;
          rosterDbIdByLocal[p.id] = ins.id;
          rosterById[ins.id] = Object.assign({}, ins, { displayName: p.name });
        }
      });
      if (ok) snap.roster[p.id] = k;
    }
    for (const id of Object.keys(snap.roster)) {
      if (seen.has(id)) continue;
      const dbId = isUuid(id) ? id : rosterDbIdByLocal[id];
      const ok = !dbId || await guarded("移除人員", () => q(Cloud.sb.from("staff_roster").update({ removed_at: new Date().toISOString() }).eq("id", dbId)));
      if (ok) delete snap.roster[id];
    }
  }

  // ---- 採購清單（打勾完成過 7 天會從畫面消失，但資料庫裡還在） ----
  async function syncShopping() {
    for (const s of CareMasterDB.shoppingList || []) {
      const k = shopKey(s);
      if (snap.shop[s.id] === k) continue;
      const row = {
        item: s.item, start_on: validDate(s.start), end_on: validDate(s.end),
        done_at: s.done ? new Date(s.doneAt || Date.now()).toISOString() : null, done_by: s.done ? Cloud.me.id : null
      };
      const ok = await guarded(`採購【${s.item}】`, async () => {
        if (s.dbId) await q(Cloud.sb.from("shopping_items").update(row).eq("id", s.dbId));
        else s.dbId = (await q(Cloud.sb.from("shopping_items").insert(Object.assign(row, { patient_id: PID() })).select("id").single())).id;
      });
      if (ok) snap.shop[s.id] = k;
    }
  }

  // ---- 聊天室：還沒送上去的訊息（沒有 dbId）就送 ----
  async function syncChat() {
    for (const m of CareMasterDB.chatMessages || []) {
      if (m.dbId || m._sending) continue;
      // 身分由帳號決定；護理師共用帳號另外存是哪位護理師
      const staff = staffNameFor(m.name);
      m.name = staff || Cloud.me.display_name;
      m.sender = chatRole(Cloud.me.id);
      m._sending = true;
      const ok = await guarded("聊天訊息", async () => {
        const row = await q(Cloud.sb.from("chat_messages").insert({ patient_id: PID(), body: m.text || "", staff_name: staff }).select("id").single());
        m.dbId = row.id;
      });
      if (!ok) m.dbId = "rejected";   // 資料庫拒絕的就不要一直重送
      m._sending = false;
    }
  }

  // 別人傳來的訊息：加到聊天室，沒打開就加未讀數字
  function receiveChat(row) {
    const DB = CareMasterDB;
    if ((DB.chatMessages || []).some(m => m.dbId === row.id)) return;
    const name = row.staff_name || profileName[row.created_by] || "";
    DB.chatMessages.push({ dbId: row.id, sender: chatRole(row.created_by), name, time: chatTime(row.created_at), text: row.body, read: false });
    const drawerId = PAGE === "peiya.html" ? "peiyaChatDrawer" : "chatDrawer";
    const drawer = document.getElementById(drawerId);
    const open = drawer && !drawer.classList.contains("hidden");
    try {
      if (PAGE === "peiya.html") {
        if (open) { DB.chatMessages[DB.chatMessages.length - 1].read = true; callAll(["renderPeiyaChatMessages"]); }
        else { peiyaChatUnreadCount++; callAll(["updatePeiyaChatBadge"]); }
      } else if (!IS_FRAME) {
        if (open) { DB.chatMessages[DB.chatMessages.length - 1].read = true; callAll(["renderChatMessages"]); }
        else { chatUnreadCount++; callAll(["updateChatBadge"]); }
      }
    } catch (e) { console.error(e); }
    if (!open && !IS_FRAME) {
      toast(`${name}：${String(row.body).slice(0, 20)}`);
      try { if (typeof window.sendDeviceNotification === "function") window.sendDeviceNotification(`${name} 傳來新訊息`, row.body); } catch (e) {}
    }
  }

  // ---- 培雅預排的時段指定：新的新增；從清單上消失的（當天套用了）標記已套用 ----
  async function syncAssignments() {
    const list = CareMasterDB.pendingHourAssignments || [];
    const seen = new Set();
    for (const a of list) {
      seen.add(a.id);
      if (a.dbId) continue;
      const ok = await guarded(`${a.date} ${a.hour}:00 指定`, async () => {
        a.dbId = (await q(Cloud.sb.from("hour_assignments").insert({
          patient_id: PID(), target_date: a.date, hour: a.hour, kind: a.type, value: String(a.value)
        }).select("id").single())).id;
      });
      if (ok) snap.assign[a.id] = a.dbId;
    }
    for (const id of Object.keys(snap.assign)) {
      if (seen.has(id)) continue;
      const ok = await guarded("套用預排指定", () => q(Cloud.sb.from("hour_assignments").update({ applied_at: new Date().toISOString() }).eq("id", snap.assign[id])));
      if (ok) delete snap.assign[id];
    }
  }

  // ---- 補充資訊：只會新增 ----
  async function syncNotes() {
    let notes = [];
    try { if (typeof peiyaSupplementNotes !== "undefined") notes = peiyaSupplementNotes; } catch (e) {}
    for (const n of notes.slice().reverse()) {
      if (n.dbId) continue;
      const ok = await guarded("補充資訊", async () => {
        n.dbId = (await q(Cloud.sb.from("team_notes").insert({ patient_id: PID(), kind: "supplement", body: n.text, data: { time: n.time } }).select("id").single())).id;
      });
      if (!ok) n.dbId = "rejected";
    }
  }

  // ---- 選項清單：藥膏（護理師也能改）、IV 選項、症狀選項（管理者） ----
  async function syncOptions() {
    snap.options = snap.options || {};
    for (const key of Object.keys(OPTION_LISTS)) {
      if (key !== "ointments" && Cloud.me.role !== "admin") continue;
      const now = JSON.stringify(CareMasterDB[OPTION_LISTS[key]] || []);
      if (snap.options[key] === now) continue;
      const label = key === "ointments" ? "藥膏清單" : key === "ivPresets" ? "IV 選項" : "症狀選項";
      const ok = await guarded(label, () => q(Cloud.sb.from("option_lists").upsert({ patient_id: PID(), list_key: key, items: JSON.parse(now) })));
      if (ok) snap.options[key] = now;
    }
    // 培雅總覽卡片的順序（培雅自己拖曳排的）
    if (Cloud.me.role === "admin" && CareMasterDB.overviewLayout) {
      const now = JSON.stringify(CareMasterDB.overviewLayout);
      if (snap.options.overviewLayout !== now) {
        const ok = await guarded("總覽順序", () => q(Cloud.sb.from("option_lists").upsert({ patient_id: PID(), list_key: "overviewLayout", items: CareMasterDB.overviewLayout })));
        if (ok) snap.options.overviewLayout = now;
      }
    }
    // 培雅打勾「已處理」的通知
    if (Cloud.me.role === "admin" && CareMasterDB.notifChecked) {
      const now = JSON.stringify(CareMasterDB.notifChecked);
      if (snap.options.notifChecked !== now) {
        const ok = await guarded("通知已處理", () => q(Cloud.sb.from("option_lists").upsert({ patient_id: PID(), list_key: "notifChecked", items: CareMasterDB.notifChecked })));
        if (ok) snap.options.notifChecked = now;
      }
    }
    // 常規水量、牛奶時段：培雅在後台設定改
    if (Cloud.me.role === "admin" && CareMasterDB.regularPlan) {
      const now = JSON.stringify(CareMasterDB.regularPlan);
      if (snap.options.regularPlan !== now) {
        const ok = await guarded("常規水量與牛奶", () => q(Cloud.sb.from("option_lists").upsert({ patient_id: PID(), list_key: "regularPlan", items: CareMasterDB.regularPlan })));
        if (ok) snap.options.regularPlan = now;
      }
    }
  }

  // ---- 傷口：傷口本身有改就更新；新的塗藥紀錄就新增一筆 ----
  async function syncWounds() {
    for (const w of CareMasterDB.wounds || []) {
      const k = woundKey(w);
      if (snap.wounds[w.id] !== k) {
        const row = { site: w.location, healed_on: w.status === "已癒合" ? (validDate(w.healedDate) || todayStr()) : null, ointments: w.ointments || [] };
        const ok = await guarded(`傷口【${w.location}】`, async () => {
          if (w.dbId) await q(Cloud.sb.from("wounds").update(row).eq("id", w.dbId));
          else w.dbId = (await q(Cloud.sb.from("wounds").insert(Object.assign(row, { patient_id: PID(), first_noted: validDate(w.createdDate) || todayStr(), created_by: Cloud.me.id })).select("id").single())).id;
        });
        if (ok) snap.wounds[w.id] = k;
      }
      if (!w.dbId) continue;
      for (const h of (w.history || []).slice().reverse()) {
        if (h.dbId) continue;
        const ok = await guarded(`${w.location} 塗藥紀錄`, async () => {
          h.dbId = (await q(Cloud.sb.from("wound_assessments").insert({
            wound_id: w.dbId, patient_id: PID(), assessed_at: isoAt(h.date, String(h.time || "00:00").slice(0, 5)),
            ointments: h.ointments || [], staff_name: staffNameFor(h.operator)
          }).select("id").single())).id;
        });
        if (!ok) h.dbId = "rejected";
      }
    }
  }

  // ===== 家屬頁：只拿病人數據（生命徵象、血糖、進出量），看不到護理紀錄原文 =====
  // 由資料庫的 family_vitals、family_io 提供（008 跑過才有）
  const FAMILY_DAYS = 90;
  async function loadFamily() {
    const p = Cloud.patient, pid = p.id;
    // 病人資料、量測、進出量一起抓
    const [, vit, io] = await Promise.all([
      loadProfile(),
      soft(Cloud.sb.rpc("family_vitals", { pid, days: FAMILY_DAYS })),
      soft(Cloud.sb.rpc("family_io", { pid, days: FAMILY_DAYS }))
    ]);
    await domReady;   // 等網頁其他程式載入完再整理
    CareMasterDB.familyVitals = (vit || []).map(r => ({ at: r.measured_at, bt: r.bt, hr: r.hr, rr: r.rr, spo2: r.spo2, sbp: r.sbp, dbp: r.dbp, glucose: r.glucose }));
    CareMasterDB.familyIo = (io || []).map(r => ({ at: r.occurred_at, kind: r.kind, ml: Number(r.amount_ml) || 0 }));
    CareMasterDB.familyLoadedAt = new Date().toISOString();
  }

  // ===== 病人資料（照護等級、下一次返診；005 跑過才有，沒跑就顯示「尚未填寫」） =====
  function applyPatientRow(p) {
    Cloud.patient = Object.assign(Cloud.patient || {}, p);
    CareMasterDB.patient = Object.assign({}, CareMasterDB.patient, {
      name: p.name, bed: p.bed_no || "",
      careLevel: p.care_level || "", nextVisitAt: p.next_visit_at || ""
    });
  }
  const fetchProfileRow = () => soft(Cloud.sb.from("patients").select("*").eq("id", PID()).maybeSingle());
  // 讀病人資料；prefetched 是先送出去的 fetchProfileRow()
  async function loadProfile(prefetched) {
    const pat = await (prefetched || fetchProfileRow());
    has.profile = !!pat && "care_level" in pat;
    applyPatientRow(pat || Cloud.patient);
  }
  // 寫入：成功回傳 true；005 還沒跑就提醒
  async function profileWrite(label, fn) {
    if (!has.profile) { toast("資料庫還沒更新（請先執行 005-patient-profile.sql），這項設定暫時無法儲存"); return false; }
    try { const ok = await guarded(label, fn); if (ok) await loadProfile(); return ok; }
    catch (e) { console.error(e); toast(`雲端未儲存：${translateErr(e.message || String(e))}`); return false; }
  }
  Cloud.loadHistoryRange = loadHistoryRange;

  Cloud.profile = {
    updatePatient: (f) => profileWrite("病人資料", () => q(Cloud.sb.from("patients").update({
      ...(f.name ? { name: f.name } : {}), care_level: f.careLevel || null, next_visit_at: f.nextVisitAt || null
    }).eq("id", PID()))),
    reload: loadProfile
  };
  // 別人改了病人資料 → 重抓這一塊再重畫
  function subscribeProfile() {
    const pid = PID();
    const ch = Cloud.sb.channel(`profile-${pid}-${PAGE}-${Math.random().toString(36).slice(2, 7)}`);
    const changed = (ms = 600) => {
      clearTimeout(profileTimer);
      profileTimer = setTimeout(async () => {
        if (userBusy()) return changed(2500);   // 正在編輯病人資料就等一下，免得蓋掉
        try {
          await loadProfile();
          callAll(["renderDashboard", "renderPeiyaDashboard", "renderProfileEditor", "renderFamilyView"]);
        } catch (e) { console.error(e); }
      }, ms);
    };
    ch.on("postgres_changes", { event: "*", schema: "public", table: "patients", filter: `id=eq.${pid}` }, () => changed());
    ch.subscribe();
  }
  let profileTimer = null;

  // ===== 頁面掛鉤 =====
  function installPageHooks() {
    // 紀錄的執行者：護理師共用帳號 → 那個時段選的護理師；培雅 → 培雅自己
    const origForHour = window.getNurseForHour, origForNow = window.getNurseForNow;
    const pick = n => (n && n !== "未排班" ? n : Cloud.me.display_name);
    if (typeof origForHour === "function") window.getNurseForHour = h => isNurseAccount() ? pick(origForHour(h)) : Cloud.me.display_name;
    if (typeof origForNow === "function") window.getNurseForNow = () => isNurseAccount() ? pick(origForNow()) : Cloud.me.display_name;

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
    ["saveSingleItem", "saveHandoverNote", "toggleTodayTask", "addTaskFromAdmin", "saveSharedConfig",
      "sendChatMessage", "sendPeiyaChatMessage", "addShoppingItem", "toggleShoppingItem", "saveScheduleForDate", "addStaffAdmin",
      "toggleStaffActive", "addNewWound", "onWoundStatusChange", "savePeiyaSupplementNote", "addAiTrainingRule", "submitPeiyaAssignment", "applyQuickAdjust", "cancelHourAssignment"].forEach(name => {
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
          icon: "log-out", tone: "red", title: "確定要登出嗎？", body: "已儲存的紀錄都在雲端，下次登入會看到",
          confirmLabel: "確定登出", cancelLabel: "取消", onConfirm: () => Cloud.signOut()
        });
      };
    }
    origAdd("click", (e) => {
      const a = e.target.closest && e.target.closest('a[href="index.html"][title="登出"]');
      if (a) { e.preventDefault(); Cloud.signOut(); }
    }, true);
  }

  // ===== 即時同步：別人改了資料，這裡自動更新 =====
  let lastRemoteConfigAt = 0;
  let reloadTimer = null;
  let lastOwnWriteAt = 0;   // 這個分頁最後一次成功寫入雲端的時間（剛寫完收到的通知就是自己的，不用重抓）
  // 這個頁面要聽的資料表（護理師頁、培雅頁、培雅頁裡的護理師畫面都一樣，全部都聽）
  const LIVE_TABLES = ["care_records", "tasks", "handover_notes", "tubes", "medication_orders", "patient_config", "care_guides", "guide_checks",
    "shifts", "staff_roster", "shopping_items", "wounds", "wound_assessments", "team_notes", "hour_assignments", "option_lists", "chat_messages", "patient_notes"];
  // 別人（或同一個帳號在別的裝置、別的分頁）改了資料，這裡即時收到
  function subscribeRealtime() {
    const pid = PID();
    const ch = Cloud.sb.channel(`patient-${pid}-${PAGE}-${Math.random().toString(36).slice(2, 7)}`);
    LIVE_TABLES.forEach(t => ch.on("postgres_changes", { event: "*", schema: "public", table: t, filter: `patient_id=eq.${pid}` }, (payload) => {
      const row = payload.new || {};
      const actor = row.updated_by || row.done_by || row.created_by;   // 誰改的（欄位名稱各表一致）
      // 只有「這個分頁剛剛自己寫的」才跳過；同帳號在別台裝置、別的分頁改的照樣要更新
      if (actor && actor === Cloud.me.id && Date.now() - lastOwnWriteAt < 5000) return;
      if (t === "chat_messages") { if (payload.eventType === "INSERT") receiveChat(row); return; }   // 聊天直接加上去，不用整個重抓
      if (t === "patient_config") lastRemoteConfigAt = Date.now();
      scheduleRemoteReload(800);
    }));
    ch.subscribe();
    // 手機鎖螢幕、切到別的 App 時即時連線可能斷掉 → 回到畫面就重抓一次，補上漏掉的改動
    let hiddenAt = 0;
    origAdd("visibilitychange", () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 30000) scheduleRemoteReload(300);
    });
  }
  // 幾個改動連續進來只重抓一次
  function scheduleRemoteReload(ms) {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(remoteReload, ms);
  }
  // 使用者正在打字、或有改了還沒按儲存的欄位 → 先不要重畫，免得把正在填的內容蓋掉
  function userBusy() {
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && el.type !== "checkbox" && el.type !== "radio" && el.type !== "button") return true;
    try { if (typeof dirtyItems !== "undefined" && dirtyItems.size) return true; } catch (e) {}
    return false;
  }

  // 收到別人的改動後：整份資料重抓，整頁每一塊都重畫（不再只挑幾塊，才不會有漏掉沒更新的地方）
  async function remoteReload() {
    if (userBusy()) { scheduleRemoteReload(2500); return; }
    try {
      await tick();
      // 還有沒送出去的（存檔失敗、沒網路先存手機）→ 等送出去再重抓，不然重抓會把畫面上的內容蓋掉
      if (hasUnsynced() || offlineCount()) { scheduleRemoteReload(5000); return; }
      await loadAll();
      applyHistoryRows();
      applySupplementNotes();
      if (PAGE === "nurse.html") callAll(["applyPendingHourAssignmentsForToday"]);   // 培雅指定給今天的內容套進時段
      takeSnapshots();
      markAppliedAssignments();
      refreshAllViews();
    } catch (e) { console.error(e); }
  }
  Cloud.reloadAll = () => remoteReload();
  // 照護登錄換日期（補登）：先把還沒存的送出去，再載入那一天的紀錄；回到今天就整份重抓
  Cloud.isBackfill = () => !!recordDay;
  Cloud.recordDate = () => recDay();
  Cloud.setRecordDate = async ds => {
    await tick();
    if (hasUnsynced() || offlineCount()) throw new Error("還有紀錄沒存上雲端，等存好再換日期");
    recordDay = ds && ds !== todayStr() ? ds : null;
    await loadAll();
    applyHistoryRows();
    applySupplementNotes();
    if (PAGE === "nurse.html" && !recordDay) callAll(["applyPendingHourAssignmentsForToday"]);
    takeSnapshots();
    markAppliedAssignments();
    refreshAllViews();
  };
  // 給其他共用程式（例如病人備註）用：值班護理師署名、帳號 id 換名字、記下「剛剛是自己寫的」
  Cloud.staffNameFor = staffNameFor;
  Cloud.nameOf = id => profileName[id] || "";
  Cloud.markOwnWrite = () => { lastOwnWriteAt = Date.now(); };
  // 做完很久的待辦從畫面拿掉時呼叫：不再比對它，資料庫維持「已完成」
  Cloud.forgetTask = id => { delete snap.tasks[id]; };
  // 家務打勾／取消：直接寫進資料庫（今天這一項勾了就一筆，取消就刪掉）
  Cloud.setGuideCheck = (guideId, on, dutyName) => guarded(on ? "家務打勾" : "取消家務打勾", () => on
    ? q(Cloud.sb.from("guide_checks").upsert({ patient_id: PID(), guide_id: guideId, check_date: todayStr(), staff_name: staffNameFor(dutyName) }, { onConflict: "guide_id,check_date", ignoreDuplicates: true }))
    : q(Cloud.sb.from("guide_checks").delete().eq("guide_id", guideId).eq("check_date", todayStr())));
  // 整頁重畫：頁面一打開時畫的每一塊，這裡都再畫一次
  function refreshAllViews() {
    if (PAGE === "nurse.html") {
      callAll(["refreshDisposalDates", "syncStaffSlotUI", "renderTimeline", "renderHourJumpSelect"]);
      try { if (typeof activeHour !== "undefined" && typeof loadHourData === "function") loadHourData(activeHour); } catch (e) { console.error(e); }
      callAll(["renderWoundsList", "renderHandoverUI", "renderTodayTasks", "renderShopping", "renderDisposals", "renderCareGuide",
        "renderMonthlyTable", "renderPreviewList", "syncTodayHistoryFromRecords", "renderHistoryView", "renderChatMessages", "updateChatBadge",
        "renderCharts", "renderDashboard", "refreshOverviewStats", "refreshReminderBadge", "renderIvPresetOptions", "renderOintmentManageList",
        "refreshMedNameSelectors", "renderMilkPeiyaNote"]);
    } else {
      callAll(["renderShiftStatus", "renderOverviewAll", "renderRiskAlerts", "renderGlucoseAnalysis", "renderOverviewVitals", "renderAiTrainingRules",
        "renderPeiyaChatMessages", "updatePeiyaChatBadge", "refreshOverviewStats", "refreshBellBadge", "renderStaffRoster",
        "renderWeekScheduleOverview", "renderSupplementList", "renderAssignedHours", "renderGuideAdmin", "renderIvOptions", "renderSymptomOptions",
        "renderMedList", "renderRoutinePlan", "renderSettingBadges", "refreshOverviewLayout", "refreshPatientNotes", "renderNewMedHours", "renderMilkNoteInput", "renderPeiyaDashboard", "loadAccounts"]);
      try { if (typeof scheduleSelectedDate !== "undefined" && scheduleSelectedDate && typeof renderScheduleGrid === "function") renderScheduleGrid(scheduleSelectedDate); } catch (e) {}
    }
    try { if (window.lucide) lucide.createIcons(); } catch (e) {}
  }
  // 家屬頁不能收即時通知（只能看彙整過的資料）→ 每 90 秒、回到畫面時重抓一次
  function startFamilyRefresh() {
    const again = async () => {
      if (document.visibilityState !== "visible" || userBusy()) return;
      try { await loadFamily(); callAll(["renderFamilyView"]); } catch (e) { console.warn("[cloud] 家屬頁更新失敗：", e.message); }
    };
    setInterval(again, 90000);
    origAdd("visibilitychange", again);
  }
  // 一次呼叫好幾個重畫函式，沒有的就跳過
  function callAll(names) { names.forEach(n => { try { if (typeof window[n] === "function") window[n](); } catch (e) { console.error(e); } }); }
})();
