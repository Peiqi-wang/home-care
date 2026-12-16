/* 培雅端｜總覽卡片自己排順序
 *
 * 按住任一張卡片約 1 秒 → 進入編輯（卡片會晃、上方出現「完成／恢復預設順序」）。
 * 編輯時按住卡片拖到別張卡片上，就會換到那個位置；滑鼠、手機、平板都可以用。
 * 順序存在 CareMasterDB.overviewLayout（登入後存資料庫 option_lists 的 overviewLayout，換裝置也一樣）。
 */
const OverviewLayout = (() => {
  const LAYOUT_VER = "v4";   // 預設順序大改時換版本號，之前存的舊順序就不套用（v2：病人資料移到最前面；v3：返診卡換成病人備註；v4：AI 卡片排在一起）
  const HOLD_MS = 800;       // 按住多久進入編輯
  const MOVE_CANCEL = 10;    // 按住時手指移動超過幾 px 就當成捲動，不進入編輯
  let editing = false, holdTimer = null, holdStart = null, drag = null, defaultOrder = [];

  const grid = () => document.getElementById("ovGrid");
  const cards = () => [...grid().querySelectorAll(":scope > .ov-card")];
  const currentOrder = () => cards().map(c => c.dataset.card);

  // 存好的順序要是這一版的才算數（第一格是版本號）
  function savedOrder(saved) {
    return Array.isArray(saved) && saved[0] === LAYOUT_VER ? saved.slice(1) : null;
  }
  // 照存好的順序排卡片（沒列到的新卡片放最後）
  function apply(order) {
    const g = grid();
    if (!g || !Array.isArray(order)) return;
    const byKey = Object.fromEntries(cards().map(c => [c.dataset.card, c]));
    order.forEach(k => { if (byKey[k]) { g.appendChild(byKey[k]); delete byKey[k]; } });
    Object.values(byKey).forEach(c => g.appendChild(c));
  }
  // 存順序（只有培雅能改；示範模式只在這次畫面有效）
  function save() {
    CareMasterDB.overviewLayout = [LAYOUT_VER].concat(currentOrder());
    if (typeof saveSharedConfig === "function") saveSharedConfig();
  }

  // 進入／離開編輯
  function setEditing(on) {
    editing = on;
    grid().classList.toggle("ov-editing", on);
    document.getElementById("ovEditBar").classList.toggle("hidden", !on);
    if (on && navigator.vibrate) navigator.vibrate(30);
  }
  function done() {
    setEditing(false);
    save();
    showToast(CareModel.loggedIn() ? "已儲存總覽順序" : "已調整順序（示範模式，重新整理後會還原）");
    window.dispatchEvent(new Event("resize"));   // 圖表換位置後重新量大小
  }
  function reset() {
    apply(defaultOrder);
    showToast("已恢復預設順序，按「完成」儲存");
  }

  // 按住計時：時間到就進入編輯
  function onDown(e) {
    const card = e.target.closest(".ov-card");
    if (!card || e.button > 0) return;
    if (editing) return startDrag(e, card);
    holdStart = { x: e.clientX, y: e.clientY };
    clearTimeout(holdTimer);
    // 時間到還按著：進入編輯，而且手不用放開就能直接拖這張
    holdTimer = setTimeout(() => { holdTimer = null; setEditing(true); startDrag(e, card); }, HOLD_MS);
  }
  function cancelHold() { clearTimeout(holdTimer); holdTimer = null; holdStart = null; }

  // 拖曳：手指／滑鼠經過別張卡片，就把拿著的卡片移到那張的前面或後面
  function startDrag(e, card) {
    if (e.cancelable) e.preventDefault();
    drag = { card, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    card.classList.add("ov-dragging");
    try { card.setPointerCapture(e.pointerId); } catch (err) { /* 舊瀏覽器沒有也沒關係 */ }
  }
  function onMove(e) {
    if (holdTimer && holdStart && Math.hypot(e.clientX - holdStart.x, e.clientY - holdStart.y) > MOVE_CANCEL) cancelHold();
    if (!drag || e.pointerId !== drag.id) return;
    // 滑鼠沒按著就不是在拖（例如在視窗外放開），單純移動滑鼠不會動到卡片
    if (e.pointerType === "mouse" && !(e.buttons & 1)) return onUp();
    e.preventDefault();
    // 要真的拖開一小段才開始換位置，避免手抖就跑掉
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    drag.moved = true;
    drag.card.style.pointerEvents = "none";
    const under = document.elementFromPoint(e.clientX, e.clientY);
    drag.card.style.pointerEvents = "";
    const target = under && under.closest(".ov-card");
    if (target && target !== drag.card && target.parentElement === grid()) {
      const r = target.getBoundingClientRect();
      const after = (e.clientY - r.top) / r.height > 0.5 || ((e.clientX - r.left) / r.width > 0.5 && Math.abs(e.clientY - (r.top + r.height / 2)) < r.height / 4);
      grid().insertBefore(drag.card, after ? target.nextSibling : target);
    }
    // 拖到畫面邊緣自動捲動
    if (e.clientY < 90) window.scrollBy(0, -12); else if (e.clientY > window.innerHeight - 60) window.scrollBy(0, 12);
  }
  function onUp() {
    cancelHold();
    if (!drag) return;
    drag.card.classList.remove("ov-dragging");
    drag = null;
  }

  // 第一次載入：記下預設順序、套用存好的順序、掛上事件（只有培雅頁有 ovGrid）
  function init() {
    const g = grid();
    if (!g || g.dataset.ready) return;
    g.dataset.ready = "1";
    defaultOrder = currentOrder();
    apply(savedOrder(CareMasterDB.overviewLayout));
    g.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("scroll", () => { if (holdTimer) cancelHold(); }, { passive: true });
    // 編輯時不要跳出長按選單、不要點到卡片裡的按鈕
    g.addEventListener("dragstart", e => { if (editing || holdTimer) e.preventDefault(); });
    g.addEventListener("contextmenu", e => { if (editing || holdTimer) e.preventDefault(); });
    g.addEventListener("click", e => { if (editing) { e.preventDefault(); e.stopPropagation(); } }, true);
    document.addEventListener("keydown", e => { if (e.key === "Escape" && editing) done(); });
  }
  // 別的裝置改了順序（資料庫同步回來）就重排
  function refresh() { if (grid() && !editing && !drag) apply(savedOrder(CareMasterDB.overviewLayout) || defaultOrder); }

  window.refreshOverviewLayout = refresh;
  document.addEventListener("DOMContentLoaded", init);
  return { done, reset, refresh, isEditing: () => editing };
})();
