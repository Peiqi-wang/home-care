/* 共用｜臨時待辦（抽血等非固定時間處置）
 *
 * 護理師頁上的「培雅指定」區塊、培雅頁「後台設定 → 臨時指定」都有同一份表單，共用這裡的檢查和新增。
 * 表單欄位 id 用前綴區分：護理師頁是 admin（adminTaskTitle…），培雅頁是 pa（paTaskTitle…）。
 * 新增後放進 CareMasterDB.todayTasks，cloud-sync 會自動存上雲端，兩邊都看得到。
 */
window.TempTask = (function () {
  // 今天的日期（YYYY-MM-DD，本機時間）
  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  // 現在幾點幾分
  function nowHM() {
    const n = new Date();
    return `${String(n.getHours()).padStart(2, "0")}:${String(n.getMinutes()).padStart(2, "0")}`;
  }
  // 跳提示
  function toast(msg) { if (typeof showToast === "function") showToast(msg); else alert(msg); }

  // 讀表單、檢查、加進待辦；成功回傳那筆待辦，不行就跳提示回傳 null
  function add(px) {
    const $ = id => document.getElementById(px + id);
    const title = $("TaskTitle").value.trim();
    const time = $("TaskTime").value;
    const date = $("TaskDate").value || today();
    const urgent = $("TaskUrgent").checked;
    const note = $("TaskNote").value.trim();
    if (!title || !time) { toast("請輸入任務內容與指定時間"); return null; }
    // 不能指定已經過去的日期、時間（今天的話容許 5 分鐘內，例如「現在去做」）
    if (date < today()) { toast("日期已經過了，請選今天或之後"); return null; }
    if (date === today()) {
      const [hh, mm] = time.split(":").map(Number), n = new Date();
      if (hh * 60 + mm < n.getHours() * 60 + n.getMinutes() - 5) { toast("這個時間已經過了，請選現在之後的時間"); return null; }
    }
    const task = { id: "t" + Date.now(), title, time, date, note, done: false, isUrgent: urgent, assignedAt: nowHM(), notified: false };
    CareMasterDB.todayTasks.push(task);
    ["TaskTitle", "TaskTime", "TaskNote"].forEach(id => { $(id).value = ""; });
    $("TaskUrgent").checked = false;
    toast(date === today() ? `已指定任務【${title}】${time}` : `已排定 ${date} ${time}【${title}】`);
    return task;
  }

  // 日期欄：預設今天、不能選過去
  function initDate(px) {
    const d = document.getElementById(px + "TaskDate");
    if (d) { d.min = today(); if (!d.value || d.value < today()) d.value = today(); }
  }

  return { add, initDate, today };
})();
