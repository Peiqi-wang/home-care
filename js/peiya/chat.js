/* 培雅端｜和護理師的聊天室
 *
 * 右下角的對話視窗：顯示訊息、未讀數、送出訊息。登入後訊息存在資料庫，對方傳來會即時出現。
 */

/* ==================================================================
   14. 緊急聊天室 / 對話視窗（培雅視角）
   ================================================================== */
let peiyaChatUnreadCount = 0;

// 把聊天訊息畫出來
function renderPeiyaChatMessages() {
  document.getElementById("peiyaChatMsgContainer").innerHTML = CareMasterDB.chatMessages.map(m => `
    <div class="flex flex-col ${m.sender === 'peiya' ? 'items-end' : 'items-start'}">
      <span class="text-xs text-walnut-400 mb-0.5">${escHtml(m.name)} ${escHtml(m.time)}</span>
      <div class="p-2.5 rounded-2xl max-w-[85%] text-xs ${m.sender === 'peiya' ? 'bg-plum-600 text-white' : 'bg-white border text-walnut-800'}">${escHtml(m.text)}</div>
    </div>`).join('');
  const box = document.getElementById("peiyaChatMsgContainer");
  box.scrollTop = box.scrollHeight;
}

// 聊天室未讀數字
function updatePeiyaChatBadge() {
  const badge = document.getElementById("peiyaChatUnreadBadge");
  if (peiyaChatUnreadCount > 0) { badge.classList.remove("hidden"); badge.innerText = peiyaChatUnreadCount > 9 ? "9+" : peiyaChatUnreadCount; }
  else { badge.classList.add("hidden"); }
  refreshBellBadge();
}

// 打開／收起聊天室
function togglePeiyaChatDrawer() {
  const drawer = document.getElementById("peiyaChatDrawer");
  const willOpen = drawer.classList.contains("hidden");
  drawer.classList.toggle("hidden");
  if (willOpen) {
    CareMasterDB.chatMessages.forEach(m => m.read = true);
    peiyaChatUnreadCount = 0;
    updatePeiyaChatBadge();
    renderPeiyaChatMessages();
  }
}

// 送出一則聊天訊息
function sendPeiyaChatMessage() {
  const ipt = document.getElementById("peiyaChatInput");
  if (!ipt.value.trim()) return;
  const now = new Date();
  CareMasterDB.chatMessages.push({
    sender: "peiya", name: "培雅",
    time: `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`,
    text: ipt.value.trim(), read: true
  });
  ipt.value = "";
  renderPeiyaChatMessages();
}

// 模擬護理師主動傳來緊急訊息，示範未讀數字即時累加＋跳出提醒框
function simulateIncomingNurseMessage(text) {
  const now = new Date();
  CareMasterDB.chatMessages.push({
    sender: "nurse", name: getNurseForNow(),
    time: `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`,
    text, read: false
  });
  const drawerOpen = !document.getElementById("peiyaChatDrawer").classList.contains("hidden");
  if (drawerOpen) {
    CareMasterDB.chatMessages[CareMasterDB.chatMessages.length - 1].read = true;
    renderPeiyaChatMessages();
  } else {
    peiyaChatUnreadCount++;
    updatePeiyaChatBadge();
  }
  refreshOverviewStats();
  renderNotificationFeed("overviewNotifList", 6);
}
