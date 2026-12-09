/* 培雅端｜通知與重要提醒
 *
 * 把各種狀況整理成通知清單，分成緊急／重要／提醒／一般四級：脫水、血糖偏高、管路到期、任務逾時…。
 * 打勾代表已處理，48 小時後自動消失。右上角鈴鐺的未讀數和下拉清單也在這裡。
 */

/* ==================================================================
   8. 通知與重要提醒：依 🔴緊急／🟠重要／🟡提醒／🔵一般 分類

   三種狀態分開處理，「看過」不等於「處理好了」：
     - 未打勾＋未看過：紅點會計入，出現在「待處理」清單最上面
     - 未打勾＋已看過（點開過鈴鐺）：紅點消掉，但還是留在「待處理」清單裡，不會假裝沒事
     - 已打勾：移到「已完成」清單，48 小時內都還看得到（方便回頭確認做過什麼），超過 48 小時自動清除
   打勾只是培雅自己的工作記錄，不會去改任務／處置本身的完成狀態——那些狀態一律以護理師
   實際執行、或系統即時計算為準；如果底層狀態之後又惡化（例如任務還是沒完成、數值又更差），
   會被視為新的一筆通知重新出現在待處理，不會因為之前打勾過就永遠消失。
   ================================================================== */
const NOTIF_CHECKED_STORAGE_KEY = "peiya_notifCheckedMap";
const NOTIF_SEEN_STORAGE_KEY = "peiya_notifSeenKeys";
const NOTIF_CHECKED_EXPIRE_MS = 48 * 60 * 60 * 1000; // 48 小時

let notifCheckedMap = {};
try { notifCheckedMap = JSON.parse(localStorage.getItem(NOTIF_CHECKED_STORAGE_KEY) || "{}"); } catch (e) { notifCheckedMap = {}; }
let notifSeenKeys = new Set();
try { notifSeenKeys = new Set(JSON.parse(localStorage.getItem(NOTIF_SEEN_STORAGE_KEY) || "[]")); } catch (e) { notifSeenKeys = new Set(); }

// 哪些通知打勾過、看過，記在瀏覽器裡
function saveNotifCheckedMap() { try { localStorage.setItem(NOTIF_CHECKED_STORAGE_KEY, JSON.stringify(notifCheckedMap)); } catch (e) {} }
function saveNotifSeenKeys() { try { localStorage.setItem(NOTIF_SEEN_STORAGE_KEY, JSON.stringify(Array.from(notifSeenKeys))); } catch (e) {} }

// 整理出現在要給培雅看的通知
function getPeiyaNotifications() {
  const list = [];
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  // 🔴 緊急：護理師緊急通知、重要數據異常
  const unreadNurseMsgs = CareMasterDB.chatMessages.filter(m => m.sender === "nurse" && !m.read);
  if (unreadNurseMsgs.length > 0) {
    const latest = unreadNurseMsgs[unreadNurseMsgs.length - 1];
    list.push({ level: 'urgent', icon: 'dot-red', title: '護理師緊急通知', body: `聊天室有 ${unreadNurseMsgs.length} 則未讀訊息，請盡快查看`, key: `chat-unread-${latest.time}-${latest.text.slice(0, 10)}`, action: () => togglePeiyaChatDrawer() });
  }

  // 🔴／🟠 異常數據提醒：依安全範圍即時掃描（規格書第8項）
  computeAbnormalReadings().forEach(a => {
    list.push({
      level: a.level === 'danger' ? 'urgent' : 'important',
      icon: a.level === 'danger' ? 'dot-red' : 'dot-orange',
      title: a.title, body: a.body,
      key: `${a.key}-${a.level}`, // 帶上程度，同一筆數值若惡化會視為新通知重新跳出
      action: () => switchAdminTab('tab-carelog')
    });
  });

  // 🔴／🟠 AI 風險提醒：只有 warn／danger 才進通知中心，ok 不打擾
  computeRiskAlerts().filter(r => r.level !== 'ok').forEach(r => {
    list.push({
      level: r.level === 'danger' ? 'urgent' : 'important',
      icon: r.level === 'danger' ? 'dot-red' : 'dot-orange',
      title: `AI 風險提醒：${r.title.replace(/：.+$/, '')}`, body: r.body,
      key: `${r.key}-${r.level}`,
      action: () => switchAdminTab('tab-ai')
    });
  });

  // 🟠 重要：指定任務逾期未完成、固定處置即將到期
  CareMasterDB.todayTasks.filter(t => !t.done).forEach(t => {
    const [th, tm] = t.time.split(":").map(Number);
    const overdue = nowMinutes >= (th * 60 + tm);
    if (overdue) list.push({ level: 'important', icon: 'dot-orange', title: `指定任務逾期未完成：${t.title}`, body: `指定時間 ${t.time}，尚未由護理師完成`, key: `task-overdue-${t.id}`, action: () => switchAdminTab('tab-assign') });
  });
  CareModel.refreshDisposals();   // 依今天重算剩幾天（培雅頁之前沒算，所以每一項都被當成到期）
  CareMasterDB.disposals.filter(d => typeof d.daysLeft === "number" && d.daysLeft <= 1).forEach(d => {
    list.push({ level: 'important', icon: 'dot-orange', title: `固定處置即將到期：${d.name}`, body: `${disposalDaysText(d)}需${d.verb || '更換'}（週期 ${d.cycle}）`, key: `disposal-${d.id}-${d.daysLeft}`, action: () => switchAdminTab('tab-carelog') });
  });

  // 🟡 提醒：即將進行的測量、一般待辦事項
  CareMasterDB.todayTasks.filter(t => !t.done).forEach(t => {
    const [th, tm] = t.time.split(":").map(Number);
    const overdue = nowMinutes >= (th * 60 + tm);
    if (!overdue) list.push({ level: 'reminder', icon: 'dot-yellow', title: `即將執行：${t.title}`, body: `指定時間 ${t.time}`, key: `task-upcoming-${t.id}`, action: () => switchAdminTab('tab-assign') });
  });
  CareMasterDB.shoppingList.filter(s => !s.done && s.daysLeft <= 2).forEach(s => {
    list.push({ level: 'reminder', icon: 'dot-yellow', title: `採購提醒：${s.item}`, body: `剩 ${s.daysLeft} 天截止`, key: `shop-${s.id}-${s.daysLeft}`, action: () => switchAdminTab('tab-household') });
  });

  // 🔵 一般：護理紀錄完成、一般資料更新
  const completedHours = Object.values(CareMasterDB.hourlyRecords).filter(r => r.isCompleted).length;
  list.push({ level: 'general', icon: 'dot-blue', title: '今日護理紀錄更新', body: `目前已完成 ${completedHours}/24 個時段的照護紀錄`, key: `progress-${completedHours}`, action: () => switchAdminTab('tab-carelog') });

  if (assignedItemsLog.length > 0) {
    const last = assignedItemsLog[assignedItemsLog.length - 1];
    list.push({ level: 'general', icon: 'dot-blue', title: '資料變更通知', body: `${last.hour}:00 ${last.typeLabel} 已指定為 ${last.value}（${last.assignedAt}）`, key: `change-${last.hour}-${last.typeLabel}-${last.assignedAt}`, action: () => switchAdminTab('tab-assign') });
  }

  // 附上打勾狀態；超過 48 小時的已完成項目直接從清單移除，並清掉記錄避免資料一直長大
  const nowMs = Date.now();
  let mapChanged = false;
  const withChecked = list.filter(n => {
    const checkedAt = notifCheckedMap[n.key];
    if (checkedAt) {
      if (nowMs - checkedAt > NOTIF_CHECKED_EXPIRE_MS) {
        delete notifCheckedMap[n.key];
        mapChanged = true;
        return false;
      }
      n.checkedAt = checkedAt;
    }
    return true;
  });
  if (mapChanged) saveNotifCheckedMap();

  const order = { urgent: 0, important: 1, reminder: 2, general: 3 };
  return withChecked.sort((a, b) => order[a.level] - order[b.level]);
}

// 打勾／取消打勾：只記錄培雅自己「看過且處理了」的狀態，不動任務／處置本身的資料
function toggleNotifChecked(key) {
  if (notifCheckedMap[key]) {
    delete notifCheckedMap[key]; // 取消打勾：移回待處理
  } else {
    notifCheckedMap[key] = Date.now();
    notifSeenKeys.add(key); // 打勾當然也算看過
    saveNotifSeenKeys();
  }
  saveNotifCheckedMap();
  renderNotificationFeed("overviewNotifList");
  renderPeiyaDashboard();
  refreshBellBadge();
  refreshOverviewStats();
  const panel = document.getElementById("bellPanel");
  if (panel && !panel.classList.contains("hidden")) renderBellPanelContent();
}

const levelMeta = {
  urgent:    { label: '緊急',  bg: 'bg-red-50',    border: 'border-red-200',    text: 'text-red-700' },
  important: { label: '重要',  bg: 'bg-amber-50',  border: 'border-amber-200',  text: 'text-amber-700' },
  reminder:  { label: '提醒',  bg: 'bg-honey-50',  border: 'border-honey-200',  text: 'text-honey-700' },
  general:   { label: '一般',  bg: 'bg-walnut-50', border: 'border-walnut-200', text: 'text-walnut-600' }
};

// 畫通知列表，未處理的在上面
function renderNotificationFeed(containerId, limit) {
  const list = getPeiyaNotifications();
  const pending = list.filter(n => !n.checkedAt);
  const completed = list.filter(n => n.checkedAt).sort((a, b) => b.checkedAt - a.checkedAt);
  const pendingShown = limit ? pending.slice(0, limit) : pending;
  const el = document.getElementById(containerId);
  if (!el) return;

  // 通知的 key 可能包含護理師訊息內容的片段，理論上可能出現單引號，
  // 塞進 onclick="...('key')" 這種行內屬性前先跳脫，避免把 HTML 弄壞
  const esc = (str) => String(str).replace(/\\/g, "\\\\").replace(/'/g, "\\'");

  // 一則通知長怎樣
  function renderItem(n, checked) {
    const meta = levelMeta[n.level];
    const boxClass = checked ? 'bg-walnut-50 border-walnut-200 opacity-70' : `${meta.bg} ${meta.border}`;
    return `
    <div class="w-full flex items-start gap-2.5 p-3 rounded-xl border ${boxClass} transition-all">
      <button onclick="toggleNotifChecked('${esc(n.key)}')" title="${checked ? '取消打勾（移回待處理）' : '打勾：標記已處理'}"
        class="mt-0.5 w-4 h-4 rounded-md border flex-shrink-0 flex items-center justify-center ${checked ? 'bg-honey-600 border-honey-600' : 'bg-white border-walnut-300 hover:border-honey-400'}">
        ${checked ? '<i data-lucide="check" class="w-3 h-3 text-white"></i>' : ''}
      </button>
      <button onclick="notifItemClick('${esc(containerId)}', '${esc(n.key)}')" class="flex-1 min-w-0 text-left flex items-start gap-2.5 ${checked ? '' : 'hover:brightness-95'}">
        <span class="flex-1 min-w-0">
          <span class="flex items-center gap-1.5">
            <span class="text-xs font-bold ${meta.text} px-1.5 py-0.5 rounded-full bg-white/70">${meta.label}</span>
            <span class="text-xs font-bold ${checked ? 'text-walnut-500 line-through' : 'text-walnut-800'} leading-snug truncate">${n.title}</span>
          </span>
          <span class="block text-xs text-walnut-500 leading-snug mt-1">${checked ? `已勾選・${notifCheckedAgoText(n.checkedAt)}` : n.body}</span>
        </span>
        ${checked ? '' : '<i data-lucide="chevron-right" class="w-3.5 h-3.5 text-walnut-300 flex-shrink-0 mt-1"></i>'}
      </button>
    </div>`;
  }

  let html = '';
  html += pendingShown.length === 0
    ? `<div class="p-5 text-center text-xs text-walnut-400">目前沒有待處理的通知 </div>`
    : pendingShown.map(n => renderItem(n, false)).join('');

  if (completed.length > 0) {
    html += `
      <div class="pt-3 mt-1 border-t border-walnut-100">
        <p class="text-xs font-bold text-walnut-400 mb-2">已完成（48 小時內顯示，之後自動清除）</p>
        <div class="space-y-1.5">${completed.map(n => renderItem(n, true)).join('')}</div>
      </div>`;
  }

  el.innerHTML = html;
  window[`_notifList_${containerId}`] = list;
  safeCreateIcons();
}

// 「幾小時前」「幾分鐘前」的顯示文字，跟打勾狀態一起呈現，方便回頭確認自己是什麼時候處理的
function notifCheckedAgoText(checkedAtMs) {
  const diffMin = Math.round((Date.now() - checkedAtMs) / 60000);
  if (diffMin < 1) return "剛剛打勾";
  if (diffMin < 60) return `${diffMin} 分鐘前打勾`;
  const diffHr = Math.round(diffMin / 60);
  return `${diffHr} 小時前打勾`;
}

// 點了某則通知
function notifItemClick(containerId, key) {
  const list = window[`_notifList_${containerId}`] || [];
  const item = list.find(n => n.key === key);
  if (item && item.action) item.action();
}

// 打開／收起鈴鐺清單
function toggleBellPanel() {
  const panel = document.getElementById("bellPanel");
  const isHidden = panel.classList.contains("hidden");
  if (!isHidden) { panel.classList.add("hidden"); return; }
  const list = renderBellPanelContent();
  panel.classList.remove("hidden");
  // 點開鈴鐺本身就算「看過了」，紅點提醒馬上消失；面板裡這批項目還是照常顯示給你看，
  // 只是之後不會再讓紅點因為這些項目重新跳出來——除非狀態真的變了（見上方 key 的說明）。
  list.forEach(item => notifSeenKeys.add(item.key));
  saveNotifSeenKeys();
  refreshBellBadge();
}

// 鈴鐺面板只顯示「待處理」項目（已打勾完成的不會出現在這個快速清單裡，要看去總覽頁的「已完成」區）
function renderBellPanelContent() {
  const panel = document.getElementById("bellPanel");
  if (!panel) return [];
  const list = getPeiyaNotifications().filter(n => !n.checkedAt);
  panel.innerHTML = `<div class="p-3 border-b border-walnut-100 bg-plum-950 text-white text-xs font-bold">通知中心（${list.length}）</div>` +
    (list.length === 0
      ? `<div class="p-5 text-center text-xs text-walnut-400">目前沒有待處理的通知 </div>`
      : list.map((item, idx) => {
          const meta = levelMeta[item.level];
          return `
          <div class="w-full flex items-start gap-1.5 px-4 py-2.5 hover:bg-plum-50 border-b border-walnut-100 last:border-0 transition-colors">
            <button onclick="bellPanelItemClick(${idx})" class="flex-1 min-w-0 text-left flex items-start gap-2.5">
              <span class="flex-1 min-w-0">
                <span class="text-xs font-bold ${meta.text} block">${meta.label}</span>
                <span class="text-xs text-walnut-700 block leading-snug">${item.title}</span>
              </span>
            </button>
          </div>`;
        }).join(''));
  window._bellPanelList = list;
  safeCreateIcons();
  return list;
}

// 點鈴鐺清單裡的某一項
function bellPanelItemClick(idx) {
  const item = window._bellPanelList[idx];
  if (item && item.action) item.action();
  document.getElementById("bellPanel").classList.add("hidden");
}

// 鈴鐺上的紅點數字
function refreshBellBadge() {
  // 紅點只計「還沒打勾完成」且「還沒看過」的緊急／重要項目——看過但沒打勾的仍在待處理清單裡，
  // 只是不會一直閃紅點吵你；真的處理完（打勾）才會從這個計算裡消失。
  const count = getPeiyaNotifications()
    .filter(n => !n.checkedAt && !notifSeenKeys.has(n.key) && (n.level === 'urgent' || n.level === 'important'))
    .length;
  const badge = document.getElementById("bellBadge");
  if (!badge) return;
  if (count > 0) { badge.classList.remove("hidden"); badge.innerText = count > 9 ? "9+" : count; }
  else { badge.classList.add("hidden"); }
}

document.addEventListener("click", (e) => {
  const panel = document.getElementById("bellPanel");
  const wrap = panel && panel.parentElement;
  if (panel && !panel.classList.contains("hidden") && wrap && !wrap.contains(e.target)) {
    panel.classList.add("hidden");
  }
});
