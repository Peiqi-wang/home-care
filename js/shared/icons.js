/* 共用｜線條圖示
 *
 * 全站一律用 Lucide 線條圖示，不用 emoji。
 * UiIcon.html("pill", "w-4 h-4") 直接回傳 <svg>，塞進 innerHTML 就看得到（不用再呼叫 lucide.createIcons）。
 * 名稱是 Lucide 的圖示名（https://lucide.dev/icons）；另外有 dot-red／dot-orange／dot-yellow／dot-blue／dot-green 小圓點。
 */
(function () {
  const DOTS = { "dot-red": "bg-red-500", "dot-orange": "bg-orange-400", "dot-yellow": "bg-amber-400", "dot-blue": "bg-sky-500", "dot-green": "bg-emerald-500" };
  // 文字放進屬性前先轉義
  const escAttr = (s) => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // pill-bottle → PillBottle（lucide.icons 的鍵）
  const pascal = (n) => String(n).split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join("");

  // 回傳圖示的 HTML；Lucide 還沒載入就先放 <i data-lucide>，之後 createIcons 會補上
  function html(name, cls) {
    cls = cls || "w-4 h-4";
    if (!name) return "";
    if (DOTS[name]) return `<span class="inline-block w-2.5 h-2.5 rounded-full flex-shrink-0 ${DOTS[name]}"></span>`;
    const L = window.lucide;
    const node = L && L.icons && L.icons[pascal(name)];
    if (node && typeof L.createElement === "function") {
      const el = L.createElement(node);
      el.setAttribute("class", `lucide lucide-${name} ${cls}`);
      return el.outerHTML;
    }
    return `<i data-lucide="${escAttr(name)}" class="${escAttr(cls)}"></i>`;
  }

  window.UiIcon = { html };
})();
