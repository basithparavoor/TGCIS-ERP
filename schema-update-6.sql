-- ============================================================================
-- THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES — Schema Migration Update 6
-- Adds `general_attendance_sessions` for custom-named General Attendance
-- (Level-assigned teachers for their assigned level, Principal/Admin for all).
-- Safe & idempotent.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.general_attendance_sessions (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    session_name TEXT NOT NULL,
    level_scope TEXT DEFAULT 'ALL',
    date DATE NOT NULL,
    time TEXT,
    location TEXT,
    notes TEXT,
    taken_by TEXT,
    taken_by_id TEXT,
    taken_by_email TEXT,
    taken_by_role TEXT,
    recorded_at TIMESTAMPTZ,
    counts JSONB DEFAULT '{}',
    entries JSONB DEFAULT '[]',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gen_att_date ON public.general_attendance_sessions(date DESC);
CREATE INDEX IF NOT EXISTS idx_gen_att_scope ON public.general_attendance_sessions(level_scope);

ALTER TABLE public.general_attendance_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "general_attendance_sessions_select" ON public.general_attendance_sessions;
DROP POLICY IF EXISTS "general_attendance_sessions_select_auth" ON public.general_attendance_sessions;
CREATE POLICY "general_attendance_sessions_select_auth" ON public.general_attendance_sessions
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "general_attendance_sessions_manage" ON public.general_attendance_sessions;
CREATE POLICY "general_attendance_sessions_manage" ON public.general_attendance_sessions
  FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','coordinator','teacher','operations','super_admin','central_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
  ) WITH CHECK (
    public.has_role(ARRAY['admin','principal','coordinator','teacher','operations','super_admin','central_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
  );

REVOKE ALL ON TABLE public.general_attendance_sessions FROM anon;
GRANT ALL ON TABLE public.general_attendance_sessions TO authenticated;

-- Ensure attendance_records also has all columns used by attendance-module.js
ALTER TABLE IF EXISTS public.attendance_records ADD COLUMN IF NOT EXISTS school_id TEXT DEFAULT 'tgcis';
ALTER TABLE IF EXISTS public.attendance_records ADD COLUMN IF NOT EXISTS class_id TEXT;
ALTER TABLE IF EXISTS public.attendance_records ADD COLUMN IF NOT EXISTS class_name TEXT;
ALTER TABLE IF EXISTS public.attendance_records ADD COLUMN IF NOT EXISTS time TEXT;
ALTER TABLE IF EXISTS public.attendance_records ADD COLUMN IF NOT EXISTS method TEXT;
ALTER TABLE IF EXISTS public.attendance_records ADD COLUMN IF NOT EXISTS confidence TEXT;
ALTER TABLE IF EXISTS public.attendance_records ADD COLUMN IF NOT EXISTS rfid_uid TEXT;
ALTER TABLE IF EXISTS public.attendance_records ADD COLUMN IF NOT EXISTS remarks TEXT;

NOTIFY pgrst, 'reload schema';
