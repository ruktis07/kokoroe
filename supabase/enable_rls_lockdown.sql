-- =============================================================================
-- RLS 有効化（PostgREST / anon・authenticated からの公開アクセス遮断）
-- =============================================================================
-- 前提（このアプリの利用形態）:
--   - フロントから Supabase JS / anon キーでテーブルを直接叩かない
--   - Vercel API（Prisma）が DATABASE_URL / DIRECT_URL 経由で DB に接続する
--   - 認証はアプリ独自の cookie セッション（Supabase Auth は未使用）
--
-- 方針:
--   - public の業務テーブルで RLS を有効化し、anon / authenticated 向けポリシーは作らない
--     （ポリシーなし = それらのロールからは行が見えない／触れない）
--   - USING (true) の全許可ポリシーは作らない（警告だけ消えて無防備になるため）
--   - あわせて anon / authenticated / PUBLIC からテーブル権限を REVOKE する
--   - Prisma が使う接続ロール（postgres / 接続文字列の DB ユーザー）は
--     通常 RLS を bypass するため、アプリの通常動作は維持される
--   - FORCE ROW LEVEL SECURITY は使わない（所有者接続でも強制され Prisma が止まり得る）
--
-- 適用前:
--   1. バックアップを取る（ダッシュボード Backup、または pg_dump）
--   2. 可能なら開発用プロジェクトで先に実行する
--   3. 本番適用直後に supabase/verify_rls_lockdown.sql とアプリ操作確認を行う
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) テーブル権限の剥奪（API公開ロール）
--    Supabase はデフォルトで anon/authenticated に GRANT していることが多い
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'members',
    'evaluation_items',
    'evaluations',
    'others_score_adjustments',
    'evaluation_periods',
    'tab_view_logs',
    'app_settings',
    'pickup_action_plans',
    'pickup_confirms'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', t);
    END IF;
  END LOOP;
END $$;

-- シーケンスも同様（INSERT 経路の穴を塞ぐ）
DO $$
DECLARE
  s record;
BEGIN
  FOR s IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'S'
  LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM PUBLIC', s.relname);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM anon', s.relname);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM authenticated', s.relname);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 2) RLS 有効化（ポリシーは意図的に作らない = anon/authenticated 拒否）
--    公開読み取りが必要なテーブルはない（アプリはすべてサーバ経由）
-- ---------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.evaluation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.others_score_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.evaluation_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.tab_view_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.pickup_action_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.pickup_confirms ENABLE ROW LEVEL SECURITY;

-- Prisma マイグレーション履歴も PostgREST から見えないようにする
ALTER TABLE IF EXISTS public._prisma_migrations ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 3) 念のためスキーマ USAGE は残しつつ、default privileges の将来漏れを抑制
--    （既存オブジェクトへの REVOKE が本体。ここは今後の CREATE 向け）
-- ---------------------------------------------------------------------------
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM authenticated;

COMMIT;

-- =============================================================================
-- 機密列について（members.password / members.username）
-- =============================================================================
-- - password: bcrypt ハッシュ想定。列単位 GRANT で anon に渡す設計ではないため、
--   上記の REVOKE + RLS（ポリシーなし）で PostgREST 経由の露出を止める。
-- - アプリは Prisma（サーバ側）のみが password を読む。フロントに出さない。
-- - 平文パスワードが残っている行がある場合は別途ハッシュ化が必要
--   （ログイン API に平文フォールバックがあるため、本番データの要確認）。
-- =============================================================================
