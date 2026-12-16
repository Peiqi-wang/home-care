/* 共用｜總覽的「病人備註」卡片（培雅頁 pd、護理師頁 dash）
 *
 * 醫護人員寫給彼此看的注意事項：分類（照護注意／過敏禁忌／溝通習慣／喜好／其他）、可以標重要（排最上面）。
 * 寫錯可以按鉛筆修改內容和分類；按刪除只是從畫面拿掉，資料庫會留紀錄（archived_at）。
 * 登入後存資料庫 patient_notes（supabase/patches/012-patient-notes.sql）；示範模式只存在這次畫面。
 */
const PatientNotes = (() => {
  const CATS = {
    care: { label: "照護注意", icon: "triangle-alert", chip: "bg-amber-100 text-amber-800", box: "border-amber-200 bg-amber-50/60" },
    allergy: { label: "過敏／禁忌", icon: "ban", chip: "bg-red-100 text-red-700", box: "border-red-200 bg-red-50/60" },
    communication: { label: "溝通習慣", icon: "message-circle", chip: "bg-sky-100 text-sky-700", box: "border-sky-200 bg-sky-50/60" },
    preference: { label: "喜好", icon: "heart", chip: "bg-pink-100 text-pink-700", box: "border-pink-200 bg-pink-50/60" },
    other: { label: "其他", icon: "sticky-note", chip: "bg-walnut-100 text-walnut-700", box: "border-walnut-200 bg-walnut-50/60" }
  };
  const MAX_LEN = 500;
  let notes = [];             // 這位病人所有備註（含刪除的）
  let loaded = false, missingTable = false;
  const formCat = {};         // 每個畫面新增表單目前選的分類
  const editId = {};          // 每個畫面正在修改的備註（沒有＝新增）
  const $ = id => document.getElementById(id);
  const esc = v => window.escHtml(v);
  const logged = () => !!(window.Cloud && Cloud.enabled && Cloud.me && Cloud.patient);
  const prefixes = () => ["pd", "dash"].filter(px => $(px + "NotesList"));

  // 示範模式的範例備註
  const DEMO = [
    { id: "d1", category: "allergy", content: "對盤尼西林過敏（起紅疹），用藥前務必確認", pinned: true, author: "培雅", created_at: new Date(Date.now() - 6 * 864e5).toISOString() },
    { id: "d2", category: "communication", content: "右耳重聽，請站在左邊、放慢說話", pinned: false, author: "王護理師", created_at: new Date(Date.now() - 2 * 864e5).toISOString() },
    { id: "d3", category: "preference", content: "喜歡聽台語老歌，翻身時放音樂比較配合", pinned: false, author: "李護理師", created_at: new Date(Date.now() - 864e5).toISOString() }
  ];

  // 從資料庫抓備註（012 還沒跑的話卡片顯示提示，不影響其他功能）
  async function fetchNotes() {
    if (!logged()) { if (!loaded) notes = DEMO.slice(); loaded = true; return; }
    const { data, error } = await Cloud.sb.from("patient_notes").select("*").eq("patient_id", Cloud.patient.id)
      .order("pinned", { ascending: false }).order("created_at", { ascending: false });
    if (error) { missingTable = true; notes = []; console.warn("[病人備註]", error.message); }
    else {
      missingTable = false;
      notes = data.map(n => Object.assign(n, { author: n.staff_name || (Cloud.nameOf && Cloud.nameOf(n.created_by)) || "醫護人員" }));
    }
    loaded = true;
  }

  // 日期顯示成 12/15 14:20
  function when(iso) {
    const d = new Date(iso);
    const p = n => String(n).padStart(2, "0");
    return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  // 一則備註
  function noteHtml(n, px) {
    const c = CATS[n.category] || CATS.other;
    const off = !!n.archived_at;
    return `
      <li class="rounded-xl border px-3 py-2.5 ${off ? "border-walnut-200 bg-walnut-50 opacity-70" : c.box} ${n.pinned && !off ? "ring-1 ring-red-300" : ""}">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${c.chip}"><i data-lucide="${c.icon}" class="w-3 h-3"></i>${esc(c.label)}</span>
          ${n.pinned && !off ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-500 text-white">重要</span>` : ""}
          ${off ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-walnut-200 text-walnut-600">不再適用</span>` : ""}
          ${off ? "" : `<span class="ml-auto flex items-center gap-0.5">
            <button type="button" onclick="PatientNotes.edit('${px}','${esc(n.id)}')" class="p-1 rounded-lg text-walnut-400 hover:text-plum-600 hover:bg-white" title="修改" aria-label="修改"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
            <button type="button" onclick="PatientNotes.togglePin('${esc(n.id)}')" class="p-1 rounded-lg text-walnut-400 hover:text-red-500 hover:bg-white" title="${n.pinned ? "取消重要" : "標成重要（排最上面）"}" aria-label="${n.pinned ? "取消重要" : "標成重要"}"><i data-lucide="${n.pinned ? "pin-off" : "pin"}" class="w-3.5 h-3.5"></i></button>
            <button type="button" onclick="PatientNotes.archive('${esc(n.id)}')" class="p-1 rounded-lg text-walnut-400 hover:text-red-600 hover:bg-white" title="刪除" aria-label="刪除"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          </span>`}
        </div>
        <p class="mt-1.5 text-sm font-semibold text-walnut-800 leading-relaxed whitespace-pre-wrap break-words">${esc(n.content)}</p>
        <p class="mt-1 text-[11px] text-walnut-400">${esc(n.author || "")}・${esc(when(n.created_at))}</p>
      </li>`;
  }

  // 新增表單
  function formHtml(px) {
    const cur = formCat[px] || "care";
    return `
      <div class="rounded-xl border border-plum-200 bg-plum-50/40 p-3 space-y-2">
        ${editId[px] ? `<p class="text-xs font-bold text-plum-700">修改備註</p>` : ""}
        <div class="flex flex-wrap gap-1.5">
          ${Object.entries(CATS).map(([k, c]) => `<button type="button" onclick="PatientNotes.pickCat('${px}','${k}')" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${k === cur ? `${c.chip} border-transparent ring-2 ring-plum-300` : "bg-white text-walnut-500 border-walnut-200"}"><i data-lucide="${c.icon}" class="w-3 h-3"></i>${esc(c.label)}</button>`).join("")}
        </div>
        <textarea id="${px}NotesInput" rows="3" maxlength="${MAX_LEN}" class="w-full p-2.5 border border-walnut-200 rounded-xl bg-white text-sm"></textarea>
        <div class="flex items-center gap-2">
          <label class="flex items-center gap-1.5 text-xs font-bold text-walnut-600 mr-auto"><input id="${px}NotesPin" type="checkbox" class="w-4 h-4 accent-red-500"> 重要（排最上面）</label>
          <button type="button" onclick="PatientNotes.closeForm('${px}')" class="px-3 py-1.5 rounded-lg text-xs font-bold text-walnut-500 hover:bg-walnut-100">取消</button>
          <button type="button" onclick="PatientNotes.add('${px}')" class="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-plum-600 text-white hover:bg-plum-700">${editId[px] ? "儲存修改" : "儲存"}</button>
        </div>
      </div>`;
  }

  // 畫一個畫面的卡片
  function render(px) {
    const list = $(px + "NotesList");
    if (!list) return;
    const active = notes.filter(n => !n.archived_at);
    const shown = active;
    const cnt = $(px + "NotesCount");
    if (cnt) cnt.textContent = active.length ? `${active.length} 則` : "";
    if (missingTable) {
      list.innerHTML = `<li class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3">資料庫還沒有備註的表：請在 Supabase 跑 <b>supabase/patches/012-patient-notes.sql</b></li>`;
    } else if (!loaded) {
      list.innerHTML = `<li class="text-xs text-walnut-400">載入中…</li>`;
    } else if (!shown.length) {
      list.innerHTML = `<li class="flex flex-col items-center justify-center text-center py-6 text-walnut-400">
        <span class="w-11 h-11 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mb-2"><i data-lucide="notebook-pen" class="w-5 h-5"></i></span>
        <span class="text-sm font-bold text-walnut-600">還沒有備註</span>
        <span class="text-xs mt-0.5">過敏、溝通方式、喜好、照護上要注意的事，都可以記在這裡</span></li>`;
    } else {
      list.innerHTML = shown.map(n => noteHtml(n, px)).join("");
    }
    if (window.lucide) lucide.createIcons();
  }
  const renderAll = () => prefixes().forEach(render);

  // 打開／關上新增表單
  function openForm(px, keep) {
    const f = $(px + "NotesForm");
    if (!f) return;
    if (!keep) { delete editId[px]; formCat[px] = "care"; }   // 按「新增」從空白開始
    if (missingTable) return showToast("請先在 Supabase 跑 012-patient-notes.sql");
    f.innerHTML = formHtml(px);
    f.classList.remove("hidden");
    if (window.lucide) lucide.createIcons();
    $(px + "NotesInput").focus();
  }
  function closeForm(px) {
    delete editId[px];
    formCat[px] = "care";
    const f = $(px + "NotesForm");
    if (f) { f.classList.add("hidden"); f.innerHTML = ""; }
  }
  // 修改一則：把內容帶進表單
  function edit(px, id) {
    const n = notes.find(x => String(x.id) === String(id));
    if (!n || n.archived_at) return;
    editId[px] = n.id;
    formCat[px] = CATS[n.category] ? n.category : "other";
    openForm(px, true);
    $(px + "NotesInput").value = n.content || "";
    $(px + "NotesPin").checked = !!n.pinned;
    const f = $(px + "NotesForm");
    if (f && f.scrollIntoView) f.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  // 選分類（保留已經打的字）
  function pickCat(px, k) {
    const text = ($(px + "NotesInput") || {}).value || "", pin = ($(px + "NotesPin") || {}).checked;
    formCat[px] = k;
    openForm(px, true);
    $(px + "NotesInput").value = text;
    $(px + "NotesPin").checked = !!pin;
  }

  // 現在是誰寫的（共用護理師帳號要存值班護理師的名字）
  function authorName() {
    const duty = typeof window.getNurseForNow === "function" ? window.getNurseForNow() : "";
    if (logged()) return { staff: Cloud.staffNameFor ? Cloud.staffNameFor(duty) : null, show: (Cloud.staffNameFor && Cloud.staffNameFor(duty)) || Cloud.me.display_name };
    return { staff: null, show: duty || "示範" };
  }

  // 新增一則
  async function add(px) {
    const content = ($(px + "NotesInput").value || "").trim();
    if (!content) return showToast("請先寫備註內容");
    const row = { category: formCat[px] || "care", content: content.slice(0, MAX_LEN), pinned: $(px + "NotesPin").checked };
    // 修改模式：只改內容、分類、重要
    if (editId[px]) {
      const id = editId[px];
      closeForm(px);
      return patch(id, row, "已修改備註");
    }
    const who = authorName();
    if (logged()) {
      const { error } = await Cloud.sb.from("patient_notes").insert(Object.assign({ patient_id: Cloud.patient.id, staff_name: who.staff, created_by: Cloud.me.id }, row));
      if (error) return showToast("儲存失敗：" + error.message);
      if (Cloud.markOwnWrite) Cloud.markOwnWrite();
      await fetchNotes();
    } else {
      notes.unshift(Object.assign({ id: "d" + Date.now(), author: who.show, created_at: new Date().toISOString() }, row));
      notes.sort((a, b) => (b.pinned - a.pinned) || (b.created_at > a.created_at ? 1 : -1));
    }
    closeForm(px);          // 下一則從預設分類開始
    renderAll();
    showToast(logged() ? "已儲存備註" : "已新增（示範模式，重新整理後會還原）");
  }

  // 改一則（標重要、刪除）
  async function patch(id, change, msg) {
    const n = notes.find(x => String(x.id) === String(id));
    if (!n) return;
    if (logged()) {
      const { error } = await Cloud.sb.from("patient_notes").update(change).eq("id", id);
      if (error) return showToast("儲存失敗：" + error.message);
      if (Cloud.markOwnWrite) Cloud.markOwnWrite();
      await fetchNotes();
    } else {
      Object.assign(n, change);
      notes.sort((a, b) => (b.pinned - a.pinned) || (b.created_at > a.created_at ? 1 : -1));
    }
    renderAll();
    showToast(msg);
  }
  function togglePin(id) {
    const n = notes.find(x => String(x.id) === String(id));
    if (n) patch(id, { pinned: !n.pinned }, n.pinned ? "已取消重要" : "已標成重要，排在最上面");
  }
  function archive(id) {
    const n = notes.find(x => String(x.id) === String(id));
    if (!n) return;
    const go = () => patch(id, { archived_at: new Date().toISOString() }, "已刪除備註");
    if (typeof window.showAppModal !== "function") { if (confirm("確定刪除這則備註？")) go(); return; }
    window.showAppModal({ icon: "trash-2", tone: "red", title: "確定刪除這則備註？", body: n.content || "", confirmLabel: "確定刪除", cancelLabel: "取消", onConfirm: go });
  }

  // 別的裝置改了（即時同步通知）就重抓
  async function refresh() { await fetchNotes(); renderAll(); }
  window.refreshPatientNotes = refresh;

  document.addEventListener("DOMContentLoaded", () => { if (prefixes().length) { renderAll(); refresh(); } });
  return { openForm, closeForm, pickCat, add, edit, togglePin, archive, refresh };
})();
