-- =====================================================================
-- 015 讓手機通知函式（Edge Function「push」）讀得到推播設定
--   新的 Supabase 專案不會自動把新資料表的權限給 service_role（函式用的管理角色），
--   函式會出現「permission denied for table push_settings」。這裡明確給它需要的權限。
--   要在 007 之後跑；新建的不用跑（schema.sql 已包含）；可以重跑
-- =====================================================================

-- 推播金鑰：函式要讀，第一次要寫入自動產生的金鑰
grant select, update on public.push_settings to service_role;
-- 每台裝置的訂閱：函式要讀、記錄最後成功時間、刪掉已失效的
grant select, update, delete on public.push_subscriptions to service_role;
