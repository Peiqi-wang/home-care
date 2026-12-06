/* 共用｜字級大小
 *
 * 全站的字都跟著 CSS 變數 --fs 放大縮小（Tailwind 的 text-xs、text-sm… 都乘上它）。
 * 畫面右上角的「字級」按鈕可以在 標準／大／特大 之間切換，選好的會記在這台裝置上。
 * 要放在 <head> 最前面載入，這樣一打開頁面就是對的大小，不會先小後大閃一下。
 */
(function () {
  const STEPS = [
    { value: 1, label: "標準" },
    { value: 1.15, label: "大" },
    { value: 1.3, label: "特大" }
  ];
  const STORAGE_KEY = "homecare_font_scale";

  let current = 1;
  try { current = Number(localStorage.getItem(STORAGE_KEY)) || 1; } catch (e) {}
  if (!STEPS.some(s => s.value === current)) current = 1;
  document.documentElement.style.setProperty("--fs", current);

  // 手機、平板上輸入框至少 16px，不然 iPhone 點下去會自動放大畫面
  const style = document.createElement("style");
  style.textContent = `
    @media (pointer: coarse) { input, select, textarea { font-size: max(16px, 1em) !important; } }
    .font-size-btn { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
    @media (max-width: 480px) { .font-size-btn .font-size-label { display: none; } }`;
  document.head.appendChild(style);

  // 圖表的字也要跟著放大：n 是原本設計的大小，最小 12px
  window.chartFont = function (n) { return Math.round(Math.max(n, 12) * current); };

  // 目前是哪一級，按鈕上顯示用
  function currentLabel() { return (STEPS.find(s => s.value === current) || STEPS[0]).label; }

  function refreshButtons() {
    document.querySelectorAll("[data-font-size-btn]").forEach(btn => {
      btn.innerHTML = `<span aria-hidden="true" style="font-weight:800">A<span style="font-size:.8em">A</span></span><span class="font-size-label">字級：${currentLabel()}</span>`;
      btn.setAttribute("aria-label", `字級大小，目前${currentLabel()}，點一下切換`);
    });
  }

  // 圖表上已經畫好的字，依新舊比例一起放大縮小
  function rescaleCharts(ratio) {
    if (!window.Chart || !Chart.instances) return;
    const walk = (o, depth) => {
      if (!o || typeof o !== "object" || depth > 6) return;
      if (o.font && typeof o.font === "object" && typeof o.font.size === "number") o.font.size = Math.round(o.font.size * ratio);
      Object.keys(o).forEach(k => { if (k !== "font" && k !== "chart" && k !== "_proxy") walk(o[k], depth + 1); });
    };
    Object.values(Chart.instances).forEach(c => { try { walk(c.config.options, 0); c.update("none"); } catch (e) {} });
  }

  // 按一下換下一級
  window.cycleFontSize = function () {
    const i = STEPS.findIndex(s => s.value === current);
    const next = STEPS[(i + 1) % STEPS.length].value;
    const ratio = next / current;
    current = next;
    try { localStorage.setItem(STORAGE_KEY, String(current)); } catch (e) {}
    document.documentElement.style.setProperty("--fs", current);
    refreshButtons();
    rescaleCharts(ratio);
    if (typeof window.showToast === "function") window.showToast(`字級已改成「${currentLabel()}」`);
  };

  document.addEventListener("DOMContentLoaded", () => {
    if (window.Chart) Chart.defaults.font.size = window.chartFont(13);   // 沒特別指定大小的圖表字
    refreshButtons();
  });
})();
