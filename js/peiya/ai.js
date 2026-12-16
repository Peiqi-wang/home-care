/* 培雅端｜AI 智慧照護
 *
 * AI 對話：有登入就送到 Supabase 的 ai-ask 函式，由 AI（免費的 Groq 或付費的 Claude）依紀錄和培雅教的內容回答；
 * 沒登入的示範模式，或 AI 暫時不能用時，改用這裡的規則回答（先比對培雅訓練的關鍵字，再看紀錄算數字）。
 * AI 訓練資料庫：分「個案專屬」和「通用護理知識」，通用的可以整批匯出給新進人員看。
 */

// AI 對話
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

// 登入後換成真 AI：標籤改字、示範對話拿掉，只留招呼語
function switchAiChatToReal() {
  if (!useRealAi()) return;
  const set = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
  set("aiChatModeBadge", "AI・依紀錄回答，僅供參考");
  set("aiRulesModeBadge", "AI 回答會參考");
  if (!aiChatHistory.some(m => m.real)) {
    aiChatHistory = [{ sender: 'ai', text: `您好${CareModel.me() ? CareModel.me() : ""}，我是照護 AI 助理。可以問我個案的睡眠、飲食、排泄、生命徵象、傷口或用藥紀錄，我會照系統裡的紀錄和培雅教過的內容回答。` }];
    renderAiChat();
  }
}

// 把 AI 對話畫出來
function renderAiChat() {
  document.getElementById("aiChatContainer").innerHTML = aiChatHistory.map((m, i) => `
    <div class="flex flex-col ${m.sender === 'peiya' ? 'items-end' : 'items-start'}">
      <span class="text-xs text-walnut-400 mb-0.5">${m.sender === 'peiya' ? pEsc(CareModel.me() || '我') : 'AI 助理'}</span>
      <div class="p-2.5 rounded-2xl max-w-[85%] text-xs whitespace-pre-line ${m.sender === 'peiya' ? 'bg-plum-600 text-white' : 'bg-white border border-plum-100 text-walnut-800'}${m.pending ? ' animate-pulse text-walnut-400' : ''}">${escHtml(m.text)}</div>
      ${m.real && m.sender === 'ai' ? `<div class="flex items-center gap-2 mt-1 text-xs text-walnut-400">
        <span>僅供參考，非醫療建議</span>
        <button type="button" onclick="teachAiFromAnswer(${i})" class="font-bold text-plum-600 hover:text-plum-800 underline underline-offset-2">這個回答不對，教它</button>
      </div>` : ''}
    </div>`).join('');
  const box = document.getElementById("aiChatContainer");
  box.scrollTop = box.scrollHeight;
}

// 點預設問題，直接幫你送出
function askAiPreset(q) {
  document.getElementById("aiChatInput").value = q;
  sendAiChatMessage();
}

// AI 訓練：培雅加的「關鍵字 → 回覆」，對話時先比對這裡；case＝只適用這位個案，general＝通用護理知識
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
              ${(r.trigger || "").split(',').filter(k => k.trim()).map(k => `<span class="text-xs font-bold bg-plum-600 text-white px-1.5 py-0.5 rounded-full">${escHtml(k.trim())}</span>`).join('')}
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
  if (!response) { showToast("請輸入要教 AI 的內容"); return; }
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
  showToast("已教給 AI，之後回答會參考這則內容");
}

// 目前正在修改的 AI 規則（沒有就是新增模式）
let aiRuleEditingId = null;

// 把一條 AI 規則帶回上面的表單來修改
function editAiTrainingRule(id) {
  const r = CareMasterDB.aiTrainingRules.find(x => x.id === id);
  if (!r) return;
  aiRuleEditingId = id;
  document.getElementById("newAiRuleTrigger").value = r.trigger || "";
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

// 匯出「通用護理知識」，可以直接複製給新來的護理師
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
    `${i + 1}. ${r.trigger ? `【${r.trigger.split(',').map(k => k.trim()).filter(Boolean).join('、')}】\n` : ''}${r.response}`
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
    (r.trigger || "").split(',').map(k => k.trim()).filter(Boolean).some(k => question.includes(k))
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

// 有登入雲端就用真的 AI（Supabase 的 ai-ask 函式），沒登入的示範模式還是用上面的規則回答
function useRealAi() {
  return !!(window.Cloud && Cloud.sb && Cloud.patient && Cloud.patient.id);
}

// 錯誤代碼換成看得懂的話
const AI_ERROR_TEXT = {
  rate_limited: "這一小時問太多次了，請稍後再問。",
  too_long: "問題太長了，請精簡到 500 字以內。",
  not_configured: "AI 還沒設定好（後台還沒放金鑰），先用規則回答：",
  forbidden: "這個帳號沒有使用 AI 的權限。",
  login: "登入已過期，請重新登入。",
  busy: "AI 目前太忙，或今天的免費額度用完了，先用規則回答：",
  bad_key: "AI 金鑰有問題，請培雅到 Supabase 檢查金鑰。"
};

// 呼叫後端的 AI，回傳 { answer } 或 { error }；history 是前面幾輪的對話
async function askRealAi(question, history) {
  try {
    const { data, error } = await Cloud.sb.functions.invoke("ai-ask", {
      body: { patient_id: Cloud.patient.id, question, history }
    });
    if (!error) return data && data.answer ? { answer: data.answer } : { error: "ai_error" };
    if (error.name === "FunctionsFetchError") return { error: "network" };
    let code = "ai_error";
    try { const b = await error.context.json(); if (b && b.error) code = b.error; } catch (e) {}
    return { error: code };
  } catch (e) {
    return { error: "network" };
  }
}

// 送出問題給 AI 助理
async function sendAiChatMessage() {
  const ipt = document.getElementById("aiChatInput");
  const val = ipt.value.trim();
  if (!val) return;
  if (aiChatHistory.some(m => m.pending)) { showToast("AI 還在回答上一題"); return; }
  ipt.value = "";

  if (!useRealAi()) {
    aiChatHistory.push({ sender: 'peiya', text: val });
    renderAiChat();
    setTimeout(() => {
      aiChatHistory.push({ sender: 'ai', text: generateAiResponse(val) });
      renderAiChat();
    }, 500);
    return;
  }

  // 只帶這次登入後真的問過的對話，示範對話不算
  const history = aiChatHistory.filter(m => m.real).slice(-6)
    .map(m => ({ role: m.sender === "peiya" ? "user" : "assistant", text: m.text }));
  const q = { sender: 'peiya', text: val, real: true };
  const wait = { sender: 'ai', text: "思考中…", pending: true };
  aiChatHistory.push(q, wait);
  renderAiChat();
  const res = await askRealAi(val, history);
  const i = aiChatHistory.indexOf(wait);
  let msg;
  if (res.answer) {
    msg = { sender: 'ai', text: res.answer, real: true, question: val };
  } else {
    q.real = false;   // 沒回答成功的題目不要帶進下一次的對話
    const head = AI_ERROR_TEXT[res.error] || (res.error === "network" ? "網路連不上 AI，先用規則回答：" : "AI 暫時沒辦法回答，先用規則回答：");
    const fallback = /：$/.test(head) ? "\n" + generateAiResponse(val) : "";
    msg = { sender: 'ai', text: head + fallback };
  }
  if (i >= 0) aiChatHistory.splice(i, 1, msg); else aiChatHistory.push(msg);
  renderAiChat();
}

// AI 答錯時按「教它」：把問題帶到上面的訓練表單，培雅寫正確內容後存起來，下次 AI 就會參考
function teachAiFromAnswer(idx) {
  const m = aiChatHistory[idx];
  if (!m) return;
  cancelAiRuleEdit();
  const trig = document.getElementById("newAiRuleTrigger");
  const resp = document.getElementById("newAiRuleResponse");
  trig.value = "";
  resp.value = `問「${m.question || ""}」時，正確的是：`;
  const card = document.getElementById("aiRulesCard");
  if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
  setTimeout(() => { resp.focus(); resp.setSelectionRange(resp.value.length, resp.value.length); }, 300);
}
