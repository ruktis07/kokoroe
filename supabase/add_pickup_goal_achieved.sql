-- 月次ピックアップ確認に「目標達成の可否」を追加する。
-- 既存の Supabase で実行してください。

ALTER TABLE pickup_confirms
  ADD COLUMN IF NOT EXISTS goal_achieved BOOLEAN;

COMMENT ON COLUMN pickup_confirms.goal_achieved IS
  '目標達成の可否（NULL=未選択, TRUE=達成, FALSE=未達成）';
