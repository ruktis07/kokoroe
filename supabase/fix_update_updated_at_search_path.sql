-- update_updated_at の search_path を固定する
-- （Supabase Advisors: function_search_path_mutable 対策）

CREATE OR REPLACE FUNCTION public.update_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
