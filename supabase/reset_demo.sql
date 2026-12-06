-- 刪掉所有病人與其紀錄（含稽核紀錄），帳號保留。只用在測試階段！
truncate public.patients restart identity cascade;
truncate public.audit_log restart identity;
