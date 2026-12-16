/* 護理師端｜左側選單的開合
 *
 * 手機／平板：左側選單平常收起來，按按鈕才滑出來，點旁邊空白處就關掉。
 * 電腦寬螢幕（1024px 以上）：選單固定在左邊，內容往右讓出空間。
 */

function setMainNav(open) {
  const dock = document.getElementById("mainNavDock");
  const btn = document.getElementById("mainNavToggle");
  const iconHost = document.getElementById("mainNavToggleIcon");
  const backdrop = document.getElementById("mainNavBackdrop");
  if (!dock || !btn) return;
  dock.classList.toggle("nav-open", open);
  btn.setAttribute("aria-expanded", open ? "true" : "false");
  btn.setAttribute("aria-label", open ? "收合功能選單" : "展開功能選單");
  btn.title = open ? "收合功能選單" : "展開功能選單";
  if (iconHost) {
    iconHost.innerHTML = '<i data-lucide="' + (open ? "chevron-left" : "chevron-right") + '" class="w-[18px] h-[18px]"></i>';
    if (window.lucide) lucide.createIcons();
  }
  if (backdrop) backdrop.classList.toggle("is-show", open);
  document.body.classList.toggle("nav-shift", open && window.matchMedia("(min-width: 1024px)").matches);
}
// 側邊選單開或關
function toggleMainNav() {
  const dock = document.getElementById("mainNavDock");
  setMainNav(!(dock && dock.classList.contains("nav-open")));
}
// 關掉側邊選單
function closeMainNav() { setMainNav(false); }

document.addEventListener("DOMContentLoaded", () => {
  const panel = document.getElementById("mainNavPanel");
  if (panel) {
    // 手機寬度下選完頁籤自動收合，避免導覽擋住主要護理紀錄內容；
    // 桌機／平板維持開啟，直到使用者自己按「<」收回
    panel.addEventListener("click", (e) => {
      if (e.target.closest("button") && window.matchMedia("(max-width: 639px)").matches) closeMainNav();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMainNav();
  });
});

// 寬螢幕（≥1024px）左側選單常駐展開並推開主內容，符合設計稿的固定側欄；手機／平板維持原本可收合行為
function applyPinnedNav(onlyReposition) {
  // 側欄緊貼在頂部狀態列下方：狀態列高度會因換行而變，依實際高度定位
  const header = document.querySelector("body > header");
  const dock = document.getElementById("mainNavDock");
  if (header && dock) {
    // 用狀態列「下緣」的位置：狀態列變高（字級、值班名字換行）或被捲走時，側欄都會跟著貼齊
    const top = Math.max(0, Math.round(header.getBoundingClientRect().bottom));
    dock.style.top = top + "px";
    document.documentElement.style.setProperty("--nav-top", top + "px");
  }
  if (onlyReposition) return;
  const wide = window.matchMedia("(min-width: 1024px)").matches;
  const wasWide = document.body.classList.contains("nav-wide");
  document.body.classList.toggle("nav-wide", wide);
  if (wide) setMainNav(true);
  else if (wasWide) setMainNav(false);   // 從寬螢幕縮成手機／平板：收起選單，不然半透明遮罩會蓋住上面的按鈕
}

document.addEventListener("DOMContentLoaded", () => {
  applyPinnedNav();
  // 等其他初始化（refreshDisposalDates、syncStaffSlotUI…）跑完再畫儀表板
  setTimeout(renderDashboard, 0);
  window.matchMedia("(min-width: 1024px)").addEventListener("change", () => applyPinnedNav());
  window.addEventListener("resize", () => { clearTimeout(window.__navTopT); window.__navTopT = setTimeout(() => applyPinnedNav(true), 150); });
  const header = document.querySelector("body > header");
  if (header && window.ResizeObserver) new ResizeObserver(() => applyPinnedNav(true)).observe(header);
  let raf = 0;
  window.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; applyPinnedNav(true); }); }, { passive: true });
});
