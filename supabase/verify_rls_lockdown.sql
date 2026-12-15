-- RLS 適用後の確認用（読み取り専用の確認クエリ）
-- SQL Editor で実行し、結果を確認してください。

-- 1) RLS が有効か
SELECT c.relname AS table_name,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
ORDER BY 1;

-- 2) ポリシー一覧（意図的に空、または最小であるべき）
SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 3) anon / authenticated へのテーブル権限が残っていないこと
SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
ORDER BY table_name, grantee, privilege_type;

-- 4) パスワード列の形式サンプル（中身は出さず接頭辞のみ）
SELECT id,
       username,
       CASE
         WHEN password IS NULL THEN 'null'
         WHEN password LIKE '$2%' THEN 'bcrypt'
         ELSE 'possibly_plaintext'
       END AS password_kind,
       length(password) AS password_length
FROM members
ORDER BY id
LIMIT 20;
