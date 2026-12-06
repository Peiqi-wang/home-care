-- 清空所有病人和他們的紀錄（連稽核紀錄一起），帳號會保留。
-- 只在測試階段用！正式上線後不要執行。
truncate public.patients restart identity cascade;
truncate public.audit_log restart identity;
