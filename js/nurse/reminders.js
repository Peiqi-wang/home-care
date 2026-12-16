/* 護理師端｜到點提醒與通知
 *
 * 每分鐘檢查一次：這個時段該做的項目還沒做、翻身超過兩小時、任務時間到了，就跳提醒。
 * 也會試著用手機／電腦的系統通知（要使用者同意）。右上角鈴鐺的未讀數和提醒清單也在這裡。
 */

// ================= 10. 每小時照護提醒 + 到點提醒中心 =================
const reminderState = {
  lastHour: null,
  // 每小時照護提醒：記錄「這個小時上次已彈出過的未完成項目簽章」
  // 它只用來避免同一份未完成清單在畫面上重複堆疊，
  // 不代表照護已完成 —— 只要未完成項目有變動（或仍未完成而進入新的小時），就會再次提醒
  hourlyShownSignature: {},
  ackedTasks: new Set(),
  ackedHousework: new Set(),
  // 翻身提醒：記住「這一次逾時是根據哪一筆翻身紀錄」，同一段逾時期間只提醒一次；
  // 護理師存了新的一筆翻身紀錄後，這個值會跟著改變，兩小時後才會再次提醒
  lastTurnReminderKey: null,
  ackedShopping: new Set(),
  ackedDisposal: new Set()
};

// 開始定時檢查要不要提醒
function initReminderEngine() {
  // 頁面載入 3 秒後先做一次檢查，之後每 20 秒檢查一次
  setTimeout(checkTimeReminders, 3000);
  setInterval(checkTimeReminders, 20000);
  // 正式模式不再自動產生任何培雅 Demo 訊息（DEMO_MODE 預設 false，僅供手動測試時開啟）
  if (DEMO_MODE) {
    setTimeout(() => simulateIncomingPeiyaMessage("（DEMO）辛苦了，麻煩再幫我確認一下奶奶下午的水分紀錄，謝謝！"), 18000);
  }
  refreshReminderBadge();
}

// ===== 裝置通知中心（瀏覽器 Notification API）=====
// 瀏覽器規定一定要使用者主動授權才能跳系統通知，不能強迫開啟
// 頁面載入時先嘗試詢問一次；如果瀏覽器擋掉（沒有使用者互動），
// 就在使用者第一次點擊畫面任何地方時，用那個點擊當作互動再問一次
let swRegistration = null; // Service Worker 是否已成功註冊，sendDeviceNotification() 會用這個判斷走哪條路徑

// 手機／電腦通知的準備工作
function initDeviceNotifications() {
  // 註冊 Service Worker：iOS Safari 要透過 registration.showNotification() 才能顯示通知，
  // 光用 new Notification() 在 iOS 上幾乎不會有作用，桌機/Android 瀏覽器則兩種方式都支援
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js")
      .then((reg) => { swRegistration = reg; })
      .catch(() => {
        // 註冊失敗（例如不是用 http(s) 開啟，而是直接雙擊本機檔案）就安靜略過，
        // 畫面內的提醒彈窗完全不受影響，只是不會有系統層級的裝置通知
      });
  }
  if (!("Notification" in window)) return; // 瀏覽器不支援就安靜略過，不影響其他功能
  if (Notification.permission === "default") {
    Notification.requestPermission().catch(() => {});
    const askOnFirstClick = () => {
      if (Notification.permission === "default") Notification.requestPermission().catch(() => {});
      document.removeEventListener("click", askOnFirstClick);
    };
    document.addEventListener("click", askOnFirstClick, { once: true });
  }
}

// 跳一則系統層級的裝置通知（會出現在手機/電腦的通知中心，不是頁面內的彈窗）
// 優先透過 Service Worker 顯示（iOS 需要這個路徑才會真的跳出通知）；
// 沒有 Service Worker 可用時，退回直接用 new Notification()（桌機瀏覽器多半兩種都支援）
// 使用者尚未授權、拒絕授權、或瀏覽器不支援時，安靜失敗即可，畫面內的提醒彈窗照常運作不受影響
function sendDeviceNotification(title, body) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if (swRegistration) {
    swRegistration.showNotification(title, { body, tag: title }).catch(() => sendDeviceNotificationFallback(title, body));
    return;
  }
  sendDeviceNotificationFallback(title, body);
}

// 沒有 Service Worker 時，用最基本的方式跳通知
function sendDeviceNotificationFallback(title, body) {
  try {
    const n = new Notification(title, { body, tag: title });
    n.onclick = () => { window.focus(); n.close(); };
  } catch (e) { /* 部分行動瀏覽器不支援直接 new Notification()，忽略即可 */ }
}

// 測試用按鈕：模擬培雅傳一則訊息進來，同時驗證未讀紅點與裝置通知中心有沒有正常運作
function testDeviceNotification() {
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission().then(() => simulateIncomingPeiyaMessage("（測試）這是一則測試訊息，用來確認未讀紅點與裝置通知有沒有正常跳出"));
  } else {
    simulateIncomingPeiyaMessage("（測試）這是一則測試訊息，用來確認未讀紅點與裝置通知有沒有正常跳出");
  }
}

// 檢查所有到期事項，這次檢查週期內新出現的全部一次收集，最後合併成「一則」分類通知彈出
// 把「日期 + HH:mm」組成完整時間戳，跨日比較才不會出現負數時間差
function turnRecordTimestamp(dateStr, timeStr) {
  const m = String(timeStr || "").match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const d = new Date(`${dateStr}T00:00:00`);
  if (isNaN(d.getTime())) return null;
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d.getTime();
}

// 最後一筆「真正儲存」的翻身紀錄（以 rec.turn.execTime 為準，不因 turn.position 有預設值就當成已完成）
// 跨日延續：今天的 hourlyRecords 與前一天的 historyByDate（itemKey === "turn"）一起比較，取時間最晚的一筆，
// 所以午夜之後不會把翻身計時歸零；資料來源沿用既有結構，不另建 previousDayTurns
function getLastTurnRecordAcrossDays() {
  const today = getTodayDateStr();
  let last = null;
  // 比較看看哪一筆翻身紀錄最新
  const consider = (dateStr, timeStr, position) => {
    const ts = turnRecordTimestamp(dateStr, timeStr);
    if (ts === null) return;
    if (!last || ts > last.timestamp) last = { date: dateStr, time: String(timeStr).slice(0, 5), timestamp: ts, position: position || "" };
  };
  for (let i = 0; i < 24; i++) {
    const r = CareMasterDB.hourlyRecords[i.toString().padStart(2, "0")];
    if (!r || !r.turn || !hasVal(r.turn.execTime)) continue;
    consider(today, r.turn.execTime, r.turn.position);
  }
  const y = new Date();
  y.setDate(y.getDate() - 1);
  const yesterday = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
  ((CareMasterDB.historyByDate && CareMasterDB.historyByDate[yesterday]) || [])
    .filter(e => e.itemKey === "turn")
    .forEach(e => consider(yesterday, e.time, e.content));
  return last;
}

// 提醒點擊後：回到照護登錄並把翻身卡片帶到畫面上（只做畫面跳轉，不建立任何紀錄）
function focusCareItemCard(itemKey, accId) {
  switchMainTab('tab-record');
  const card = document.querySelector(`.card-item[data-item-key="${itemKey}"]`);
  if (!card) return;
  const panel = document.getElementById(accId);
  if (panel && !panel.classList.contains("expanded")) toggleAccordion(accId);
  card.scrollIntoView({ behavior: "smooth", block: "center" });
}

const TURN_REMINDER_MINUTES = 120;   // 翻身提醒門檻：兩小時

// 每 20 秒跑一次，看有沒有該提醒的事
function checkTimeReminders() {
  const now = new Date();
  const hh = now.getHours().toString().padStart(2, "0");
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const hh_dateForTaskFilter = getTodayDateStr();
  const newItems = [];

  // (a) 每小時照護提醒 —— 常規照護（水／牛奶／藥物）＋ 培雅指定，只列出「尚未完成」的項目
  //     完成與否一律依各項自己的實際紀錄判斷；提醒視窗出現或被關閉都不會標記為完成
  const hourRec = CareMasterDB.hourlyRecords[hh];
  const pendingCare = getHourPendingCareItems(hh, now);
  const signature = pendingCare.map(i => i.key).join(",");
  if (pendingCare.length > 0) {
    // 只有「這個小時尚未提醒過這一份未完成清單」時才彈出，避免同一份清單每 20 秒重複堆疊；
    // 只要護理師完成其中一項（清單內容改變），剩下未完成的項目就會再次提醒
    if (reminderState.hourlyShownSignature[hh] !== signature) {
      reminderState.hourlyShownSignature[hh] = signature;
      pendingCare.forEach(item => {
        const meta = CARE_ITEM_META[item.key] || { icon: "alarm-clock", title: item.label };
        newItems.push({
          category: "hourly",
          icon: meta.icon,
          title: meta.title,
          body: `${hh}:00 尚待執行 ・ ${item.label}`,
          action: () => { switchMainTab('tab-record'); jumpToHour(hh); }
        });
      });
      if (hourRec && hasVal(hourRec.peiyaNotice)) {
        newItems.push({
          category: "hourly",
          icon: "megaphone",
          title: `${hh}:00 培雅指定內容`,
          body: hourRec.peiyaNotice,
          action: () => { switchMainTab('tab-record'); jumpToHour(hh); }
        });
      }
    }
  } else {
    // 這個小時該做的都完成了 → 清掉簽章，之後若又出現新的未完成項目仍可再次提醒
    delete reminderState.hourlyShownSignature[hh];
  }
  reminderState.lastHour = hh;

  // (b) 家務清單 —— 已自護理師端移除，不再產生護理師端提醒（CareMasterDB.houseworks 資料保留）

  // (c) 今日待辦 —— 到達指定時間主動提醒（只提醒指定日期是今天的）
  CareMasterDB.todayTasks.forEach(t => {
    if (t.done || reminderState.ackedTasks.has(t.id)) return;
    if ((t.date || hh_dateForTaskFilter) !== hh_dateForTaskFilter) return;
    const [th, tm] = t.time.split(":").map(Number);
    if (nowMinutes >= th * 60 + tm) {
      reminderState.ackedTasks.add(t.id);
      newItems.push({
        category: "task",
        icon: "pin",
        title: t.title,
        body: `${t.time} · ${t.note}`,
        action: () => switchMainTab('tab-handover')
      });
    }
  });

  // (d) 購物清單接近截止 / 已逾期
  CareMasterDB.shoppingList.forEach(s => {
    if (s.done || reminderState.ackedShopping.has(s.id)) return;
    // 提醒門檻沿用原規則（剩 1 天內即提醒），只把天數來源改成即時計算
    const st = getShoppingDateStatus(s);
    if (st.unknown) return;
    if (st.daysLeft <= 1) {
      reminderState.ackedShopping.add(s.id);
      newItems.push({
        category: "shopping",
        icon: "shopping-cart",
        title: st.overdue ? `已逾期：${s.item}` : `即將到期：${s.item}`,
        body: `期限 ${s.start} ~ ${s.end}，${st.text}`,
        action: () => switchMainTab('tab-handover')
      });
    }
  });

  // (e) 固定處置更換倒數提醒（先依今天重新計算，不使用 demo-data.js 的舊值）
  refreshDisposalDates();
  CareMasterDB.disposals.forEach(d => {
    if (reminderState.ackedDisposal.has(d.id)) return;
    if (d.daysLeft <= 1) {
      reminderState.ackedDisposal.add(d.id);
      newItems.push({
        category: "disposal",
        icon: "refresh-cw",
        title: d.name,
        body: `${d.cycle} · ${disposalDaysText(d)}（預計 ${d.nextDate}）`,
        action: () => switchMainTab('tab-disposal')
      });
    }
  });

  // (f) 翻身 —— 距離最後一筆實際翻身紀錄已達 2 小時且期間沒有新紀錄
  //     以 rec.turn.execTime 判斷，提醒本身不會建立任何翻身紀錄，關閉提醒也不代表已完成
  // 以完整時間戳計算時間差（跨日仍正確），不使用當日分鐘數相減
  const lastTurn = getLastTurnRecordAcrossDays();
  if (lastTurn && (now.getTime() - lastTurn.timestamp) >= TURN_REMINDER_MINUTES * 60 * 1000) {
    // key 一律用「該筆紀錄自己的日期 + 時間」，跨日紀錄才不會產生錯誤 key
    const turnKey = `${lastTurn.date}|${lastTurn.time}`;
    if (reminderState.lastTurnReminderKey !== turnKey) {
      reminderState.lastTurnReminderKey = turnKey;   // 同一段逾時期間只提醒一次；存了新紀錄後 key 改變才會再提醒
      const isToday = lastTurn.date === getTodayDateStr();
      const lastText = isToday
        ? lastTurn.time
        : `${lastTurn.date.slice(5).replace("-", "/")} ${lastTurn.time}`;
      newItems.push({
        category: "turn",
        icon: "refresh-cw",
        title: "翻身提醒",
        body: `已超過 2 小時未記錄翻身姿勢（上次：${lastText}），請確認是否需要執行翻身照護。`,
        action: () => focusCareItemCard('turn', 'acc-turn')
      });
    }
  }

  if (newItems.length > 0) showGroupedReminderModal(newItems);
  refreshReminderBadge();
}

// 分類設定：一次彈一則通知，裡面依類別分好區塊
const reminderCategoryMeta = {
  hourly:    { label: "本時段尚待執行", color: "text-honey-700", dot: "bg-honey-600" },
  peiya:     { label: "培雅指定任務", color: "text-plum-600",  dot: "bg-plum-500" },
  turn:      { label: "翻身提醒", color: "text-red-600",  dot: "bg-red-500" },
  task:      { label: "今日待辦時間已到", color: "text-red-600",  dot: "bg-red-500" },
  shopping:  { label: "採購清單提醒", color: "text-honey-700", dot: "bg-honey-500" },
  disposal:  { label: "管路更換提醒", color: "text-honey-700", dot: "bg-honey-500" }
};

// 好幾個提醒一起跳時，合成一個視窗
function showGroupedReminderModal(items) {
  window._groupedReminderItems = items;
  // 除了頁面內的彈窗，同時跳一則裝置通知，讓護理師就算沒開著這個頁面也能在通知中心看到
  if (items.length === 1) {
    sendDeviceNotification(`${items[0].title}`, items[0].body);
  } else {
    sendDeviceNotification("照護提醒通知", `共 ${items.length} 件事項需要留意，點開 App 查看詳情`);
  }
  const order = ["hourly", "peiya", "turn", "task", "shopping", "disposal"];
  const sections = order.map(catKey => {
    const catItems = items.filter(i => i.category === catKey);
    if (catItems.length === 0) return "";
    const meta = reminderCategoryMeta[catKey];
    return `
      <div class="p-3.5">
        <p class="text-xs font-bold ${meta.color} tracking-wide mb-1.5 flex items-center gap-1.5">
          <span class="w-1.5 h-1.5 rounded-full ${meta.dot}"></span>${meta.label}（${catItems.length}）
        </p>
        <div class="space-y-1">
          ${catItems.map(item => {
            const idx = items.indexOf(item);
            return `
            <button onclick="groupedReminderItemClick(${idx})" class="w-full text-left flex items-start gap-2.5 p-2 rounded-xl hover:bg-honey-50 transition-colors">
              <span class="flex-shrink-0 mt-0.5">${UiIcon.html(item.icon, "w-4 h-4")}</span>
              <span class="flex-1 min-w-0">
                <span class="block text-xs font-bold text-walnut-800 leading-snug">${escHtml(item.title)}</span>
                <span class="block text-xs text-walnut-500 leading-snug mt-0.5">${escHtml(item.body)}</span>
              </span>
              <i data-lucide="chevron-right" class="w-3.5 h-3.5 text-walnut-300 flex-shrink-0 mt-0.5"></i>
            </button>`;
          }).join('')}
        </div>
      </div>`;
  }).join('<div class="border-t border-walnut-100"></div>');

  const wrap = document.getElementById("reminderModalWrap");
  wrap.innerHTML = `
    <div class="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-walnut-900/30 backdrop-blur-[2px]" id="reminderOverlay">
      <div class="w-full max-w-md max-h-[85vh] bg-white rounded-2xl border border-honey-200 shadow-2xl overflow-hidden fade-anim flex flex-col">
        <div class="bg-gradient-to-br from-honey-600 to-honey-700 text-white p-4 flex items-center gap-2.5 flex-shrink-0">
          <span class="w-9 h-9 rounded-2xl bg-white/20 flex items-center justify-center flex-shrink-0"><i data-lucide="bell" class="w-5 h-5"></i></span>
          <div class="min-w-0">
            <p class="font-bold text-sm">照護提醒通知</p>
            <p class="text-xs text-honey-100">共 ${items.length} 件事項需要留意</p>
          </div>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto divide-y divide-walnut-100">
          ${sections}
        </div>
        <div class="p-3 border-t border-walnut-100 flex-shrink-0">
          <button onclick="reminderModalDismiss()" class="w-full bg-walnut-100 hover:bg-walnut-200 text-walnut-700 text-xs font-bold py-2.5 rounded-xl transition-all">全部知道了</button>
        </div>
      </div>
    </div>
  `;
  lucide.createIcons();
}

// 點了提醒視窗裡的某一項
function groupedReminderItemClick(idx) {
  const item = window._groupedReminderItems && window._groupedReminderItems[idx];
  if (item && item.action) item.action();
  reminderModalDismiss();
}

// 關掉提醒視窗
function reminderModalDismiss() {
  document.getElementById("reminderModalWrap").innerHTML = "";
}

// 鈴鐺裡要列的未完成事項
function getPendingReminderList() {
  const list = [];
  // 本時段尚未完成的照護項目：只要實際紀錄還沒保存就一直留在提醒中心
  const nowForBell = new Date();
  const hhForBell = nowForBell.getHours().toString().padStart(2, "0");
  getHourPendingCareItems(hhForBell, nowForBell).forEach(item =>
    list.push({ icon: 'alarm-clock', tone: 'red', text: `${hhForBell}:00 ${item.label}`,
                action: () => { switchMainTab('tab-record'); jumpToHour(hhForBell); } }));
  const todayStrForBell = getTodayDateStr();
  CareMasterDB.todayTasks.filter(t => !t.done && (t.date || todayStrForBell) === todayStrForBell).forEach(t =>
    list.push({ icon: 'pin', tone: 'red', text: `${t.time} ${t.title}`, action: () => switchMainTab('tab-handover') }));
  CareMasterDB.shoppingList.filter(s => !s.done).forEach(s => {
    const st = getShoppingDateStatus(s);
    if (st.unknown || st.daysLeft > 3) return;
    list.push({ icon: 'shopping-cart', tone: st.daysLeft <= 1 ? 'red' : 'honey', text: `${s.item}（${st.text}）`, action: () => switchMainTab('tab-handover') });
  });
  refreshDisposalDates();
  CareMasterDB.disposals.filter(d => d.daysLeft <= 3).forEach(d =>
    list.push({ icon: 'refresh-cw', tone: d.daysLeft <= 1 ? 'red' : 'honey', text: `${d.name}（${disposalDaysText(d)}）`, action: () => switchMainTab('tab-disposal') }));
  if (chatUnreadCount > 0) {
    list.push({ icon: 'message-circle', tone: 'plum', text: `培雅有 ${chatUnreadCount} 則未讀訊息`, action: () => toggleChatDrawer() });
  }
  return list;
}

// 鈴鐺上的數字
function refreshReminderBadge() {
  const count = getPendingReminderList().length;
  const badge = document.getElementById("bellBadge");
  if (!badge) return;
  if (bellViewed && count <= bellLastSeenCount) {
    badge.classList.add("hidden");
    return;
  }
  bellViewed = false;
  if (count > 0) {
    badge.classList.remove("hidden");
    badge.innerText = count > 9 ? "9+" : count;
  } else {
    badge.classList.add("hidden");
  }
}

// 打開／收起鈴鐺清單
function toggleReminderPanel() {
  const panel = document.getElementById("reminderPanel");
  const isHidden = panel.classList.contains("hidden");
  if (!isHidden) { panel.classList.add("hidden"); return; }
  const list = getPendingReminderList();
  panel.innerHTML = list.length === 0
    ? `<div class="p-5 text-center text-xs text-walnut-400">目前沒有待處理的提醒 </div>`
    : list.map((item, idx) => `
        <button onclick="reminderPanelItemClick(${idx})" class="w-full text-left px-4 py-2.5 flex items-center gap-2.5 hover:bg-honey-50 border-b border-walnut-100 last:border-0 transition-colors">
          <span class="flex-shrink-0">${UiIcon.html(item.icon, "w-4 h-4")}</span>
          <span class="text-xs text-walnut-700 flex-1">${escHtml(item.text)}</span>
          <span class="w-1.5 h-1.5 rounded-full ${item.tone === 'red' ? 'bg-red-500' : (item.tone === 'plum' ? 'bg-plum-500' : 'bg-honey-500')}"></span>
        </button>
      `).join('');
  window._reminderPanelList = list;
  panel.classList.remove("hidden");

  // 點開看過即視為已讀：鈴鐺數字馬上消失，之後只有「新增」的提醒才會讓它再次出現
  bellViewed = true;
  bellLastSeenCount = list.length;
  const badge = document.getElementById("bellBadge");
  if (badge) badge.classList.add("hidden");
}

// 點鈴鐺清單裡的某一項
function reminderPanelItemClick(idx) {
  const item = window._reminderPanelList[idx];
  if (item && item.action) item.action();
  document.getElementById("reminderPanel").classList.add("hidden");
}

// 點擊面板外部自動關閉提醒清單；Esc 關閉彈出提醒
document.addEventListener("click", (e) => {
  const panel = document.getElementById("reminderPanel");
  const bellWrap = panel && panel.parentElement;
  if (panel && !panel.classList.contains("hidden") && bellWrap && !e.composedPath().includes(bellWrap)) {
    panel.classList.add("hidden");
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    const overlay = document.getElementById("reminderOverlay");
    if (overlay) reminderModalDismiss();
    const appOverlay = document.getElementById("appModalOverlay");
    if (appOverlay) cancelAppModal();
    closeAllStaffDropdowns();
  }
});
