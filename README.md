# 安心居家照護

居家照護用的網站，純 HTML／CSS／JS，放在 GitHub Pages 上就能跑。
登入後資料存在 Supabase；沒登入就是示範模式，用假資料，重新整理就還原。

## 頁面
| 檔案 | 給誰用 |
|---|---|
| `index.html` | 首頁，選身分進入（示範模式）或去登入 |
| `login.html` | 帳號登入，登入後依角色自動帶到對的頁面 |
| `nurse.html` | 護理師：每小時照護紀錄、交班、待辦、圖表、報表 |
| `peiya.html` | 培雅（管理者）：總覽、排班、指定任務、各種設定 |
| `family.html` | 家屬：今天好不好、最新量測與 7 天走勢、吃喝與排出、這 7 天有沒有超出範圍、變化圖 |

## 資料夾
```
css/
  home.css        首頁、登入頁共用的樣式
  login.css       登入頁
  nurse.css       護理師頁
  peiya.css       培雅頁
  family.css      家屬頁
  tw-main.css     護理師、培雅頁的 Tailwind（npm run build 產生）
  tw-family.css   家屬頁的 Tailwind（npm run build 產生）
js/
  login.js        登入
  shared/         三個頁面都會用到的
    demo-data.js      示範用的假資料
    cloud-sync.js     接資料庫：登入檢查、載入資料、自動存檔、即時同步
    tailwind-theme.js 顏色、字型這些共用設定（產生 Tailwind 時用）
    escape.js         把使用者輸入的文字變成純文字，防止被當程式執行
    session-guard.js  閒置 30 分鐘自動登出（護理師、培雅不登出）、防止別的網站把頁面嵌進去
    patient-notes.js  總覽的「病人備註」卡片（培雅頁、護理師頁共用）
  vendor/         圖示、圖表、Supabase 的程式自己存一份（npm run vendor 產生）
  nurse/          護理師頁，依功能拆成一個一個檔案
  peiya/          培雅頁，同上
  family/         家屬頁
supabase/         資料庫（說明在 supabase/README.md）
sw.js             手機通知用的 Service Worker
manifest.json     加到手機桌面用的設定
```

## 護理師頁的檔案（照載入順序）
| 檔案 | 在做什麼 |
|---|---|
| `core.js` | 共用小工具、目前選的時段、展開收合 |
| `modal.js` | 共用彈窗 |
| `care-items.js` | 照護項目卡片、分類頁籤、這小時要做什麼 |
| `duty-staff.js` | 值班人員 |
| `timeline.js` | 上方 24 小時時間軸 |
| `load-hour.js` | 切到某個時段時，把資料填回表單 |
| `form-intake.js` | 水、牛奶、點滴、用藥 |
| `form-body.js` | 症狀、睡眠、排便、引流、水腫、翻身、精神活動 |
| `save-status.js` | 卡片的「未儲存／已儲存」狀態和摘要 |
| `exec-time.js` | 執行時間選單 |
| `save-record.js` | 按下儲存 |
| `admin-panel.js` | 培雅從護理師頁直接指派任務 |
| `wounds.js` | 傷口 |
| `handover.js` | 交班 |
| `tasks.js` | 今日待辦、家務 |
| `shopping.js` | 採購清單 |
| `disposals.js` | 管路／耗材更換倒數 |
| `monthly-table.js` | 每月 I/O 總表 |
| `preview.js` | 今日紀錄預覽 |
| `history.js` | 歷史紀錄日曆 |
| `charts.js` | 圖表 |
| `doctor-report.js` | 給醫師的報表 |
| `chat.js` | 聊天室 |
| `reminders.js` | 時間到的提醒、鈴鐺 |
| `init.js` | 頁面打開時的初始化 |
| `side-nav.js` | 側邊選單 |
| `dashboard.js` | 總覽儀表板 |

## 培雅頁的檔案（照載入順序）
| 檔案 | 在做什麼 |
|---|---|
| `core.js` | 共用小工具、分頁切換、誰在值班 |
| `side-nav.js` | 左側選單：貼齊狀態列、寬螢幕可收起 |
| `modal.js` | 共用彈窗 |
| `overview.js` | 總覽頁 |
| `overview-layout.js` | 總覽卡片按住拖曳排順序、存檔 |
| `overview-vitals.js` | 總覽頁的生命徵象圖 |
| `dashboard.js` | 首頁儀表板、補充資訊 |
| `notifications.js` | 通知、鈴鐺 |
| `quick-adjust.js` | 快速調整水量、牛奶量 |
| `init.js` | 頁面打開時的初始化 |
| `schedule.js` | 排班、護理人員名單 |
| `settings.js` | 照護指引、後台設定（藥物與給藥時間、每天的水和牛奶、牛奶注意事項、病人資料、IV／症狀選項） |
| `risks.js` | 風險警示、血糖分析 |
| `ai.js` | AI 助理（目前是照規則回答的示範版） |
| `chat.js` | 聊天室 |
| `reminders.js` | 時間到的提醒 |

## 自己在電腦上看
在專案資料夾開終端機：
```bash
python3 -m http.server 8000
```
然後瀏覽器打開 http://localhost:8000

HTML 加了新的 Tailwind class，或要更新圖示／圖表／Supabase 程式時：
```bash
npm install && npm run build
```
`npm run build` 最後會跑 `build/stamp-versions.js`，在 HTML 引用的 css／js 網址後面加上 `?v=內容指紋`。
改了任何 css 或 js 都要跑一次（或只跑 `npm run stamp`），使用者才會拿到新檔、不會卡在舊版樣式。

## 資料存在哪
登入後所有功能都存在 Supabase（說明在 `supabase/README.md`）。
只有幾個「這台裝置自己的設定」存在瀏覽器裡：通知看過沒、手動切換的值班時段。
