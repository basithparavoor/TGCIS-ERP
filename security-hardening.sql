-- ============================================================================
-- THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES — Security Hardening Migration
-- Fixes:
--   1. CRITICAL: Prevent self privilege escalation on public.profiles
--      (restrict INSERT to role='pending', remove unrestricted self UPDATE,
--       add BEFORE UPDATE trigger guarding role/scope/is_super_admin/is_active)
--   2. CRITICAL: Revoke anonymous (anon) read/write access on internal ERP tables
--      (attendance_records, student_leaves, admission_inquiries, exam_*,
--       induccion_passed_candidates, pocket_money_*, dormitories, sick_logs,
--       campus_wifi_networks, campus_geofence_zones, general_attendance_sessions, etc.)
-- Safe & idempotent: uses CREATE OR REPLACE / DROP POLICY IF EXISTS.
-- Public pages (index.html, admission.html) retain read access to
-- admission_form_fields, admission_fees, admission_settings, app_settings,
-- and INSERT access to admission_inquiries / admissions_applications.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Lock down public.profiles (Prevent Self Privilege Escalation)
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_insert_self_pending" ON public.profiles;
CREATE POLICY "profiles_insert_self_pending" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    id = auth.uid()
    AND role = 'pending'
    AND COALESCE(is_super_admin, false) = false
    AND COALESCE(scope, 'own_records') = 'own_records'
  );

DROP POLICY IF EXISTS "profiles_update_admin_or_self" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_admin" ON public.profiles;
CREATE POLICY "profiles_update_admin" ON public.profiles
  FOR UPDATE TO authenticated
  USING (
    public.has_role(ARRAY['admin','super_admin','central_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
  )
  WITH CHECK (
    public.has_role(ARRAY['admin','super_admin','central_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
  );

-- Defense-in-depth trigger: block non-admins from changing privileged columns
CREATE OR REPLACE FUNCTION public.guard_profiles_privileged_columns()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_is_admin BOOLEAN;
BEGIN
  -- Allow server/postgres/service_role migrations & SECURITY DEFINER RPCs with no auth uid
  IF auth.uid() IS NULL OR current_setting('role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  v_is_admin := public.has_role(ARRAY['admin','super_admin','central_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com');

  IF NOT v_is_admin THEN
    IF NEW.role IS DISTINCT FROM OLD.role
      OR NEW.scope IS DISTINCT FROM OLD.scope
      OR NEW.is_super_admin IS DISTINCT FROM OLD.is_super_admin
      OR NEW.is_active IS DISTINCT FROM OLD.is_active
      OR NEW.school_id IS DISTINCT FROM OLD.school_id
    THEN
      RAISE EXCEPTION 'Unauthorized attempt to modify privileged profile fields.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profiles_privileges ON public.profiles;
CREATE TRIGGER trg_guard_profiles_privileges
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profiles_privileged_columns();

-- ----------------------------------------------------------------------------
-- 2. Lock down attendance_records (remove FOR ALL TO anon)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.attendance_records') IS NOT NULL THEN
    ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "attendance_records_read" ON public.attendance_records;
    DROP POLICY IF EXISTS "attendance_records_select" ON public.attendance_records;
    DROP POLICY IF EXISTS "attendance_records_manage" ON public.attendance_records;
    DROP POLICY IF EXISTS "attendance_records_insert" ON public.attendance_records;
    DROP POLICY IF EXISTS "attendance_records_update" ON public.attendance_records;
    DROP POLICY IF EXISTS "attendance_records_delete" ON public.attendance_records;

    REVOKE ALL ON TABLE public.attendance_records FROM anon;
    GRANT ALL ON TABLE public.attendance_records TO authenticated;

    CREATE POLICY "attendance_records_select" ON public.attendance_records
      FOR SELECT TO authenticated USING (true);
    CREATE POLICY "attendance_records_manage" ON public.attendance_records
      FOR ALL TO authenticated
      USING (
        public.has_role(ARRAY['admin','principal','coordinator','teacher','operations','super_admin','central_admin'])
        OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
      )
      WITH CHECK (
        public.has_role(ARRAY['admin','principal','coordinator','teacher','operations','super_admin','central_admin'])
        OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
      );
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Lock down student_leaves (remove FOR ALL TO anon)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.student_leaves') IS NOT NULL THEN
    ALTER TABLE public.student_leaves ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "student_leaves_read" ON public.student_leaves;
    DROP POLICY IF EXISTS "student_leaves_select" ON public.student_leaves;
    DROP POLICY IF EXISTS "student_leaves_manage" ON public.student_leaves;

    REVOKE ALL ON TABLE public.student_leaves FROM anon;
    GRANT ALL ON TABLE public.student_leaves TO authenticated;

    CREATE POLICY "student_leaves_select" ON public.student_leaves
      FOR SELECT TO authenticated USING (true);
    CREATE POLICY "student_leaves_manage" ON public.student_leaves
      FOR ALL TO authenticated
      USING (
        public.has_role(ARRAY['admin','principal','coordinator','teacher','warden','operations','super_admin','central_admin'])
        OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
      )
      WITH CHECK (
        public.has_role(ARRAY['admin','principal','coordinator','teacher','warden','operations','super_admin','central_admin'])
        OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
      );
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Lock down admission_inquiries (public INSERT only; admin/staff read/manage)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.admission_inquiries') IS NOT NULL THEN
    ALTER TABLE public.admission_inquiries ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "admission_inquiries_insert_public" ON public.admission_inquiries;
    DROP POLICY IF EXISTS "admission_inquiries_read_all" ON public.admission_inquiries;
    DROP POLICY IF EXISTS "admission_inquiries_manage_auth" ON public.admission_inquiries;

    REVOKE ALL ON TABLE public.admission_inquiries FROM anon;
    GRANT INSERT ON TABLE public.admission_inquiries TO anon;
    GRANT ALL ON TABLE public.admission_inquiries TO authenticated;

    CREATE POLICY "admission_inquiries_insert_public" ON public.admission_inquiries
      FOR INSERT TO anon, authenticated WITH CHECK (true);

    CREATE POLICY "admission_inquiries_read_staff" ON public.admission_inquiries
      FOR SELECT TO authenticated
      USING (
        public.has_role(ARRAY['admin','principal','coordinator','super_admin','central_admin'])
        OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
      );

    CREATE POLICY "admission_inquiries_manage_staff" ON public.admission_inquiries
      FOR ALL TO authenticated
      USING (
        public.has_role(ARRAY['admin','principal','coordinator','super_admin','central_admin'])
        OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
      )
      WITH CHECK (
        public.has_role(ARRAY['admin','principal','coordinator','super_admin','central_admin'])
        OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
      );
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. Lock down user_sessions & user_session_logs (authenticated-only)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['user_sessions', 'user_session_logs'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
      EXECUTE format('GRANT ALL ON TABLE public.%I TO authenticated', t);
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 6. Remove anon SELECT from all internal ERP tables (authenticated-only)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  rec RECORD;
  tbls TEXT[] := ARRAY[
    'academic_classes',
    'academic_subjects',
    'academic_periods',
    'academic_sessions',
    'exam_assessments',
    'timetables',
    'certificates',
    'calendar_events',
    'assignments',
    'student_merits',
    'teacher_substitutions',
    'exam_halls',
    'exam_timetable',
    'exam_invigilators',
    'exam_day_arrangements',
    'exam_marks',
    'exam_fee_configs',
    'exam_fee_payments',
    'admission_desk_duties',
    'induccion_passed_candidates',
    'dormitories',
    'student_sick_logs',
    'pocket_money_transactions',
    'staff_level_assignments',
    'staff_wallet_handovers',
    'campus_wifi_networks',
    'campus_geofence_zones',
    'general_attendance_sessions',
    'syllabus_topics'
  ];
  t TEXT;
BEGIN
  FOREACH t IN ARRAY tbls LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE SELECT ON TABLE public.%I FROM anon', t);
      -- Drop any legacy *_select or *_read policy granting anon access
      FOR rec IN
        SELECT policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename = t
          AND cmd = 'SELECT'
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', rec.policyname, t);
      END LOOP;
      -- Recreate authenticated-only SELECT policy
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)', t || '_select_auth', t);
    END IF;
  END LOOP;
END $$;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
