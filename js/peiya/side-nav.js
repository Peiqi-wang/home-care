/* 培雅端｜左側選單
 *
 * 電腦寬螢幕（1024px 以上）：選單固定在左邊，可以按「收起選單」收起來讓內容變寬，
 * 收起後左邊留一個小按鈕可以再打開；收合狀態記在這台裝置。
 * 手機／平板：選單在上方橫向排列，不受影響。
 */
(function () {
  const KEY = "peiya.navCollapsed";
  // 側欄貼齊頂部狀態列下緣（狀態列會因字級、換行變高）
  function placeNav() {
    const h = document.querySelector("body > header");
    if (h) document.documentElement.style.setProperty("--hdr", Math.max(0, Math.round(h.getBoundingClientRect().bottom)) + "px");
  }
  // 收起或打開左側選單
  function setCollapsed(on) {
    document.body.classList.toggle("pnav-collapsed", on);
    try { localStorage.setItem(KEY, on ? "1" : "0"); } catch (e) { /* 無痕模式存不了就算了 */ }
    const b = document.getElementById("pnavOpen");
    if (b) b.setAttribute("aria-expanded", on ? "false" : "true");
  }
  window.togglePeiyaNav = () => setCollapsed(!document.body.classList.contains("pnav-collapsed"));

  document.addEventListener("DOMContentLoaded", () => {
    let saved = false;
    try { saved = localStorage.getItem(KEY) === "1"; } catch (e) { /* 同上 */ }
    setCollapsed(saved);
    placeNav();
    const h = document.querySelector("body > header");
    if (h && window.ResizeObserver) new ResizeObserver(placeNav).observe(h);
    window.addEventListener("resize", placeNav);
  });
})();
