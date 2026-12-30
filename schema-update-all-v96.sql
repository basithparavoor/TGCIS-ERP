-- ============================================================================
-- TGCIS ERP — CONSOLIDATED MASTER MIGRATION (v96)
-- Includes:
--   1. Shared Cloud Document Serial Numbers (`document_serials` + RPC)
--   2. Recurring General Attendance Templates (`general_attendance_templates`)
--   3. Campus Backups Snapshot table (`campus_backups`)
--   4. Staff Attendance logs (`staff_attendance`)
--   5. Realtime Publication enablement for live phone <-> desktop sync
--   6. Safe column additions for `students` & `attendance_records`
-- Safe & idempotent: run once in Supabase SQL Editor (`oyttyawpiqdfdzaasvvr`).
-- ============================================================================

-- 1. Shared Cloud Document Serial Numbers (global across all phones & PCs)
CREATE TABLE IF NOT EXISTS public.document_serials (
    category_code TEXT NOT NULL,
    year TEXT NOT NULL,
    last_seq INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (category_code, year)
);
ALTER TABLE public.document_serials ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "document_serials_select_auth" ON public.document_serials;
CREATE POLICY "document_serials_select_auth" ON public.document_serials
  FOR SELECT TO authenticated USING (true);
REVOKE ALL ON TABLE public.document_serials FROM anon;
GRANT SELECT ON TABLE public.document_serials TO authenticated;

CREATE OR REPLACE FUNCTION public.next_document_serial(p_category TEXT, p_year TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cat TEXT := upper(trim(COALESCE(NULLIF(p_category, ''), 'DOC')));
  v_yr  TEXT := trim(COALESCE(NULLIF(p_year, ''), to_char(NOW(), 'YYYY')));
  v_seq INTEGER;
BEGIN
  INSERT INTO public.document_serials (category_code, year, last_seq, updated_at)
  VALUES (v_cat, v_yr, 1, NOW())
  ON CONFLICT (category_code, year)
  DO UPDATE SET last_seq = public.document_serials.last_seq + 1, updated_at = NOW()
  RETURNING last_seq INTO v_seq;
  RETURN v_seq;
END;
$$;
GRANT EXECUTE ON FUNCTION public.next_document_serial(TEXT, TEXT) TO authenticated;

-- 2. Recurring General Attendance Templates
CREATE TABLE IF NOT EXISTS public.general_attendance_templates (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    template_name TEXT NOT NULL,
    default_time TEXT DEFAULT '07:00',
    default_level TEXT DEFAULT 'ALL',
    location TEXT,
    notes TEXT,
    created_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.general_attendance_templates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "gen_att_tpl_select_auth" ON public.general_attendance_templates;
CREATE POLICY "gen_att_tpl_select_auth" ON public.general_attendance_templates
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "gen_att_tpl_manage_auth" ON public.general_attendance_templates;
CREATE POLICY "gen_att_tpl_manage_auth" ON public.general_attendance_templates
  FOR ALL TO authenticated
  USING (
    public.has_role(ARRAY['admin','principal','coordinator','teacher','operations','super_admin','central_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
  )
  WITH CHECK (
    public.has_role(ARRAY['admin','principal','coordinator','teacher','operations','super_admin','central_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
  );
REVOKE ALL ON TABLE public.general_attendance_templates FROM anon;
GRANT ALL ON TABLE public.general_attendance_templates TO authenticated;

-- 3. Staff Attendance logs (for Geofence/Wi-Fi check-ins -> Payroll integration)
CREATE TABLE IF NOT EXISTS public.staff_attendance (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    staff_id TEXT NOT NULL,
    staff_name TEXT,
    date DATE NOT NULL,
    status TEXT DEFAULT 'present',
    check_in TEXT,
    check_out TEXT,
    method TEXT DEFAULT 'geofence',
    location TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_staff_att_date ON public.staff_attendance(date DESC);
CREATE INDEX IF NOT EXISTS idx_staff_att_staff ON public.staff_attendance(staff_id);
ALTER TABLE public.staff_attendance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "staff_att_select_auth" ON public.staff_attendance;
CREATE POLICY "staff_att_select_auth" ON public.staff_attendance
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "staff_att_manage_auth" ON public.staff_attendance;
CREATE POLICY "staff_att_manage_auth" ON public.staff_attendance
  FOR ALL TO authenticated
  USING (
    public.has_role(ARRAY['admin','principal','hr','coordinator','super_admin','central_admin'])
    OR staff_id = auth.uid()::text
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
  )
  WITH CHECK (
    public.has_role(ARRAY['admin','principal','hr','coordinator','super_admin','central_admin'])
    OR staff_id = auth.uid()::text
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
  );
REVOKE ALL ON TABLE public.staff_attendance FROM anon;
GRANT ALL ON TABLE public.staff_attendance TO authenticated;

-- 4. Optional Cloud Backup Metadata & Snapshots (Admin-only)
CREATE TABLE IF NOT EXISTS public.campus_backups (
    id TEXT PRIMARY KEY,
    label TEXT,
    encrypted BOOLEAN DEFAULT false,
    record_count INTEGER DEFAULT 0,
    created_by TEXT,
    payload JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.campus_backups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "campus_backups_admin_only" ON public.campus_backups;
CREATE POLICY "campus_backups_admin_only" ON public.campus_backups
  FOR ALL TO authenticated
  USING (
    public.has_role(ARRAY['admin','super_admin','central_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
  )
  WITH CHECK (
    public.has_role(ARRAY['admin','super_admin','central_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
  );
REVOKE ALL ON TABLE public.campus_backups FROM anon;
GRANT ALL ON TABLE public.campus_backups TO authenticated;

-- 5. Enable Supabase Realtime live updates on key ERP tables
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'general_attendance_sessions',
    'attendance_records',
    'student_leaves',
    'exam_marks',
    'students',
    'student_sick_logs'
  ] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      BEGIN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      EXCEPTION WHEN duplicate_object THEN
        -- Already added
      END;
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
