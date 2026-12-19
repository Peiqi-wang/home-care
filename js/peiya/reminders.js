/* 培雅端｜重要事件跳窗提醒
 *
 * 不管培雅在哪個分頁，有緊急事件（例如脫水、任務逾時）就跳出提醒視窗，同一件事不會一直重複跳。
 */

// 重要通知：不管在哪一頁，有緊急事件或時間到了就跳出來
function showGroupedAlertModal(items) {
  window._groupedAlertItems = items;
  const order = ["urgent", "important", "reminder", "general"];
  const sections = order.map(lvl => {
    const catItems = items.filter(i => i.level === lvl);
    if (catItems.length === 0) return "";
    const meta = levelMeta[lvl];
    return `
    <div class="p-3.5">
      <p class="text-xs font-bold ${meta.text} tracking-wide mb-1.5 flex items-center gap-1.5">${UiIcon.html(lvl === 'urgent' ? 'dot-red' : lvl === 'important' ? 'dot-orange' : lvl === 'reminder' ? 'dot-yellow' : 'dot-blue')} ${meta.label}（${catItems.length}）</p>
      <div class="space-y-1">
        ${catItems.map(item => {
          const idx = items.indexOf(item);
          return `
          <button onclick="groupedAlertItemClick(${idx})" class="w-full text-left flex items-start gap-2.5 p-2 rounded-xl hover:bg-plum-50 transition-colors">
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

  document.getElementById("reminderModalWrap").innerHTML = `
    <div class="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-walnut-900/30 backdrop-blur-[2px]" id="reminderOverlay" onclick="if(event.target===this) document.getElementById('reminderModalWrap').innerHTML=''">
      <div class="w-full max-w-md max-h-[85vh] bg-white rounded-2xl border border-plum-200 shadow-2xl overflow-hidden fade-anim flex flex-col">
        <div class="bg-gradient-to-br from-plum-600 to-plum-700 text-white p-4 flex items-center gap-2.5 flex-shrink-0">
          <span class="w-9 h-9 rounded-2xl bg-white/20 flex items-center justify-center flex-shrink-0"><i data-lucide="bell" class="w-5 h-5"></i></span>
          <div class="min-w-0">
            <p class="font-bold text-sm">重要通知</p>
            <p class="text-xs text-plum-100">共 ${items.length} 件事項需要留意</p>
          </div>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto divide-y divide-walnut-100">${sections}</div>
        <div class="p-3 border-t border-walnut-100 flex-shrink-0">
          <button onclick="document.getElementById('reminderModalWrap').innerHTML=''" class="w-full bg-walnut-100 hover:bg-walnut-200 text-walnut-700 text-xs font-bold py-2.5 rounded-xl transition-all">全部知道了</button>
        </div>
      </div>
    </div>`;
  safeCreateIcons();
}

// 點了提醒視窗裡的某一項
function groupedAlertItemClick(idx) {
  const item = window._groupedAlertItems && window._groupedAlertItems[idx];
  if (item && item.action) item.action();
  document.getElementById("reminderModalWrap").innerHTML = "";
}

// 新的事項跳一次提醒（acked 記住跳過的），之後還是留在通知清單裡直到處理完
const peiyaReminderState = {
  lastHour: null,
  ackedTasks: new Set(),
  ackedDisposal: new Set(),
  ackedShopping: new Set(),
  ackedAbnormal: new Set(),
  ackedRisk: new Set(),
  ackedHourNotice: new Set()
};

// 定時看有沒有要提醒培雅的事
function checkPeiyaReminders() {
  const now = new Date();
  const hh = now.getHours().toString().padStart(2, "0");
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const newItems = [];

  // 到整點時，這個時段有培雅指定的測量或處置就跳提醒
  if (hh !== peiyaReminderState.lastHour) {
    peiyaReminderState.lastHour = hh;
    const rec = CareMasterDB.hourlyRecords[hh];
    if (rec && rec.peiyaNotice && !peiyaReminderState.ackedHourNotice.has(hh)) {
      peiyaReminderState.ackedHourNotice.add(hh);
      newItems.push({ level: 'reminder', icon: 'dot-yellow', title: `整點提醒：${hh}:00`, body: rec.peiyaNotice.replace(/\n/g, '；'), action: () => switchAdminTab('tab-assign') });
    }
  }

  // 逾期未完成的指定任務（只彈一次，但仍會持續顯示在通知中心）
  CareMasterDB.todayTasks.filter(t => !t.done).forEach(t => {
    const [th, tm] = t.time.split(":").map(Number);
    if (nowMinutes >= (th * 60 + tm) && !peiyaReminderState.ackedTasks.has(t.id)) {
      peiyaReminderState.ackedTasks.add(t.id);
      newItems.push({ level: 'important', icon: 'dot-orange', title: `指定任務逾期未完成：${t.title}`, body: `指定時間 ${t.time}，尚未由護理師完成`, action: () => switchAdminTab('tab-assign') });
    }
  });

  // 固定處置即將到期
  CareMasterDB.disposals.filter(d => CareModel.hasDue(d) && d.daysLeft <= 1).forEach(d => {
    if (!peiyaReminderState.ackedDisposal.has(d.id)) {
      peiyaReminderState.ackedDisposal.add(d.id);
      newItems.push({ level: 'important', icon: 'dot-orange', title: `固定處置即將到期：${d.name}`, body: `${disposalDaysText(d)}需${d.verb || '更換'}`, action: () => switchAdminTab('tab-carelog') });
    }
  });

  // 採購即將截止
  CareMasterDB.shoppingList.filter(s => !s.done && s.daysLeft <= 1).forEach(s => {
    if (!peiyaReminderState.ackedShopping.has(s.id)) {
      peiyaReminderState.ackedShopping.add(s.id);
      newItems.push({ level: 'important', icon: 'dot-orange', title: `採購即將截止：${s.item}`, body: `剩 ${s.daysLeft} 天`, action: () => switchAdminTab('tab-household') });
    }
  });

  // 異常數據（體溫／血糖／SpO2／血壓）：只在第一次偵測到時彈窗
  computeAbnormalReadings().forEach(a => {
    if (!peiyaReminderState.ackedAbnormal.has(a.key)) {
      peiyaReminderState.ackedAbnormal.add(a.key);
      newItems.push({ level: a.level === 'danger' ? 'urgent' : 'important', icon: a.level === 'danger' ? 'dot-red' : 'dot-orange', title: a.title, body: a.body, action: () => switchAdminTab('tab-carelog') });
    }
  });

  // AI 風險到警告或危險等級也跳提醒
  computeRiskAlerts().filter(r => r.level !== 'ok').forEach(r => {
    if (!peiyaReminderState.ackedRisk.has(r.key)) {
      peiyaReminderState.ackedRisk.add(r.key);
      newItems.push({ level: r.level === 'danger' ? 'urgent' : 'important', icon: r.level === 'danger' ? 'dot-red' : 'dot-orange', title: `AI 風險提醒：${r.title.replace(/：.+$/, '')}`, body: r.body, action: () => switchAdminTab('tab-ai') });
    }
  });

  refreshOverviewStats();
  renderNotificationFeed("overviewNotifList", 6);
  refreshBellBadge();

  if (newItems.length > 0) showGroupedAlertModal(newItems);
}

// 每 20 秒持續檢查一次（與護理師端 initReminderEngine 頻率一致），並於開頁時立即檢查一次
function initPeiyaReminderEngine() {
  checkPeiyaReminders();
  setInterval(checkPeiyaReminders, 20000);
}

// 示範模式：幾秒後模擬護理師發緊急通知（登入後不跑）
function simulateIncomingNurseMessageDemo() {
  if (window.Cloud && Cloud.enabled) return;
  setTimeout(() => {
    simulateIncomingNurseMessage("培雅，奶奶剛剛量測血氧偏低（94%），請問是否需要立即處理？");
    checkPeiyaReminders();
  }, 4000);
}
