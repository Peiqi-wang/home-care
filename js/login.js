/* 登入頁
 *
 * 用 Email＋密碼登入 Supabase，登入成功後看帳號的角色決定要去哪一頁：
 *   admin（培雅）→ 培雅端、nurse（護理師）→ 護理師端、family（家屬）→ 家屬頁。
 * 帳號還沒被指定角色（pending）就不讓進去，並請對方找管理者開通。
 * 網址帶 ?next=nurse.html 的話，登入後會回到原本要去的頁面（有權限才會去）。
 *
 * 另外三種畫面（同一張卡片切換）：
 *   signup：第一次使用，用培雅登記的 Email 設密碼（網址 ?signup=1&email=... 直接打開這個）
 *   forgot：忘記密碼，寄重設信
 *   reset ：從重設信點回來，設定新密碼
 */

const SB_URL = "https://gdtraptwrjsmkceulvpi.supabase.co";
const SB_KEY = "sb_publishable_dZoDjxFyfBdX_bQego9wWA_jaCbwVTo";
const STORAGE_KEY = "sb-gdtraptwrjsmkceulvpi-auth-token";
const msg = document.getElementById("msg");
// 在登入框下面顯示訊息
const show = (text, kind) => { msg.textContent = text; msg.className = `msg ${kind}`; };

const params = new URLSearchParams(location.search);
// 從首頁「護理師登入」「培雅學姊登入」進來，標題跟著換
const AS_TITLE = { nurse: "護理師登入", admin: "培雅學姊登入" }[params.get("as")];
if (AS_TITLE) document.getElementById("formTitle").textContent = AS_TITLE;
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
  try { localStorage.setItem("care_last_active", String(Date.now())); } catch (e) {}   // 剛登入，閒置計時從現在算
  const home = { admin: "peiya.html", nurse: "nurse.html", family: "family.html" }[prof.role] || "nurse.html";
  const allowedNext = prof.role === "admin" ? ["peiya.html", "nurse.html"] : prof.role === "nurse" ? ["nurse.html"] : [];
  location.replace(next && allowedNext.includes(next) ? next : home);
}

// 已經登入過（例如從手機主畫面的圖示打開）就直接帶到對應的頁面
if (sb && !next && !/type=recovery/.test(location.hash) && !params.get("token_hash")) {
  sb.auth.getSession().then(async ({ data }) => {
    if (!data.session || mode === "reset") return;
    try { await routeByRole(data.session.user.id); } catch (err) { show(err.message || String(err), "err"); }
  });
}

// 切換卡片上的畫面：login／signup／forgot／reset
const MODES = {
  login:  { title: "帳號登入", sub: "護理師、培雅、家屬都從這裡登入", btn: "登入", pw: "密碼", pw2: false, showPw: true, links: ["signup", "forgot"] },
  signup: { title: "家屬第一次使用：設定密碼", sub: "請輸入培雅幫你登記的 Email，設定一組密碼（至少 8 個字，英文和數字都要有）", btn: "設定密碼", pw: "設定密碼", pw2: true, showPw: true, links: ["login"] },
  forgot: { title: "忘記密碼", sub: "輸入你的 Email，我們會寄一組驗證碼給你", btn: "寄驗證碼", pw: "", pw2: false, showPw: false, links: ["login"] },
  code:   { title: "輸入驗證碼", sub: "驗證碼已寄到你的信箱（沒看到的話看一下垃圾郵件），輸入驗證碼和新密碼", btn: "儲存新密碼", pw: "新密碼", pw2: true, showPw: true, code: true, links: ["forgot", "login"] },
  reset:  { title: "設定新密碼", sub: "請輸入新的密碼（至少 8 個字，英文和數字都要有）", btn: "儲存新密碼", pw: "新密碼", pw2: true, showPw: true, links: [] }
};
let mode = "login";
function setMode(m) {
  const from = mode;
  mode = m;
  const c = MODES[m];
  const form = document.getElementById("loginForm");
  form.dataset.mode = m;
  document.getElementById("formTitle").textContent = (m === "login" && AS_TITLE) || c.title;
  document.getElementById("formSub").textContent = c.sub;
  document.getElementById("submitBtn").textContent = c.btn;
  document.getElementById("passwordLabel").textContent = c.pw;
  document.getElementById("passwordBox").hidden = !c.showPw;
  document.getElementById("password2Box").hidden = !c.pw2;
  document.getElementById("codeBox").hidden = !c.code;
  document.querySelector('#switchLinks a[data-go="forgot"]').textContent = m === "code" ? "沒收到？重新寄一次" : "忘記密碼？";
  document.getElementById("email").readOnly = m === "reset" || m === "code";
  document.getElementById("emailHint").hidden = m === "reset" || m === "code";
  document.getElementById("password").autocomplete = m === "login" ? "current-password" : "new-password";
  // 換成設定新密碼時，清掉瀏覽器在登入畫面自動帶入的舊密碼
  if (from === "login" && m !== "login") { document.getElementById("password").value = ""; document.getElementById("password2").value = ""; }
  if (m === "code" && from !== "code") otpCells.forEach(c => { c.value = ""; });
  document.querySelectorAll("#switchLinks a").forEach(a => { a.hidden = !c.links.includes(a.dataset.go); });
  document.getElementById("familyFirst").hidden = !c.links.includes("signup");
  msg.className = "msg"; msg.textContent = "";
}
// 驗證碼六格：打一個數字跳下一格，貼上或手機自動帶入整組會自動分好
const otpCells = [...document.querySelectorAll(".otp__cell")];
const readOtp = () => otpCells.map(c => c.value).join("");
otpCells.forEach((cell, i) => {
  cell.addEventListener("input", () => {
    const digits = cell.value.replace(/\D/g, "").slice(0, otpCells.length - i);
    cell.value = "";
    if (!digits) return;
    [...digits].forEach((d, k) => { otpCells[i + k].value = d; });
    const last = i + digits.length;
    if (last >= otpCells.length) document.getElementById("password").focus();
    else otpCells[last].focus();
  });
  cell.addEventListener("keydown", (e) => {
    if (e.key === "Backspace" && !cell.value && i > 0) { e.preventDefault(); otpCells[i - 1].value = ""; otpCells[i - 1].focus(); }
    else if (e.key === "ArrowLeft" && i > 0) otpCells[i - 1].focus();
    else if (e.key === "ArrowRight" && i < otpCells.length - 1) otpCells[i + 1].focus();
  });
  cell.addEventListener("focus", () => cell.select());
});

document.querySelectorAll("#loginForm a[data-go]").forEach(a => a.addEventListener("click", e => { e.preventDefault(); setMode(a.dataset.go); }));

// Email 欄：預設是 Gmail，只要打 @ 前面；打了 @ 就照打的完整 Email
const emailInput = document.getElementById("email");
function refreshEmailSuffix() {
  emailInput.parentElement.classList.toggle("full", emailInput.value.includes("@"));
}
// 畫面上要用的 Email（整理規則在 js/shared/email.js）
function readEmail() {
  return tidyEmail(emailInput.value);
}
// 把完整 Email 放進欄位：Gmail 只顯示 @ 前面
function setEmailField(mail) {
  const m = String(mail || "").trim();
  emailInput.value = /@gmail\.com$/i.test(m) ? m.replace(/@gmail\.com$/i, "") : m;
  refreshEmailSuffix();
}
emailInput.addEventListener("input", () => { delete emailInput.dataset.typed; refreshEmailSuffix(); });
emailInput.addEventListener("change", refreshEmailSuffix);
emailInput.addEventListener("blur", () => { if (!emailInput.readOnly && emailInput.value.trim()) { const before = emailInput.value; setEmailField(readEmail()); if (emailInput.value !== before) emailInput.dataset.typed = before; } });   // 離開欄位時把打錯的 Email 整理好給使用者看
// 瀏覽器自動帶入帳號時不一定會通知，開頁後再檢查幾次
[300, 1000, 2500].forEach(t => setTimeout(refreshEmailSuffix, t));

// 密碼旁的眼睛：顯示／隱藏密碼（兩個密碼欄一起）
document.querySelectorAll("[data-pw-eye]").forEach(b => b.addEventListener("click", () => {
  const show = document.getElementById("password").type === "password";
  ["password", "password2"].forEach(id => { document.getElementById(id).type = show ? "text" : "password"; });
  b.classList.toggle("is-on", show);
  b.setAttribute("aria-label", show ? "隱藏密碼" : "顯示密碼");
  b.title = show ? "隱藏密碼" : "顯示密碼";
}));

// 網址 ?signup=1&email=...（培雅傳的通知）→ 直接打開設定密碼
if (params.get("signup") === "1") setMode("signup");
if (params.get("email")) setEmailField(params.get("email"));

// 從重設密碼信點回來 → 設定新密碼
if (sb) sb.auth.onAuthStateChange((event, session) => {
  if (event === "PASSWORD_RECOVERY") {
    setMode("reset");
    if (session && session.user) setEmailField(session.user.email || "");
  }
});

// 信裡的連結指回這一頁（?token_hash=…&type=…），在這裡驗證；連結是自己的網址，比較不會被當成垃圾信
if (sb && params.get("token_hash") && params.get("type")) (async () => {
  const token_hash = params.get("token_hash"), type = params.get("type");
  history.replaceState(null, "", location.pathname);   // 代碼只能用一次，用過就從網址拿掉
  const { data, error } = await sb.auth.verifyOtp({ token_hash, type });
  if (error) {
    show(type === "recovery" ? "這個連結已經失效或用過了，請再按一次「忘記密碼」重新寄信" : "這個連結已經失效或用過了，請直接登入看看", "err");
    return;
  }
  if (type === "recovery") { setMode("reset"); setEmailField((data.user && data.user.email) || ""); return; }
  try { await routeByRole(data.user.id); } catch (e) { show(e.message || String(e), "err"); }
})();

// 兩次密碼要一樣、至少 8 個字、要有英文也要有數字
function checkNewPassword(pw) {
  if (pw.length < 8) throw new Error("密碼至少要 8 個字");
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) throw new Error("密碼要同時有英文字母和數字");
  if (pw !== document.getElementById("password2").value) throw new Error("兩次輸入的密碼不一樣");
}

// 第一次使用：註冊。需要驗證信的話請對方去收信；不用的話直接進去
async function doSignup(email, password) {
  checkNewPassword(password);
  const redirect = new URL("login.html", location.href).href;
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: redirect } });
  if (error) {
    if (/registered|already/i.test(error.message)) throw new Error("這個 Email 已經設定過密碼，請直接登入；忘記密碼請按「忘記密碼」");
    if (/signups? not allowed|disabled/i.test(error.message)) throw new Error("網站目前沒有開放設定密碼，請聯絡培雅");
    if (/not_invited|database error saving new user/i.test(error.message)) throw new Error("這個 Email 還沒有被培雅邀請，請先請培雅在「帳號管理」幫你開帳號");
    if (/rate limit|too many|security purposes/i.test(error.message)) throw new Error("嘗試太多次了，請等幾分鐘再試");
    if (/weak|pwned|leaked/i.test(error.message)) throw new Error("這組密碼太常見或曾經外洩，請換一組比較難猜的");
    throw error;
  }
  // Supabase 對已經有帳號的 Email 不會報錯，而是回傳沒有 identities 的使用者
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    throw new Error("這個 Email 已經設定過密碼，請直接登入；忘記密碼請按「忘記密碼」");
  }
  if (!data.session) {
    show(`已寄一封確認信到 ${email}，請到信箱按信裡的連結，按完會自動回到這裡登入。`, "ok");
    return;
  }
  try { await routeByRole(data.user.id); }
  catch (e) { throw new Error("密碼已設定，但培雅還沒幫這個 Email 開帳號。請聯絡培雅，開好後就能用這組密碼登入。"); }
}

// 忘記密碼：寄重設信，信裡的連結回到這一頁
async function doForgot(email) {
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: new URL("login.html", location.href).href });
  if (error) {
    const m = error.message || "";
    if (/not authorized/i.test(m)) throw new Error("網站的寄信服務還沒設定好，目前寄不出重設信，請聯絡培雅處理");
    if (/security purposes|seconds/i.test(m)) throw new Error("剛剛已經寄過了，請等一分鐘再按");
    if (/rate limit|too many/i.test(m)) throw new Error("這一小時寄太多封了，請晚一點再試");
    if (/sending|smtp|mail/i.test(m)) throw new Error("重設信寄送失敗（寄信服務設定有問題），請聯絡培雅");
    throw error;
  }
  setMode("code");
  show(`如果 ${email} 有帳號，驗證碼已經寄出`, "ok");
  otpCells[0].focus();
}

// 輸入驗證碼＋新密碼：驗證碼對了就存新密碼、直接進去
async function doCode(email, password) {
  const token = readOtp();
  if (!/^\d{6}$/.test(token)) throw new Error("請把信裡的 6 位數驗證碼填滿");
  checkNewPassword(password);
  const { error } = await sb.auth.verifyOtp({ email, token, type: "recovery" });
  if (error) throw new Error(/expired|invalid/i.test(error.message) ? "驗證碼不對或已經過期，請按「沒收到？重新寄一次」" : error.message);
  await doReset(password);
}

// 從重設信回來：存新密碼後直接進去
async function doReset(password) {
  checkNewPassword(password);
  const { data, error } = await sb.auth.updateUser({ password });
  if (error) throw error;
  show("新密碼已儲存", "ok");
  await routeByRole(data.user.id);
}

document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!sb) return;
  const email = readEmail();
  const password = document.getElementById("password").value;
  if (!email) { show("請輸入 Email", "err"); return; }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { show("Email 格式不對，Gmail 只打 @ 前面就好", "err"); return; }
  if (mode !== "forgot" && !password) { show("請輸入密碼", "err"); return; }
  const btn = document.getElementById("submitBtn");
  btn.disabled = true; btn.textContent = "處理中…";
  try {
    if (mode === "signup") { await doSignup(email, password); btn.disabled = false; btn.textContent = MODES[mode].btn; return; }
    if (mode === "forgot") { await doForgot(email); btn.disabled = false; btn.textContent = MODES[mode].btn; return; }
    if (mode === "reset") { await doReset(password); return; }
    if (mode === "code") { await doCode(email, password); return; }
    let { data, error } = await sb.auth.signInWithPassword({ email, password });
    // 舊帳號註冊時 Email 打錯（例如 @gmail.com.com），整理過登不進去就照原樣再試一次
    const typed = (emailInput.dataset.typed || emailInput.value).replace(/[\s\u3000]+/g, "").toLowerCase();
    if (error && /Invalid login/i.test(error.message) && typed.includes("@") && typed !== email) {
      ({ data, error } = await sb.auth.signInWithPassword({ email: typed, password }));
    }
    if (error) throw new Error(/Invalid login/i.test(error.message) ? "Email 或密碼錯誤（第一次使用請按「第一次使用？設定密碼」）" : /not confirmed/i.test(error.message) ? "這個帳號還沒完成 Email 驗證，請到信箱按確認信裡的連結" : /banned/i.test(error.message) ? "這個帳號已停用（離職），如需復職請聯絡培雅" : /rate limit|too many/i.test(error.message) ? "嘗試太多次了，請等幾分鐘再試" : error.message);
    await routeByRole(data.user.id);
  } catch (err) {
    show(err.message || String(err), "err");
    btn.disabled = false; btn.textContent = MODES[mode].btn;
  }
});
