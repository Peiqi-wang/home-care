/* 培雅端｜AI 智慧照護
 *
 * AI 對話：先比對培雅自己訓練的「關鍵字 → 回答」規則，找不到才用內建的規則回答（不是真的語言模型）。
 * AI 訓練資料庫：分「個案專屬」和「通用護理知識」，通用的可以整批匯出給新進人員看。
 */

/* ==================================================================
   4.(B) AI 對話
   ================================================================== */
let aiChatHistory = [];

// 進頁面時先塞幾組示範對話（用真實資料動態產生回答，不是寫死文字），
// 讓培雅一打開「AI 對話」就能看到這個功能實際長什麼樣子，不用自己先打字才看得到效果。
function seedAiChatDemoMessages() {
  const who = CareModel.me() || "您", name = (CareMasterDB.patient && CareMasterDB.patient.name) || "病人";
  aiChatHistory = [{ sender: 'ai', text: `您好${who === "您" ? "" : who}，我是照護 AI 助理。您可以直接詢問${name}近期的睡眠、飲食、排泄或生命徵象等狀況，我會依系統中的紀錄為您整理。` }];
  const demoQuestions = ['這幾天睡眠狀況如何？', '最近血糖有什麼變化？'];
  demoQuestions.forEach(q => {
    aiChatHistory.push({ sender: 'peiya', text: q });
    aiChatHistory.push({ sender: 'ai', text: generateAiResponse(q) });
  });
}

// 把 AI 對話畫出來
function renderAiChat() {
  document.getElementById("aiChatContainer").innerHTML = aiChatHistory.map(m => `
    <div class="flex flex-col ${m.sender === 'peiya' ? 'items-end' : 'items-start'}">
      <span class="text-xs text-walnut-400 mb-0.5">${m.sender === 'peiya' ? pEsc(CareModel.me() || '我') : 'AI 助理'}</span>
      <div class="p-2.5 rounded-2xl max-w-[85%] text-xs whitespace-pre-line ${m.sender === 'peiya' ? 'bg-plum-600 text-white' : 'bg-white border border-plum-100 text-walnut-800'}">${escHtml(m.text)}</div>
    </div>`).join('');
  const box = document.getElementById("aiChatContainer");
  box.scrollTop = box.scrollHeight;
}

// 點預設問題，直接幫你送出
function askAiPreset(q) {
  document.getElementById("aiChatInput").value = q;
  sendAiChatMessage();
}

/* ==================================================================
   AI 訓練資料庫：培雅新增的「觸發關鍵字 → 回覆內容」，AI 對話時優先比對
   每筆訓練內容分兩種類別：
     case    = 個案專屬（只適用奶奶，例如個人喜好、過敏禁忌）
     general = 通用護理知識（不限個案，未來可整批用來教育其他護理人員）
   ================================================================== */
let aiTrainingFilter = "all"; // all / case / general

// 規則清單換分類篩選
function setAiTrainingFilter(cat) {
  aiTrainingFilter = cat;
  renderAiTrainingRules();
}

const AI_RULE_CATEGORY_META = {
  case:    { label: "個案專屬",   badge: "bg-honey-100 text-honey-800", filterBtn: "bg-honey-100 border-honey-300 text-honey-800" },
  general: { label: "通用護理知識", badge: "bg-plum-100 text-plum-800",  filterBtn: "bg-plum-100 border-plum-300 text-plum-800" }
};

// 列出 AI 規則
function renderAiTrainingRules() {
  const el = document.getElementById("aiTrainingRuleContainer");
  if (!el) return;
  const rules = CareMasterDB.aiTrainingRules;

  // 篩選按鈕的選取樣式（跟畫面其他篩選 tab 是同一套邏輯：選到的那顆用類別色，其餘維持素色）
  ["all", "case", "general"].forEach(cat => {
    const btn = document.getElementById(`aiFilterBtn-${cat}`);
    if (!btn) return;
    const isActive = aiTrainingFilter === cat;
    const activeClass = cat === "all" ? "bg-walnut-700 border-walnut-700 text-white" : AI_RULE_CATEGORY_META[cat].filterBtn;
    btn.className = `text-xs font-bold px-2.5 py-1 rounded-full border transition-colors ${isActive ? activeClass : "bg-white border-walnut-200 text-walnut-500 hover:border-walnut-300"}`;
  });

  const visible = aiTrainingFilter === "all" ? rules : rules.filter(r => (r.category || "case") === aiTrainingFilter);

  el.innerHTML = visible.length === 0
    ? `<p class="text-xs text-walnut-400 text-center py-4">${rules.length === 0 ? '尚未訓練任何內容' : '這個類別目前沒有內容'}</p>`
    : visible.map(r => {
        const meta = AI_RULE_CATEGORY_META[r.category || "case"];
        return `
      <div class="p-2.5 rounded-xl bg-plum-50/60 border border-plum-100 text-xs space-y-1">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1 mb-1">
              <span class="text-xs font-bold px-1.5 py-0.5 rounded-full ${meta.badge}">${meta.label}</span>
              ${r.trigger.split(',').map(k => `<span class="text-xs font-bold bg-plum-600 text-white px-1.5 py-0.5 rounded-full">${escHtml(k.trim())}</span>`).join('')}
            </div>
            <p class="text-walnut-700 leading-snug">${escHtml(r.response)}</p>
            <p class="text-xs text-walnut-400 mt-1">${escHtml(r.createdBy || '培雅')} 於 ${escHtml(r.createdAt)} 訓練</p>
          </div>
          <div class="flex flex-shrink-0">
            <button onclick="editAiTrainingRule('${escJsAttr(r.id)}')" class="text-walnut-300 hover:text-plum-600 p-1" title="修改"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
            <button onclick="deleteAiTrainingRule('${escJsAttr(r.id)}')" class="text-walnut-300 hover:text-red-600 p-1" title="刪除"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          </div>
        </div>
      </div>`;
      }).join('');
  safeCreateIcons();
}

// 新增一條 AI 規則
function addAiTrainingRule() {
  const trigger = document.getElementById("newAiRuleTrigger").value.trim();
  const response = document.getElementById("newAiRuleResponse").value.trim();
  const categoryInput = document.querySelector('input[name="newAiRuleCategory"]:checked');
  const category = categoryInput ? categoryInput.value : "case";
  if (!trigger || !response) { showToast("請輸入觸發關鍵字與回覆內容"); return; }
  // 正在修改某一條：直接改那一條，不另外新增
  if (aiRuleEditingId) {
    const r = CareMasterDB.aiTrainingRules.find(x => x.id === aiRuleEditingId);
    if (r) Object.assign(r, { trigger, response, category });
    cancelAiRuleEdit();
    renderAiTrainingRules();
    showToast(r ? "已更新訓練內容" : "這則內容已經被刪除了");
    return;
  }
  const now = new Date();
  const createdAt = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`;
  CareMasterDB.aiTrainingRules.push({ id: "ai" + Date.now(), trigger, response, category, createdAt, createdBy: CareModel.me() || "培雅" });
  document.getElementById("newAiRuleTrigger").value = "";
  document.getElementById("newAiRuleResponse").value = "";
  renderAiTrainingRules();
  showToast("已訓練 AI，往後對話符合關鍵字時會優先參考這則內容");
}

// 目前正在修改的 AI 規則（沒有就是新增模式）
let aiRuleEditingId = null;

// 把一條 AI 規則帶回上面的表單來修改
function editAiTrainingRule(id) {
  const r = CareMasterDB.aiTrainingRules.find(x => x.id === id);
  if (!r) return;
  aiRuleEditingId = id;
  document.getElementById("newAiRuleTrigger").value = r.trigger;
  document.getElementById("newAiRuleResponse").value = r.response;
  const radio = document.querySelector(`input[name="newAiRuleCategory"][value="${r.category === "general" ? "general" : "case"}"]`);
  if (radio) radio.checked = true;
  document.getElementById("aiRuleSaveLabel").textContent = "儲存修改";
  document.getElementById("aiRuleCancelEdit").classList.remove("hidden");
  const t = document.getElementById("newAiRuleTrigger");
  t.scrollIntoView({ block: "center", behavior: "smooth" });
  t.focus();
}

// 取消修改，表單回到新增模式
function cancelAiRuleEdit() {
  aiRuleEditingId = null;
  document.getElementById("newAiRuleTrigger").value = "";
  document.getElementById("newAiRuleResponse").value = "";
  const radio = document.querySelector('input[name="newAiRuleCategory"][value="case"]');
  if (radio) radio.checked = true;
  document.getElementById("aiRuleSaveLabel").textContent = "新增訓練內容";
  document.getElementById("aiRuleCancelEdit").classList.add("hidden");
}

// 刪掉一條 AI 規則
function deleteAiTrainingRule(id) {
  if (aiRuleEditingId === id) cancelAiRuleEdit();
  const r = CareMasterDB.aiTrainingRules.find(x => x.id === id);
  CareMasterDB.aiTrainingRules = CareMasterDB.aiTrainingRules.filter(x => x.id !== id);
  renderAiTrainingRules();
  showToast("已刪除訓練內容");
}

// 匯出「通用護理知識」：把所有 category=general 的訓練內容整理成一份文字，
// 培雅可以直接複製貼給新進護理人員，不用再重新口頭講一次——這是本區塊最終要達成的目的。
function exportGeneralKnowledge() {
  const rules = CareMasterDB.aiTrainingRules.filter(r => (r.category || "case") === "general");
  if (rules.length === 0) {
    showAppModal({
      icon: 'book-open', tone: 'honey', title: '目前還沒有通用護理知識可以匯出',
      body: '請先在上方新增訓練內容時，類別選「通用護理知識」，之後才能一次匯出給新進護理人員參考。',
      confirmLabel: '知道了', showCancel: false
    });
    return;
  }
  const text = rules.map((r, i) =>
    `${i + 1}. 【${r.trigger.split(',').map(k => k.trim()).filter(Boolean).join('、')}】\n${r.response}`
  ).join('\n\n');
  showAppModal({
    icon: 'upload', tone: 'plum', title: `通用護理知識匯出（共 ${rules.length} 則）`,
    body: `以下內容不限個案、任何住民都適用，可以直接複製給新進護理人員參考，不用再逐一口頭說明一次：\n\n${text}`,
    confirmLabel: '複製到剪貼簿', cancelLabel: '關閉',
    onConfirm: () => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text)
          .then(() => showToast("已複製到剪貼簿，可以直接貼給新進護理人員"))
          .catch(() => showToast("複製失敗，請手動選取文字複製"));
      } else {
        showToast("此瀏覽器不支援自動複製，請手動選取文字複製");
      }
    }
  });
}

// 比對培雅訓練過的規則：只要問題命中任一觸發關鍵字就回傳對應內容（可能同時命中多筆）
function matchTrainedAiRules(question) {
  return CareMasterDB.aiTrainingRules.filter(r =>
    r.trigger.split(',').map(k => k.trim()).filter(Boolean).some(k => question.includes(k))
  );
}

// 註：這是規則式（關鍵字比對＋即時資料運算）的示範版 AI，尚未串接真正的語言模型。
// 若要接上真實 LLM，需要有後端服務代為呼叫 Anthropic API（不能直接在下載後的靜態網頁裡放金鑰呼叫）。
function generateAiResponse(question) {
  const cd = CareMasterDB.chartData;
  const parts = [];

  // 0. 優先比對培雅訓練過的內容（訓練資料庫），命中就放在回答最前面
  const trainedMatches = matchTrainedAiRules(question);
  trainedMatches.forEach(r => {
    const catLabel = AI_RULE_CATEGORY_META[r.category || "case"].label;
    parts.push(`（${catLabel}・培雅訓練內容）${r.response}`);
  });

  // 先找找看培雅補充過的資訊裡，有沒有跟這個問題相關的內容，若有就一併納入回答
  const relatedNote = peiyaSupplementNotes.find(n => {
    const keywords = question.replace(/[？?，,。.！!]/g, '').split(/\s+/).filter(w => w.length >= 2);
    return keywords.some(k => n.text.includes(k)) || question.split('').some(ch => ch.length && n.text.includes(ch) && ch.trim());
  });

  // 以下每一句都從紀錄算出來；沒有紀錄就直接說沒有，不自己編
  const name = (CareMasterDB.patient && CareMasterDB.patient.name) || "病人";
  const nums = (a) => (a || []).filter(x => typeof x === "number" && !isNaN(x));
  const recs = Object.values(CareMasterDB.hourlyRecords || {});
  if (question.includes("睡眠") || question.includes("睡")) {
    const sleepRecs = recs.filter(r => r.sleep && r.sleep.execTime && (r.sleep.states || []).length);
    const deep = sleepRecs.filter(r => r.sleep.states.includes("熟睡")).length;
    const light = sleepRecs.filter(r => r.sleep.states.includes("淺眠")).length;
    const noisy = sleepRecs.filter(r => r.sleep.states.includes("哼哼聲")).length;
    const past = Object.keys(CareMasterDB.historyByDate || {}).sort().slice(-7)
      .reduce((n, d) => n + (CareMasterDB.historyByDate[d] || []).filter(e => e.itemKey === "sleep").length, 0);
    parts.push(sleepRecs.length
      ? `今天有 ${sleepRecs.length} 筆睡眠紀錄：熟睡 ${deep} 筆、淺眠 ${light} 筆${noisy ? `、有哼哼聲 ${noisy} 筆` : ""}。`
      : "今天還沒有睡眠紀錄。");
    if (past) parts.push(`過去 7 天共有 ${past} 筆睡眠紀錄。`);
  } else if (question.includes("血糖")) {
    const g = CareModel.glucoseSummary();
    if (!g.has) parts.push("今天還沒有血糖紀錄。");
    else {
      parts.push(`今天有 ${g.count} 筆血糖，平均 ${g.avg} mg/dL，最高 ${g.max}${g.maxAt ? `（${g.maxAt}）` : ""}、最低 ${g.min}，胰島素合計 ${g.insulin} U。`);
      if (g.high || g.low) parts.push(`其中 ${g.high ? `${g.high} 筆 ≥ 140` : ""}${g.high && g.low ? "、" : ""}${g.low ? `${g.low} 筆 ≤ 70` : ""}，建議依醫囑持續追蹤。`);
    }
  } else if (question.includes("水分") || (question.includes("水") && !question.includes("水腫"))) {
    const days = CareModel.lastDays(7).filter(CareModel.hasIO).map(r => Object.assign({}, r, { date: r.label }));
    if (!days.length) parts.push("近 7 天沒有攝取紀錄。");
    else {
      const water = days.map(r => r.water || 0);
      const avg = Math.round(water.reduce((a, b) => a + b, 0) / water.length);
      const last = days[days.length - 1];
      const first = water[0], lastW = water[water.length - 1];
      parts.push(`近 7 天有紀錄的 ${days.length} 天，平均每天喝水 ${avg} c.c.；最近一天（${last.date}）水 ${last.water || 0}、牛奶 ${last.milk || 0}、點滴 ${last.ivf || 0} c.c.。`);
      if (days.length >= 3) parts.push(lastW < first * 0.8 ? "和這段時間的第一天相比，喝水量有下降，建議留意。" : "和這段時間的第一天相比，沒有明顯下降。");
    }
  } else if (question.includes("傷口") || question.includes("感染")) {
    const open = CareModel.openWounds();
    parts.push(open.length
      ? `${open.map(w => w.location).join("、")} 目前標示「未癒合」，共 ${open.length} 處；換藥紀錄可在護理紀錄的「傷口換藥」查看。`
      : "目前沒有標示未癒合的傷口。");
  } else if (question.includes("排便") || question.includes("排泄") || question.includes("排尿") || question.includes("尿")) {
    const u = recs.filter(r => r.urine && r.urine.execTime && r.urine.amount);
    const st = recs.filter(r => r.stool && r.stool.execTime && r.stool.amount);
    const uSum = u.reduce((n, r) => n + (parseFloat(r.urine.amount) || 0), 0);
    parts.push(u.length ? `今天排尿 ${u.length} 筆，合計約 ${Math.round(uSum)} c.c.。` : "今天還沒有排尿紀錄。");
    parts.push(st.length ? `排便 ${st.length} 筆：${st.map(r => `${r.hour}:00 ${r.stool.amount}${r.stool.nature ? `（${r.stool.nature}）` : ""}`).join("、")}。` : "今天還沒有排便紀錄。");
  } else if (question.includes("體溫") || question.includes("燒") || question.includes("發燒")) {
    const bt = nums(cd.bt);
    parts.push(bt.length ? `今天量了 ${bt.length} 次體溫，最高 ${Math.max(...bt)}°C${Math.max(...bt) >= 37.5 ? "，略高於一般體溫，建議持續觀察。" : "。"}` : "今天還沒有體溫紀錄。");
  } else if (question.includes("血壓")) {
    const bp = nums(cd.bpSystolic);
    parts.push(bp.length ? `今天收縮壓介於 ${Math.min(...bp)}～${Math.max(...bp)} mmHg（${bp.length} 筆）${Math.max(...bp) >= 140 ? "，有偏高的紀錄，建議持續留意。" : "。"}` : "今天還沒有血壓紀錄。");
  } else if (question.includes("藥") || question.includes("用藥")) {
    const timed = CareMasterDB.medicationOrders.filter(m => Array.isArray(m.hours) && m.hours.length);
    parts.push(`目前藥物清單共 ${CareMasterDB.medicationOrders.length} 項，其中 ${timed.length} 項已由培雅指定給藥時間；護理師頁面只會依培雅指定的時間自動勾選與提醒。`);
  } else if (question.includes("生命徵象") || question.includes("血氧") || question.includes("SpO")) {
    const sp = nums(cd.spo2), bt = nums(cd.bt), hr = nums(cd.pulse);
    if (!sp.length && !bt.length && !hr.length) parts.push("今天還沒有生命徵象紀錄。");
    else {
      if (sp.length) parts.push(`今天血氧最低 ${Math.min(...sp)}%${Math.min(...sp) < 95 ? "，低於 95%，建議留意。" : "。"}`);
      if (bt.length) parts.push(`體溫 ${Math.min(...bt)}～${Math.max(...bt)}°C。`);
      if (hr.length) parts.push(`心率 ${Math.min(...hr)}～${Math.max(...hr)} 次/分。`);
    }
  } else if (question.includes("任務") || question.includes("待辦")) {
    const pending = CareMasterDB.todayTasks.filter(t => !t.done).length;
    parts.push(`今天的交辦任務還有 ${pending} 項未完成，可在「護理紀錄」查看。`);
  } else {
    const r = CareModel.risks(0);
    parts.push(`目前${name}的整體風險評估為「${r.label}」（${r.score} 分），最需要注意的是${r.risks[0].name}（${r.risks[0].why}）。可以問我睡眠、血糖、水分、傷口、排泄、體溫、血壓、藥物或生命徵象。`);
  }

  if (relatedNote) {
    parts.push(`（已將您先前補充的資訊納入參考：「${relatedNote.text}」）`);
  }
  return parts.join(' ');
}

// 送出問題給 AI 助理（目前是照規則回答的示範版）
function sendAiChatMessage() {
  const ipt = document.getElementById("aiChatInput");
  const val = ipt.value.trim();
  if (!val) return;
  aiChatHistory.push({ sender: 'peiya', text: val });
  renderAiChat();
  ipt.value = "";
  setTimeout(() => {
    aiChatHistory.push({ sender: 'ai', text: generateAiResponse(val) });
    renderAiChat();
  }, 500);
}
