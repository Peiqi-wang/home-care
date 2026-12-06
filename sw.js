/* ==========================================================================
   安心居家照護管理平台 — sw.js
   最小 Service Worker，只有一個目的：讓瀏覽器（尤其 iOS Safari）
   願意透過 registration.showNotification() 顯示裝置通知。
   本專案沒有後端推播伺服器，所以這裡不處理 'push' 事件，
   通知一律由頁面內的 JS（已開著這個 App）呼叫 showNotification 主動觸發。
   ========================================================================== */

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// 點擊通知時，切回（或開啟）這個 App
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./nurse.html');
    })
  );
});
