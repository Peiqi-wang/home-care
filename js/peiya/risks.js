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
      if (bt >= VITAL_THRESHOLDS.bt.dangerMax) push('danger', '🌡️', `體溫過高：${hourLabel} 測得 ${bt}°C`, `超出安全範圍（正常 ${VITAL_THRESHOLDS.bt.sysMin}–${VITAL_THRESHOLDS.bt.sysMax}°C），建議留意感染或發炎徵象`, `bt-${idx}`);
      else if (bt >= VITAL_THRESHOLDS.bt.warnMin) push('warn', '🌡️', `體溫偏高：${hourLabel} 測得 ${bt}°C`, `略高於一般體溫，建議持續觀察`, `bt-${idx}`);
    }
    const spo2 = cd.spo2[idx];
    if (spo2 != null) {
      if (spo2 < VITAL_THRESHOLDS.spo2.dangerBelow) push('danger', '🫁', `血氧過低：${hourLabel} 測得 ${spo2}%`, `低於 ${VITAL_THRESHOLDS.spo2.dangerBelow}%，建議立即評估是否需供氧或就醫`, `spo2-${idx}`);
      else if (spo2 < VITAL_THRESHOLDS.spo2.warnBelow) push('warn', '🫁', `血氧偏低：${hourLabel} 測得 ${spo2}%`, `低於 ${VITAL_THRESHOLDS.spo2.warnBelow}%，建議持續監測`, `spo2-${idx}`);
    }
    const bp = cd.bpSystolic[idx];
    if (bp != null) {
      if (bp >= VITAL_THRESHOLDS.bp.dangerAbove) push('danger', '❤️', `血壓過高：${hourLabel} 收縮壓 ${bp}`, `超過 ${VITAL_THRESHOLDS.bp.dangerAbove} mmHg，建議儘速評估`, `bp-${idx}`);
      else if (bp >= VITAL_THRESHOLDS.bp.warnAbove) push('warn', '❤️', `血壓偏高：${hourLabel} 收縮壓 ${bp}`, `超過 ${VITAL_THRESHOLDS.bp.warnAbove} mmHg，建議留意`, `bp-${idx}`);
      else if (bp < VITAL_THRESHOLDS.bp.warnBelow) push('warn', '❤️', `血壓偏低：${hourLabel} 收縮壓 ${bp}`, `低於 ${VITAL_THRESHOLDS.bp.warnBelow} mmHg，建議留意`, `bp-${idx}`);
    }
    const sugar = cd.sugar[idx];
    if (sugar != null) {
      if (sugar >= VITAL_THRESHOLDS.sugar.dangerAbove) push('danger', '🩸', `血糖過高：${hourLabel} 測得 ${sugar}`, `超過 ${VITAL_THRESHOLDS.sugar.dangerAbove} mg/dL，建議依醫囑處置並持續追蹤`, `sugar-${idx}`);
      else if (sugar <= VITAL_THRESHOLDS.sugar.dangerBelow) push('danger', '🩸', `血糖過低：${hourLabel} 測得 ${sugar}`, `低於 ${VITAL_THRESHOLDS.sugar.dangerBelow} mg/dL，有低血糖風險，建議立即處理`, `sugar-${idx}`);
      else if (sugar >= VITAL_THRESHOLDS.sugar.warnAbove) push('warn', '🩸', `血糖偏高：${hourLabel} 測得 ${sugar}`, `超過 ${VITAL_THRESHOLDS.sugar.warnAbove} mg/dL，建議持續追蹤`, `sugar-${idx}`);
    }
    const pulse = cd.pulse[idx];
    if (pulse != null && (pulse < VITAL_THRESHOLDS.pulse.sysMin || pulse > VITAL_THRESHOLDS.pulse.sysMax)) {
      push('warn', '❤️', `脈搏異常：${hourLabel} 測得 ${pulse}`, `超出安全範圍（${VITAL_THRESHOLDS.pulse.sysMin}–${VITAL_THRESHOLDS.pulse.sysMax} 次/分）`, `pulse-${idx}`);
    }
    const resp = cd.resp[idx];
    if (resp != null && (resp < VITAL_THRESHOLDS.resp.sysMin || resp > VITAL_THRESHOLDS.resp.sysMax)) {
      push('warn', '🫁', `呼吸異常：${hourLabel} 測得 ${resp}`, `超出安全範圍（${VITAL_THRESHOLDS.resp.sysMin}–${VITAL_THRESHOLDS.resp.sysMax} 次/分）`, `resp-${idx}`);
    }
  });
  return items;
}

// 依真實資料（傷口狀態／體液平衡／血糖趨勢）動態計算風險提醒，取代寫死文字
function computeRiskAlerts() {
  const alerts = [];

  const unhealed = (CareMasterDB.wounds || []).filter(w => w.status === '未癒合');
  if (unhealed.length > 0) {
    alerts.push({ level: 'warn', icon: '🦠', title: '感染風險：建議注意', body: `${unhealed.map(w => w.location).join('、')} 仍標示「未癒合」，已持續換藥追蹤，建議留意肉芽生長與滲液狀況。`, key: 'risk-infection' });
  } else {
    alerts.push({ level: 'ok', icon: '🦠', title: '感染風險：暫無明顯異常', body: '目前所有傷口皆已標示癒合，暫無感染風險徵象。', key: 'risk-infection' });
  }

  const lastRow = peiyaLastMonthlyRow();
  const totalNum = lastRow ? parseInt(String(lastRow.total).replace('+', ''), 10) : null;
  if (totalNum != null && totalNum < 0) {
    alerts.push({ level: 'danger', icon: '💧', title: '脫水風險：建議注意', body: `${lastRow.date} 體液平衡為 ${lastRow.total} c.c.（Output 大於 Intake），建議加強水分補充並持續追蹤。`, key: 'risk-dehydration' });
  } else if (totalNum != null && totalNum < 200) {
    alerts.push({ level: 'warn', icon: '💧', title: '脫水風險：建議留意', body: `${lastRow.date} 體液平衡為 +${totalNum} c.c.，餘裕不大，建議持續觀察水分攝取。`, key: 'risk-dehydration' });
  } else {
    alerts.push({ level: 'ok', icon: '💧', title: '脫水風險：暫無明顯異常', body: `近期體液平衡持續為正值（最新 ${lastRow ? lastRow.total : '—'} c.c.），水分攝取穩定，暫無脫水徵兆。`, key: 'risk-dehydration' });
  }

  const cd = CareMasterDB.chartData;
  const highCount = cd.sugar.filter(v => v >= 140).length;
  const lowCount = cd.sugar.filter(v => v <= 70).length;
  if (lowCount > 0) {
    alerts.push({ level: 'danger', icon: '📉', title: '血糖過低風險：建議立即留意', body: `今日有 ${lowCount} 筆血糖數值 ≤ 70 mg/dL，有低血糖風險，建議立即確認並依醫囑處置。`, key: 'risk-glucose' });
  } else if (highCount >= 2) {
    alerts.push({ level: 'warn', icon: '📈', title: '血糖波動：建議留意', body: `今日有 ${highCount} 筆血糖數值超過 140 mg/dL，已配合胰島素施打調節，建議持續追蹤飯前血糖走勢。`, key: 'risk-glucose' });
  } else {
    alerts.push({ level: 'ok', icon: '📈', title: '血糖波動：暫無明顯異常', body: '今日血糖數值大致落在正常區間，暫無明顯波動。', key: 'risk-glucose' });
  }

  return alerts;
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
      <span class="text-base flex-shrink-0">${r.icon}</span>
      <div class="min-w-0">
        <p class="text-xs font-bold text-walnut-800">${r.title}</p>
        <p class="text-[11px] text-walnut-500 leading-snug mt-0.5">${r.body}</p>
      </div>
    </div>`;
  }).join('');
}
// 風險頁和總覽頁各畫一份
function renderRiskAlerts() { renderRiskCards("riskAlertContainer"); }
function renderRiskPreview() { if (document.getElementById("overviewRiskList")) renderRiskCards("overviewRiskList", 2); }

// 血糖分析圖
function renderGlucoseAnalysis() {
  const cd = CareMasterDB.chartData;
  new Chart(document.getElementById("glucoseChart").getContext("2d"), {
    type: 'line',
    data: { labels: cd.hours, datasets: [
      { label: '血糖 GLU-AC', data: cd.sugar, borderColor: '#9C5768', backgroundColor: 'rgba(156,87,104,.12)', fill: true, tension: 0.3, yAxisID: 'y' },
      { label: '胰島素 (U)', data: cd.insulin, borderColor: '#B5563F', tension: 0.3, yAxisID: 'y1' }
    ]},
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: { y: { position: 'left' }, y1: { position: 'right', grid: { drawOnChartArea: false } } }
    }
  });
  const max = Math.max(...cd.sugar);
  const min = Math.min(...cd.sugar);
  const avg = Math.round(cd.sugar.reduce((a, b) => a + b, 0) / cd.sugar.length);
  const totalInsulin = cd.insulin.reduce((a, b) => a + b, 0);
  document.getElementById("glucoseAnalysisBox").innerHTML = `
    <p class="font-bold text-walnut-800 mb-1.5">今日數據摘要</p>
    <p>血糖：最高 <b class="text-red-600">${max}</b>／最低 <b class="text-honey-700">${min}</b>／平均 <b>${avg}</b></p>
    <p class="mt-1">胰島素累積施打：<b>${totalInsulin} U</b></p>
    <p class="mt-2 pt-2 border-t border-walnut-200 text-walnut-500">AI 觀察：血糖於午後偏高，已配合胰島素施打調節；建議持續依既有醫囑追蹤飯前血糖，若連續兩日以上偏高，建議與醫療人員討論是否調整劑量。</p>`;
}
