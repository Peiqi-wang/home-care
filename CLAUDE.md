# 專案規則

- **每次推上 GitHub 都要更新 `CHANGELOG.md`**：以「日期」為單位（`## YYYY-MM-DD`，新的在最上面），
  同一天的改動寫在同一個日期底下；用一般人看得懂的中文寫「改了什麼、影響什麼」。
- 資料庫結構有改動時，同時更新 `supabase/schema.sql`，並另外提供可重複執行的 `supabase/patches/00X-說明.sql` 給已上線的資料庫。
- 程式碼註解用口語的中文，一個函式上面一行說它在做什麼就好；新功能照現在的資料夾分法放（`js/nurse/`、`js/peiya/`…），一個檔案管一件事。
- 回覆使用者一律用中文。
- **資安**：
  - 不從外部網址載入程式（Tailwind、圖示、圖表、Supabase 都在 `js/vendor/`、`css/tw-*.css`）。
  - HTML 加了新的 Tailwind class，要跑 `npm install && npm run build` 重新產生 `css/tw-*.css`。
  - 改了任何 css／js 檔，推送前跑 `npm run stamp`（`npm run build` 已包含），更新 HTML 裡的 `?v=` 版本號。
  - 把使用者輸入的文字放進 `innerHTML` 一律包 `escHtml()`；放進 `onclick="fn('…')"` 用 `escJsAttr()`。
  - 新增資料庫函式時，不要給 `anon`（沒登入的人）執行權限。
