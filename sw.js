/* 共用｜Service Worker
 *
 * 收推播（App 關著也會出現在通知列）、幫頁面顯示通知（iOS 一定要走這裡）、
 * 沒網路時用上次存的網頁檔案打開（資料不經過這裡，一律從雲端來）。
 */

const CACHE = 'care-shell-v4';
// 程式庫都放在本站 js/vendor；外部只剩字型，也存一份，沒網路時字才不會跑掉
const CDN_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', () => {
  self.skipWaiting();
});

// 啟用時清掉舊版本的快取
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('care-shell-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// 先上網抓，抓到就順便存一份；抓不到（沒網路）就拿存著的
// 本站檔案每次都跟伺服器確認是不是最新版（不用瀏覽器暫存的舊檔），網站更新後重新整理就生效
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const mine = url.origin === self.location.origin;
  if (!mine && !CDN_HOSTS.includes(url.hostname)) return;
  event.respondWith((async () => {
    try {
      const res = await fetch(mine ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : req);
      if (res && (res.ok || res.type === 'opaque')) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch (e) {
      const hit = await caches.match(req, { ignoreSearch: mine });
      if (hit) return hit;
      throw e;
    }
  })());
});

// 收到推播：顯示在通知列（iOS 規定每一則推播都一定要顯示）
self.addEventListener('push', (event) => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch (e) { msg = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(msg.title || '安心居家照護', {
    body: msg.body || '',
    tag: msg.tag || undefined,
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    data: { url: msg.url || 'nurse.html' }
  }));
});

// 點通知：切回已經開著的 App，沒開就打開通知指定的頁面
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || 'nurse.html';
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = list.find(c => c.url.includes(target)) || list[0];
    if (same && 'focus' in same) return same.focus();
    if (self.clients.openWindow) return self.clients.openWindow('./' + target);
  })());
});
