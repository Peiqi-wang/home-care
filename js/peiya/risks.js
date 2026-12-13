/* 培雅端｜風險提醒與血糖分析
 *
 * 依實際紀錄算出異常：生命徵象超出範圍、血糖偏高、脫水、傷口未癒合…，排出風險等級。
 * 血糖分析圖也在這裡。
 */

/* ==================================================================
   4.(C) 風險提醒（依即時資料動態計算，不是寫死文字）／ 8. 異常數據提醒
   ================================================================== */
const riskLevelMeta = {
  warn: { bg: 'bg-amber-50', border: 'border-amber-200', tag: 'bg-amber-500' },
  ok:   { bg: 'bg-honey-50', border: 'border-honey-200', tag: 'bg-honey-500' },
  danger: { bg: 'bg-red-50', border: 'border-red-200', tag: 'bg-red-500' }
};

// 系統示範用安全範圍（體溫／脈搏／呼吸依規格書第12項數值範圍；SpO2／血壓／血糖為臨床常見警戒值示範）
const VITAL_THRESHOLDS = {
  bt:     { warnMin: 37.5, dangerMax: 39.0, sysMin: 35, sysMax: 40, unit: '°C', label: '體溫' },
  pulse:  { sysMin: 50, sysMax: 120, unit: '次/分', label: '脈搏' },
  resp:   { sysMin: 10, sysMax: 40, unit: '次/分', label: '呼吸' },
  spo2:   { warnBelow: 95, dangerBelow: 90, unit: '%', label: 'SpO₂ 血氧' },
  bp:     { warnAbove: 140, dangerAbove: 160, warnBelow: 90, unit: 'mmHg', label: '收縮壓 BP' },
  sugar:  { warnAbove: 140, dangerAbove: 180, dangerBelow: 70, unit: 'mg/dL', label: '血糖 GLU-AC' }
};

// 掃描今日「數據圖表」的每一筆量測值，找出超出安全範圍者 → 供通知中心 + 持續提醒引擎使用
function computeAbnormalReadings() {
  const cd = CareMasterDB.chartData;
  const items = [];
  // 加一則警示
  const push = (level, icon, title, body, key) => items.push({ level, icon, title, body, key: `abn-${key}` });

  cd.hours.forEach((hourLabel, idx) => {
    const bt = cd.bt[idx];
    if (bt != null) {
      if (bt >= VITAL_THRESHOLDS.bt.dangerMax) push('danger', 'thermometer', `體溫過高：${hourLabel} 測得 ${bt}°C`, `超出安全範圍（正常 ${VITAL_THRESHOLDS.bt.sysMin}–${VITAL_THRESHOLDS.bt.sysMax}°C），建議留意感染或發炎徵象`, `bt-${idx}`);
      else if (bt >= VITAL_THRESHOLDS.bt.warnMin) push('warn', 'thermometer', `體溫偏高：${hourLabel} 測得 ${bt}°C`, `略高於一般體溫，建議持續觀察`, `bt-${idx}`);
    }
    const spo2 = cd.spo2[idx];
    if (spo2 != null) {
      if (spo2 < VITAL_THRESHOLDS.spo2.dangerBelow) push('danger', 'wind', `血氧過低：${hourLabel} 測得 ${spo2}%`, `低於 ${VITAL_THRESHOLDS.spo2.dangerBelow}%，建議立即評估是否需供氧或就醫`, `spo2-${idx}`);
      else if (spo2 < VITAL_THRESHOLDS.spo2.warnBelow) push('warn', 'wind', `血氧偏低：${hourLabel} 測得 ${spo2}%`, `低於 ${VITAL_THRESHOLDS.spo2.warnBelow}%，建議持續監測`, `spo2-${idx}`);
    }
    const bp = cd.bpSystolic[idx];
    if (bp != null) {
      if (bp >= VITAL_THRESHOLDS.bp.dangerAbove) push('danger', 'heart-pulse', `血壓過高：${hourLabel} 收縮壓 ${bp}`, `超過 ${VITAL_THRESHOLDS.bp.dangerAbove} mmHg，建議儘速評估`, `bp-${idx}`);
      else if (bp >= VITAL_THRESHOLDS.bp.warnAbove) push('warn', 'heart-pulse', `血壓偏高：${hourLabel} 收縮壓 ${bp}`, `超過 ${VITAL_THRESHOLDS.bp.warnAbove} mmHg，建議留意`, `bp-${idx}`);
      else if (bp < VITAL_THRESHOLDS.bp.warnBelow) push('warn', 'heart-pulse', `血壓偏低：${hourLabel} 收縮壓 ${bp}`, `低於 ${VITAL_THRESHOLDS.bp.warnBelow} mmHg，建議留意`, `bp-${idx}`);
    }
    const sugar = cd.sugar[idx];
    if (sugar != null) {
      if (sugar >= VITAL_THRESHOLDS.sugar.dangerAbove) push('danger', 'droplets', `血糖過高：${hourLabel} 測得 ${sugar}`, `超過 ${VITAL_THRESHOLDS.sugar.dangerAbove} mg/dL，建議依醫囑處置並持續追蹤`, `sugar-${idx}`);
      else if (sugar <= VITAL_THRESHOLDS.sugar.dangerBelow) push('danger', 'droplets', `血糖過低：${hourLabel} 測得 ${sugar}`, `低於 ${VITAL_THRESHOLDS.sugar.dangerBelow} mg/dL，有低血糖風險，建議立即處理`, `sugar-${idx}`);
      else if (sugar >= VITAL_THRESHOLDS.sugar.warnAbove) push('warn', 'droplets', `血糖偏高：${hourLabel} 測得 ${sugar}`, `超過 ${VITAL_THRESHOLDS.sugar.warnAbove} mg/dL，建議持續追蹤`, `sugar-${idx}`);
    }
    const pulse = cd.pulse[idx];
    if (pulse != null && (pulse < VITAL_THRESHOLDS.pulse.sysMin || pulse > VITAL_THRESHOLDS.pulse.sysMax)) {
      push('warn', 'heart-pulse', `脈搏異常：${hourLabel} 測得 ${pulse}`, `超出安全範圍（${VITAL_THRESHOLDS.pulse.sysMin}–${VITAL_THRESHOLDS.pulse.sysMax} 次/分）`, `pulse-${idx}`);
    }
    const resp = cd.resp[idx];
    if (resp != null && (resp < VITAL_THRESHOLDS.resp.sysMin || resp > VITAL_THRESHOLDS.resp.sysMax)) {
      push('warn', 'wind', `呼吸異常：${hourLabel} 測得 ${resp}`, `超出安全範圍（${VITAL_THRESHOLDS.resp.sysMin}–${VITAL_THRESHOLDS.resp.sysMax} 次/分）`, `resp-${idx}`);
    }
  });
  return items;
}

// 風險提醒：和首頁「AI 風險預警」同一套算法（js/shared/care-model.js），只是換成卡片樣式
//   高 → danger、中高／中 → warn、低 → ok
function computeRiskAlerts() {
  return CareModel.risks(0).risks.map(r => ({
    level: r.level === "高" ? "danger" : (r.level === "低" ? "ok" : "warn"),
    icon: r.icon,
    title: `${r.name}：${r.level === "低" ? "暫無明顯異常" : r.level === "高" ? "建議注意" : "建議留意"}`,
    body: r.why,
    key: `risk-${r.key}`
  }));
}

// 畫風險警示卡片，可以限制只顯示幾張
function renderRiskCards(containerId, limit) {
  const all = computeRiskAlerts();
  const items = limit ? all.slice(0, limit) : all;
  const box = document.getElementById(containerId);
  if (!box) return;
  box.innerHTML = items.map(r => {
    const meta = riskLevelMeta[r.level];
    return `
    <div class="p-3 rounded-xl border ${meta.bg} ${meta.border} flex items-start gap-2.5">
      <span class="flex-shrink-0">${UiIcon.html(r.icon, "w-4 h-4")}</span>
      <div class="min-w-0">
        <p class="text-xs font-bold text-walnut-800">${escHtml(r.title)}</p>
        <p class="text-xs text-walnut-500 leading-snug mt-0.5">${escHtml(r.body)}</p>
      </div>
    </div>`;
  }).join('');
}
// 風險頁和總覽頁各畫一份
function renderRiskAlerts() { renderRiskCards("riskAlertContainer"); }
function renderRiskPreview() { if (document.getElementById("overviewRiskList")) renderRiskCards("overviewRiskList", 2); }

// 血糖分析：可選時間區間；「今日」看每小時，其他區間看每天平均
let glucoseRange = null, glucoseChartInstance = null;
function renderGlucoseAnalysis() {
  if (!glucoseRange) {
    if (!window.__gluPicker) window.__gluPicker = CareModel.rangePicker("glucoseRangePicker", {
      presets: ["day", "7", "30", "90", "180", "custom"], value: "day",
      onChange: r => { glucoseRange = r; renderGlucoseAnalysis(); }
    });
    return;
  }
  const r = glucoseRange;
  const hourly = r.key === "day" && r.end === getTodayDateStr();
  let labels, sugar, insulin;
  if (hourly) {
    const cd = CareMasterDB.chartData;
    labels = cd.hours; sugar = cd.sugar; insulin = cd.insulin;
  } else {
    const days = CareModel.range(r.start, r.end);
    labels = days.map(d => d.label); sugar = days.map(d => d.sugar); insulin = days.map(d => d.insulin);
  }
  if (glucoseChartInstance) { glucoseChartInstance.destroy(); glucoseChartInstance = null; }
  glucoseChartInstance = new Chart(document.getElementById("glucoseChart").getContext("2d"), {
    type: 'line',
    data: { labels, datasets: [
      { label: hourly ? '血糖 GLU-AC' : '血糖（每日平均）', data: sugar, borderColor: '#9C5768', backgroundColor: 'rgba(156,87,104,.12)', fill: true, tension: 0.3, spanGaps: true, pointRadius: labels.length > 31 ? 0 : 3, yAxisID: 'y' },
      { label: hourly ? '胰島素 (U)' : '胰島素（每日總量 U）', data: insulin, borderColor: '#B5563F', tension: 0.3, spanGaps: true, pointRadius: labels.length > 31 ? 0 : 3, yAxisID: 'y1' }
    ]},
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: { y: { position: 'left' }, y1: { position: 'right', grid: { drawOnChartArea: false } } }
    }
  });
  const g = CareModel.glucoseSummary(r);
  const box = document.getElementById("glucoseAnalysisBox");
  const title = hourly ? "今日數據摘要" : "區間數據摘要";
  const unitWord = hourly ? "筆" : "天";
  if (!g.has) {
    box.innerHTML = `<p class="font-bold text-walnut-800 mb-1.5">${title}</p><p>${hourly ? "今天還沒有血糖紀錄。" : "這段期間沒有血糖紀錄。"}</p>
      <p class="mt-1">胰島素累積施打：<b>${g.insulin} U</b></p>`;
    return;
  }
  // AI 觀察：只描述實際的數字，不推測沒記錄的事
  const obs = [];
  if (g.low) obs.push(`有 ${g.low} ${unitWord} ≤ 70 mg/dL，請留意低血糖`);
  if (g.high) obs.push(`有 ${g.high} ${unitWord} ≥ 140 mg/dL，最高 ${g.max} mg/dL${g.maxAt ? `（${g.maxAt}）` : ""}`);
  if (!obs.length) obs.push(`${hourly ? "今天的數值" : "每日平均"}都在 70～140 mg/dL 之間`);
  box.innerHTML = `
    <p class="font-bold text-walnut-800 mb-1.5">${title}（${hourly ? `共 ${g.count} 筆` : `${g.count} 天有紀錄，數值為每日平均`}）</p>
    <p>血糖：最高 <b class="text-red-600">${g.max}</b>／最低 <b class="text-honey-700">${g.min}</b>／平均 <b>${g.avg}</b></p>
    <p class="mt-1">胰島素累積施打：<b>${Math.round(g.insulin * 10) / 10} U</b></p>
    <p class="mt-2 pt-2 border-t border-walnut-200 text-walnut-500">AI 觀察：${obs.join("；")}。建議持續依既有醫囑追蹤，不提供劑量建議。</p>`;
}
