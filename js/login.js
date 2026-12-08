/* 登入頁
 *
 * 用 Email＋密碼登入 Supabase，登入成功後看帳號的角色決定要去哪一頁：
 *   admin（培雅）→ 培雅端、nurse（護理師）→ 護理師端、family（家屬）→ 家屬頁。
 * 帳號還沒被指定角色（pending）就不讓進去，並請對方找管理者開通。
 * 網址帶 ?next=nurse.html 的話，登入後會回到原本要去的頁面（有權限才會去）。
 */

const SB_URL = "https://gdtraptwrjsmkceulvpi.supabase.co";
const SB_KEY = "sb_publishable_dZoDjxFyfBdX_bQego9wWA_jaCbwVTo";
const STORAGE_KEY = "sb-gdtraptwrjsmkceulvpi-auth-token";
const msg = document.getElementById("msg");
// 在登入框下面顯示訊息
const show = (text, kind) => { msg.textContent = text; msg.className = `msg ${kind}`; };

const params = new URLSearchParams(location.search);
const next = params.get("next");
try { const m = sessionStorage.getItem("login_msg"); if (m) { show(m, "err"); sessionStorage.removeItem("login_msg"); } } catch (e) {}

if (!window.supabase) {
  show("無法連線登入服務，請確認網路後重新整理", "err");
}
const sb = window.supabase && window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, storageKey: STORAGE_KEY } });

// 登入後看身分，帶到對應的頁面
async function routeByRole(userId) {
  const { data: prof, error } = await sb.from("profiles").select("role, display_name").eq("id", userId).maybeSingle();
  if (error) throw error;
  const { data: eff } = await sb.rpc("my_role");
  if (!prof || prof.role === "pending" || eff === "pending") {
    await sb.auth.signOut();
    throw new Error("帳號尚未開通或已停用，請聯絡培雅");
  }
  show(`歡迎，${prof.display_name}！正在進入…`, "ok");
  const home = { admin: "peiya.html", nurse: "nurse.html", family: "family.html" }[prof.role] || "nurse.html";
  const allowedNext = prof.role === "admin" ? ["peiya.html", "nurse.html"] : prof.role === "nurse" ? ["nurse.html"] : [];
  location.replace(next && allowedNext.includes(next) ? next : home);
}

// 已經登入過（例如從手機主畫面的圖示打開）就直接帶到對應的頁面
if (sb && !next) {
  sb.auth.getSession().then(async ({ data }) => {
    if (!data.session) return;
    try { await routeByRole(data.session.user.id); } catch (err) { show(err.message || String(err), "err"); }
  });
}

document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!sb) return;
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  if (!email || !password) { show("請輸入 Email 與密碼", "err"); return; }
  const btn = document.getElementById("submitBtn");
  btn.disabled = true; btn.textContent = "登入中…";
  try {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(/Invalid login/i.test(error.message) ? "Email 或密碼錯誤" : /not confirmed/i.test(error.message) ? "這個帳號還沒完成 Email 驗證" : /banned/i.test(error.message) ? "這個帳號已停用（離職），如需復職請聯絡培雅" : error.message);
    await routeByRole(data.user.id);
  } catch (err) {
    show(err.message || String(err), "err");
    btn.disabled = false; btn.textContent = "登入";
  }
});
