/* 培雅端｜臨時指定（水量、牛奶量、IV、藥物、測量／處置提醒）
 *
 * 只有一條路：不管是「後台設定 → 臨時指定」還是聊天室下方的快速調整按鈕，
 * 都放進 CareMasterDB.pendingHourAssignments（登入後＝資料庫 hour_assignments），
 * 護理師頁收到後套用到那一天、那個時段（js/nurse/init.js 的 applyPendingHourAssignmentsForToday）。
 * 今天的指定護理師頁會即時出現；其他天的等到那天自動出現。
 */

const ASSIGN_TYPES = {
  water:  { icon: "droplet", label: "水", unit: "c.c.", placeholder: "例如：100", numeric: true },
  milk:   { icon: "milk", label: "牛奶", unit: "c.c.", placeholder: "例如：190", numeric: true },
  iv:     { icon: "syringe", label: "IV 點滴", unit: "", placeholder: "例如：白蛋白 100 c.c.", numeric: false },
  meds:   { icon: "pill", label: "藥物／INHL", unit: "", placeholder: "例如：加給 Panadol 1 顆", numeric: false },
  notice: { icon: "bell", label: "測量／處置提醒", unit: "", placeholder: "例如：量體溫、驗飯前血糖", numeric: false }
};
const nowHm = () => { const n = new Date(); return `${String(n.getHours()).padStart(2, "0")}:${String(n.getMinutes()).padStart(2, "0")}`; };

// 放進指定清單（今天、其他天都一樣），回傳是否成功
function queueHourAssignment(type, date, hour, value) {
  const meta = ASSIGN_TYPES[type];
  if (!meta) return false;
  value = String(value || "").trim();
  if (!value) { showToast("請輸入指定內容"); return false; }
  if (meta.numeric) {
    const n = parseFloat(value);
    if (!(n > 0)) { showToast(`${meta.label}請輸入 c.c. 數字`); return false; }
    value = String(n);
  }
  CareMasterDB.pendingHourAssignments = CareMasterDB.pendingHourAssignments || [];
  CareMasterDB.pendingHourAssignments.push({
    id: "pa" + Date.now() + Math.random().toString(36).slice(2, 5), date, hour, type,
    typeLabel: `${meta.label}指定`, value, assignedAt: nowHm(), applied: false
  });
  renderAssignedHours();
  return true;
}

// 後台設定的「臨時指定」表單
function initPeiyaAssignForm() {
  const hourSel = document.getElementById("paHour");
  if (!hourSel) return;
  const cur = new Date().getHours();
  hourSel.innerHTML = Array.from({ length: 24 }, (_, i) => {
    const h = String(i).padStart(2, "0");
    return `<option value="${h}" ${i === cur ? "selected" : ""}>${h}:00</option>`;
  }).join("");
  document.getElementById("paDate").value = CareModel.ymd(new Date());
  onPeiyaAssignTypeChange();
  renderAssignedHours();
}
function onPeiyaAssignTypeChange() {
  const t = document.getElementById("paType"), v = document.getElementById("paValue");
  if (t && v) { v.placeholder = ASSIGN_TYPES[t.value].placeholder; v.inputMode = ASSIGN_TYPES[t.value].numeric ? "decimal" : "text"; }
  const u = document.getElementById("paUnit");   // 單位放在輸入框後面
  if (t && u) u.textContent = ASSIGN_TYPES[t.value].unit;
}
function submitPeiyaAssignment() {
  const type = document.getElementById("paType").value;
  const date = document.getElementById("paDate").value || CareModel.ymd(new Date());
  const hour = document.getElementById("paHour").value;
  const input = document.getElementById("paValue");
  if (date < CareModel.ymd(new Date())) { showToast("不能指定過去的日期"); return; }
  if (!queueHourAssignment(type, date, hour, input.value)) return;
  const meta = ASSIGN_TYPES[type];
  input.value = "";
  const isToday = date === CareModel.ymd(new Date());
  showToast(`已指定 ${isToday ? "今天" : date} ${hour}:00 ${meta.label}，${isToday ? "護理師頁會馬上出現" : "到那天會自動出現在護理師頁"}`);
}

// 列出培雅指定過的內容：已經出現在護理師頁的（今天的紀錄裡）＋還在等的
function renderAssignedHours() {
  const el = document.getElementById("assignedHoursContainer");
  if (!el) return;
  const esc = CareModel.esc;
  const filled = v => v != null && v !== "";
  const badge = (done) => done
    ? '<span class="text-xs font-bold text-honey-700 bg-honey-50 px-1.5 py-0.5 rounded-full flex-shrink-0">已執行</span>'
    : '<span class="text-xs font-bold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded-full flex-shrink-0">待執行</span>';
  const today = [];
  for (let i = 0; i < 24; i++) {
    const h = String(i).padStart(2, "0");
    const rec = CareMasterDB.hourlyRecords[h];
    if (!rec) continue;
    const items = [];
    if (rec.water && filled(rec.water.peiyaAssigned))
      items.push(`<div class="flex items-center justify-between gap-2"><span class="inline-flex items-center gap-1">${UiIcon.html('droplet', 'w-3.5 h-3.5 inline-block align-[-2px]')} 水：指定 <b>${esc(rec.water.peiyaAssigned)} c.c.</b>${filled(rec.water.actual) ? ` ／ 實際 <b>${esc(rec.water.actual)} c.c.</b>` : ""}</span>${badge(filled(rec.water.actual))}</div>`);
    if (rec.milk && filled(rec.milk.peiyaAssigned)) {
      const m = rec.milk, actual = filled(m.actual) ? m.actual : (filled(m.actualDM) || filled(m.actualLowRes) ? (Number(m.actualDM) || 0) + (Number(m.actualLowRes) || 0) : null);
      items.push(`<div class="flex items-center justify-between gap-2"><span class="inline-flex items-center gap-1">${UiIcon.html('milk', 'w-3.5 h-3.5 inline-block align-[-2px]')} 牛奶：指定 <b>${esc(m.peiyaAssigned)} c.c.</b>${filled(actual) ? ` ／ 實際 <b>${esc(actual)} c.c.</b>` : ""}</span>${badge(filled(actual))}</div>`);
    }
    if (rec.iv && rec.iv.peiyaAssigned) items.push(`<div class="flex items-center gap-1">${UiIcon.html('syringe', 'w-3.5 h-3.5 inline-block align-[-2px]')} IV：${esc(rec.iv.peiyaAssigned)}</div>`);
    if (rec.meds && rec.meds.peiyaAssigned) items.push(`<div class="flex items-center gap-1">${UiIcon.html('pill', 'w-3.5 h-3.5 inline-block align-[-2px]')} 藥物：${esc(rec.meds.peiyaAssigned)}</div>`);
    if (rec.peiyaNotice) items.push(`<div class="text-walnut-600 flex items-start gap-1">${UiIcon.html('bell', 'w-3.5 h-3.5 flex-shrink-0 mt-0.5')} <span>${esc(rec.peiyaNotice).replace(/\n/g, "<br>")}</span></div>`);
    if (items.length) today.push(`<div class="p-2.5 rounded-xl bg-walnut-50 border border-walnut-200 text-xs space-y-1">
      <span class="font-mono font-bold text-plum-700">今天 ${h}:00</span><div class="space-y-1 pl-0.5">${items.join("")}</div></div>`);
  }
  const todayStr = CareModel.ymd(new Date());
  const pending = (CareMasterDB.pendingHourAssignments || []).slice()
    .sort((a, b) => a.date === b.date ? a.hour.localeCompare(b.hour) : a.date.localeCompare(b.date));
  const pendingHtml = pending.map(p => {
    const meta = ASSIGN_TYPES[p.type] || { icon: "pin", label: p.typeLabel || p.type, unit: "" };
    return `<div class="p-2.5 rounded-xl bg-plum-50/60 border border-plum-100 text-xs flex items-center justify-between gap-2">
      <span><span class="font-mono font-bold text-plum-700">${p.date === todayStr ? "今天" : esc(p.date)} ${esc(p.hour)}:00</span> · ${UiIcon.html(meta.icon, "w-3.5 h-3.5 inline-block align-[-2px]")} ${esc(meta.label)}：<b class="text-walnut-800">${esc(p.value)}${meta.unit ? " " + meta.unit : ""}</b></span>
      <span class="flex items-center gap-1.5 flex-shrink-0"><span class="text-xs font-bold text-plum-600 bg-white px-1.5 py-0.5 rounded-full">${p.date === todayStr ? "等護理師頁收到" : "排定中"}</span>
      <button type="button" onclick="cancelHourAssignment('${escJsAttr(p.id)}')" class="text-xs font-bold text-red-500 hover:text-red-700 px-1.5">取消</button></span>
    </div>`;
  }).join("");
  el.innerHTML = (today.length || pending.length)
    ? `<p class="text-xs font-bold text-walnut-500">已指定的內容</p>${today.join("")}${pendingHtml}`
    : `<p class="text-xs text-walnut-400">目前沒有臨時指定</p>`;
}

// 取消還沒套用的指定（從排隊清單拿掉；登入模式會在資料庫標成不再套用）
function cancelHourAssignment(id) {
  const list = CareMasterDB.pendingHourAssignments || [];
  const a = list.find(x => String(x.id) === String(id));
  if (!a) return;
  CareMasterDB.pendingHourAssignments = list.filter(x => x !== a);
  renderAssignedHours();
  showToast(`已取消 ${a.date} ${a.hour}:00 的指定`);
}

// 聊天室下方的快速調整：套用到「現在這個小時」，走同一條指定流程
const quickAdjustMeta = { water: "water", milk: "milk", iv: "iv", med: "meds", other: "notice" };
function openQuickAdjust(key) {
  const type = quickAdjustMeta[key], meta = ASSIGN_TYPES[type];
  const curHour = String(new Date().getHours()).padStart(2, "0");
  showAppModal({
    icon: meta.icon, tone: 'plum', title: `快速調整：${meta.label}`,
    body: `套用在今天 ${curHour}:00，護理師頁那個時段會馬上出現。要指定其他時段，請到「後台設定 → 臨時指定」。`,
    withInput: true, inputPlaceholder: meta.placeholder,
    confirmLabel: '確定並送出', cancelLabel: '取消',
    onConfirm: (val) => applyQuickAdjust(type, curHour, val)
  });
}
function applyQuickAdjust(type, hour, val) {
  if (!queueHourAssignment(type, CareModel.ymd(new Date()), hour, val)) return;
  const meta = ASSIGN_TYPES[type];
  const last = CareMasterDB.pendingHourAssignments[CareMasterDB.pendingHourAssignments.length - 1];
  CareMasterDB.chatMessages.push({
    sender: "peiya", name: CareModel.me() || "培雅", time: nowHm(),
    text: `【指定】今天 ${hour}:00 ${meta.label}：${last.value}${meta.unit ? " " + meta.unit : ""}`, read: true
  });
  renderPeiyaChatMessages();
  assignedItemsLog.push({ hour, type, typeLabel: `${meta.label}指定`, value: last.value, assignedAt: nowHm() });
  refreshOverviewStats();
  renderNotificationFeed("overviewNotifList", 6);
  showToast(`已指定 ${hour}:00 ${meta.label}，護理師頁會馬上出現`);
}
