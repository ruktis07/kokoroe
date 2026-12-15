-- 心得ピックアップ番号など、アプリ全体設定を保存するテーブル。
-- 既存の Supabase で実行してください。新規に init_schema.sql で作った場合は不要です。

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'app_settings_updated_at') THEN
    CREATE TRIGGER app_settings_updated_at
      BEFORE UPDATE ON app_settings
      FOR EACH ROW EXECUTE FUNCTION update_updated_at();
  END IF;
END $$;
