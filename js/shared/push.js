/* 共用｜手機通知（推播）
 *
 * 按「開啟手機通知」→ 問使用者要不要收通知 → 向手機的推播服務訂閱 → 把這台裝置記到資料庫（push_subscriptions）。
 * 之後資料庫有事（聊天、生命徵象異常、培雅臨時指定、到點提醒）會透過 Edge Function「push」送到通知列，App 關著也收得到。
 * iPhone／iPad 一定要先「加入主畫面」，從主畫面的圖示打開才能開啟通知（Apple 的規定）。
 * 同一台裝置換人登入時，會自動改成收目前登入者的通知。
 */
window.PushSetup = (function () {
  const IN_FRAME = window.top !== window;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

  // 註冊 Service Worker（推播、沒網路也打得開都靠它）
  if ("serviceWorker" in navigator && !IN_FRAME && location.protocol !== "file:") {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  // 跳一則提示
  function notify(msg) {
    if (typeof window.showToast === "function") window.showToast(msg);
    else alert(msg);
  }

  // iPhone／iPad 還沒加到主畫面：教使用者怎麼加
  function showIosGuide() {
    const body = "iPhone／iPad 要先把網站加到主畫面才能收通知：\n1. 用 Safari 打開這個網站\n2. 按下方的「分享」按鈕（方框加向上箭頭）\n3. 選「加入主畫面」\n4. 從主畫面的「安心居家照護」圖示打開，登入後再按一次「開啟手機通知」";
    if (typeof window.showAppModal === "function") {
      window.showAppModal({ icon: "smartphone", title: "先加入主畫面", body, confirmLabel: "知道了", cancelLabel: "關閉", onConfirm: () => {} });
    } else alert(body);
  }

  // base64url 公鑰 → 位元組（訂閱要用）
  function keyBytes(b64) {
    const s = b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4);
    return Uint8Array.from(atob(s), c => c.charCodeAt(0));
  }

  // 拿推播公鑰：資料庫有就用；還沒有就請 Edge Function 產生一組
  async function publicKey() {
    const { data } = await Cloud.sb.rpc("push_public_key");
    if (data) return data;
    const { data: r, error } = await Cloud.sb.functions.invoke("push", { body: { action: "key" } });
    if (error || !r || !r.publicKey) {
      const st = error && error.context && error.context.status;
      if (st === 404) throw new Error("手機通知還沒啟用：要先到 Supabase 的 Edge Functions 部署「push」（步驟在 supabase/README.md「手機通知」）");
      throw new Error("手機通知服務沒有回應" + (st ? "（錯誤 " + st + "）" : "") + "，請到 Supabase → Edge Functions → push → Logs 看原因");
    }
    return r.publicKey;
  }

  // 把這台裝置記成「目前登入的人」的
  async function claim(sub) {
    const j = sub.toJSON();
    const { error } = await Cloud.sb.rpc("claim_push_subscription", {
      p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_user_agent: navigator.userAgent
    });
    if (error) throw new Error(error.message);
  }

  // 按鈕：開啟手機通知（第一件事一定要先問權限，iOS 才會跳出詢問視窗）
  async function enable() {
    if (!window.Cloud || !Cloud.enabled) { notify("示範模式不能開啟手機通知，請先登入"); return; }
    if (!supported) {
      if (isIOS && !standalone) showIosGuide();
      else notify("這個瀏覽器不支援手機通知，iPhone／iPad 請用 Safari 加入主畫面後再開");
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      // 手機和電腦開通知的地方不一樣
      const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
      notify(mobile ? "通知被關掉了：請到手機的「設定 → 通知 → 安心居家照護」打開後再試一次"
                    : "通知被瀏覽器擋住了：請按網址列左邊的圖示 → 通知 → 允許，再按一次這個鈴鐺");
      render();
      return;
    }
    try {
      await Cloud.ready;
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(await publicKey()) });
      await claim(sub);
      await Cloud.sb.rpc("push_test");
      notify("手機通知已開啟，馬上會收到一則測試通知");
    } catch (e) {
      notify("手機通知開啟失敗：" + (e.message || e));
    }
    render();
  }

  // 已經開過通知的裝置：每次打開都確認一下是記在目前登入的人身上
  async function syncSilently() {
    if (!supported || IN_FRAME || Notification.permission !== "granted") return;
    try {
      await Cloud.ready;
      if (!Cloud.me) return;
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) await claim(sub);
    } catch (e) { console.warn("[推播] 同步裝置失敗：", e.message || e); }
    render();
  }

  // 更新畫面上「手機通知」按鈕的樣子
  async function render() {
    let on = false;
    try {
      if (supported && Notification.permission === "granted") {
        const reg = await navigator.serviceWorker.getRegistration();
        on = !!(reg && await reg.pushManager.getSubscription());
      }
    } catch (e) {}
    document.querySelectorAll("[data-push-btn]").forEach(btn => {
      btn.title = on ? "手機通知已開啟（按一下再送一則測試通知）" : "開啟手機通知";
      btn.classList.toggle("push-on", on);
      const dot = btn.querySelector("[data-push-dot]");
      if (dot) dot.style.display = on ? "none" : "";
    });
  }

  if (!IN_FRAME && window.Cloud && Cloud.enabled) {
    document.addEventListener("DOMContentLoaded", () => { render(); syncSilently(); });
  } else {
    document.addEventListener("DOMContentLoaded", render);
  }
  return { enable, render };
})();
