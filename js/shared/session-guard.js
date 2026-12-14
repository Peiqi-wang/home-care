/* 共用｜登入安全
 *
 * 1. 不讓別的網站把這個網站嵌進去（防止騙點擊）；培雅頁嵌自己的護理師頁不受影響
 * 2. 閒置太久自動登出：手機、平板放著沒人用，別人拿到也看不到病人資料
 *    同一台裝置開好幾個分頁時，任何一個分頁有在用就算有在用
 *    護理師、培雅（管理者）例外：登入一次就一直登入，靠裝置本身的螢幕鎖保護
 */
(function () {
  'use strict';

  // 被別的網站嵌入：整頁不顯示，並跳回本站
  function blockForeignFrame() {
    if (window.top === window.self) return;
    let sameSite = false;
    try { sameSite = window.top.location.origin === window.location.origin; } catch (e) { sameSite = false; }
    if (sameSite) return;
    document.documentElement.style.display = 'none';
    try { window.top.location = window.location.href; } catch (e) {}
  }
  blockForeignFrame();

  const IDLE_MINUTES = 30;                       // 幾分鐘沒動作就登出
  const KEY = 'care_last_active';
  const isFrame = window.top !== window.self;   // 嵌在培雅頁裡的護理師頁，交給外層判斷

  // 記下「現在有人在用」（太頻繁的動作只記一次）
  let lastWrite = 0;
  function markActive() {
    const now = Date.now();
    if (now - lastWrite < 15000) return;
    lastWrite = now;
    try { localStorage.setItem(KEY, String(now)); } catch (e) {}
  }

  // 上次有人在用是多久以前
  function idleMs() {
    let t = 0;
    try { t = Number(localStorage.getItem(KEY)) || 0; } catch (e) {}
    return t ? Date.now() - t : 0;
  }

  // 已登入且閒置太久 → 登出（護理師、培雅不登出）
  function checkIdle() {
    if (isFrame) return;
    if (!(window.Cloud && Cloud.me && typeof Cloud.signOut === 'function')) return;
    if (Cloud.me.role === 'nurse' || Cloud.me.role === 'admin') return;
    if (idleMs() < IDLE_MINUTES * 60 * 1000) return;
    try { sessionStorage.setItem('login_msg', `超過 ${IDLE_MINUTES} 分鐘沒有使用，已自動登出，請重新登入`); } catch (e) {}
    try { localStorage.removeItem(KEY); } catch (e) {}
    Cloud.signOut();
  }

  // 頁面一打開先算一次（例如手機隔夜才打開），再開始記錄
  if (window.Cloud && Cloud.ready) Cloud.ready.then(() => { checkIdle(); markActive(); });
  else markActive();

  ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'].forEach(ev =>
    window.addEventListener(ev, markActive, { passive: true, capture: true }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkIdle(); });
  setInterval(checkIdle, 60 * 1000);
})();
