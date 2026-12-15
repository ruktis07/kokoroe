-- 月次タブのピックアップ「確認しました」記録用テーブル。
-- 既存の Supabase で実行してください。新規に init_schema.sql で作った場合は不要です。

CREATE TABLE IF NOT EXISTS pickup_confirms (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES evaluation_items(id) ON DELETE CASCADE,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(member_id, item_id)
);
CREATE INDEX IF NOT EXISTS pickup_confirms_item_id_idx ON pickup_confirms(item_id);
CREATE INDEX IF NOT EXISTS pickup_confirms_confirmed_at_idx ON pickup_confirms(confirmed_at);
