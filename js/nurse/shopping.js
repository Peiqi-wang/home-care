/* 護理師端｜採購清單
 *
 * 要買的東西和期限。剩幾天、今天到期、已逾期都是依「今天」即時算的，不寫死。
 * 買好打勾，保留一週後自動從清單消失。
 */

// ===== 7. 購物清單：期限狀態一律依 start／end 與「當日日期」即時計算 =====
// 只比較日期（不含時分秒），所以同一天的早上與下午得到的天數完全相同
// 支援既有的 MM/DD 格式，同時相容 YYYY-MM-DD；MM/DD 沒有年份，
// 若與今天相差超過半年就視為跨年（例如今天 12/31、期限 01/02）
function parseShoppingDate(str, todayDate) {
  if (!str) return null;
  const raw = String(str).trim();
  let y, m, d, hasYear = false;
  let mt = raw.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/);
  if (mt) { y = +mt[1]; m = +mt[2]; d = +mt[3]; hasYear = true; }
  else {
    mt = raw.match(/^(\d{1,2})[-\/.](\d{1,2})$/);
    if (!mt) return null;
    m = +mt[1]; d = +mt[2]; y = todayDate.getFullYear();
  }
  let dt = new Date(y, m - 1, d);
  if (isNaN(dt.getTime())) return null;
  if (!hasYear) {
    const diff = Math.round((dt - todayDate) / 86400000);
    if (diff > 182) dt = new Date(y - 1, m - 1, d);
    else if (diff < -182) dt = new Date(y + 1, m - 1, d);
  }
  return dt;
}

// 回傳這筆購物任務目前的日期狀態（renderShopping()、checkTimeReminders()、
// 提醒鈴鐺共用同一套判斷，不再讀取 demo-data.js 的固定 daysLeft）
//   daysLeft   ：截止日距今天的天數（今天到期 = 0、明天到期 = 1、昨天到期 = -1）
//   notStarted ：今天還沒到開始日
//   inProgress ：已開始且尚未逾期
//   dueToday   ：今天就是截止日（屬於今天到期，不算逾期）
//   overdue    ：已超過截止日；overdueDays 為逾期天數
function getShoppingDateStatus(item) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startDate = parseShoppingDate(item.start, today);
  const endDate = parseShoppingDate(item.end, today);
  if (!endDate) {
    // 期限格式無法解析時不猜測日期，僅回傳未知狀態，畫面顯示原始文字
    return { daysLeft: null, notStarted: false, inProgress: false, dueToday: false,
             overdue: false, overdueDays: 0, unknown: true, text: `期限 ${item.start || "—"} ~ ${item.end || "—"}` };
  }
  const daysLeft = Math.round((endDate - today) / 86400000);
  const notStarted = !!startDate && startDate > today;
  const dueToday = daysLeft === 0;
  const overdue = daysLeft < 0;
  const overdueDays = overdue ? -daysLeft : 0;
  let text;
  if (overdue) text = `已逾期 ${overdueDays} 天`;
  else if (dueToday) text = "今天到期";
  else if (notStarted) text = `尚未開始（${item.start} 開始，剩 ${daysLeft} 天）`;
  else text = `剩 ${daysLeft} 天`;
  return { daysLeft, notStarted, inProgress: !notStarted && !overdue, dueToday,
           overdue, overdueDays, unknown: false, text };
}

// 畫採購清單，沒買的排前面
function renderShopping() {
  purgeExpiredDoneItems(CareMasterDB.shoppingList, SHOPPING_DONE_EXPIRE_MS);   // 採購完成後保留 7 天
  const sorted = CareMasterDB.shoppingList.slice().sort((a, b) => (a.done === b.done) ? 0 : (a.done ? 1 : -1));
  document.getElementById("shoppingContainer").innerHTML = sorted.map(s => {
    // 每次重新渲染都以目前日期重新計算，不使用任何快取或固定值
    const st = getShoppingDateStatus(s);
    const dl = st.unknown ? null : st.daysLeft;
    const severity = st.unknown ? 'ok' : (dl <= 1 ? 'urgent' : (dl <= 3 ? 'warn' : 'ok'));
    const badgeClass = severity === 'urgent' ? 'text-red-600' : (severity === 'warn' ? 'text-honey-700' : 'text-walnut-400');
    const icon = severity === 'urgent' ? 'dot-red' : (severity === 'warn' ? 'dot-yellow' : 'dot-green');
    return `
    <div data-key="${escHtml(s.id)}" class="p-2.5 rounded-xl border text-xs flex justify-between items-center transition-colors ${s.done ? 'bg-honey-50/60 border-honey-100' : 'bg-walnut-50'}">
      <div class="min-w-0">
        <span class="font-bold block truncate ${s.done ? 'line-through text-walnut-400' : 'text-walnut-800'}">${escHtml(s.item)}</span>
        <span class="text-xs ${badgeClass} font-mono font-bold inline-flex items-center gap-1">${UiIcon.html(icon)} 期限: ${escHtml(s.start)} ~ ${escHtml(s.end)}${escHtml(st.unknown ? '' : ` (${st.text})`)}</span>
      </div>
      <input type="checkbox" ${s.done ? 'checked' : ''} onchange="toggleShoppingItem('${escJsAttr(s.id)}')" class="rounded text-honey-600 flex-shrink-0 ml-2">
    </div>
  `;
  }).join('');
  const remain = CareMasterDB.shoppingList.filter(s => !s.done).length;
  document.getElementById("shoppingCount").innerText = `${remain} 項待採購`;
}

// 護理師新增採購項目（沿用 shoppingList 既有結構；addedBy／addedAt 只作資料追蹤，不顯示在卡片上）
function toggleAddShoppingForm(force) {
  const box = document.getElementById("addShoppingForm");
  if (!box) return;
  const show = (force === undefined) ? box.classList.contains("hidden") : !!force;
  box.classList.toggle("hidden", !show);
  if (!show) {
    document.getElementById("inputNewShoppingItem").value = "";
    document.getElementById("inputNewShoppingStart").value = "";
    document.getElementById("inputNewShoppingEnd").value = "";
  }
}

// 加一項要買的東西
function addShoppingItem() {
  const item = String(document.getElementById("inputNewShoppingItem").value || "").trim();
  const start = document.getElementById("inputNewShoppingStart").value;
  const end = document.getElementById("inputNewShoppingEnd").value;
  if (!item) { showToast("請輸入採購項目名稱"); return; }
  if (!start || !end) { showToast("請選擇開始與截止日期"); return; }
  if (new Date(start + "T00:00:00") > new Date(end + "T00:00:00")) {
    showToast("開始日期不可晚於截止日期");
    return;
  }
  CareMasterDB.shoppingList.push({
    id: `s-nurse-${Date.now()}`,
    item, start, end, done: false,
    addedBy: getNurseForNow(),
    addedAt: new Date().toISOString()
  });
  toggleAddShoppingForm(false);
  renderShopping();          // 期限狀態一律由既有的 getShoppingDateStatus() 即時計算
  refreshReminderBadge();    // 新項目同樣進入既有的採購提醒邏輯
  if (window.lucide) lucide.createIcons();
  showToast(`已新增採購項目【${item}】`);
}

// 勾選／取消已買
function toggleShoppingItem(id) {
  const s = CareMasterDB.shoppingList.find(x => x.id === id);
  if (!s) return;
  s.done = !s.done;
  s.doneAt = s.done ? Date.now() : null;
  flipRerender("shoppingContainer", renderShopping);
  showToast(s.done ? `已完成採購【${s.item}】` : `已取消完成【${s.item}】`);
  refreshReminderBadge();
}
