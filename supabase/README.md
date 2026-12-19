# 資料庫（Supabase）設定步驟

## 檔案
| 檔案 | 用途 |
|---|---|
| `schema.sql` | 建立全部資料表、權限規則、稽核紀錄。可重複執行 |
| `demo-seed.sql` | 示範資料：把你的帳號設成管理者，建立病人「奶奶」與 7 天紀錄 |
| `patches/001-website-access.sql` | 給已經建好的資料庫補上網站要用的權限和欄位（新建的不用跑，schema.sql 已經包含） |
| `patches/002-all-features.sql` | 排班、人員名單、採購、聊天室、傷口藥膏、預排指定、補充資訊、家屬統計（新建的不用跑） |
| `patches/003-match-frontend.sql` | 照網站畫面整理：刪掉畫面沒用到的欄位／資料表，名單加電話（要在 002 之後跑；新建的不用跑） |
| `patches/004-med-times-by-peiya.sql` | 給藥時間只由培雅指定：清掉預設藥物原本帶的時間、藥物醫囑加入即時同步（要在 003 之後跑；新建的不用跑） |
| `patches/005-patient-profile.sql` | 病人資料與照護意願：照護等級、下次返診、預立醫療決定書、照護偏好、家屬關係／主要聯絡人、家屬回憶、照護決策（含家屬已讀）；家屬看板的睡眠統計改讀睡眠紀錄（要在 004 之後跑；新建的不用跑） |
| `patches/006-single-source.sql` | 同一個意思只存一個地方：生命徵象、進出量改由照護紀錄算出來（不另存）；培雅的藥、IV／症狀選項、培雅電話各歸一處；姓名改連到帳號／人員名單；「誰寫的」欄位統一叫 `created_by`；補上資料完整性檢查（要在 005 之後跑；新建的不用跑）。**跑過 006 之後不要再重跑 001～005** |
| `patches/007-staff-status-push.sql` | 人員在職／離職連動登入（離職登不進來、改回在職或重新加回就能登入）；手機推播（聊天、生命徵象異常、培雅臨時指定、到點照護提醒）；常規水量和牛奶時段存進資料庫（要在 006 之後跑；新建的不用跑） |
| `patches/008-drop-care-values.sql` | 拿掉不需要的家屬功能（病人價值與照護偏好、家庭共享決策），家屬頁改成只看病人數據（生命徵象、血糖、進出量）（要在 007 之後跑；新建的不用跑；刪掉的資料無法復原） |
| `patches/009-account-invites.sql` | 培雅在網站上開帳號：培雅頁「後台設定 → 帳號管理」填姓名、Email、身分（護理師／家屬），對方到登入頁「第一次使用？設定密碼」自己設密碼就開通（要在 008 之後跑；新建的不用跑） |
| `patches/010-security.sql` | 資安加強：只有培雅在「帳號管理」邀請過的 Email 才能註冊（陌生人註冊會被擋）；沒登入的人不能呼叫任何資料庫函式；稽核紀錄不能被改（要在 009 之後跑；新建的不用跑；可以重跑） |
| `patches/011-shared-nurse-account.sql` | 護理師共用一個帳號：紀錄、聊天、管路、傷口記下「當班護理師」的名字；培雅排好的班護理師不能改（要在 010 之後跑；新建的不用跑；可以重跑） |
| `patches/012-patient-notes.sql` | 病人備註：總覽的「病人備註」卡片（醫護人員寫、可標重要；刪除只是從畫面拿掉、資料庫留紀錄；家屬看不到）（要在 011 之後跑；新建的不用跑；可以重跑） |
| `patches/013-inactive-staff-shifts.sql` | 離職的人不能再被排班：改成離職或移出名單時，他還沒上的班自動變成未排班；之前已離職卻還排著的班也一併清掉（要在 012 之後跑；新建的不用跑；可以重跑） |
| `patches/014-account-not-staff-note-edit.sql` | 共用登入帳號不能被排班（之前排到的未來班清成未排班）；病人備註可以修改內容和分類（署名、時間不能改，刪除的不能改）（要在 013 之後跑；新建的不用跑；可以重跑） |
| `patches/015-push-function-grants.sql` | 手機通知函式讀不到推播設定（permission denied for table push_settings）時跑：把需要的權限給函式用的 service_role（要在 007 之後跑；新建的不用跑；可以重跑） |
| `patches/016-ai-logs.sql` | AI 問答紀錄：誰問了什麼、AI 怎麼回答、用了多少字數（只有培雅看得到；用來算每人每小時次數上限）（新建的不用跑；可以重跑） |
| `patches/017-guide-checks.sql` | 家務打勾存進資料庫：護理師頁「家務」勾了重新整理不會不見、別台裝置也看得到、隔天自動重來（要在 016 之後跑；新建的不用跑；可以重跑） |
| `patches/018-nurse-can-change-shift.sql` | 培雅排好的班護理師也可以手動改；沒排的時段護理師自己選（拿掉 011 的「護理師不能改」；要在 011 之後跑；新建的不用跑；可以重跑） |
| `patches/019-backfill-no-push.sql` | 補登以前的資料時，異常的生命徵象不發手機通知（量測時間超過 6 小時前就不通知；要在 007 之後跑；新建的不用跑；可以重跑） |
| `patches/020-tube-date-optional.sql` | 管路的上次更換日期可以先空著（顯示「尚未設定日期」）；`tools/clear-test-data.sql` 已包含，跑過那個就不用跑（新建的不用跑；可以重跑） |
| `functions/ai-ask/index.ts` | Supabase Edge Function「ai-ask」：培雅頁「AI 對話」用的真 AI。部署步驟見下面「AI 問答」 |
| `functions/push/index.ts` | Supabase Edge Function「push」：真正把通知送到手機通知列。部署步驟見下面「手機通知（推播）」 |
| `tools/shared-nurse-account.sql` | 建立（或改密碼）護理師共用帳號，例如 nurse@gmail.com。把 `CHANGE_ME` 改成密碼再跑；可以重跑 |
| `tools/add-user.sql` | （備用）用 SQL 新增家屬。平常請用網站的「帳號管理」 |
| `tools/add-admin.sql` | 新增管理者（跟培雅一樣最高權限）：改 Email 後跑一次登記 → 後台 Add user 建帳號 → 再跑一次升成管理者 |
| `tools/remove-user.sql` | 刪帳號（例如測試帳號）：後台直接刪會失敗時用。測試資料刪掉、還在用的資料改記在培雅名下，再刪帳號；可以重跑 |
| `tools/reset-demo.sql` | 清空所有病人資料（測試用，帳號保留） |
| `tools/clear-test-data.sql` | 清掉測試期間的假資料，準備補登真資料：照護紀錄、交班、待辦、聊天、傷口、採購、管路的日期和舊紀錄、病人備註、補充資訊、AI 規則。藥膏等選項、藥物、照護指引、人員、排班、管路種類和週期、帳號、病人資料都留著。**要在網站更新到 12/19 版之後再跑**。**刪了救不回來** |

## 第一次設定
1. Supabase 後台左側 **SQL Editor** → New query → 貼上 `schema.sql` 全部內容 → **Run**
2. 左側 **Authentication → Users → Add user → Create new user**，輸入你的 email、密碼，勾選 **Auto Confirm User**
3. SQL Editor 開新的 query，貼上 `demo-seed.sql`，把第一行的 `CHANGE_ME@example.com` 改成剛剛的 email → **Run**
4. 看到 `完成：病人 id = ...` 就成功了。可以到 **Table Editor** 看資料

## 護理師共用帳號
1. SQL Editor 跑 `patches/011-shared-nurse-account.sql`（新建的資料庫不用）
2. 打開 `tools/shared-nurse-account.sql`，把 `CHANGE_ME` 改成密碼（至少 8 碼）→ **Run**。要改密碼就改了再跑一次
   - 密碼只改在 SQL Editor 裡，**不要存回 GitHub**
3. 培雅頁「排班 → 護理人員名單」新增每位護理師的名字（不用開帳號）
4. 護理師在登入頁打 `nurse`（自動補 @gmail.com）和密碼登入
   - 培雅排好的時段會直接顯示那位護理師；臨時換人，護理師可以自己點名字改（會跳確認）
   - 培雅沒排的時段，護理師登入後會跳出名單讓她選自己
   - 照護紀錄、聊天、管路、傷口都會記下當時選的護理師名字

## 新增家屬（在網站上做，不用進 Supabase）
1. 培雅登入 → **後台設定 → 帳號管理**，填姓名、Email（Gmail 只要打 @ 前面）→ **新增帳號**
2. 系統會自動複製一段通知（含網址），貼到 LINE 或簡訊傳給對方；之後要再傳，按那一列的 **複製通知**
3. 對方打開網址（或登入頁按 **第一次使用？設定密碼**），用同一個 Email 設定密碼
   - Supabase 有開「Email 驗證」的話，對方要先到信箱按確認信，按完就開通
4. 開通後帳號管理會顯示「可登入」；不要了按 **移除**
5. 忘記密碼：登入頁按 **忘記密碼**，會寄重設信

**Supabase 要確認的設定（只要做一次）：**
- Authentication → Sign In / Providers → Email：**Allow new users to sign up** 要打開（沒被培雅登記的人就算設了密碼也什麼都看不到）
- 建議保留 **Confirm email**（要先收信確認，別人不能冒用 Email）
- Authentication → URL Configuration：**Site URL** 填網站網址，**Redirect URLs** 加上 `網站網址/login.html`（確認信、重設密碼信按完才會回到網站）
- **寄信服務（一定要設，不然寄不出信）**：Supabase 內建的寄信只會寄給 Supabase 專案成員的信箱，寄給其他人會失敗（登入頁會顯示「寄信服務還沒設定好」）。用 Gmail 寄的做法：
  1. 準備一個 Gmail（建議另開一個專用的），到 Google 帳戶 → 安全性 → 開啟 **兩步驟驗證**
  2. Google 帳戶搜尋 **應用程式密碼**，新增一組（名稱隨便打，例如 supabase），會得到 16 個英文字的密碼
  3. Supabase → Authentication → Emails → **SMTP Settings** → 打開 **Enable Custom SMTP**，填：
     - Sender email：這個 Gmail；Sender name：安心居家照護
     - Host：`smtp.gmail.com`；Port：`465`
     - Username：這個 Gmail；Password：第 2 步的 16 字密碼（不要存進 GitHub）
  4. 存檔後到 Authentication → **Rate Limits**，把每小時可寄的信數調高（例如 30）
  5. 登入頁按「忘記密碼」寄給自己測一次
  6. **信不要進垃圾郵件**：Authentication → Emails → Templates
     - Reset Password：主旨填「安心居家照護 重設密碼驗證碼」，內容整段換成 `supabase/templates/reset-password.html`（信裡只有 6 格驗證碼，沒有連結）
     - 驗證碼長度要設成 6：Authentication → Sign In / Providers → Email → **Email OTP Length** 填 6（預設是 8，範本只排 6 格）
     - Confirm signup 的連結：`{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email`
     - 主旨和內容改成中文；收件人第一次收到時按「回報為非垃圾郵件」、把寄件人加入聯絡人

## 護理師離職、復職
- 護理師共用帳號，離職的人不用關帳號：到培雅頁「排班 → 護理人員名單」按 **在職／離職** 或刪除，她就不會再出現在選人名單
- 共用密碼外流時，改密碼：`tools/shared-nurse-account.sql` 換新密碼再跑一次
- 以前寫的照護紀錄都保留，上面還是顯示她的名字

## 手機通知（推播）
iPhone／iPad 關著 App 也能在通知列收到：聊天新訊息、生命徵象異常（給培雅）、培雅臨時指定（給值班護理師）、
到點照護提醒（水、牛奶、藥物、點滴、翻身超過 2 小時、待辦時間到，每 5 分鐘檢查一次，給值班護理師）。

**第一次設定（只要做一次）**
1. 跑 `patches/007-staff-status-push.sql`
2. Supabase 後台左側 **Edge Functions** → **Deploy a new function** → **Via Editor**
3. 函式名稱填 `push`，把 `functions/push/index.ts` 全部內容貼上，按 **Deploy function**
4. 部署完到這個函式的 **Details**（或 Settings），把 **Enforce JWT Verification** 關掉並儲存
   （資料庫呼叫它時不會帶登入憑證；它自己會用資料庫裡的密碼確認是資料庫本人）
5. SQL Editor 跑 `patches/015-push-function-grants.sql`（新的 Supabase 專案不會自動給函式讀資料表的權限）
6. 不用另外設定任何金鑰：第一次有人按「開啟手機通知」時會自動產生，存在資料庫的 `push_settings`（網站讀不到）

**每一台手機／平板**
1. iPhone／iPad 要 iOS 16.4 以上，用 **Safari** 打開網站 → 按「分享」→ **加入主畫面**
2. 從主畫面的「安心居家照護」圖示打開、登入
3. 按右上角有紅點的 🔔（開啟手機通知）→ 允許通知 → 會馬上收到一則測試通知
4. 同一台裝置換人登入，會自動改成收目前登入者的通知

**收不到時檢查**
- Edge Functions → push → **Logs** 有沒有錯誤
- SQL Editor 跑 `select * from cron.job;` 應該看得到 `push-reminders`
- 手機的「設定 → 通知 → 安心居家照護」有沒有打開

**常規水量、牛奶時段**存在 `option_lists` 的 `regularPlan`（網站和到點提醒都讀這一份）：
`water` 是哪個整點喝多少 c.c.，`milk` 是哪幾個整點灌牛奶，`milkDM`／`milkLowRes` 是每次的量。

## AI 問答
培雅頁「AI 智慧照護 → AI 對話」接上真的 AI：依照護紀錄、照護指引、病人備註和培雅教的內容回答。
沒設定好之前，網站會自動用原本的規則回答，不會壞掉。

可以用兩種 AI，放哪一把金鑰就用哪一種：
| | Groq（免費） | Claude（付費） |
|---|---|---|
| 費用 | 不用綁卡、不用儲值 | 要儲值，一題約台幣 0.05～1.5 元 |
| 準確度 | 普通，偶爾會答得比較粗 | 比較準，中文和照護判斷比較好 |
| 限制 | 每分鐘、每天能問的次數有限，用完要等隔天 | 只有自己設的每月花費上限 |
| 金鑰名稱 | `GROQ_API_KEY` | `ANTHROPIC_API_KEY` |
兩把都放的話用 Claude。

**送給 AI 的資料**：最近 24 小時照護紀錄、最近幾天的生命徵象和進出量（Groq 3 天、Claude 7 天）、管路、傷口、用藥、照護指引、病人備註、培雅教的內容。
病人姓名和床號換成「個案」，不送照片、不送家屬和護理師的聯絡方式。資料用提問的人自己的權限讀，看不到的資料 AI 也拿不到。

**免費版（Groq）第一次設定**
1. 到 console.groq.com 用 Google 帳號登入（不用綁信用卡）
2. 左側 **Settings → Data Controls**，把 **Zero Data Retention** 打開（Groq 就不會留下送過去的資料；這步一定要做，因為有病人資料）
3. 左側 **API Keys** → **Create API Key**，名稱填 `home-care`，複製金鑰（只會顯示一次）
4. Supabase 後台 **Edge Functions → Secrets** → **Add new secret**：Name 填 `GROQ_API_KEY`，Value 貼上金鑰 → Save
   （金鑰只放這裡，不要貼到網站程式、聊天或任何文件）
5. SQL Editor 跑 `patches/016-ai-logs.sql`
6. **Edge Functions → Deploy a new function → Via Editor**，名稱填 `ai-ask`，把 `functions/ai-ask/index.ts` 全部內容貼上 → **Deploy function**
7. **Enforce JWT Verification 保持打開**（跟 push 相反：只有登入的人能問）

**以後要換成付費的 Claude**
1. console.anthropic.com 註冊 → **Settings → Billing** 儲值 → **Settings → Limits** 設每月花費上限
2. **Settings → API Keys** → **Create Key**，複製
3. Supabase **Edge Functions → Secrets** 加 `ANTHROPIC_API_KEY`（Groq 的可以留著，有 Claude 的就會用 Claude）

**可以調整的設定**（Edge Functions → Secrets，不設就用預設值）
| 名稱 | 預設 | 說明 |
|---|---|---|
| `AI_MODEL` | Groq：`openai/gpt-oss-120b`；Claude：`claude-opus-5-5` | Groq 的模型名稱以 console.groq.com 的 Models 頁為準。Claude 想省錢可改 `claude-haiku-5-5`（一題約台幣 0.05 元） |
| `AI_EFFORT` | `low` | 只有 Claude 用：AI 想多深，`low`／`medium`／`high`，越高越準但越貴越慢 |
| `AI_HOURLY_LIMIT` | `30` | 每個人每小時最多問幾次 |

**培雅怎麼教 AI**
- 「訓練 AI」卡片新增內容，關鍵字可以不填，直接寫一句話就好（例如「奶奶睡前要喝溫牛奶」）
- AI 回答下面有「這個回答不對，教它」，按了會把問題帶到訓練表單，寫正確內容存起來，下一題就會參考

**看用量和紀錄**
- 每次問答存在 `ai_logs`（問題、回答、字數）：`select created_at, question, answer, model, input_tokens, output_tokens from ai_logs order by created_at desc limit 50;`
- 出錯看 Edge Functions → ai-ask → **Logs**
- 網頁顯示「太忙或免費額度用完」：Groq 今天的免費次數用完了，隔天就恢復

## 角色與權限
| 角色 | 可以做什麼 |
|---|---|
| `admin` 管理者（培雅） | 所有病人可讀寫；排班、照護指引、後台設定；可看稽核紀錄 |
| `nurse` 護理師 | 只看得到被指派的病人；可新增紀錄、作廢紀錄；不能刪除；被培雅改成離職就什麼都看不到、也登不進來 |
| `family` 家屬 | 只能看家屬頁：病人的生命徵象、血糖、進出量（看不到護理紀錄文字） |
| `pending` 新註冊 | 什麼都看不到，等管理者指定角色 |

## 重要規則
- **每小時照護紀錄（`care_records`）是唯一來源**：`vitals`（生命徵象）、`intake_output`（進出量）是從它算出來的檢視表，只能看不能寫
- **紀錄不能刪除**，只能作廢：`update care_records set voided_at = now(), void_reason = '原因' where id = ...`（生命徵象、進出量會跟著消失）
- 同一時段、同一項目只會有一筆有效紀錄；網站存檔用 `save_care_record`（作廢舊版本＋新增新版本一次完成）
- 作廢後的紀錄不能再修改
- 每一筆新增／修改都自動寫進 `audit_log`（誰、何時、改前、改後）
- 「誰寫的」欄位一律叫 `created_by`，新增時一定是登入者本人，不能代簽；姓名從帳號（`profiles`）或人員名單（`staff_roster`）來，其他表不另存姓名
- 生命徵象有合理範圍檢查（例如體溫 30–45°C），打錯會直接擋下
- 同一個意思只存一個地方：藥物都在 `medication_orders`、選項清單都在 `option_lists`、電話都在 `staff_roster`；可以算出來的（排班時段、換管週期文字、採購是否完成）不另存

## 以後資料庫要改
- **原則：照網站畫面設計**。畫面上有的資料才開欄位；畫面拿掉的功能，欄位也一起刪
- 改 `schema.sql`，另外在 `patches/` 放一個新的檔案（編號往下接，例如 `002-xxx.sql`），給已經在用的資料庫跑
- patch 要能重複執行，跑兩次也不會出事

## 金鑰
- 前端要用的是 **Project URL** 和 **anon public key**（Project Settings → API），可以公開
- **service_role key 絕對不要放進網站或給任何人**，它可以繞過所有權限
