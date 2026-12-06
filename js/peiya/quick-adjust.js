/* 培雅端｜快速調整某個時段（水量、牛奶、量測提醒）
 *
 * 培雅可以指定「幾點要喝多少水／牛奶、要量什麼」，直接寫進那個小時的紀錄，
 * 護理師打開那個時段就會看到培雅指定的內容。
 */

const HOUR_LABELS_TYPE = {
  water: { label: '指定數值 (c.c.)', placeholder: '例如：100' },
  milk:  { label: '指定數值（DM／D+，例如 40／150）', placeholder: '例如：DM 40 / D+ 150' },
  notice:{ label: '提醒內容（例如：測量體溫、驗血糖並施打胰島素）', placeholder: '例如：13:00 測量體溫' }
};

// 把一筆測量／攝取指定實際寫進當天的 hourlyRecords（今天送出時、或非今天的排定項目到日期後套用時都會呼叫）
function applyHourAssignment(type, hour, value, assignedAt) {
  const rec = CareMasterDB.hourlyRecords[hour];
  if (!rec) return;
  if (type === "water") {
    rec.water.peiyaAssigned = Number(value) || value;
    rec.water.peiyaAssignedAt = assignedAt;
  } else if (type === "milk") {
    rec.milk.peiyaAssigned = value;
    rec.milk.peiyaAssignedAt = assignedAt;
  } else {
    rec.peiyaNotice = rec.peiyaNotice ? `${rec.peiyaNotice}\n${hour}:00 ${value}` : `${hour}:00 ${value}`;
  }
}

// 列出培雅有指定過的時段
function renderAssignedHours() {
  if (!document.getElementById("assignedHoursContainer")) return;
  const hoursWithAssign = [];
  for (let i = 0; i < 24; i++) {
    const h = i.toString().padStart(2, "0");
    const rec = CareMasterDB.hourlyRecords[h];
    if (!rec) continue;
    if (rec.peiyaNotice || rec.water.peiyaAssigned != null || rec.milk.peiyaAssigned != null) {
      hoursWithAssign.push(rec);
    }
  }
  const el = document.getElementById("assignedHoursContainer");
  const todayHtml = hoursWithAssign.length === 0
    ? `<p class="text-xs text-walnut-400 text-center py-4">今日尚未指定任何測量／攝取時段</p>`
    : hoursWithAssign.map(rec => {
      const items = [];
      if (rec.water.peiyaAssigned != null) {
        const done = rec.water.actual != null;
        items.push(`<div class="flex items-center justify-between"><span>💧 水：指定 <b class="text-peiyaGray">${rec.water.peiyaAssigned}c.c.</b>${done ? ` ／ 實際 <b class="text-walnut-900">${rec.water.actual}c.c.</b>` : ''}</span>${done ? '<span class="text-[9px] font-bold text-honey-700 bg-honey-50 px-1.5 py-0.5 rounded-full">已執行</span>' : '<span class="text-[9px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded-full">待執行</span>'}</div>`);
      }
      if (rec.milk.peiyaAssigned != null) {
        const done = rec.milk.actualDM != null;
        items.push(`<div class="flex items-center justify-between"><span>🥛 牛奶：指定 <b class="text-peiyaGray">${rec.milk.peiyaAssigned}</b>${done ? ` ／ 實際 <b class="text-walnut-900">DM ${rec.milk.actualDM} + D+ ${rec.milk.actualLowRes}</b>` : ''}</span>${done ? '<span class="text-[9px] font-bold text-honey-700 bg-honey-50 px-1.5 py-0.5 rounded-full">已執行</span>' : '<span class="text-[9px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded-full">待執行</span>'}</div>`);
      }
      if (rec.peiyaNotice) {
        items.push(`<div class="text-walnut-600">🔔 ${rec.peiyaNotice.replace(/\n/g, '<br>')}</div>`);
      }
      return `
      <div class="p-2.5 rounded-xl bg-walnut-50 border border-walnut-200 text-[11px] space-y-1">
        <span class="font-mono font-bold text-plum-700 text-xs">${rec.hour}:00</span>
        <div class="space-y-1 pl-0.5">${items.join('')}</div>
      </div>`;
    }).join('');

  // 指定給「非今天」的項目：還在排隊，等那天畫面開啟才會真的套用進照護紀錄
  const pending = CareMasterDB.pendingHourAssignments.slice().sort((a, b) => a.date === b.date ? a.hour.localeCompare(b.hour) : a.date.localeCompare(b.date));
  const pendingHtml = pending.length === 0 ? '' : `
    <p class="text-[10px] font-bold text-walnut-500 pt-3 pb-1">排定於未來／其他日期（尚未套用）</p>
    <div class="space-y-2">
      ${pending.map(p => `
      <div class="p-2.5 rounded-xl bg-plum-50/60 border border-plum-100 text-[11px] flex items-center justify-between gap-2">
        <span><span class="font-mono font-bold text-plum-700">${p.date} ${p.hour}:00</span> · ${p.typeLabel}：<b class="text-walnut-800">${p.value}</b></span>
        <span class="text-[9px] font-bold text-plum-600 bg-white px-1.5 py-0.5 rounded-full flex-shrink-0">排定中</span>
      </div>`).join('')}
    </div>`;

  el.innerHTML = todayHtml + pendingHtml;
}

// 快速調整：水／牛奶／IVF／藥物／其他 → 寫入 hourlyRecords 並記錄於聊天室
const quickAdjustMeta = {
  water: { label: '水分', icon: '💧' },
  milk:  { label: '牛奶', icon: '🥛' },
  iv:    { label: 'IVF（點滴）', icon: '💉' },
  med:   { label: '藥物／INHL', icon: '💊' },
  other: { label: '其他照護事項', icon: '📝' }
};

// 打開快速調整（水、牛奶這些）
function openQuickAdjust(type) {
  const meta = quickAdjustMeta[type];
  const now = new Date();
  const curHour = now.getHours().toString().padStart(2, "0");
  showAppModal({
    icon: meta.icon, tone: 'plum', title: `快速調整：${meta.label}`,
    body: `請輸入調整內容，將套用於 ${curHour}:00 時段，並同步至護理師頁面與聊天紀錄，所有調整皆會保留時間與執行人員。`,
    withInput: true, inputPlaceholder: `例如：${meta.label}調整為 120 c.c.`,
    confirmLabel: '確定調整並同步', cancelLabel: '取消',
    onConfirm: (val) => {
      if (!val || !val.trim()) { showToast("請輸入調整內容"); return; }
      applyQuickAdjust(type, curHour, val.trim());
    }
  });
}

// 把快速調整的量寫進那個時段
function applyQuickAdjust(type, hour, val) {
  const rec = CareMasterDB.hourlyRecords[hour];
  const now = new Date();
  const nowStr = `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`;
  const meta = quickAdjustMeta[type];

  if (type === 'water') { rec.water.peiyaAssigned = val; rec.water.peiyaAssignedAt = nowStr; }
  else if (type === 'milk') { rec.milk.peiyaAssigned = val; rec.milk.peiyaAssignedAt = nowStr; }
  else { rec.peiyaNotice = rec.peiyaNotice ? `${rec.peiyaNotice}\n${hour}:00 ${meta.label}調整：${val}` : `${hour}:00 ${meta.label}調整：${val}`; }

  CareMasterDB.chatMessages.push({
    sender: "peiya", name: "培雅",
    time: nowStr,
    text: `【系統】已調整 ${hour}:00 ${meta.label}為：${val}，將同步至護理師頁面。`,
    read: true
  });
  renderPeiyaChatMessages();
  assignedItemsLog.push({ hour, type, typeLabel: `${meta.label}調整`, value: val, assignedAt: nowStr });
  refreshOverviewStats();
  renderNotificationFeed("overviewNotifList", 6);
  renderAssignedHours();
  showToast(`已調整 ${meta.label}，同步至護理師頁面`);
}
