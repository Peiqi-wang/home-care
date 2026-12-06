/* 護理師端｜歷史資料（日曆）與培雅調整同步
 *
 * 左邊日曆選一天，右邊顯示那天的摘要和時間軸。今天的資料直接從每小時紀錄來，過去的從歷史紀錄來。
 * 被培雅端嵌入時，重要修改會用 postMessage 通知外層；培雅調整某個時段的內容時也在這裡套用。
 */

// 跳到「歷史紀錄」分頁並選取指定日期（日曆＋當日摘要＋時間軸都會顯示那一天的完整資料）
function goToDateInHistory(dateStr) {
  const [y, m] = dateStr.split("-").map(Number);
  historyViewYear = y;
  historyViewMonth = m - 1;
  switchMainTab('tab-history');
  selectHistoryDate(dateStr);
}

// 相對「今天」前後幾天，直接跳去歷史紀錄分頁查看（例如大夜要看前一天 20-24 小夜的交班內容）
function jumpToAdjacentDay(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  goToDateInHistory(dateStr);
}

// ================= 15. 歷史資料與日曆（第 37 項）＋ 培雅調整同步（第 36 項）=================
// 資料層：CareMasterDB.historyByDate["YYYY-MM-DD"] = [ 事件 ]，
//         事件 = { date, time, type, category, content, operator, source, itemKey }
//         source：nurse＝護理師實際紀錄；peiya＝培雅指定／調整（兩者在畫面上必須可區分）
// Prototype 階段只存在記憶體中，未引入 localStorage／IndexedDB／後端

function historyKeyOf(evt) {
  return [evt.date, evt.time, evt.source, evt.itemKey || evt.type, evt.content, evt.operator].join("|");
}

// 集中式歷史寫入：只有「真正儲存／修改／培雅調整」時才呼叫
// 內容完全相同的事件不重複加入（重新 render、切換頁籤、重新載入都不會產生重複）；
// 內容不同就是一筆新的修改事件，舊事件一律保留、不覆蓋
function recordHistoryEvent(evt) {
  if (!evt || !evt.date || !evt.time) return null;
  const list = CareMasterDB.historyByDate[evt.date] || (CareMasterDB.historyByDate[evt.date] = []);
  const key = historyKeyOf(evt);
  if (list.some(e => historyKeyOf(e) === key)) return null;   // 已有完全相同的事件 → 不重複
  const saved = Object.assign({ source: "nurse", recordedAt: new Date().toISOString() }, evt);
  list.push(saved);
  return saved;
}

// 把「某個照護項目剛剛實際儲存的內容」寫進歷史（由 saveSingleItem() 成功儲存後呼叫）
// ===== 培雅端內嵌同步：本頁若被 peiya.html 用 iframe 嵌入，重要異動要讓外層也記一筆 =====
// 沒有被內嵌（直接開 nurse.html）時 window.parent === window，直接跳過，不影響一般使用
// 用 postMessage 而不是直接呼叫外層函式，因為 iframe 是完全獨立的頁面／JS 執行環境，
// 沒有共用變數或函式可以直接呼叫，這是唯一能跨頁面溝通的方式
function notifyParentCareEdit(icon, title, detail, actor) {
  try {
    if (window.parent === window) return; // 沒有被內嵌，不用送
    window.parent.postMessage({
      source: "nurseFrame", type: "careEdit",
      icon: icon || "📝", title: title || "", detail: detail || "",
      actor: actor || undefined
    }, "*");
  } catch (e) { /* 送不出去（例如跨網域限制）就安靜略過，不影響本頁正常操作 */ }
}

// 存紀錄時順便記一筆到歷史
function appendCareHistory(rec, itemKey) {
  if (!rec) return;
  const date = getTodayDateStr();
  // itemKey 與 buildRecordEntries() 產生的 itemKey 一致（按摩＝belly、水腫＝edema）
  const keys = [itemKey === "note" ? "note" : itemKey];
  buildRecordEntries(rec)
    .filter(e => keys.includes(e.itemKey))
    .forEach(e => recordHistoryEvent({
      date, time: e.execTime, type: e.label, category: e.category,
      content: e.text, operator: e.operator, source: "nurse", itemKey: e.itemKey
    }));
}

// 頁面載入時，把「今天已存在的實際紀錄」納入歷史（這些是本來就已保存的紀錄，不是新造的假資料）
function syncTodayHistoryFromRecords() {
  const date = getTodayDateStr();
  collectPreviewEntries().forEach(e => recordHistoryEvent({
    date, time: e.execTime, type: e.label, category: e.category,
    content: e.text, operator: e.operator, source: "nurse", itemKey: e.itemKey
  }));
}

// ── 36-C：培雅調整 → 護理師端同步的統一入口 ──
// adjustment = {
//   type: 'water' | 'milk' | 'iv' | 'medication' | 'task',
//   date: 'YYYY-MM-DD'（預設今天）, hour: 'HH' 或 time: 'HH:MM',
//   value / content: 指定內容, note, adjustedBy（預設 培雅）, adjustedAt: 'HH:MM'
// }
// 原則：只寫入「培雅指定」欄位，永遠不覆蓋護理師的實際紀錄（actual／execTime／operator）
function applyPeiyaAdjustment(adjustment) {
  if (!adjustment || !adjustment.type) return null;
  const now = new Date();
  const date = adjustment.date || getTodayDateStr();
  const targetTime = adjustment.time || `${adjustment.hour || activeHour}:00`;
  const hour = String(adjustment.hour || targetTime).trim().slice(0, 2);
  const adjustedAt = adjustment.adjustedAt ||
    `${now.getHours().toString().padStart(2, "0")}:${now.getMinutes().toString().padStart(2, "0")}`;
  const adjustedBy = adjustment.adjustedBy || "培雅";
  const value = (adjustment.value !== undefined && adjustment.value !== null) ? adjustment.value : adjustment.content;
  const isToday = (date === getTodayDateStr());
  const rec = isToday ? CareMasterDB.hourlyRecords[hour] : null;

  let previousValue = null;
  let typeLabel = "";

  switch (adjustment.type) {
    case "water": {
      typeLabel = "水";
      if (rec) {
        previousValue = rec.water.peiyaAssigned;
        rec.water.peiyaAssigned = value;          // 只寫指定值，actual 實際紀錄不動
        rec.water.peiyaAssignedAt = adjustedAt;
      }
      break;
    }
    case "milk": {
      typeLabel = "牛奶";
      if (rec) {
        // 優先支援結構化輸入（adjustment.dmValue／adjustment.lowResValue，分開指定 DM／D+）；
        // 目前呼叫方多半仍只給單一 value（舊版通用欄位），沒有結構化資料時退回舊行為，
        // 並把該值同時映射進 DM 欄位，讓新版拆開的畫面上至少看得到內容，不會憑空消失
        const hasStructured = (adjustment.dmValue !== undefined) || (adjustment.lowResValue !== undefined);
        if (hasStructured) {
          previousValue = { dm: rec.milk.peiyaAssignedDM, lowRes: rec.milk.peiyaAssignedLowRes };
          if (adjustment.dmValue !== undefined) rec.milk.peiyaAssignedDM = adjustment.dmValue;
          if (adjustment.lowResValue !== undefined) rec.milk.peiyaAssignedLowRes = adjustment.lowResValue;
        } else {
          previousValue = rec.milk.peiyaAssigned;
          rec.milk.peiyaAssignedDM = value;         // 舊版單一欄位的相容映射
        }
        rec.milk.peiyaAssigned = value;              // 護理師端唯讀顯示，不影響 actualDM／actualLowRes
        rec.milk.peiyaAssignedAt = adjustedAt;
      }
      break;
    }
    case "iv": {
      typeLabel = "IV／點滴";
      if (rec) {
        previousValue = rec.iv.peiyaAssigned;
        rec.iv.peiyaAssigned = value;             // 不覆蓋護理師輸入的 type／custom／ml
        rec.iv.peiyaAssignedAt = adjustedAt;
      }
      break;
    }
    case "medication": {
      typeLabel = "藥物／INHL";
      if (rec) {
        previousValue = rec.meds.peiyaAssigned;
        rec.meds.peiyaAssigned = value;           // 與 medicationOrders 常規醫囑分開保存
        rec.meds.peiyaAssignedAt = adjustedAt;
      }
      break;
    }
    case "task": {
      typeLabel = "其他照護任務";
      if (isToday) {
        // 沿用既有的今日待辦結構，不另建第二套任務系統
        CareMasterDB.todayTasks.push({
          id: `p${Date.now()}`,
          title: String(value || "培雅指定任務"),
          time: targetTime.length === 5 ? targetTime : `${hour}:00`,
          note: adjustment.note || "",
          done: false,
          isUrgent: !!adjustment.isUrgent,
          assignedAt: adjustedAt,
          notified: false
        });
      }
      break;
    }
    default: return null;
  }

  // 調整歷史：每一次都往後累加，永遠不覆蓋前一次
  const entry = {
    timestamp: `${date} ${adjustedAt}`,
    date, targetTime: targetTime.length === 5 ? targetTime : `${hour}:00`,
    type: adjustment.type, itemKey: adjustment.type, typeLabel,
    content: String(value === undefined || value === null ? "" : value),
    previousValue: previousValue === undefined ? null : previousValue,
    newValue: value === undefined ? null : value,
    adjustedBy
  };
  CareMasterDB.peiyaAdjustmentHistory.push(entry);

  // 歷史檢視也要看得到培雅調整（source=peiya，與護理師實際紀錄清楚區分）
  const changeText = (entry.previousValue !== null && entry.previousValue !== "" && String(entry.previousValue) !== String(entry.newValue))
    ? `${entry.previousValue} → ${entry.content}` : `${entry.content}`;
  recordHistoryEvent({
    date, time: adjustedAt, type: `培雅調整：${typeLabel}`, category: "培雅指定任務",
    content: `${entry.targetTime} ${typeLabel} ${changeText}`, operator: adjustedBy,
    source: "peiya", itemKey: adjustment.type
  });

  // 聊天室只是「顯示」一則系統通知，不是正式資料來源
  CareMasterDB.chatMessages.push({
    sender: "system", name: "系統", time: adjustedAt, read: false,
    text: `${adjustedBy}已調整 ${entry.targetTime} ${typeLabel}：${entry.content}`
  });
  const drawerOpen = !document.getElementById("chatDrawer").classList.contains("hidden");
  if (drawerOpen) {
    CareMasterDB.chatMessages[CareMasterDB.chatMessages.length - 1].read = true;
  } else {
    chatUnreadCount++;
    updateChatBadge();
  }
  renderChatMessages();

  // 同步畫面：目前時段、待辦、提醒與歷史檢視
  if (isToday && hour === activeHour) loadHourData(activeHour);
  if (isToday) { renderTimeline(); renderHourCareItems(activeHour); }
  if (adjustment.type === "task") { renderTodayTasks(); refreshOverviewStats(); }
  refreshReminderBadge();
  if (!document.getElementById("tab-history").classList.contains("hidden")) renderHistoryView();
  showToast(`已同步培雅調整：${entry.targetTime} ${typeLabel} ${entry.content}`);
  return entry;
}

// ── 37：日曆 → 當日摘要 → 詳細時間軸 ──
const HISTORY_CATEGORY_ORDER = ["生命體徵", "血糖", "飲食", "排泄", "照護處置", "培雅指定任務"];
let historyViewYear = null, historyViewMonth = null, historySelectedDate = null;

// 年月日組成 2026-01-05 這種字串
function toDateStr(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// 某一天的歷史紀錄，照時間排好
function getHistoryEventsByDate(dateStr) {
  const list = (CareMasterDB.historyByDate[dateStr] || []).slice();
  // 依實際時間由早到晚排序，不依陣列原始順序
  return list.sort((a, b) => {
    const am = parsePreviewTime(a.time), bm = parsePreviewTime(b.time);
    return (am === null ? 0 : am) - (bm === null ? 0 : bm);
  });
}

// 某一天有沒有紀錄（日曆上要不要打點）
function hasHistoryOnDate(dateStr) {
  return (CareMasterDB.historyByDate[dateStr] || []).length > 0;
}

// 歷史頁：日曆加當天紀錄
function renderHistoryView() {
  const today = getTodayDateStr();
  if (historyViewYear === null) {
    const [y, m] = today.split("-").map(Number);
    historyViewYear = y; historyViewMonth = m - 1;
  }
  if (!historySelectedDate) historySelectedDate = today;
  syncTodayHistoryFromRecords();   // 今天已保存的紀錄一併納入（重複的不會再加一次）
  renderHistoryCalendar();
  renderHistoryDaySummary(historySelectedDate);
  renderHistoryTimeline(historySelectedDate);
  const timelineLabel = document.getElementById("historyTimelineDateLabel");
  if (timelineLabel) timelineLabel.textContent = historySelectedDate;
}

// 日曆上一個月／下一個月
function historyChangeMonth(offset) {
  historyViewMonth += offset;
  if (historyViewMonth < 0) { historyViewMonth = 11; historyViewYear--; }
  if (historyViewMonth > 11) { historyViewMonth = 0; historyViewYear++; }
  renderHistoryCalendar();
}

// 畫日曆
function renderHistoryCalendar() {
  const label = document.getElementById("historyMonthLabel");
  const grid = document.getElementById("historyCalendarGrid");
  if (!label || !grid) return;
  label.textContent = `${historyViewYear} 年 ${historyViewMonth + 1} 月`;
  const first = new Date(historyViewYear, historyViewMonth, 1);
  const daysInMonth = new Date(historyViewYear, historyViewMonth + 1, 0).getDate();
  const lead = first.getDay();
  const today = getTodayDateStr();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<div></div>');
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = toDateStr(historyViewYear, historyViewMonth, d);
    const has = hasHistoryOnDate(ds);
    const isSel = (ds === historySelectedDate);
    const isToday = (ds === today);
    cells.push(`
      <button onclick="selectHistoryDate('${ds}')"
        class="aspect-square rounded-xl border text-xs flex flex-col items-center justify-center gap-0.5 transition-colors
          ${isSel ? 'bg-honey-600 text-white border-honey-600 font-bold' : (isToday ? 'bg-honey-50 border-honey-300 text-walnut-800' : 'bg-white border-walnut-200 text-walnut-600 hover:border-honey-400')}">
        <span>${d}</span>
        <span class="w-1.5 h-1.5 rounded-full ${has ? (isSel ? 'bg-white' : 'bg-honey-500') : 'bg-transparent'}"></span>
      </button>`);
  }
  grid.innerHTML = cells.join('');
}

// 點日曆上的某一天
function selectHistoryDate(dateStr) {
  historySelectedDate = dateStr;
  // 選到的日期若不在目前日曆顯示的月份，自動把日曆切到那個月，避免日曆看起來「沒反應」
  const [y, m] = dateStr.split("-").map(Number);
  historyViewYear = y;
  historyViewMonth = m - 1;
  renderHistoryCalendar();
  renderHistoryDaySummary(dateStr);
  renderHistoryTimeline(dateStr);
  const timelineLabel = document.getElementById("historyTimelineDateLabel");
  if (timelineLabel) timelineLabel.textContent = dateStr;
  // 當日摘要（含護理師交班紀錄／AI 交班總結）一律捲到可見範圍最上方，
  // 避免在行事曆下方（例如月底）點日期後，摘要面板的標題與交班內容被捲出畫面外，
  // 看起來像是「沒有交班資料」，其實只是被捲上去看不到
  const summaryTitle = document.getElementById("historySelectedDateLabel");
  if (summaryTitle) summaryTitle.closest(".bg-white")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

// 前一天／後一天：從目前選取的日期往前或往後翻一天，方便一路往回看好幾天前的資料
function historyChangeDay(offset) {
  const base = historySelectedDate || getTodayDateStr();
  const [y, m, d] = base.split("-").map(Number);
  const nd = new Date(y, m - 1, d + offset);
  const dateStr = `${nd.getFullYear()}-${String(nd.getMonth() + 1).padStart(2, "0")}-${String(nd.getDate()).padStart(2, "0")}`;
  selectHistoryDate(dateStr);
}

// 第二層：當日摘要（只保留護理師特殊事項交班與 AI 交班總結，實際紀錄由下方詳細時間軸呈現）
function renderHistoryDaySummary(dateStr) {
  const box = document.getElementById("historySummaryBox");
  const title = document.getElementById("historySelectedDateLabel");
  if (!box) return;
  if (title) title.textContent = dateStr;

  const isToday = dateStr === getTodayDateStr();
  const handover = isToday
    ? { nurseNotes: CareMasterDB.handover.nurseNotes, aiSummary: generateHandoverSummary() }
    : (CareMasterDB.handoverByDate && CareMasterDB.handoverByDate[dateStr]);

  const HANDOVER_SLOT_LABELS = { "00-08": "00-08 大夜", "08-20": "08-20 白班", "20-24": "20-24 小夜" };
  const hasAnyHandoverNote = handover && handover.nurseNotes && Object.values(handover.nurseNotes).some(Boolean);

  const nurseNoteHtml = (handover && hasAnyHandoverNote) ? `
    <details class="group p-4 rounded-xl bg-honey-50/70 border border-honey-100 mb-3">
      <summary class="cursor-pointer list-none flex items-center justify-between gap-1.5">
        <span class="flex items-center gap-1.5">
          <i data-lucide="edit" class="w-4 h-4 text-honey-700"></i>
          <span class="text-sm font-bold text-honey-800">護理師交班紀錄</span>
        </span>
        <i data-lucide="chevron-down" class="w-4 h-4 text-honey-500 transition-transform group-open:rotate-180"></i>
      </summary>
      <div class="space-y-3 mt-3">
        ${Object.keys(HANDOVER_SLOT_LABELS).map(slot => `
        <div class="space-y-0.5">
          <p class="text-xs font-bold text-honey-700">${HANDOVER_SLOT_LABELS[slot]}</p>
          <p class="text-sm text-walnut-700 leading-relaxed">${(handover.nurseNotes && handover.nurseNotes[slot]) || '（未留下交班文字紀錄）'}</p>
        </div>`).join('')}
      </div>
    </details>` : '';

  const aiSummaryHtml = (handover && handover.aiSummary) ? `
    <details class="group p-4 rounded-xl bg-plum-50/60 border border-plum-100 mb-3">
      <summary class="cursor-pointer list-none flex items-center justify-between gap-1.5">
        <span class="flex items-center gap-1.5">
          <i data-lucide="bot" class="w-4 h-4 text-plum-600"></i>
          <span class="text-sm font-bold text-plum-700">AI 交班總結</span>
        </span>
        <i data-lucide="chevron-down" class="w-4 h-4 text-plum-400 transition-transform group-open:rotate-180"></i>
      </summary>
      <p class="text-sm text-walnut-600 leading-relaxed whitespace-pre-line mt-2">${handover.aiSummary}</p>
    </details>` : '';

  const handoverHtml = nurseNoteHtml + aiSummaryHtml;

  const events = getHistoryEventsByDate(dateStr);
  if (events.length === 0) {
    box.innerHTML = handoverHtml + `<p class="text-xs text-walnut-400 italic py-4 text-center">當日無照護紀錄</p>`;
    lucide.createIcons();
    return;
  }
  // 依本輪需求移除「筆數統計」：只保留護理師交班紀錄與 AI 交班總結，
  // 實際紀錄由下方「當日詳細時間軸」完整呈現（歷史資料本身完全未刪除）
  box.innerHTML = handoverHtml;
  lucide.createIcons();
}

// 第三層：詳細時間軸（依實際時間排序；培雅調整與護理師實際紀錄以標籤區分）
function renderHistoryTimeline(dateStr) {
  const box = document.getElementById("historyTimelineList");
  if (!box) return;
  const events = getHistoryEventsByDate(dateStr);
  if (events.length === 0) {
    box.innerHTML = `<p class="text-xs text-walnut-400 italic py-4 text-center">當日無照護紀錄</p>`;
    return;
  }
  box.innerHTML = events.map(e => {
    const isPeiya = (e.source === "peiya");
    return `
    <div class="p-3 rounded-2xl border flex items-start gap-3 text-xs ${isPeiya ? 'bg-plum-50/60 border-plum-200' : 'bg-walnut-50 border-walnut-200'}">
      <span class="font-mono font-bold text-sm w-[52px] flex-shrink-0 ${isPeiya ? 'text-plum-700' : 'text-honey-700'}">${e.time}</span>
      <div class="min-w-0 flex-1 space-y-0.5">
        <p class="leading-snug text-walnut-700">
          <span class="text-[9px] font-bold px-1.5 py-0.5 rounded-full mr-1 ${isPeiya ? 'bg-plum-600 text-white' : 'bg-honey-600 text-white'}">${isPeiya ? '培雅指定／調整' : '護理師紀錄'}</span>
          <b class="text-walnut-900">${e.type}：</b>${e.content}
        </p>
        <p class="text-[10px] text-walnut-400">${isPeiya ? '調整者' : '執行護理師'}：${e.operator}</p>
      </div>
    </div>`;
  }).join('');
}
