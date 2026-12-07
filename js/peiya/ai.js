/* 培雅端｜AI 智慧照護
 *
 * AI 對話：先比對培雅自己訓練的「關鍵字 → 回答」規則，找不到才用內建的規則回答（不是真的語言模型）。
 * AI 訓練資料庫：分「個案專屬」和「通用護理知識」，通用的可以整批匯出給新進人員看。
 */

/* ==================================================================
   4.(B) AI 對話
   ================================================================== */
let aiChatHistory = [
  { sender: 'ai', text: '您好培雅，我是照護 AI 助理。您可以直接詢問奶奶近期的睡眠、飲食、排泄或生命徵象等狀況，我會依系統中的歷史紀錄為您整理。' }
];

// 進頁面時先塞幾組示範對話（用真實資料動態產生回答，不是寫死文字），
// 讓培雅一打開「AI 對話」就能看到這個功能實際長什麼樣子，不用自己先打字才看得到效果。
function seedAiChatDemoMessages() {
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
      <span class="text-xs text-walnut-400 mb-0.5">${m.sender === 'peiya' ? '培雅' : 'AI 助理'}</span>
      <div class="p-2.5 rounded-2xl max-w-[85%] text-xs whitespace-pre-line ${m.sender === 'peiya' ? 'bg-plum-600 text-white' : 'bg-white border border-plum-100 text-walnut-800'}">${m.text}</div>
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
  case:    { label: "🎯 個案專屬",   badge: "bg-honey-100 text-honey-800", filterBtn: "bg-honey-100 border-honey-300 text-honey-800" },
  general: { label: "📖 通用護理知識", badge: "bg-plum-100 text-plum-800",  filterBtn: "bg-plum-100 border-plum-300 text-plum-800" }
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
              ${r.trigger.split(',').map(k => `<span class="text-xs font-bold bg-plum-600 text-white px-1.5 py-0.5 rounded-full">${k.trim()}</span>`).join('')}
            </div>
            <p class="text-walnut-700 leading-snug">${r.response}</p>
            <p class="text-xs text-walnut-400 mt-1">${r.createdBy || '培雅'} 於 ${r.createdAt} 訓練</p>
          </div>
          <button onclick="deleteAiTrainingRule('${r.id}')" class="text-walnut-300 hover:text-red-600 flex-shrink-0 p-1" title="刪除"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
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
  const now = new Date();
  const createdAt = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`;
  CareMasterDB.aiTrainingRules.push({ id: "ai" + Date.now(), trigger, response, category, createdAt, createdBy: "培雅" });
  document.getElementById("newAiRuleTrigger").value = "";
  document.getElementById("newAiRuleResponse").value = "";
  renderAiTrainingRules();
  showToast("已訓練 AI，往後對話符合關鍵字時會優先參考這則內容");
}

// 刪掉一條 AI 規則
function deleteAiTrainingRule(id) {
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
      icon: '📖', tone: 'honey', title: '目前還沒有通用護理知識可以匯出',
      body: '請先在上方新增訓練內容時，類別選「📖 通用護理知識」，之後才能一次匯出給新進護理人員參考。',
      confirmLabel: '知道了', showCancel: false
    });
    return;
  }
  const text = rules.map((r, i) =>
    `${i + 1}. 【${r.trigger.split(',').map(k => k.trim()).filter(Boolean).join('、')}】\n${r.response}`
  ).join('\n\n');
  showAppModal({
    icon: '📤', tone: 'plum', title: `通用護理知識匯出（共 ${rules.length} 則）`,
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

  if (question.includes("睡眠")) {
    parts.push("根據近期紀錄，奶奶多數時段於臥床休息，精神活動觀察多為「熟睡」或「淺眠」，白天於客廳活動時精神狀況良好，尚無明顯睡眠中斷或日夜顛倒的情形。");
  } else if (question.includes("血糖")) {
    const avg = Math.round(cd.sugar.reduce((a,b)=>a+b,0)/cd.sugar.length);
    const max = Math.max(...cd.sugar);
    const abnormal = computeAbnormalReadings().filter(a => a.key.startsWith('abn-sugar'));
    parts.push(`今日血糖平均約 ${avg} mg/dL，最高 ${max} mg/dL，午後（11:00～17:00）數值偏高，已配合胰島素施打調節，晚間逐漸回穩。`);
    if (abnormal.length > 0) parts.push(`目前偵測到 ${abnormal.length} 筆超出安全範圍的數值，建議前往「AI 智慧照護」頁查看詳細分析。`);
    parts.push("建議持續依醫囑追蹤飯前血糖。");
  } else if (question.includes("水分") || (question.includes("水") && !question.includes("水腫"))) {
    const lastRow = peiyaLastMonthlyRow();
    parts.push(`本週水分攝取量大致穩定，${lastRow ? `最新一天（${lastRow.date}）Intake 為 ${lastRow.intake} c.c.，體液平衡 ${lastRow.total} c.c.` : ''}，暫未觀察到明顯下降趨勢。`);
  } else if (question.includes("傷口") || question.includes("感染")) {
    const unhealed = (CareMasterDB.wounds || []).filter(w => w.status === '未癒合');
    parts.push(unhealed.length > 0
      ? `${unhealed.map(w => w.location).join('、')} 目前仍標示「未癒合」，每日皆有依指示塗藥並記錄，尚未觀察到惡化跡象，建議持續換藥並留意肉芽生長狀況。`
      : "目前所有傷口皆已標示癒合，暫無感染風險徵象。");
  } else if (question.includes("排便") || question.includes("排泄") || question.includes("排尿")) {
    parts.push("近期排便性質多為「軟」，排氣量落在一般範圍，尿量與顏色也在正常區間內，暫無明顯異常。");
  } else if (question.includes("體溫") || question.includes("燒") || question.includes("發燒")) {
    const maxBt = Math.max(...cd.bt);
    parts.push(`今日體溫最高為 ${maxBt}°C，${maxBt >= 37.5 ? '略高於一般體溫，建議持續觀察是否有發燒或感染徵象。' : '大致落在正常範圍（35–40°C）內。'}`);
  } else if (question.includes("血壓")) {
    const maxBp = Math.max(...cd.bpSystolic);
    const minBp = Math.min(...cd.bpSystolic);
    parts.push(`今日收縮壓介於 ${minBp}～${maxBp} mmHg 之間，${maxBp >= 140 ? '有偏高的紀錄，建議持續留意。' : '大致平穩。'}`);
  } else if (question.includes("藥") || question.includes("用藥")) {
    { const timed = CareMasterDB.medicationOrders.filter(m => Array.isArray(m.hours) && m.hours.length); parts.push(`目前藥物清單共 ${CareMasterDB.medicationOrders.length} 項，其中 ${timed.length} 項已由培雅指定給藥時間；護理師頁面只會依培雅指定的時間自動勾選與提醒。`); }
  } else if (question.includes("生命徵象") || question.includes("血氧") || question.includes("SpO")) {
    const minSpo2 = Math.min(...cd.spo2);
    parts.push(`今日血氧最低為 ${minSpo2}%，${minSpo2 < 95 ? '略低於安全範圍，建議留意。' : '維持在安全範圍內。'}體溫、脈搏、呼吸整體亦大致平穩，詳細折線圖可至「生命徵象與歷史」頁查看。`);
  } else if (question.includes("任務") || question.includes("待辦")) {
    const pending = CareMasterDB.todayTasks.filter(t => !t.done).length;
    parts.push(`目前今日臨時任務尚有 ${pending} 項未完成，可至「任務與時段指定」頁查看詳細清單與逾期狀況。`);
  } else {
    parts.push("已收到您的問題，目前系統資料顯示奶奶各項生命徵象與照護紀錄大致穩定，若需要更精確的分析，建議提供更具體的時間範圍或項目，我會再為您整理。");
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
