/* 護理師端｜匯出返診報告
 *
 * 選好起迄日期（預設帶入總表目前的區間）後，開一個新分頁產生給醫師看的摘要報告，
 * 裡面有生命徵象圖表、體液平衡表、用藥與傷口狀況，可以直接列印或存成 PDF。
 */

// 醫院端資料匯出：產生一份精簡的醫師摘要報表（開新分頁，可直接列印/另存 PDF）
// 匯出前先選時間區間：本日／本週／本月，選好才真正產生報表
function openExportRangeModal(preset) {
  document.getElementById("appModalWrap").innerHTML = `
    <div class="fixed inset-0 z-[70] flex items-start justify-center pt-16 sm:pt-24 px-4 bg-walnut-900/40 backdrop-blur-[2px]" id="exportRangeOverlay">
      <div class="w-full max-w-sm bg-white rounded-2xl warm-card-lg overflow-hidden fade-anim">
        <div class="bg-gradient-to-br from-honey-600 to-honey-700 text-white p-4 flex items-center gap-2.5">
          <span class="w-9 h-9 rounded-2xl bg-white/20 flex items-center justify-center flex-shrink-0"><i data-lucide="file-text" class="w-5 h-5"></i></span>
          <p class="font-bold text-sm leading-snug">匯出生理數值摘要報表</p>
        </div>
        <div class="p-4 space-y-3">
          <p class="text-xs text-walnut-600">請選擇報表要呈現的時間區間：</p>
          <div>
            <span class="text-xs text-walnut-500 font-bold block">開始日期</span>
            <input type="date" id="exportRangeStart" value="${preset ? preset.start : ""}" max="${getTodayDateStr()}" class="w-full mt-1 p-2 border border-walnut-300 rounded-xl font-mono text-sm focus:outline-none">
          </div>
          <div>
            <span class="text-xs text-walnut-500 font-bold block">結束日期</span>
            <input type="date" id="exportRangeEnd" value="${preset ? preset.end : ""}" max="${getTodayDateStr()}" class="w-full mt-1 p-2 border border-walnut-300 rounded-xl font-mono text-sm focus:outline-none">
          </div>
          <p id="exportRangeHint" class="text-xs text-red-600 font-bold"></p>
          <button onclick="submitExportRange()" class="w-full bg-honey-600 hover:bg-honey-700 text-white text-xs font-bold py-2.5 rounded-xl transition-all">匯出報表</button>
        </div>
        <div class="p-3 border-t border-walnut-100">
          <button onclick="closeExportRangeModal()" class="w-full bg-walnut-100 hover:bg-walnut-200 text-walnut-700 text-xs font-bold py-2.5 rounded-xl transition-all">取消</button>
        </div>
      </div>
    </div>`;
}

// 關掉選匯出區間的視窗
function closeExportRangeModal() {
  document.getElementById("appModalWrap").innerHTML = "";
}

// 匯出前的日期檢查：兩個欄位都必填，且開始日期不可晚於結束日期；未通過就不產生報表
async function submitExportRange() {
  const startEl = document.getElementById("exportRangeStart");
  const endEl = document.getElementById("exportRangeEnd");
  const hint = document.getElementById("exportRangeHint");
  const start = startEl ? startEl.value : "";
  const end = endEl ? endEl.value : "";
  if (!start || !end) {
    if (hint) hint.innerText = "請選擇開始與結束日期";
    showToast("請選擇開始與結束日期");
    return;
  }
  if (chartParseDate(start) > chartParseDate(end)) {
    if (hint) hint.innerText = "開始日期不可晚於結束日期";
    showToast("開始日期不可晚於結束日期");
    return;
  }
  if (hint) hint.innerText = "";
  // 先開分頁（瀏覽器只允許在點擊當下開新視窗），資料補抓完再寫進去
  const win = window.open("", "_blank");
  closeExportRangeModal();
  await CareModel.ensureRange(start);
  exportDoctorReport(start, end, win);
}

// 在畫面外用一張暫時的 canvas 依指定時間區間畫圖、輸出成圖片，畫完就銷毀
// 不用畫面上「數據圖表」頁籤那兩張現成的圖，因為那兩張目前顯示的區間不一定跟報表要的一樣
function renderOffscreenChart(kind, d) {
  const canvas = document.createElement('canvas');
  canvas.width = 700;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  const datasets = kind === 'vitals'
    ? [
        { label: '體溫 BT (°C)', data: d.bt, borderColor: '#C1594A', tension: 0.3 },
        { label: '心率 Pulse (次/分)', data: d.pulse, borderColor: '#AD6A24', tension: 0.3 },
        { label: '呼吸 Resp (次/分)', data: d.resp, borderColor: '#5B7B8A', tension: 0.3 }
      ]
    : [
        { label: '血糖 (mg/dL)', data: d.sugar, borderColor: '#9C5768', tension: 0.3 },
        { label: '血氧 SpO2 (%)', data: d.spo2, borderColor: '#5B8A73', tension: 0.3 },
        { label: 'BP 收縮壓 (mmHg)', data: d.bpSystolic, borderColor: '#DE9A44', tension: 0.3 },
        { label: 'BP 舒張壓 (mmHg)', data: d.bpDiastolic, borderColor: '#C08A5A', borderDash: [5, 4], tension: 0.3 },
        { label: '胰島素 (U)', data: d.insulin, borderColor: '#B5563F', tension: 0.3 }
      ];
  const chart = new Chart(ctx, {
    type: 'line',
    data: { labels: d.labels, datasets },
    options: { responsive: false, animation: false }
  });
  const dataUrl = canvas.toDataURL('image/png');
  chart.destroy();
  return dataUrl;
}

// 依使用者選擇的起迄日期產生報表（不再使用本日／本週／本月的固定天數）
function exportDoctorReport(startDate, endDate, win) {
  if (!startDate || !endDate) { showToast('請選擇開始與結束日期'); return; }
  const rangeLabel = `${startDate} ～ ${endDate}`;
  const p = CareMasterDB.patient;
  const now = new Date();
  const nowStr = `${now.getFullYear()}/${(now.getMonth()+1).toString().padStart(2,'0')}/${now.getDate().toString().padStart(2,'0')} ${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`;

  // 圖表資料沿用既有的 buildHistorySeries()，只取區間內實際存在的紀錄，不另建第二套歷史資料
  const d = buildHistorySeries(startDate, endDate);
  const lastIdx = d.labels.length - 1;
  const hasData = lastIdx >= 0;
  // 取最後一筆數值，沒有就空白
  const val = (arr, suffix = '') => hasData && arr[lastIdx] !== null && arr[lastIdx] !== undefined ? `${arr[lastIdx]}${suffix}` : '—';

  // 體液平衡表：依實際日期篩選每月總表的列，不再用固定天數 slice
  const recentRows = CareModel.range(startDate, endDate).filter(CareModel.hasIO).map(r => Object.assign({}, r, { date: r.label }));

  // 報表是 HTML，文字要先轉義
  const esc = (s) => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

  // 用選定時間區間的資料重新畫圖（畫面外暫存 canvas），不是直接截取畫面上現有的圖，
  // 這樣報表的圖表才會真的跟著使用者選的區間走，而不是跟著畫面上碰巧顯示的區間
  const vitalsImg = hasData ? renderOffscreenChart('vitals', d) : null;
  const metricsImg = hasData ? renderOffscreenChart('metrics', d) : null;

  const html = `<!DOCTYPE html>
<html lang="zh-TW"><head><meta charset="UTF-8"><title>${esc(p.name)} 生理數值摘要報表 - ${nowStr}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Noto Sans TC', -apple-system, sans-serif; color: #25384A; padding: 32px 40px; max-width: 780px; margin: 0 auto; line-height: 1.6; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { color: #7793B0; font-size: 12px; margin-bottom: 20px; }
  h2 { font-size: 14px; border-left: 4px solid #3B7CA8; padding-left: 8px; margin: 24px 0 10px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #CCDFEF; padding: 5px 8px; text-align: left; }
  th { background: #E6F3FB; font-weight: 700; }
  .chart-box { border: 1px solid #CCDFEF; border-radius: 8px; padding: 10px; }
  .chart-box img { width: 100%; display: block; }
  .chart-empty { font-size: 12px; color: #9FBDD9; text-align: center; padding: 30px 0; }
  .latest-badges { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .badge { background: #F5F9FC; border: 1px solid #CCDFEF; border-radius: 999px; padding: 4px 12px; font-size: 12px; }
  .badge b { color: #264E6B; }
  .no-print { margin-top: 28px; }
  .no-print button { font-size: 13px; padding: 8px 18px; border-radius: 8px; border: none; background: #3B7CA8; color: white; font-weight: 700; cursor: pointer; }
  @media print { .no-print { display: none; } }
</style></head>
<body>
  <h1>${esc(p.name)}　生理數值摘要報表</h1>
  <p class="meta">床號：${esc(p.bed)}　｜　主管：${esc(p.supervisor)}　｜　時間區間：${rangeLabel}　｜　匯出時間：${nowStr}</p>

  <h2>生命徵象趨勢（體溫／脈搏／呼吸）</h2>
  <div class="chart-box">
${vitalsImg ? `<img src="${vitalsImg}" alt="生命徵象趨勢圖">` : `<div class="chart-empty">尚無足夠數據繪製圖表</div>`}
  </div>
  <div class="latest-badges">
<span class="badge">體溫 BT <b>${val(d.bt, '°C')}</b></span>
<span class="badge">脈搏 Pulse <b>${val(d.pulse)}</b> 次/分</span>
<span class="badge">呼吸 Resp <b>${val(d.resp)}</b> 次/分</span>
<span class="badge">最新一筆：${hasData ? esc(d.labels[lastIdx]) : '此區間沒有可用紀錄'}</span>
  </div>

  <h2>其他重要數據趨勢（血糖／SpO2／血壓／胰島素）</h2>
  <div class="chart-box">
${metricsImg ? `<img src="${metricsImg}" alt="其他重要數據趨勢圖">` : `<div class="chart-empty">尚無足夠數據繪製圖表</div>`}
  </div>
  <div class="latest-badges">
<span class="badge">血糖 GLU-AC <b>${val(d.sugar)}</b></span>
<span class="badge">SpO2 <b>${val(d.spo2, '%')}</b></span>
<span class="badge">血壓 BP <b>${hasData ? formatBp(d.bpSystolic[lastIdx], d.bpDiastolic[lastIdx]) : '—'}</b> mmHg</span>
<span class="badge">胰島素 <b>${val(d.insulin, 'U')}</b></span>
  </div>

  <h2>體液平衡（${esc(rangeLabel)}，脫水風險相關）</h2>
  <table>
<tr><th>日期</th><th>Intake</th><th>Output</th><th>平衡</th><th>熱量</th></tr>
${recentRows.length
  ? recentRows.map(r => { const c = calcMonthlyRow(r); return `<tr><td>${esc(r.date)}</td><td>${c.intake}</td><td>${c.output}</td><td>${esc(c.total)}</td><td>${c.calories} kcal</td></tr>`; }).join('')
  : `<tr><td colspan="5">此區間沒有可用紀錄</td></tr>`}
  </table>

  <div class="no-print"><button onclick="window.print()">列印 / 另存為 PDF</button></div>
</body></html>`;

  const reportWindow = win || window.open('', '_blank');
  if (!reportWindow) { showToast('瀏覽器封鎖了新視窗，請允許彈出視窗後再試一次'); return; }
  reportWindow.document.open();
  reportWindow.document.write(html);
  reportWindow.document.close();
  showToast('已產生生理數值摘要報表，可在新分頁列印或另存 PDF');
}
