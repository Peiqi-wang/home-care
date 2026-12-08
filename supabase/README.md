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
| `tools/add-user.sql` | 新增護理師／家屬並指派給病人 |
| `tools/reset-demo.sql` | 清空所有病人資料（測試用，帳號保留） |

## 第一次設定
1. Supabase 後台左側 **SQL Editor** → New query → 貼上 `schema.sql` 全部內容 → **Run**
2. 左側 **Authentication → Users → Add user → Create new user**，輸入你的 email、密碼，勾選 **Auto Confirm User**
3. SQL Editor 開新的 query，貼上 `demo-seed.sql`，把第一行的 `CHANGE_ME@example.com` 改成剛剛的 email → **Run**
4. 看到 `完成：病人 id = ...` 就成功了。可以到 **Table Editor** 看資料

## 新增護理師或家屬
1. Authentication → Users → Add user 建立帳號
2. SQL Editor 貼上 `tools/add-user.sql`，改最上面的 email、名稱、角色 → Run
3. 護理師會自動放進人員名單；電話到網站培雅頁「排班」→ 護理人員名單填寫

## 角色與權限
| 角色 | 可以做什麼 |
|---|---|
| `admin` 管理者（培雅） | 所有病人可讀寫；排班、照護指引、後台設定；可看稽核紀錄 |
| `nurse` 護理師 | 只看得到被指派的病人；可新增紀錄、作廢紀錄；不能刪除 |
| `family` 家屬 | 只能看家屬頁：每天的睡眠、活動、飲食次數統計 |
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
