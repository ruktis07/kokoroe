-- ピックアップ項目の翌月取り組み内容を保存するテーブル。
-- 既存の Supabase で実行してください。新規に init_schema.sql で作った場合は不要です。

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
