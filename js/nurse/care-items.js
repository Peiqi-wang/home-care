/* 護理師端｜照護項目清單與「這個時段要做什麼」
 *
 * 20 個照護項目（水、牛奶、生命徵象…）的名稱、分類都在這裡定義。
 * 另外決定某個時段需要做哪些項目（常規時段＋培雅指定），以及上方類別篩選按鈕的切換。
 * 提醒功能也會用這裡的判斷來知道哪些項目還沒做。
 */

// ================= 6. 首頁時段篩選（時段判斷 與 類別篩選 分開保存）=================
// 顯示與否由兩件事各自決定，互不覆蓋：
//   (1) 時段：這個項目是否屬於 activeHour 需執行 → 決定它被放進「目前時段需執行」或「其他照護項目」
//   (2) 類別：使用者選的分類 → 只在各自區塊內用 hidden 過濾
// 卡片固定順序（與 HTML 原始排列相同，搬移後仍維持此順序）
const CARE_ITEM_KEYS = ["water","milk","iv","meds","sugar","vitals","urine","stool","drain","turn","clean","wounds","mental","sleep","belly","procMassage","edema","chest","symptoms","note"];
let requiredItemKeys = [];   // 目前時段需執行的項目（時段篩選結果）
let activeCategory = "all";  // 目前選取的類別（類別篩選條件）

// 培雅指定提示文字 → 對應照護項目的關鍵字表
// 註：這只用於「把培雅指定的項目顯示出來讓護理師填寫」，不是排班規則，
//     不會新增任何固定照護時程，也不會寫入任何資料
const PEIYA_NOTICE_KEYWORDS = [
  { key: "water",       re: /水分|補水|喝水|飲水|水量/ },
  { key: "milk",        re: /牛奶|配方|營養品/ },
  { key: "sugar",       re: /血糖|胰島素/ },
  { key: "vitals",      re: /體溫|血壓|脈搏|呼吸|血氧|生命徵象|SpO2/i },
  { key: "urine",       re: /排尿|尿量|尿液/ },
  { key: "stool",       re: /排便|大便|排氣/ },
  { key: "drain",       re: /引流|造口/ },
  { key: "turn",        re: /翻身/ },
  { key: "clean",       re: /清潔|洗頭|洗臉|口腔|Mouth care|PP care/i },
  { key: "wounds",      re: /傷口|換藥|藥膏/ },
  { key: "chest",       re: /抽痰|蒸氣|拍背|胸腔/ },
  { key: "procMassage", re: /處置按摩|腹部按摩|壓肚子/ },
  { key: "belly", re: /按摩/ },
  { key: "edema", re: /水腫/ },
  { key: "iv",          re: /點滴|輸液|PICC/i },
  { key: "meds",        re: /用藥|藥物|服藥|INHL/i }
];

// 有沒有填東西（空字串、null 都算沒填）
const hasVal = (v) => v !== null && v !== undefined && String(v).trim() !== "";

// 6-1. 依現有資料判斷這個小時「需要執行／已有紀錄」的照護項目
//      只使用專案既有資料：常規量、isRegular、medicationOrders[].hours、培雅指定、已存在的實際紀錄
//      沒有明確時段設定的項目（翻身、精神活動、傷口等）不猜測執行時間，一律歸入「其他照護項目」
function getRequiredCareItemsForHour(hour) {
  const rec = CareMasterDB.hourlyRecords[hour];
  if (!rec) return [];
  const keys = new Set();

  // 水：只有「真的已設定常規值」／培雅指定／已有實際紀錄才列入（常規未設定時不列入）
  if ((hasVal(rec.water.plan) && Number(rec.water.plan) > 0) || hasVal(rec.water.peiyaAssigned) || hasVal(rec.water.actual)) keys.add("water");
  // 牛奶：依資料中的常規時段設定（isRegular）／培雅指定／已有實際紀錄，不再使用任何硬編碼時段
  if (rec.milk.isRegular || hasVal(rec.milk.peiyaAssigned) || hasVal(rec.milk.peiyaAssignedDM) || hasVal(rec.milk.peiyaAssignedLowRes) || hasMilkActual(rec.milk)) keys.add("milk");
  // 藥物：使用統一的醫囑判斷（含 Iron 的星期規則）／或這個時段已有用藥紀錄
  if (nurseMedicationOrders().some(m => isMedicationDue(m, hour))) keys.add("meds");
  if (rec.meds && Array.isArray(rec.meds.items) && rec.meds.items.length > 0) keys.add("meds");
  // 培雅臨時指定的點滴／藥物：這個時段要做
  if (rec.meds && hasVal(rec.meds.peiyaAssigned)) keys.add("meds");
  if (rec.iv && hasVal(rec.iv.peiyaAssigned)) keys.add("iv");
  // 以下皆為「這個小時已經有實際紀錄」才顯示
  if (hasVal(rec.iv.type) || hasVal(rec.iv.custom) || hasVal(rec.iv.ml) || hasVal(rec.iv.preset)) keys.add("iv");
  if (hasVal(rec.glucose.sugar) || hasVal(rec.glucose.insulin)) keys.add("sugar");
  if (["bp","hr","bt","rr","spo2"].some(f => hasVal(rec.vitals[f]))) keys.add("vitals");
  if (hasVal(rec.urine.amount)) keys.add("urine");
  if (hasStoolRecord(rec.stool)) keys.add("stool");
  if (hasVal(rec.drainage.amount)
    || (rec.drainage.gastric && rec.drainage.gastric.checked)
    || (rec.drainage.ptcd && rec.drainage.ptcd.checked)) keys.add("drain");
  if (rec.clean && Array.isArray(rec.clean.items) && rec.clean.items.length > 0) keys.add("clean");
  // 翻身／傷口／精神活動沒有固定時段，但「這個小時已經有實際紀錄」時同樣要留在需執行區，
  // 切換時段再切回來才看得到自己剛剛存的內容（不代表新增任何固定照護時程）
  if (hasVal(rec.turn.execTime)) keys.add("turn");
  if (rec.wounds && Array.isArray(rec.wounds.items) && rec.wounds.items.length > 0) keys.add("wounds");
  if (hasVal(rec.mental.execTime)) keys.add("mental");
  // 睡眠與症狀沒有固定執行時間，只有「這個小時已經有實際紀錄」時才留在需執行區
  if (rec.sleep && hasVal(rec.sleep.execTime)) keys.add("sleep");
  if (rec.symptoms && hasVal(rec.symptoms.execTime)) keys.add("symptoms");
  if ((Array.isArray(rec.chest.steam) && rec.chest.steam.length > 0) || hasVal(rec.chest.suctionAmount) || hasVal(rec.chest.note)) keys.add("chest");
  if (hasVal(rec.belly.execTime)) keys.add("belly");
  if (rec.procMassage && hasVal(rec.procMassage.execTime)) keys.add("procMassage");
  if (hasVal(rec.edema.execTime)) keys.add("edema");
  if (hasVal(rec.note)) keys.add("note");

  // 培雅指定提示中明確點名的項目也要顯示出來讓護理師填寫
  if (hasVal(rec.peiyaNotice)) {
    PEIYA_NOTICE_KEYWORDS.forEach(({ key, re }) => { if (re.test(rec.peiyaNotice)) keys.add(key); });
  }

  return CARE_ITEM_KEYS.filter(k => keys.has(k)); // 維持固定順序
}

// 6-2. 依 activeHour 重新配置卡片：需執行的留在首頁，其餘搬進「其他照護項目」清單（該清單本身是否顯示由目前分類決定）
function renderHourCareItems(hour) {
  const requiredBox = document.getElementById("careItemsList");
  const otherBox = document.getElementById("otherItemsList");
  if (!requiredBox || !otherBox) return;

  requiredItemKeys = getRequiredCareItemsForHour(hour);

  CARE_ITEM_KEYS.forEach(key => {
    const card = document.querySelector(`.card-item[data-item-key="${key}"]`);
    if (!card) return;
    const target = requiredItemKeys.includes(key) ? requiredBox : otherBox;
    target.appendChild(card); // 只搬移節點，不重建 DOM，欄位內容與事件都保留
  });

  collapseAllSections();  // 各卡片欄位也回到收合，不延續上一個時段的展開狀態
  applyCategoryFilter();  // 類別篩選在新的時段結果上重新套用，並同步標題／數量／空狀態
  if (window.lucide) lucide.createIcons();
}

// 6-3. 分類標題文字（除了「目前需執行」以外，其餘頁籤共用同一組標題＋數量＋清單）
const CATEGORY_HEADING = {
  full:   "全部照護項目",
  meds:   "給藥",
  intake: "水跟牛奶",
  vitals: "生命徵象",
  output: "排泄引流 (尿/便/引流)",
  sleep:  "睡眠",
  mental: "精神狀態",
  care:   "身體日常 (翻身/清潔/傷口/胸腔)",
  note:   "備註"
};

// 依目前分類更新標題文字／圖示／數量／空狀態提示／「全部照護項目」清單是否顯示
function updateSectionHeading() {
  const label = document.getElementById("sectionHeadingLabel");
  const icon = document.getElementById("sectionHeadingIcon");
  const count = document.getElementById("requiredItemsCount");
  const emptyBox = document.getElementById("requiredItemsEmpty");
  const otherBox = document.getElementById("otherItemsList");

  if (activeCategory === "all") {
    if (label) label.innerText = "目前時段需執行";
    if (icon) icon.setAttribute("data-lucide", "list-checks");
    if (count) count.innerText = `${requiredItemKeys.length} 項`;
    if (emptyBox) emptyBox.classList.toggle("hidden", requiredItemKeys.length > 0);
    if (otherBox) otherBox.classList.add("hidden");
  } else {
    if (label) label.innerText = CATEGORY_HEADING[activeCategory] || "全部照護項目";
    if (icon) icon.setAttribute("data-lucide", "layout-grid");
    if (emptyBox) emptyBox.classList.add("hidden");
    if (otherBox) otherBox.classList.remove("hidden");
    // 這個分類總共有幾項（不分是否為目前時段需執行），一律由實際卡片數量計算，不寫死數字
    const totalInCategory = activeCategory === "full"
      ? CARE_ITEM_KEYS.length
      : document.querySelectorAll(`.card-item[data-category="${activeCategory}"]`).length;
    if (count) count.innerText = `${totalInCategory} 項`;
  }
  const fullCount = document.getElementById("catFullCount");
  if (fullCount) fullCount.innerText = CARE_ITEM_KEYS.length;
  if (window.lucide) lucide.createIcons();
}

// 6-4. 類別過濾：「目前需執行」只看時段，其餘頁籤（全部照護項目／各分類）直接列出符合的項目，不再多包一層收合區塊
function filterCategory(cat) {
  activeCategory = cat;
  ['all', 'full', 'meds', 'intake', 'vitals', 'output', 'sleep', 'mental', 'care', 'note'].forEach(c => {
    const btn = document.getElementById(`cat-${c}`);
    if (!btn) return;
    if (c === cat) {
      btn.className = "flex-shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl bg-honey-600 text-white font-bold warm-card";
    } else {
      btn.className = "flex-shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl bg-white text-walnut-700 font-semibold border border-walnut-300 hover:border-honey-400 hover:text-honey-700 transition-colors";
    }
  });
  applyCategoryFilter();
  // 選到的分類捲進畫面裡
  const cur = document.getElementById(`cat-${cat}`);
  if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
}

// 分類列放不下時，按左右箭頭捲動（電腦沒辦法用手指滑）
function scrollCategoryBar(dir) {
  const bar = document.getElementById('catBar');
  if (bar) bar.scrollBy({ left: dir * Math.max(200, bar.clientWidth * 0.6), behavior: 'smooth' });
}

// 還有東西在左邊／右邊沒露出來，才顯示那一邊的箭頭
function updateCategoryArrows() {
  const bar = document.getElementById('catBar');
  if (!bar) return;
  const left = bar.scrollLeft > 4;
  const right = bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 4;
  [['catScrollL', left], ['catScrollR', right]].forEach(([id, show]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle('hidden', !show);
    el.classList.toggle('flex', show);
  });
}
document.addEventListener('DOMContentLoaded', () => {
  const bar = document.getElementById('catBar');
  if (!bar) return;
  bar.addEventListener('scroll', updateCategoryArrows, { passive: true });
  // 視窗大小改變、切回這個分頁（從看不見變看得見）都重新判斷
  // 字型載入完按鈕變寬，也要重新判斷
  if (window.ResizeObserver) { const ro = new ResizeObserver(updateCategoryArrows); ro.observe(bar); Array.from(bar.children).forEach(c => ro.observe(c)); }
  else window.addEventListener('resize', updateCategoryArrows);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(updateCategoryArrows);
  updateCategoryArrows();
});

// 依上面選的分類頁籤，把不相干的卡片藏起來
function applyCategoryFilter() {
  document.querySelectorAll('.card-item').forEach(card => {
    // 「目前需執行」與「全部照護項目」都不篩選分類，直接顯示區塊內所有卡片；其餘頁籤依 data-category 篩選
    const match = (activeCategory === 'all' || activeCategory === 'full' || card.getAttribute('data-category') === activeCategory);
    card.classList.toggle('hidden', !match);
  });
  updateSectionHeading();
}

// ===== 10-0. 每小時照護提醒的共用判斷（與照護紀錄頁共用同一份資料，不另建時程表）=====
const CARE_ITEM_LABELS = {
  water: "水", milk: "牛奶", iv: "IV／點滴", meds: "藥物／INHL", sugar: "血糖／胰島素",
  vitals: "生命徵象", urine: "排尿", stool: "排便", drain: "引流", turn: "翻身",
  clean: "身體清潔", wounds: "傷口／塗藥", mental: "精神活動", belly: "按摩", procMassage: "處置按摩", edema: "四肢水腫評估",
  chest: "胸腔治療", sleep: "睡眠", symptoms: "症狀", note: "備註（其他）"
};

// 每個照護項目的圖示與完整編號標題，與「照護登錄」卡片上的一致，讓提醒彈窗直接顯示同樣的樣子
const CARE_ITEM_META = {
  water:  { icon: "droplet", title: "水 (Water)" },
  milk:   { icon: "milk", title: "牛奶 (Milk)" },
  iv:     { icon: "syringe", title: "IV（點滴）輸液紀錄" },
  meds:   { icon: "pill", title: "藥物／INHL 處置" },
  sugar:  { icon: "droplets", title: "血糖／胰島素施打" },
  vitals: { icon: "heart-pulse", title: "生命徵象" },
  urine:  { icon: "toilet", title: "排尿紀錄" },
  stool:  { icon: "toilet", title: "排便與排氣" },
  drain:  { icon: "flask-conical", title: "引流（Drainage）" },
  turn:   { icon: "refresh-cw", title: "翻身姿勢" },
  clean:  { icon: "bath", title: "身體清潔" },
  wounds: { icon: "bandage", title: "傷口換藥管理" },
  mental: { icon: "brain", title: "精神活動" },
  belly:  { icon: "hand", title: "按摩" },
  procMassage: { icon: "hand-heart", title: "處置按摩（手腳／腹部）" },
  edema:  { icon: "footprints", title: "四肢水腫評估" },
  chest:  { icon: "wind", title: "胸腔治療" },
  sleep:  { icon: "bed", title: "睡眠" },
  symptoms: { icon: "thermometer", title: "症狀" },
  note:   { icon: "notebook-pen", title: "備註（其他）" }
};

// 某個照護項目「是否已實際完成」＝該項自己的紀錄已保存（有 execTime）
// 注意：rec.isCompleted 只代表這個時段有任何一筆紀錄，不能當成整個時段都完成
function isCareItemCompleted(rec, itemKey) {
  if (!rec) return false;
  switch (itemKey) {
    case "water":       return hasVal(rec.water.execTime);
    case "milk":        return hasVal(rec.milk.execTime);
    case "iv":          return hasVal(rec.iv.execTime);
    case "meds":        return hasVal(rec.meds.execTime);
    case "sugar":       return hasVal(rec.glucose.execTime);
    case "vitals":      return hasVal(rec.vitals.execTime);
    case "urine":       return hasVal(rec.urine.execTime);
    case "stool":       return hasVal(rec.stool.execTime);
    case "drain":       return hasVal(rec.drainage.execTime);
    case "turn":        return hasVal(rec.turn.execTime);
    case "clean":       return hasVal(rec.clean.execTime);
    case "wounds":      return hasVal(rec.wounds.execTime);
    case "mental":      return hasVal(rec.mental.execTime);
    case "belly":       return hasVal(rec.belly.execTime);
    case "procMassage": return hasVal(rec.procMassage && rec.procMassage.execTime);
    case "edema":       return hasVal(rec.edema.execTime);
    case "chest":       return hasVal(rec.chest.execTime);
    case "sleep":       return hasVal(rec.sleep && rec.sleep.execTime);
    case "symptoms":    return hasVal(rec.symptoms && rec.symptoms.execTime);
    case "note":        return hasVal(rec.noteMeta && rec.noteMeta.execTime);
    default:            return false;
  }
}

// 這個小時「應執行」的照護項目：只讀既有資料
//   水    → hourlyRecords[h].water.plan / peiyaAssigned
//   牛奶  → milk.isRegular / peiyaAssigned
//   藥物  → CareMasterDB.medicationOrders + isMedicationDue()（含 Iron 的週二/四/六規則）
//   培雅  → rec.peiyaNotice + PEIYA_NOTICE_KEYWORDS
// 不新增任何硬編碼時段表
function getHourCareDueItems(hour, date) {
  const rec = CareMasterDB.hourlyRecords[hour];
  if (!rec) return [];
  const due = [];
  // 同一個項目只放一次，避免重複
  const addOnce = (key, label) => { if (!due.some(x => x.key === key)) due.push({ key, label }); };

  const planWater = (hasVal(rec.water.plan) && Number(rec.water.plan) > 0) ? Number(rec.water.plan) : null;
  const assignWater = hasVal(rec.water.peiyaAssigned) ? rec.water.peiyaAssigned : null;
  if (planWater !== null || assignWater !== null) {
    const parts = [];
    if (planWater !== null) parts.push(`常規 ${planWater} c.c.`);
    if (assignWater !== null) parts.push(`培雅指定 ${assignWater} c.c.`);
    addOnce("water", `水（${parts.join("＋")}）`);
  }

  if (rec.milk.isRegular || hasVal(rec.milk.peiyaAssigned) || hasVal(rec.milk.peiyaAssignedDM) || hasVal(rec.milk.peiyaAssignedLowRes)) {
    const parts = [];
    if (rec.milk.isRegular) parts.push(`常規 DM ${rec.milk.planDM} c.c.／D+ ${rec.milk.planLowRes} c.c.`);
    if (hasVal(rec.milk.peiyaAssignedDM) || hasVal(rec.milk.peiyaAssignedLowRes)) {
      const bits = [];
      if (hasVal(rec.milk.peiyaAssignedDM)) bits.push(`DM ${rec.milk.peiyaAssignedDM} c.c.`);
      if (hasVal(rec.milk.peiyaAssignedLowRes)) bits.push(`D+ ${rec.milk.peiyaAssignedLowRes} c.c.`);
      parts.push(`培雅指定 ${bits.join('／')}`);
    } else if (hasVal(rec.milk.peiyaAssigned)) parts.push(`培雅指定 ${rec.milk.peiyaAssigned}${parseFloat(rec.milk.peiyaAssigned) > 0 ? " c.c." : ""}`);
    addOnce("milk", `牛奶（${parts.join("＋")}）`);
  }

  // 這個時段該給的藥（含預設常規藥物）
  const dueMeds = nurseMedicationOrders().filter(m => isMedicationDue(m, hour, date));
  if (dueMeds.length > 0) addOnce("meds", `藥物／INHL：${dueMeds.map(m => m.name).join("、")}`);

  if (hasVal(rec.peiyaNotice)) {
    PEIYA_NOTICE_KEYWORDS.forEach(({ key, re }) => {
      if (re.test(rec.peiyaNotice)) addOnce(key, `培雅指定：${CARE_ITEM_LABELS[key] || key}`);
    });
  }

  return due;
}

// 這個小時「尚未完成」的應執行項目（完成與否一律看該項自己的實際紀錄）
function getHourPendingCareItems(hour, date) {
  const rec = CareMasterDB.hourlyRecords[hour];
  if (!rec) return [];
  return getHourCareDueItems(hour, date).filter(item => !isCareItemCompleted(rec, item.key));
}
