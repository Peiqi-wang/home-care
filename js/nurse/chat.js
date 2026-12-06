/* 護理師端｜和培雅的聊天室
 *
 * 右下角的聊天抽屜：顯示訊息、未讀數、送出訊息。登入後訊息存在資料庫，對方傳來會即時出現。
 */

function renderChatMessages() {
  document.getElementById("chatMsgContainer").innerHTML = CareMasterDB.chatMessages.map(m => {
    // 培雅調整通知：在聊天室中「顯示」，但正式資料來源是 peiyaAdjustmentHistory
    if (m.sender === 'system') {
      return `<div class="flex justify-center">
        <div class="px-2.5 py-1 rounded-full bg-plum-50 border border-plum-100 text-[10px] text-plum-700 font-bold">${m.time} ${m.text}</div>
      </div>`;
    }
    return `
    <div class="flex flex-col ${m.sender === 'nurse' ? 'items-end' : 'items-start'}">
      <span class="text-[9px] text-walnut-400 mb-0.5">${m.name} ${m.time}</span>
      <div class="p-2.5 rounded-2xl max-w-[85%] text-xs ${m.sender === 'nurse' ? 'bg-honey-600 text-white' : 'bg-white border text-walnut-800'}">${m.text}</div>
    </div>`;
  }).join('');
  const box = document.getElementById("chatMsgContainer");
  box.scrollTop = box.scrollHeight;
}

// ── 未讀訊息計數 (真的會累加，不是寫死) ──
let chatUnreadCount = 0;

// 聊天室未讀數字的小紅點
function updateChatBadge() {
  const badge = document.getElementById("chatUnreadBadge");
  if (!badge) return;
  if (chatUnreadCount > 0) {
    badge.classList.remove("hidden");
    badge.innerText = chatUnreadCount > 9 ? "9+" : chatUnreadCount;
  } else {
    badge.classList.add("hidden");
  }
  refreshReminderBadge();
}

// 打開／收起聊天室
function toggleChatDrawer() {
  const drawer = document.getElementById("chatDrawer");
  const willOpen = drawer.classList.contains("hidden");
  drawer.classList.toggle("hidden");
  if (willOpen) {
    // 開啟聊天室即視為已讀
    CareMasterDB.chatMessages.forEach(m => m.read = true);
    chatUnreadCount = 0;
    updateChatBadge();
    renderChatMessages();
  }
}

// 送出一則聊天訊息
function sendChatMessage() {
  const ipt = document.getElementById("chatInput");
  if (!ipt.value.trim()) return;
  const now = new Date();
  CareMasterDB.chatMessages.push({
    sender: "nurse",
    name: getNurseForNow(), // 以現在真實時間值班的護理師發話
    time: `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`,
    text: ipt.value.trim(),
    read: true
  });
  ipt.value = "";
  renderChatMessages();
}

// 手動測試用：只有把 DEMO_MODE 改成 true，頁面才會自動產生 Demo 培雅訊息
// 正式流程一律為 false，開啟頁面不會憑空冒出假訊息或假的未讀數字
const DEMO_MODE = false;

// 模擬培雅主動傳訊息進來（正式流程不會自動呼叫，僅供手動測試）
function simulateIncomingPeiyaMessage(text) {
  const now = new Date();
  CareMasterDB.chatMessages.push({
    sender: "peiya",
    name: "培雅",
    time: `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`,
    text,
    read: false
  });
  const drawerOpen = !document.getElementById("chatDrawer").classList.contains("hidden");
  if (drawerOpen) {
    CareMasterDB.chatMessages[CareMasterDB.chatMessages.length - 1].read = true;
    renderChatMessages();
  } else {
    chatUnreadCount++;
    updateChatBadge();
    showToast(`💬 培雅傳來新訊息：${text.slice(0, 16)}...`);
    sendDeviceNotification("💬 培雅傳來新訊息", text);
  }
}
