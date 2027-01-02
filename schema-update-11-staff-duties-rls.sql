-- ============================================================================
-- TGCIS ERP — Schema Update 11: Staff Duties & Tasks (Admin Assignment + RLS)
-- Run ONCE in Supabase SQL Editor (idempotent & safe to re-run).
-- ============================================================================

ALTER TABLE staff_tasks ADD COLUMN IF NOT EXISTS school_id TEXT DEFAULT 'tgcis';
ALTER TABLE staff_tasks ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE staff_tasks ADD COLUMN IF NOT EXISTS task_type TEXT DEFAULT 'Task';
ALTER TABLE staff_tasks ADD COLUMN IF NOT EXISTS assigned_to_id TEXT;
ALTER TABLE staff_tasks ADD COLUMN IF NOT EXISTS assigned_to_email TEXT;
ALTER TABLE staff_tasks ADD COLUMN IF NOT EXISTS assigned_to_name TEXT;
ALTER TABLE staff_tasks ADD COLUMN IF NOT EXISTS assigned_by_id TEXT;
ALTER TABLE staff_tasks ADD COLUMN IF NOT EXISTS assigned_by_name TEXT;
ALTER TABLE staff_tasks ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

-- Backfill legacy rows with default campus
UPDATE staff_tasks
   SET school_id = 'tgcis'
 WHERE school_id IS NULL OR school_id = '' OR school_id = 'tps';

CREATE INDEX IF NOT EXISTS idx_staff_tasks_assigned_to_id ON staff_tasks(assigned_to_id);
CREATE INDEX IF NOT EXISTS idx_staff_tasks_assigned_to_email ON staff_tasks(lower(assigned_to_email));
CREATE INDEX IF NOT EXISTS idx_staff_tasks_school_id ON staff_tasks(school_id);

ALTER TABLE staff_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow user manage tasks" ON staff_tasks;
DROP POLICY IF EXISTS "staff_tasks_own" ON staff_tasks;
DROP POLICY IF EXISTS "staff_tasks_select" ON staff_tasks;
DROP POLICY IF EXISTS "staff_tasks_insert" ON staff_tasks;
DROP POLICY IF EXISTS "staff_tasks_update" ON staff_tasks;
DROP POLICY IF EXISTS "staff_tasks_delete" ON staff_tasks;

CREATE POLICY "staff_tasks_select" ON staff_tasks
  FOR SELECT TO authenticated
  USING (
    public.has_role(ARRAY['super_admin','central_admin','admin','principal','academic_director','deputy_director','coordinator'])
    OR user_id = auth.uid()::text
    OR assigned_to_id = auth.uid()::text
    OR (assigned_to_email IS NOT NULL AND lower(assigned_to_email) = lower(COALESCE(auth.jwt() ->> 'email', '')))
  );

CREATE POLICY "staff_tasks_insert" ON staff_tasks
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role(ARRAY['super_admin','central_admin','admin','principal','academic_director','deputy_director','coordinator'])
    OR user_id = auth.uid()::text
  );

CREATE POLICY "staff_tasks_update" ON staff_tasks
  FOR UPDATE TO authenticated
  USING (
    public.has_role(ARRAY['super_admin','central_admin','admin','principal','academic_director','deputy_director','coordinator'])
    OR user_id = auth.uid()::text
    OR assigned_to_id = auth.uid()::text
    OR (assigned_to_email IS NOT NULL AND lower(assigned_to_email) = lower(COALESCE(auth.jwt() ->> 'email', '')))
  )
  WITH CHECK (
    public.has_role(ARRAY['super_admin','central_admin','admin','principal','academic_director','deputy_director','coordinator'])
    OR user_id = auth.uid()::text
    OR assigned_to_id = auth.uid()::text
    OR (assigned_to_email IS NOT NULL AND lower(assigned_to_email) = lower(COALESCE(auth.jwt() ->> 'email', '')))
  );

CREATE POLICY "staff_tasks_delete" ON staff_tasks
  FOR DELETE TO authenticated
  USING (
    public.has_role(ARRAY['super_admin','central_admin','admin','principal','academic_director','deputy_director','coordinator'])
    OR (user_id = auth.uid()::text AND (assigned_by_id IS NULL OR assigned_by_id = auth.uid()::text))
  );
