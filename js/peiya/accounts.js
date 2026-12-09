/* 培雅端｜帳號管理（後台設定頁最上面）
 *
 * 培雅填姓名、Email、身分（護理師／家屬）→ 建立邀請。
 * 對方到登入頁「第一次使用？設定密碼」用同一個 Email 設密碼，驗證完就自動開通。
 * 護理師一建立邀請就會出現在排班的人員名單，可以先排班。
 * 資料都在資料庫（account_invites、profiles、patient_members），示範模式只顯示範例。
 */

const ACCOUNT_ROLE_LABEL = { admin: "管理者", nurse: "護理師", family: "家屬" };
const ACCOUNT_STATUS_BADGE = {
  active:   '<span class="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">可登入</span>',
  invited:  '<span class="text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">等對方設定密碼</span>',
  disabled: '<span class="text-[11px] font-bold text-walnut-500 bg-walnut-200 px-2 py-0.5 rounded-full">已離職・無法登入</span>'
};
let accountsLoading = false;

// 文字放進畫面前先轉義
function escAccount(t) {
  return String(t == null ? "" : t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// 示範模式用的範例帳號（從示範的人員名單來，不會存）
function demoAccounts() {
  const nurses = (CareMasterDB.staffProfiles || []).filter(p => p.active).map((p, i) => ({
    user_id: "demo-" + i, invite_id: null, display_name: p.name, email: `nurse${i + 1}@example.com`, role: "nurse", status: "active"
  }));
  return [{ user_id: "demo-admin", display_name: "培雅", email: "peiya@example.com", role: "admin", status: "active" }]
    .concat(nurses, [{ user_id: null, invite_id: "demo-inv", display_name: "女兒", email: "family@example.com", role: "family", status: "invited" }]);
}

// 從資料庫抓這位病人的帳號與邀請，抓完重畫
async function loadAccounts() {
  if (!document.getElementById("accountsList")) return;
  if (!CareModel.loggedIn()) { CareMasterDB.accounts = demoAccounts(); renderAccounts(); return; }
  if (accountsLoading || !Cloud.patient) return;
  accountsLoading = true;
  try {
    const { data, error } = await Cloud.sb.rpc("patient_accounts", { pid: Cloud.patient.id });
    if (error) throw error;
    CareMasterDB.accounts = data || [];
    CareMasterDB.accountsError = "";
  } catch (e) {
    console.warn("[accounts]", e);
    // 還沒跑 009 的資料庫沒有這個函式
    CareMasterDB.accountsError = /patient_accounts|function/i.test(e.message || "") ? "資料庫還沒更新：請先在 Supabase 跑 009-account-invites.sql" : (e.message || String(e));
  } finally { accountsLoading = false; }
  renderAccounts();
  if (typeof renderStaffRoster === "function") renderStaffRoster();   // 名單上的「開帳號／等對方設定密碼」
}

// 畫出帳號列表：依身分分組，每一列有狀態與可以做的事
function renderAccounts() {
  const box = document.getElementById("accountsList");
  if (!box) return;
  const list = CareMasterDB.accounts || [];
  const err = CareMasterDB.accountsError;
  const count = document.getElementById("accountsCount");
  if (count) count.textContent = `共 ${list.filter(a => a.status === "active").length} 個可登入`;
  if (err) { box.innerHTML = `<p class="text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl p-3">${escAccount(err)}</p>`; return; }
  const groups = ["nurse", "family", "admin"].map(role => {
    const rows = list.filter(a => a.role === role);
    if (!rows.length && role === "admin") return "";
    const body = rows.length ? rows.map(a => accountRow(a, list.indexOf(a))).join("") :
      `<p class="text-xs text-walnut-400 py-2">還沒有${ACCOUNT_ROLE_LABEL[role]}帳號，用上面的表單新增。</p>`;
    return `<div><p class="text-xs font-bold text-walnut-500 mb-1.5">${ACCOUNT_ROLE_LABEL[role]}</p><div class="space-y-2">${body}</div></div>`;
  });
  box.innerHTML = groups.join("");
  if (typeof safeCreateIcons === "function") safeCreateIcons();
}

// 一列帳號（i＝在 CareMasterDB.accounts 裡的位置，按鈕用它找資料，不把姓名塞進程式碼）
function accountRow(a, i) {
  const A = `CareMasterDB.accounts[${i}]`;
  const pal = typeof avatarPalette === "function" ? avatarPalette(a.display_name || "?") : { bg: "bg-plum-100", text: "text-plum-700" };
  const actions = [];
  if (a.status === "invited") {
    actions.push(`<button onclick="copyInviteText(${A}.email)" class="text-xs font-bold px-2.5 py-1 rounded-full bg-plum-50 text-plum-700 hover:bg-plum-100 flex items-center gap-1"><i data-lucide="copy" class="w-3.5 h-3.5"></i>複製通知</button>`);
    actions.push(`<button onclick="cancelAccountInvite(${A}.invite_id, ${A}.display_name)" class="text-xs font-bold px-2.5 py-1 rounded-full text-walnut-500 hover:text-red-600 hover:bg-red-50">取消</button>`);
  } else if (a.role === "family") {
    actions.push(`<button onclick="removeFamilyAccount(${A}.user_id, ${A}.display_name)" class="text-xs font-bold px-2.5 py-1 rounded-full text-walnut-500 hover:text-red-600 hover:bg-red-50">移除</button>`);
  } else if (a.role === "nurse") {
    actions.push(`<button onclick="switchAdminTab('tab-schedule')" title="在職／離職在排班的人員名單設定" class="text-xs font-bold px-2.5 py-1 rounded-full text-walnut-500 hover:bg-walnut-100">在職／離職</button>`);
  }
  return `
    <div class="p-2.5 rounded-xl border bg-white border-walnut-200 text-xs flex items-center gap-2.5 ${a.status === "disabled" ? "opacity-60" : ""}">
      <span class="w-8 h-8 rounded-full ${pal.bg} ${pal.text} flex items-center justify-center font-bold flex-shrink-0">${escAccount((a.display_name || "?").slice(0, 1))}</span>
      <div class="flex-1 min-w-0">
        <p class="font-bold text-walnut-800 flex flex-wrap items-center gap-1.5">${escAccount(a.display_name)} ${ACCOUNT_STATUS_BADGE[a.status] || ""}</p>
        <p class="text-walnut-500 truncate mt-0.5">${escAccount(a.email || "")}</p>
      </div>
      <div class="flex items-center gap-1 flex-shrink-0">${actions.join("")}</div>
    </div>`;
}

// 新增帳號：建立邀請（Email 已經有帳號的話直接開通）
async function submitAccountInvite() {
  const name = document.getElementById("acName").value.trim();
  const email = document.getElementById("acEmail").value.trim().toLowerCase();
  const role = document.getElementById("acRole").value;
  if (!name) { showToast("請填姓名"); return; }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { showToast("Email 格式不對"); return; }
  if (!CareModel.loggedIn()) { showToast("示範模式不能新增帳號，請先登入"); return; }
  const btn = document.getElementById("acSubmit");
  btn.disabled = true;
  try {
    const { error } = await Cloud.sb.rpc("create_account_invite", { pid: Cloud.patient.id, mail: email, nm: name, r: role });
    if (error) throw error;
    document.getElementById("acName").value = "";
    document.getElementById("acEmail").value = "";
    await loadAccounts();
    if (role === "nurse" && Cloud.reloadAll) Cloud.reloadAll();   // 人員名單多了這位護理師
    const acc = (CareMasterDB.accounts || []).find(a => (a.email || "").toLowerCase() === email);
    if (acc && acc.status === "active") showToast(`${name} 已經有帳號，已直接開通為${ACCOUNT_ROLE_LABEL[role]}`);
    else { showToast(`已新增 ${name}，通知內容已複製，貼給對方就好`); copyInviteText(email, true); }
  } catch (e) {
    showToast(e.message || String(e));
  } finally { btn.disabled = false; }
}

// 要傳給對方的通知文字（LINE／簡訊貼上就好）
function inviteText(email) {
  const url = new URL("login.html", location.href);
  url.searchParams.set("signup", "1");
  url.searchParams.set("email", email);
  return `您好，培雅已經幫您開好「安心居家照護」的帳號。\n` +
    `請打開這個網址：${url.href}\n` +
    `用 ${email} 設定一組密碼，之後就用這個 Email 和密碼登入。`;
}
async function copyInviteText(email, silent) {
  const text = inviteText(email);
  try { await navigator.clipboard.writeText(text); if (!silent) showToast("通知內容已複製，貼到 LINE 或簡訊傳給對方"); }
  catch (e) { window.prompt("複製下面的文字傳給對方：", text); }
}

// 取消還沒用掉的邀請（護理師仍留在人員名單，只是不能登入）
async function cancelAccountInvite(id, name) {
  if (!CareModel.loggedIn()) { showToast("示範模式不能修改帳號"); return; }
  if (!confirm(`取消 ${name} 的帳號邀請？`)) return;
  const { error } = await Cloud.sb.from("account_invites").delete().eq("id", id);
  if (error) { showToast(error.message); return; }
  showToast(`已取消 ${name} 的邀請`);
  loadAccounts();
}

// 移除家屬帳號：之後就看不到這位病人
async function removeFamilyAccount(uid, name) {
  if (!CareModel.loggedIn()) { showToast("示範模式不能修改帳號"); return; }
  if (!confirm(`移除家屬 ${name}？移除後他就看不到病人資料。`)) return;
  const { error } = await Cloud.sb.rpc("remove_family_account", { pid: Cloud.patient.id, uid });
  if (error) { showToast(error.message); return; }
  showToast(`已移除 ${name}`);
  loadAccounts();
}

// 從排班的人員名單按「開帳號」：跳到帳號管理，姓名先填好
function goAccountInvite(name) {
  switchAdminTab("tab-settings");
  const card = document.getElementById("accountsCard");
  document.getElementById("acName").value = name || "";
  document.getElementById("acRole").value = "nurse";
  if (card) {
    card.scrollIntoView({ behavior: "smooth", block: "start" });
    card.classList.add("ring-2", "ring-plum-400");
    setTimeout(() => card.classList.remove("ring-2", "ring-plum-400"), 1600);
  }
  setTimeout(() => document.getElementById("acEmail").focus(), 400);
}

document.addEventListener("DOMContentLoaded", () => {
  if (window.Cloud && Cloud.ready) Cloud.ready.then(loadAccounts);
  else loadAccounts();
});
