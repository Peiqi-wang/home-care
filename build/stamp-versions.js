/* 建置用｜在每個 HTML 引用本站 css/js 的網址後面加上 ?v=檔案內容指紋
 * 檔案一改，網址就跟著變，瀏覽器一定會抓新的，不會出現「網頁是新的、樣式是舊的」
 * 用法：npm run build（會自動跑），或單獨 node build/stamp-versions.js
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const root = path.join(__dirname, "..");

// 算一個檔案的內容指紋（取前 8 碼）
function fingerprint(rel) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) return null;
  return crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 8);
}

// 把一個 HTML 裡 href="css/..css" 和 src="js/..js" 的版本號換成最新
function stamp(html) {
  return html.replace(/((?:href|src)=")((?:css|js)\/[^"?]+\.(?:css|js))(?:\?v=[0-9a-f]+)?"/g, (m, pre, rel) => {
    const v = fingerprint(rel);
    return v ? `${pre}${rel}?v=${v}"` : m;
  });
}

fs.readdirSync(root).filter(f => f.endsWith(".html")).forEach(f => {
  const p = path.join(root, f);
  const before = fs.readFileSync(p, "utf8");
  const after = stamp(before);
  if (after !== before) { fs.writeFileSync(p, after); console.log("已更新版本號：" + f); }
});
