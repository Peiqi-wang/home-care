/* 培雅端｜排班
 *
 * 護理人員名單（新增、停用、刪除）和每天三個時段（00-08／08-20／20-24）的排班，
 * 下方有一週排班總覽，可以點某一天直接跳過去改。登入後排班和人員名單都存在資料庫。
 */

/* ==================================================================
   排班功能：護理人員名單／新增人員 ＋ 單日排班設定（含今日切換二次確認）
   ================================================================== */
const SLOT_LABELS = { "00-08": "00:00～08:00", "08-20": "08:00～20:00", "20-24": "20:00～24:00" };
// 跟護理師端一致的三段簡稱＋圖示，排班畫面一眼就能對應到護理師端看到的「大夜／白班／小夜」
const SLOT_META = {
  "00-08": { short: "大夜", icon: "moon" },
  "08-20": { short: "白班", icon: "sun" },
  "20-24": { short: "小夜", icon: "moon-star" }
};
// 姓名取一個字當頭像圓圈的文字，並用姓名長度做一個穩定的色系挑選（同一個人每次顏色一致）
const AVATAR_PALETTES = [
  { bg: "bg-honey-100", text: "text-honey-700" },
  { bg: "bg-plum-100",  text: "text-plum-700"  },
  { bg: "bg-walnut-200", text: "text-walnut-700" }
];
// 依名字挑一組頭像顏色，同一個人顏色固定
function avatarPalette(name) {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return AVATAR_PALETTES[sum % AVATAR_PALETTES.length];
}
let scheduleSelectedDate = null;

// 列出所有護理人員
function renderStaffRoster() {
  const el = document.getElementById("staffRosterContainer");
  if (!el) return;
  const list = CareMasterDB.staffProfiles;
  const accounts = (CareMasterDB.nurseLoginAccounts || []).map(a => `「${escapeStaffText(a.name)}」`).join("、");
  const accountNote = `<div class="p-2.5 rounded-xl bg-sky-50 border border-sky-100 text-xs text-sky-800 leading-relaxed flex gap-2">
      <i data-lucide="key-round" class="w-4 h-4 flex-shrink-0 mt-0.5"></i>
      <span>護理師全部共用一個登入帳號${accounts ? ` ${accounts}` : ""}，不用每個人開帳號。登入後在護理師頁上方選「這個時段是誰」，紀錄就會署名那個人。下面的名單就是可以選的人。</span>
    </div>`;
  el.innerHTML = accountNote + (list.map(p => {
    const pal = avatarPalette(p.name);
    return `
    <div class="p-2.5 rounded-xl border ${p.active ? 'bg-white border-walnut-200' : 'bg-walnut-50 border-walnut-200 opacity-60'} text-xs flex items-center gap-2.5 transition-colors">
      <span class="w-8 h-8 rounded-full ${pal.bg} ${pal.text} flex items-center justify-center font-bold text-xs flex-shrink-0">${escapeStaffText(p.name.slice(0, 1))}</span>
      <div class="flex-1 min-w-0">
        <p class="font-bold text-walnut-800 truncate">${escapeStaffText(p.name)}</p>
      </div>
      <div class="flex items-center gap-1.5 flex-shrink-0">
        <button onclick="renameStaffAdmin('${escJsAttr(p.id)}')" class="text-walnut-300 hover:text-plum-700 hover:bg-plum-50 p-1.5 rounded-lg transition-colors" title="改名字" aria-label="改名字"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
        <button onclick="toggleStaffActive('${escJsAttr(p.id)}')" title="${p.active ? '按一下改成離職' : '按一下改回在職'}" class="text-xs font-bold px-2.5 py-1 rounded-full transition-colors ${p.active ? 'bg-honey-100 text-honey-700 hover:bg-honey-200' : 'bg-walnut-200 text-walnut-500 hover:bg-walnut-300'}">${p.active ? '在職' : '離職'}</button>
        <button onclick="deleteStaffAdmin('${escJsAttr(p.id)}')" class="text-walnut-300 hover:text-red-600 hover:bg-red-50 p-1.5 rounded-lg transition-colors" title="刪除"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
      </div>
    </div>`;
  }).join('') || '<p class="text-xs text-walnut-400 text-center py-4">尚無人員資料</p>');
  document.getElementById("staffRosterCount").innerText = `共 ${list.filter(p => p.active).length} 位在職`;
  safeCreateIcons();
}

// 改某位人員的名字：排班表上的名字一起換（過去紀錄上的署名維持當時的名字）
function renameStaffAdmin(id) {
  const p = CareMasterDB.staffProfiles.find(x => x.id === id);
  if (!p) return;
  showAppModal({
    icon: 'pencil', title: `改【${p.name}】的名字`, withInput: true, inputValue: p.name,
    body: '排班表上會一起改成新名字；以前寫的紀錄上的署名不會變。',
    confirmLabel: '儲存', cancelLabel: '取消',
    onConfirm: (v) => {
      const name = String(v || "").trim();
      if (!name || name === p.name) return;
      if (CareMasterDB.staffProfiles.some(x => x.id !== id && x.name === name)) { showToast("已有相同姓名的人員"); return; }
      const old = p.name;
      p.name = name;
      Object.values(CareMasterDB.scheduleByDate || {}).forEach(day => Object.keys(day).forEach(k => { if (day[k] === old) day[k] = name; }));
      Object.values(CareMasterDB.staffSlots || {}).forEach(s => { if (s && s.nurse === old) s.nurse = name; });
      CareMasterDB.refreshStaffList();
      afterStaffChange();
      showToast(`已把【${old}】改成【${name}】`);
    }
  });
}

// 名單上的文字放進畫面前先轉義
function escapeStaffText(t) {
  return String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// 新增一位護理人員
function addStaffAdmin() {
  const name = document.getElementById("newStaffName").value.trim();
  if (!name) { showToast("請輸入姓名"); return; }
  if (CareMasterDB.staffProfiles.some(p => p.name === name)) { showToast("已有相同姓名的人員"); return; }
  CareMasterDB.addStaffMember(name, "");
  document.getElementById("newStaffName").value = "";
  afterStaffChange();
  showToast(`已新增人員【${name}】，可於排班時選用`);
}

// 在職／離職切換：離職的人登不進來、不能再被排班；還沒上完的班會先問要不要改成未排班
function toggleStaffActive(id) {
  const p = CareMasterDB.staffProfiles.find(x => x.id === id);
  if (!p) return;
  // 改回在職：直接改
  const apply = () => {
    p.active = !p.active;
    if (!p.active) CareMasterDB.clearUpcomingShifts(p.name);
    CareMasterDB.refreshStaffList();
    afterStaffChange();
    showToast(`【${p.name}】已改為${p.active ? '在職' : '離職'}`);
  };
  if (p.active) {
    const upcoming = CareMasterDB.upcomingShiftsOf(p.name);
    if (upcoming.length) {
      showAppModal({
        icon: 'user-x', tone: 'red', title: `【${p.name}】改成離職？`,
        body: `他還有 ${upcoming.length} 個班沒上：\n${upcomingText(upcoming)}\n\n改成離職後，這些班會變成「未排班」，請再排其他人。過去的班和紀錄會保留他的名字。`,
        confirmLabel: '改成離職', cancelLabel: '取消',
        onConfirm: apply
      });
      return;
    }
  }
  apply();
}

// 還沒上的班列成文字（最多列 6 個）
function upcomingText(list) {
  const lines = list.slice(0, 6).map(({ date, key }) => `${date.slice(5).replace("-", "/")} ${SLOT_META[key].short}（${SLOT_LABELS[key]}）`);
  if (list.length > 6) lines.push(`…還有 ${list.length - 6} 個`);
  return lines.join("\n");
}

// 人員名單改了：名單、排班、本週總覽、總覽的值班都要重畫
function afterStaffChange() {
  renderStaffRoster();
  renderScheduleGrid(scheduleSelectedDate);
  renderWeekScheduleOverview();
  if (typeof renderShiftStatus === "function") renderShiftStatus();
  if (typeof renderPeiyaDashboard === "function") renderPeiyaDashboard();
}

// 刪掉某位人員，先跳確認
function deleteStaffAdmin(id) {
  const p = CareMasterDB.staffProfiles.find(x => x.id === id);
  if (!p) return;
  showAppModal({
    icon: 'trash-2', tone: 'red', title: `確定刪除人員？`,
    body: `【${p.name}】刪除後將自人員名單移除（過去排班和照護紀錄仍會保留姓名）。之後想復職，用同一個名字重新新增即可。` +
      (CareMasterDB.upcomingShiftsOf(p.name).length ? `\n\n他還沒上的 ${CareMasterDB.upcomingShiftsOf(p.name).length} 個班會變成「未排班」：\n${upcomingText(CareMasterDB.upcomingShiftsOf(p.name))}` : ""),
    confirmLabel: '確定刪除', cancelLabel: '取消',
    onConfirm: () => {
      CareMasterDB.clearUpcomingShifts(p.name);
      CareMasterDB.staffProfiles = CareMasterDB.staffProfiles.filter(x => x.id !== id);
      CareMasterDB.refreshStaffList();
      afterStaffChange();
      showToast(`已刪除【${p.name}】`);
    }
  });
}

// 某一天三個班的排班編輯
function renderScheduleGrid(dateStr) {
  const el = document.getElementById("scheduleSlotEditGrid");
  if (!el) return;
  const today = getTodayDateStr();
  const isToday = dateStr === today;
  // 這天還沒排過班就先顯示空白，按下儲存才真的寫進去
  const sched = CareMasterDB.scheduleByDate[dateStr] || { "00-08": "", "08-20": "", "20-24": "" };
  const order = ["00-08", "08-20", "20-24"];
  const currentKey = getStaffSlotKeyByHour(new Date().getHours().toString().padStart(2, "0"));
  el.innerHTML = order.map(k => {
    // 只能選在職的人；已經排了離職／已刪除的人，照樣顯示出來（加註），但不能存在今天以後的班
    const names = CareMasterDB.staffList.slice();
    if (sched[k] && !names.includes(sched[k])) names.unshift(sched[k]);
    const options = `<option value="" ${sched[k] ? '' : 'selected'}>（未排班）</option>` +
      names.map(n => `<option value="${escHtml(n)}" ${n === sched[k] ? 'selected' : ''}>${escHtml(CareMasterDB.staffLabel(n))}</option>`).join('');
    const isCurrent = isToday && k === currentKey;
    const meta = SLOT_META[k];
    return `
    <div class="flex flex-wrap sm:flex-nowrap items-center gap-3 p-3 rounded-xl border transition-colors ${isCurrent ? 'bg-plum-50 border-plum-200' : 'bg-walnut-50 border-walnut-200'}">
      <span class="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${isCurrent ? 'bg-plum-600 text-white' : 'bg-white text-walnut-400 border border-walnut-200'}">
        <i data-lucide="${meta.icon}" class="w-4 h-4"></i>
      </span>
      <div class="flex-1 sm:flex-none sm:w-28 min-w-0 leading-tight">
        <p class="font-bold text-xs ${isCurrent ? 'text-plum-800' : 'text-walnut-700'}">${meta.short}</p>
        <p class="font-mono text-xs ${isCurrent ? 'text-plum-500' : 'text-walnut-400'}">${SLOT_LABELS[k]}</p>
      </div>
      <select id="schedSelect-${k}" class="order-last sm:order-none w-full sm:w-auto sm:flex-1 min-w-0 text-xs p-2 bg-white border border-walnut-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-plum-300">${options}</select>
      ${isCurrent ? `<span class="flex items-center gap-1 text-xs font-bold text-plum-600 flex-shrink-0"><span class="w-1.5 h-1.5 rounded-full bg-plum-500 animate-pulse"></span> 值班中</span>` : ''}
    </div>`;
  }).join('') + `
    <button onclick="saveScheduleForDate()" class="w-full bg-plum-600 hover:bg-plum-700 text-white font-bold text-xs py-2.5 rounded-xl warm-card flex items-center justify-center gap-1.5 transition-all mt-1">
      <i data-lucide="save" class="w-4 h-4"></i> 儲存${isToday ? '（今日將同步更新值班狀態）' : '此日排班'}
    </button>`;
  safeCreateIcons();
}

// 儲存排班：若異動的是「今天」的排班，先跳二次確認再套用，避免誤切換值班人員（規格書第 1 項）
function saveScheduleForDate() {
  const dateStr = scheduleSelectedDate;
  const order = ["00-08", "08-20", "20-24"];
  const isToday = dateStr === getTodayDateStr();
  const changes = [];
  const newValues = {};
  order.forEach(k => {
    const val = document.getElementById(`schedSelect-${k}`).value;
    newValues[k] = val;
    const old = (CareMasterDB.scheduleByDate[dateStr] || {})[k] || "";
    if (val !== old) changes.push(`${SLOT_LABELS[k]}：${old || "未排班"} → ${val || "未排班"}`);
  });
  if (changes.length === 0) { showToast("排班未變更"); return; }
  // 今天以後的班不能排離職或已刪除的人
  if (dateStr >= getTodayDateStr()) {
    const bad = order.map(k => newValues[k]).find(n => n && CareMasterDB.staffStatus(n) !== "active");
    if (bad) { showToast(`【${bad}】${CareMasterDB.staffStatus(bad) === "inactive" ? "已離職" : "已不在名單"}，請改排其他人或選「未排班」`); return; }
  }

  // 真的把排班改下去
  const applyChanges = () => {
    if (!CareMasterDB.scheduleByDate[dateStr]) CareMasterDB.scheduleByDate[dateStr] = { "00-08": "", "08-20": "", "20-24": "" };
    order.forEach(k => {
      CareMasterDB.scheduleByDate[dateStr][k] = newValues[k];
      if (isToday) CareMasterDB.staffSlots[k].nurse = newValues[k] || "未排班";
    });
    if (isToday) { renderScheduleGrid(scheduleSelectedDate); renderShiftStatus(); renderPeiyaDashboard(); }
    renderWeekScheduleOverview();
    showToast(`已儲存 ${dateStr} 排班`);
  };

  if (isToday) {
    showAppModal({
      icon: 'repeat', tone: 'plum', title: '確定變更今天的值班人員？',
      body: `${changes.join('\n')}\n\n變更後，這些時段的紀錄將以新人員作為執行人員，請確認無誤再繼續。`,
      confirmLabel: '確定變更', cancelLabel: '取消',
      onConfirm: applyChanges
    });
  } else {
    applyChanges();
  }
}

// 前一天／後一天
function changeScheduleDate(offsetDays) {
  const d = new Date(scheduleSelectedDate);
  d.setDate(d.getDate() + offsetDays);
  scheduleSelectedDate = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  document.getElementById("scheduleDatePicker").value = scheduleSelectedDate;
  renderScheduleGrid(scheduleSelectedDate);
}

// 從日曆直接選一天
function onScheduleDatePicked() {
  scheduleSelectedDate = document.getElementById("scheduleDatePicker").value;
  renderScheduleGrid(scheduleSelectedDate);
}

// 本週排班總覽：左右箭頭翻頁（原本隱藏捲軸＋沒有滑鼠支援，只能用觸控滑動，滑鼠使用者完全滑不動）
function scrollWeekScheduleOverview(dir) {
  const body = document.getElementById("weekScheduleOverviewBody");
  if (body) body.scrollBy({ left: dir * 150, behavior: "smooth" });
}

// 滑鼠滾輪（垂直）轉成橫向捲動，桌機不用觸控也能滑這排卡片
document.addEventListener("DOMContentLoaded", () => {
  const weekBody = document.getElementById("weekScheduleOverviewBody");
  if (weekBody) {
    weekBody.addEventListener("wheel", (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        weekBody.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }
});

// 這週排班一覽表
function renderWeekScheduleOverview() {
  const body = document.getElementById("weekScheduleOverviewBody");
  if (!body) return;
  const today = getTodayDateStr();
  const weekdayNames = ["日", "一", "二", "三", "四", "五", "六"];
  const order = ["00-08", "08-20", "20-24"];
  const cards = [];
  for (let offset = 0; offset <= 6; offset++) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    const ds = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const isToday = ds === today;
    const sched = CareMasterDB.scheduleByDate[ds] || { "00-08": "—", "08-20": "—", "20-24": "—" };
    cards.push(`
      <button onclick="jumpScheduleToDate('${ds}')"
        class="flex-shrink-0 w-32 text-left p-2.5 rounded-xl border transition-colors ${isToday ? 'bg-plum-50 border-plum-300' : 'bg-walnut-50 border-walnut-200 hover:border-plum-200'}">
        <p class="text-xs font-bold ${isToday ? 'text-plum-700' : 'text-walnut-600'}">${ds.slice(5)}（${weekdayNames[d.getDay()]}）${isToday ? '・今天' : ''}</p>
        <div class="mt-1.5 space-y-1">
          ${order.map(k => `
            <div class="flex items-center gap-1 text-xs ${isToday ? 'text-plum-700' : 'text-walnut-500'}">
              <i data-lucide="${SLOT_META[k].icon}" class="w-3 h-3 flex-shrink-0 ${isToday ? 'text-plum-400' : 'text-walnut-300'}"></i>
              <span class="font-bold flex-shrink-0">${SLOT_META[k].short}</span>
              <span class="truncate ${sched[k] && sched[k] !== "—" && CareMasterDB.staffStatus(sched[k]) !== "active" ? "text-red-500 line-through" : ""}">${escHtml(sched[k] && sched[k] !== "—" ? CareMasterDB.staffLabel(sched[k]) : "—")}</span>
            </div>`).join('')}
        </div>
      </button>`);
  }
  // 尾端留白：捲到最後一張卡片時，避免卡片剛好卡在右下角固定聊天按鈕底下點不到
  cards.push(`<div class="flex-shrink-0 w-16" aria-hidden="true"></div>`);
  body.innerHTML = cards.join('');
  safeCreateIcons();
}

// 點週覽的日期卡片，直接跳去上面的排班設定編輯那一天（不用再手動翻日期選擇器）
function jumpScheduleToDate(ds) {
  scheduleSelectedDate = ds;
  document.getElementById("scheduleDatePicker").value = ds;
  renderScheduleGrid(ds);
}

// 排班分頁第一次打開時跑這個
function initScheduleTab() {
  scheduleSelectedDate = getTodayDateStr();
  document.getElementById("scheduleDatePicker").value = scheduleSelectedDate;
  renderStaffRoster();
  renderScheduleGrid(scheduleSelectedDate);
  renderWeekScheduleOverview();
}
