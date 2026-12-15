-- ピックアップ関連テーブルをまとめて追加（既存 Supabase 向け）
-- SQL Editor でこのファイルを実行してください。

-- 1. app_settings（ピックアップ番号）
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

-- 2. pickup_action_plans（翌月の取り組み）
CREATE TABLE IF NOT EXISTS pickup_action_plans (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES evaluation_items(id) ON DELETE RESTRICT,
  year_month VARCHAR(7) NOT NULL,
  action_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(member_id, year_month)
);
CREATE INDEX IF NOT EXISTS pickup_action_plans_year_month_idx ON pickup_action_plans(year_month);
CREATE INDEX IF NOT EXISTS pickup_action_plans_item_id_idx ON pickup_action_plans(item_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'pickup_action_plans_updated_at') THEN
    CREATE TRIGGER pickup_action_plans_updated_at
      BEFORE UPDATE ON pickup_action_plans
      FOR EACH ROW EXECUTE FUNCTION update_updated_at();
  END IF;
END $$;

-- 3. pickup_confirms（月次確認＋目標達成）
CREATE TABLE IF NOT EXISTS pickup_confirms (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES evaluation_items(id) ON DELETE CASCADE,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  goal_achieved BOOLEAN,
  UNIQUE(member_id, item_id)
);
CREATE INDEX IF NOT EXISTS pickup_confirms_item_id_idx ON pickup_confirms(item_id);
CREATE INDEX IF NOT EXISTS pickup_confirms_confirmed_at_idx ON pickup_confirms(confirmed_at);

-- 既存テーブルに goal_achieved が無い場合の追加
ALTER TABLE pickup_confirms
  ADD COLUMN IF NOT EXISTS goal_achieved BOOLEAN;
