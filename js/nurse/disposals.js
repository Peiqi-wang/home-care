/* 護理師端｜固定處置（換管、洗頭、換床單…）
 *
 * 每一項有更換週期，依「上次更換日 + 週期」算出下次日期和剩幾天。
 * 調整更換日期時，舊的日期會留在歷史紀錄裡。
 */

// ===== 9. 固定處置：nextDate／daysLeft 一律由 lastDate + cycleDays + 今天日期重新計算 =====
// demo-data.js 內的 nextDate／daysLeft 只當成「上次計算後的快取值」，
// 每次渲染／統計／提醒前都先呼叫這個函式重算，不以舊值為正式依據
//
// demoDaysLeft（demo 專用）：這筆固定處置「現在」應該顯示的剩餘天數
// 有設定的話，lastDate 會依「今天」即時反推（今天 - (cycleDays - demoDaysLeft)），
// 這樣不管哪一天打開這個 prototype，逾期狀況都維持設計時的樣子，
// 不會因為寫死的日期跟真實時間拉開越來越多天，變成一堆項目同時逾期
function refreshDisposalDates() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  CareMasterDB.disposals.forEach(d => {
    if (!d || !d.cycleDays) return;
    if (typeof d.demoDaysLeft === "number") {
      const seeded = new Date(today);
      seeded.setDate(seeded.getDate() - (d.cycleDays - d.demoDaysLeft));
      d.lastDate = seeded.toISOString().slice(0, 10);
    }
    if (!d.lastDate) return;
    const { nextDate, daysLeft } = calcNextDisposal(d.lastDate, d.cycleDays);
    d.nextDate = nextDate;
    d.daysLeft = daysLeft;
  });
}

// 剩餘天數的顯示文字：避免出現「剩 -3 天」
function disposalDaysText(d) {
  if (typeof d.daysLeft !== "number" || isNaN(d.daysLeft)) return "—";
  if (d.daysLeft < 0) return `已逾期 ${-d.daysLeft} 天`;
  if (d.daysLeft === 0) return "今天到期";
  return `剩 ${d.daysLeft} 天`;
}

// 畫管路／耗材到期的卡片
function renderDisposals() {
  refreshDisposalDates();   // 每次渲染都依今天重新計算
  document.getElementById("disposalGrid").innerHTML = CareMasterDB.disposals.map(d => {
    const severity = d.daysLeft <= 1 ? 'urgent' : (d.daysLeft <= 3 ? 'warn' : 'ok');
    const badgeClass = severity === 'urgent' ? 'bg-red-100 text-red-700 border border-red-200' : (severity === 'warn' ? 'bg-honey-100 text-honey-800 border border-honey-200' : 'bg-honey-50 text-honey-700');
    const hist = (d.history || []).slice().reverse(); // 最新的排最上面
    const histHtml = hist.length === 0
      ? `<p class="text-[10px] text-walnut-400 italic px-1">尚無歷史紀錄</p>`
      : hist.map(h => `
          <div class="flex items-center justify-between px-1 py-1 border-b border-walnut-100 last:border-0">
            <span class="text-walnut-600">${h.changedAt}</span>
            <span class="text-walnut-500">${h.operator}${h.note ? ' · ' + h.note : ''}</span>
          </div>
        `).join('');
    return `
    <div class="p-3.5 rounded-2xl border bg-walnut-50 space-y-2 text-xs">
      <div class="flex justify-between items-center">
        <span class="font-bold text-walnut-900">${d.name} (${d.cycle})</span>
        <span class="font-bold px-2 py-0.5 rounded text-[10px] ${badgeClass}">${disposalDaysText(d)}</span>
      </div>
      <div class="text-[11px] text-walnut-400 space-y-0.5 font-mono">
        <div>上次更換: ${d.lastDate}</div>
        <div>預計更換: ${d.nextDate}</div>
      </div>
      <button onclick="adjustDisposalDate('${d.name}')" class="w-full py-1.5 rounded-lg bg-white border border-walnut-200 text-walnut-600 hover:text-honey-600 font-semibold text-[11px]">調整更換日期 (重設倒數)</button>
      <button onclick="toggleDisposalHistory('${d.id}')" class="w-full flex items-center justify-center gap-1 text-[10px] text-walnut-400 hover:text-honey-600 font-semibold pt-0.5">
        <i data-lucide="history" class="w-3 h-3"></i> 查看歷次更換紀錄（${(d.history || []).length}）
        <i data-lucide="chevron-down" id="icon-disphist-${d.id}" class="w-3 h-3 transition-transform"></i>
      </button>
      <div id="disphist-${d.id}" class="hidden bg-white rounded-lg border border-walnut-200 p-1.5">
        ${histHtml}
      </div>
    </div>
  `;
  }).join('');
  lucide.createIcons();
}

// 展開或收起某條管路的更換紀錄
function toggleDisposalHistory(id) {
  const panel = document.getElementById(`disphist-${id}`);
  const icon = document.getElementById(`icon-disphist-${id}`);
  const isHidden = panel.classList.contains("hidden");
  panel.classList.toggle("hidden");
  if (icon) icon.style.transform = isHidden ? "rotate(180deg)" : "rotate(0deg)";
}

// 依「實際更換日期」＋週期天數，重新計算下次更換日期與剩餘天數
function calcNextDisposal(lastDateStr, cycleDays) {
  const last = new Date(lastDateStr + 'T00:00:00');
  const next = new Date(last);
  next.setDate(next.getDate() + cycleDays);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((next - today) / 86400000);
  return { nextDate: next.toISOString().slice(0, 10), daysLeft: diffDays };
}

// 手動改某條管路的更換日期
function adjustDisposalDate(name) {
  const d = CareMasterDB.disposals.find(x => x.name === name);
  if (!d) return;
  const todayStr = new Date().toISOString().slice(0, 10);
  showAppModal({
    icon: '🔄', tone: 'honey', title: `調整【${name}】更換日期`,
    body: `目前週期：${d.cycle}\n請選擇實際更換日期，系統會自動重新計算下次更換日期與剩餘天數，並保留歷史紀錄`,
    withInput: true, inputType: 'date', inputValue: todayStr,
    confirmLabel: '確定更新', cancelLabel: '取消',
    onConfirm: (val) => {
      if (!val) { showToast('請選擇日期後再確定'); return; }
      const nurse = getNurseForNow(); // 以現在真實時間值班的護理師作為操作人員
      const now = new Date();
      const nowStr = `${val} ${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`;
      // 保留歷史紀錄：先把這次的變更存進 history，不覆蓋舊資料
      if (!Array.isArray(d.history)) d.history = [];
      d.history.push({ changedAt: nowStr, operator: nurse, note: `更換日期調整為 ${val}` });
      d.lastDate = val;
      delete d.demoDaysLeft;   // 使用者已手動輸入真實日期，之後不再用 demo 目標值反推覆蓋
      const { nextDate, daysLeft } = calcNextDisposal(val, d.cycleDays);
      d.nextDate = nextDate;
      d.daysLeft = daysLeft;
      renderDisposals();
      refreshOverviewStats();
      showToast(`已成功更新【${name}】！下次更換：${nextDate}（${disposalDaysText(d)}）`);
      notifyParentCareEdit('🔄', `調整【${name}】更換日期`, `更新為 ${val}，操作人員：${nurse}`, nurse);
    }
  });
}
