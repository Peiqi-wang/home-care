/* 護理師端｜傷口與藥膏
 *
 * 傷口清單（部位、癒合狀態、目前用的藥膏）和藥膏清單的新增、改名、刪除。
 * 已癒合的傷口當天還看得到，隔天就從清單收起來（資料不會刪）。
 */

// 目前應顯示的傷口：只顯示未癒合的；標記已癒合後即離開追蹤清單（資料與歷史永久保留，不 delete）
function getVisibleWounds() {
  return CareMasterDB.wounds.filter(w => w.status !== "已癒合");
}

// 畫傷口清單
function renderWoundsList() {
  const container = document.getElementById("woundsContainer");
  const visible = getVisibleWounds();
  const hiddenCount = CareMasterDB.wounds.length - visible.length;

  if (visible.length === 0) {
    container.innerHTML = `<p class="text-xs text-walnut-400 italic sm:col-span-2">目前沒有需要追蹤的傷口</p>`;
  } else {
    container.innerHTML = visible.map(w => {
      const healed = (w.status === "已癒合");
      const woundOintments = Array.isArray(w.ointments) ? w.ointments : [];
      const lastDressing = (Array.isArray(w.history) && w.history.length) ? w.history[0] : null;
      const historyHtml = (Array.isArray(w.history) && w.history.length)
        ? w.history.map(hh => `<li>${escHtml(hh.date)} ${escHtml(hh.time)}　${escHtml((hh.ointments || []).join('、') || '—')}　${escHtml(hh.operator)}</li>`).join('')
        : `<li class="italic">尚無塗藥紀錄</li>`;
      return `
    <div class="bg-white p-3 rounded-xl border ${healed ? 'border-green-300 bg-green-50/40' : 'border-walnut-200'} space-y-2">
      <div class="flex justify-between items-center">
        <span class="font-bold text-walnut-800">${escHtml(w.location)}</span>
        <select onchange="onWoundStatusChange('${escJsAttr(w.id)}', this.value)"
          class="text-xs font-bold px-2 py-0.5 rounded border cursor-pointer ${healed ? 'text-green-700 bg-green-50 border-green-300' : 'text-red-600 bg-red-50 border-red-200'}">
          <option value="未癒合" ${healed ? '' : 'selected'}>未癒合 (延續)</option>
          <option value="已癒合" ${healed ? 'selected' : ''}>已癒合</option>
        </select>
      </div>
      <div class="space-y-1">
        <span class="text-walnut-500 text-xs">使用藥膏（可複選）:</span>
        <div class="flex flex-wrap gap-1.5" data-wound-ointments="${escHtml(w.id)}">
          ${CareMasterDB.availableOintments.map(o => `
            <label class="px-2 py-1 rounded-lg border text-xs cursor-pointer transition-colors ${
              woundOintments.includes(o) ? 'bg-honey-50 border-honey-300 text-honey-800 font-bold' : 'bg-white border-walnut-200 text-walnut-600'
            } ${healed ? 'opacity-50 pointer-events-none' : ''}">
              <input type="checkbox" value="${escHtml(o)}" ${woundOintments.includes(o) ? 'checked' : ''} ${healed ? 'disabled' : ''} class="hidden" onchange="onWoundOintmentToggle('${escJsAttr(w.id)}', this)"> ${escHtml(o)}
            </label>`).join('')}
        </div>
      </div>
      <div class="text-xs text-walnut-400 space-y-0.5">
        <p class="text-xs font-bold text-honey-700">上次換藥時間: ${escHtml(lastDressing ? `${lastDressing.date} ${lastDressing.time}` : '尚無換藥紀錄')}</p>
        <p>建立日期: ${escHtml(w.createdDate || '—')}${escHtml(healed ? `　癒合日期: ${w.healedDate}` : '')}</p>
        <p class="font-bold text-walnut-500">歷次塗藥紀錄（${Array.isArray(w.history) ? w.history.length : 0} 筆）</p>
        <ul class="list-disc pl-4 space-y-0.5 max-h-20 overflow-y-auto">${historyHtml}</ul>
      </div>
    </div>`;
    }).join('');
  }

  // 摘要預設顯示追蹤中的傷口數；若這個時段已有換藥紀錄，renderItemSummaries() 會再覆蓋為該筆紀錄
  const summary = document.getElementById("woundSummaryStatus");
  if (summary) {
    summary.innerText = `目前追蹤 ${visible.filter(w => w.status !== "已癒合").length} 處未癒合傷口`
      + (hiddenCount ? `（另有 ${hiddenCount} 處已癒合，已不再顯示但紀錄保留）` : '');
  }

  renderOintmentManageList();
}

// 藥膏清單管理：每個藥膏名稱後面加編輯（改名）／刪除，跟下面「新增藥膏」共用同一份 CareMasterDB.availableOintments
function renderOintmentManageList() {
  const box = document.getElementById("ointmentManageList");
  if (!box) return;
  box.innerHTML = CareMasterDB.availableOintments.map(o => `
    <span class="inline-flex items-center gap-1 pl-2 pr-1 py-1 rounded-lg border border-walnut-200 bg-white text-xs text-walnut-700">
      ${escHtml(o)}
      <button type="button" onclick="renameOintment('${escJsAttr(o)}')" title="編輯名稱" class="p-0.5 rounded hover:bg-honey-50 hover:text-honey-700 text-walnut-400">
        <i data-lucide="pencil" class="w-3 h-3"></i>
      </button>
      <button type="button" onclick="deleteOintment('${escJsAttr(o)}')" title="刪除" class="p-0.5 rounded hover:bg-red-50 hover:text-red-600 text-walnut-400">
        <i data-lucide="trash-2" class="w-3 h-3"></i>
      </button>
    </span>`).join('');
  if (window.lucide) lucide.createIcons();
}

// 改名：只改「藥膏清單」跟「各傷口目前勾選中」用的名稱，歷次塗藥紀錄是當時的存檔快照不回頭改寫
// （跟護理師改名不會重寫舊紀錄是同一個原則，保留當時真實記錄）
function renameOintment(oldName) {
  showAppModal({
    icon: 'pill-bottle', tone: 'plum', title: `編輯藥膏名稱`,
    body: `原名稱：${oldName}\n輸入新名稱後，藥膏清單與各傷口目前勾選中的這個藥膏都會一起更新；歷次塗藥紀錄維持當時存檔的名稱，不會回頭改寫`,
    confirmLabel: '確定修改', cancelLabel: '取消',
    withInput: true, inputValue: oldName, inputPlaceholder: '藥膏名稱',
    onConfirm: (newNameRaw) => {
      const newName = (newNameRaw || "").trim();
      if (!newName || newName === oldName) return;
      if (CareMasterDB.availableOintments.includes(newName)) {
        showAppModal({ icon: 'triangle-alert', tone: 'red', title: '名稱重複', body: `【${newName}】已經在藥膏清單中，請換一個名稱`, confirmLabel: '知道了', showCancel: false });
        return;
      }
      const idx = CareMasterDB.availableOintments.indexOf(oldName);
      if (idx !== -1) CareMasterDB.availableOintments[idx] = newName;
      CareMasterDB.wounds.forEach(w => {
        if (Array.isArray(w.ointments)) {
          w.ointments = w.ointments.map(o => o === oldName ? newName : o);
        }
      });
      renderWoundsList();
      showToast(`已將藥膏【${oldName}】改名為【${newName}】`);
    }
  });
}

// 刪除：從清單與所有傷口目前勾選中移除，歷次塗藥紀錄同樣保留原文字不變
function deleteOintment(name) {
  const usedByCount = CareMasterDB.wounds.filter(w => Array.isArray(w.ointments) && w.ointments.includes(name)).length;
  showAppModal({
    icon: 'trash-2', tone: 'red', title: `確定刪除藥膏【${name}】？`,
    body: usedByCount
      ? `目前有 ${usedByCount} 處傷口勾選了這個藥膏，刪除後會一併從這些傷口的勾選中移除；歷次塗藥紀錄不受影響，仍會保留原本文字`
      : `刪除後所有傷口的藥膏選單都不會再出現這個項目；歷次塗藥紀錄不受影響`,
    confirmLabel: '確定刪除', cancelLabel: '取消',
    onConfirm: () => {
      CareMasterDB.availableOintments = CareMasterDB.availableOintments.filter(o => o !== name);
      CareMasterDB.wounds.forEach(w => {
        if (Array.isArray(w.ointments)) w.ointments = w.ointments.filter(o => o !== name);
      });
      renderWoundsList();
      showToast(`已刪除藥膏【${name}】`);
    }
  });
}

// 切換傷口狀態：標記已癒合會記錄癒合日期；改回未癒合則清除
function onWoundStatusChange(woundId, status) {
  const w = CareMasterDB.wounds.find(x => x.id === woundId);
  if (!w) return;
  w.status = status;
  if (status === "已癒合") {
    w.healedDate = getTodayDateStr();
    showToast(`【${w.location}】已標記為已癒合，已從目前追蹤清單移除（紀錄永久保留）`);
  } else {
    w.healedDate = null;
    showToast(`【${w.location}】已改回未癒合，將持續追蹤`);
  }
  renderWoundsList();
  if (window.lucide) lucide.createIcons();
}

// 藥膏複選：即時更新這個傷口的 ointments 陣列，並同步勾選框外觀（不整份重畫清單，避免捲動位置跳動）
function onWoundOintmentToggle(woundId, checkbox) {
  const w = CareMasterDB.wounds.find(x => x.id === woundId);
  if (!w) return;
  if (!Array.isArray(w.ointments)) w.ointments = [];
  const val = checkbox.value;
  if (checkbox.checked) {
    if (!w.ointments.includes(val)) w.ointments.push(val);
  } else {
    w.ointments = w.ointments.filter(o => o !== val);
  }
  const label = checkbox.closest('label');
  if (label) {
    label.classList.toggle('bg-honey-50', checkbox.checked);
    label.classList.toggle('border-honey-300', checkbox.checked);
    label.classList.toggle('text-honey-800', checkbox.checked);
    label.classList.toggle('font-bold', checkbox.checked);
    label.classList.toggle('bg-white', !checkbox.checked);
    label.classList.toggle('border-walnut-200', !checkbox.checked);
    label.classList.toggle('text-walnut-600', !checkbox.checked);
  }
}

// 新增一個傷口
function addNewWound() {
  const ipt = document.getElementById("newWoundName");
  if (!ipt.value.trim()) {
    showAppModal({ icon: 'triangle-alert', tone: 'red', title: '請先輸入傷口部位', body: '新增傷口前，請先輸入傷口部位名稱，例如：左腳跟、薦椎處', confirmLabel: '知道了', showCancel: false });
    return;
  }
  // 預設藥膏沿用原本的「速立康」；若清單中沒有則取清單第一項，不自行新增藥膏名稱
  const list = CareMasterDB.availableOintments;
  const defaultOintment = list.includes("速立康") ? "速立康" : (list[0] || "");
  CareMasterDB.wounds.push({
    id: `w${Date.now()}`,
    location: ipt.value.trim(),
    status: "未癒合",
    createdDate: getTodayDateStr(),
    healedDate: null,
    ointments: defaultOintment ? [defaultOintment] : [],
    history: []   // 塗藥紀錄由「儲存換藥紀錄」實際執行後才寫入
  });
  ipt.value = "";
  renderWoundsList();
  showToast("已成功新增傷口部位");
}

// 新增藥膏：只加入護理師實際輸入的名稱，不自行預設任何藥膏
function addNewOintment() {
  const ipt = document.getElementById("newOintmentName");
  const name = ipt.value.trim();
  if (!name) {
    showAppModal({ icon: 'triangle-alert', tone: 'red', title: '請先輸入藥膏名稱', body: '新增藥膏前，請先輸入要加入清單的藥膏名稱', confirmLabel: '知道了', showCancel: false });
    return;
  }
  if (CareMasterDB.availableOintments.includes(name)) {
    showAppModal({ icon: 'triangle-alert', tone: 'honey', title: '藥膏已存在', body: `【${name}】已經在藥膏清單中，可直接於傷口的藥膏選單選用`, confirmLabel: '知道了', showCancel: false });
    return;
  }
  showAppModal({
    icon: 'pill-bottle', tone: 'plum', title: '確定新增藥膏？',
    body: `將把【${name}】加入藥膏清單，新增後所有傷口的藥膏選單都可以立即選用`,
    confirmLabel: '確定新增', cancelLabel: '取消',
    onConfirm: () => {
      CareMasterDB.availableOintments.push(name);
      ipt.value = "";
      renderWoundsList();   // 重新產生選單，新藥膏立即可選
      showToast(`已新增藥膏【${name}】`);
    }
  });
}
