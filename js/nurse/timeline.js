/* 護理師端｜上方 24 小時時間軸
 *
 * 畫出 00～23 點的時段按鈕（做完的會變色、有培雅指定的會標記），
 * 點時段就切過去、「現在」按鈕跳回目前時段，手機上可以用手指拖曳左右捲動。
 */

// 1. 24H 時間軸渲染 (00:00 在最前面)
function renderTimeline() {
  const bar = document.getElementById("timelineBar");
  const keepLeft = bar.scrollLeft;   // 重畫按鈕會把捲動位置歸零，先記下來
  bar.innerHTML = "";
  for (let i = 0; i < 24; i++) {
    const hStr = i.toString().padStart(2, "0");
    const isSelected = hStr === activeHour;
    const rec = CareMasterDB.hourlyRecords[hStr];
    const hasPeiya = !!(rec && rec.peiyaNotice);
    const isDone = !!(rec && rec.isCompleted);

    const btn = document.createElement("button");
    btn.id = `btn-timeline-${hStr}`;
    btn.className = `relative flex-shrink-0 px-4 py-2.5 rounded-xl text-xs font-mono font-bold transition-all ${
      isSelected 
        ? 'bg-honey-600 text-white warm-card' 
        : (isDone ? 'bg-honey-100 text-honey-800 border border-honey-300 hover:bg-honey-200' : 'bg-white text-walnut-600 border border-walnut-300 hover:bg-walnut-100')
    }`;
    btn.innerHTML = `${hStr}:00` + (hasPeiya ? `<span class="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-plum-600 border-2 ${isSelected ? 'border-honey-600' : 'border-white'} shadow-sm"></span>` : '');
    btn.title = hasPeiya ? `${hStr}:00 · 有培雅指定任務` : (isDone ? `${hStr}:00 · 已有紀錄` : `${hStr}:00`);
    btn.onclick = () => {
      activeHour = hStr;
      renderTimeline();
      loadHourData(hStr);
      scrollButtonIntoView(btn);
      document.getElementById("hourJumpSelect").value = hStr;
    };
    bar.appendChild(btn);
  }
  bar.scrollLeft = keepLeft;
  if (timelineNeedsCenter) centerActiveHour(false);
}

// 時間軸還沒在畫面上對準過選取的時段（頁面剛打開、或時間軸那頁還沒顯示）
let timelineNeedsCenter = true;

// 把選取的時段捲到時間軸正中間；時間軸看不到（在別頁）就等下次顯示再對準
function centerActiveHour(smooth) {
  const bar = document.getElementById("timelineBar");
  const btn = document.getElementById(`btn-timeline-${activeHour}`);
  if (!bar || !btn || bar.clientWidth === 0) { timelineNeedsCenter = true; return; }
  // 用 offsetLeft 算（不受頁面淡入動畫的縮放／位移影響）
  const btnLeft = btn.offsetParent === bar ? btn.offsetLeft : btn.offsetLeft - bar.offsetLeft;
  const left = btnLeft - (bar.clientWidth - btn.offsetWidth) / 2;
  bar.scrollTo({ left: Math.max(0, left), behavior: smooth ? "smooth" : "instant" });
  timelineNeedsCenter = false;
}

// 快速跳轉下拉選單 (不用滑動找時段)
function renderHourJumpSelect() {
  const sel = document.getElementById("hourJumpSelect");
  sel.innerHTML = "";
  for (let i = 0; i < 24; i++) {
    const hStr = i.toString().padStart(2, "0");
    const rec = CareMasterDB.hourlyRecords[hStr];
    const tagBits = [];
    if (rec && rec.peiyaNotice) tagBits.push("★培雅");
    if (rec && rec.isCompleted) tagBits.push("已記錄");
    const opt = document.createElement("option");
    opt.value = hStr;
    opt.innerText = `${hStr}:00${tagBits.length ? ' · ' + tagBits.join('/') : ''}`;
    sel.appendChild(opt);
  }
  sel.value = activeHour;
}

// 跳到某個時段
function jumpToHour(h) {
  activeHour = h;
  renderTimeline();
  loadHourData(h);
  const btn = document.getElementById(`btn-timeline-${h}`);
  if (btn) scrollButtonIntoView(btn);
  const sel = document.getElementById("hourJumpSelect");
  if (sel) sel.value = h;
}

// 跳回現在這個小時
function jumpToNow() {
  const now = new Date();
  const h = now.getHours().toString().padStart(2, "0");
  jumpToHour(h);
  showToast(`已跳到現在時段 ${h}:00`);
}

// 時間軸左右捲
function scrollTimeline(offset) {
  const bar = document.getElementById("timelineBar");
  bar.scrollBy({ left: offset, behavior: 'smooth' });
}

// 把按鈕捲到看得到的地方
function scrollButtonIntoView(btn) {
  centerActiveHour(true);
}

// 時間軸可以用滑鼠拖著左右拉；螢幕寬度改變（手機轉向）時重新對準選取的時段
function initTimelineDrag() {
  const slider = document.getElementById('timelineBar');
  let lastW = 0;
  if (window.ResizeObserver) new ResizeObserver(() => {
    if (slider.clientWidth && slider.clientWidth !== lastW) { lastW = slider.clientWidth; centerActiveHour(false); }
  }).observe(slider);
  let isDown = false;
  let startX, scrollLeft;

  slider.addEventListener('mousedown', (e) => {
    isDown = true;
    startX = e.pageX - slider.offsetLeft;
    scrollLeft = slider.scrollLeft;
  });
  slider.addEventListener('mouseleave', () => { isDown = false; });
  slider.addEventListener('mouseup', () => { isDown = false; });
  slider.addEventListener('mousemove', (e) => {
    if (!isDown) return;
    e.preventDefault();
    const x = e.pageX - slider.offsetLeft;
    const walk = (x - startX) * 1.5;
    slider.scrollLeft = scrollLeft - walk;
  });
}

// 培雅指定提示條的兩種視覺權重：有指定＝原本紫色醒目樣式；無指定＝中性淺灰低權重樣式
const PEIYA_NOTICE_CLASS_ON  = "bg-plum-50 border-l-4 border-plum-500 border-y border-r border-plum-200 rounded-2xl p-3.5 flex items-center justify-between transition-all warm-card";
const PEIYA_NOTICE_CLASS_OFF = "bg-walnut-50/60 border border-walnut-200 rounded-2xl px-3.5 py-2 flex items-center justify-between transition-all";
