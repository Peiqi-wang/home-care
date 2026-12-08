/* 共用｜離線暫存
 *
 * 沒有網路時，照護紀錄先存在這台手機／平板裡（localStorage），有網路再由 cloud-sync.js 自動送出。
 * 關掉 App、重新整理都不會不見；送成功才從這台裝置刪掉。
 * 同一個人、同一個時段、同一個項目只留最新的一份。
 */
window.OfflineQueue = (function () {
  const KEY = "care_offline_queue_v1";

  // 讀出這台裝置上所有暫存的紀錄
  function all() {
    try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  // 寫回這台裝置
  function write(o) {
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { console.warn("[離線暫存] 寫入失敗：", e.message); }
  }
  // 暫存一筆（id 一樣就蓋掉舊的）
  function put(id, payload) {
    const o = all();
    o[id] = Object.assign({ savedAt: Date.now() }, payload);
    write(o);
  }
  // 送成功或被拒絕後刪掉
  function remove(id) {
    const o = all();
    if (!(id in o)) return;
    delete o[id];
    write(o);
  }
  // 列出暫存（可以只列某個人的），舊的在前面
  function list(userId) {
    const o = all();
    return Object.keys(o).map(id => Object.assign({ id }, o[id]))
      .filter(x => !userId || x.user === userId)
      .sort((a, b) => a.savedAt - b.savedAt);
  }
  // 是不是網路問題（不是資料庫拒絕）
  function isNetworkError(e) {
    const m = String((e && e.message) || e || "");
    return !navigator.onLine || /Failed to fetch|NetworkError|Load failed|network connection|fetch failed|The Internet connection/i.test(m);
  }
  return { put, remove, list, isNetworkError };
})();
