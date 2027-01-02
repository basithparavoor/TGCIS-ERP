-- ============================================================================
-- TGCIS ERP — Schema Update 10: Finance Role RLS & Exam Fee Lockdown
-- Safe & idempotent: run once in Supabase SQL Editor.
-- Fixes:
--   1. Adds 'finance' role to exam_fee_payments & exam_fee_configs RLS policies
--      so Finance users can actually save Exam Fee receipts (no 42501 error).
--   2. Updates public._map_staff_role() so "Finance & Accounts" maps to 'finance'
--      instead of 'accountant' (while keeping Accountant/Cashier/Bursar distinct).
--   3. Ensures Hashim Sarkar Thaibi's profile is role = 'finance', scope = 'finance_scope'.
-- ============================================================================

-- 1. Include 'finance' in exam_fee_configs_manage
DROP POLICY IF EXISTS "exam_fee_configs_manage" ON public.exam_fee_configs;
CREATE POLICY "exam_fee_configs_manage" ON public.exam_fee_configs FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','finance','accountant','coordinator','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','finance','accountant','coordinator','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);

-- 2. Include 'finance' in exam_fee_payments_manage
DROP POLICY IF EXISTS "exam_fee_payments_manage" ON public.exam_fee_payments;
CREATE POLICY "exam_fee_payments_manage" ON public.exam_fee_payments FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','finance','accountant','coordinator','teacher','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','finance','accountant','coordinator','teacher','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);

-- 2b. Include 'finance' & 'accountant' in exam_marks_manage & exam_attendance (when assigned invigilation duty)
DROP POLICY IF EXISTS "exam_marks_manage" ON public.exam_marks;
CREATE POLICY "exam_marks_manage" ON public.exam_marks FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','coordinator','teacher','finance','accountant','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','coordinator','teacher','finance','accountant','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);

DO $$
BEGIN
  IF to_regclass('public.exam_attendance') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "exam_attendance_manage" ON public.exam_attendance';
    EXECUTE 'CREATE POLICY "exam_attendance_manage" ON public.exam_attendance FOR ALL TO authenticated USING (
      public.has_role(ARRAY[''admin'',''principal'',''coordinator'',''teacher'',''finance'',''accountant'',''super_admin''])
      OR lower(COALESCE(auth.jwt()->>''email'', '''')) = lower(''cmbasith786@gmail.com'')
    ) WITH CHECK (
      public.has_role(ARRAY[''admin'',''principal'',''coordinator'',''teacher'',''finance'',''accountant'',''super_admin''])
      OR lower(COALESCE(auth.jwt()->>''email'', '''')) = lower(''cmbasith786@gmail.com'')
    )';
  END IF;
  IF to_regclass('public.quran_exam_evaluations') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "quran_exam_evaluations_manage" ON public.quran_exam_evaluations';
    EXECUTE 'CREATE POLICY "quran_exam_evaluations_manage" ON public.quran_exam_evaluations FOR ALL TO authenticated USING (
      public.has_role(ARRAY[''admin'',''principal'',''coordinator'',''teacher'',''finance'',''accountant'',''super_admin''])
      OR lower(COALESCE(auth.jwt()->>''email'', '''')) = lower(''cmbasith786@gmail.com'')
    ) WITH CHECK (
      public.has_role(ARRAY[''admin'',''principal'',''coordinator'',''teacher'',''finance'',''accountant'',''super_admin''])
      OR lower(COALESCE(auth.jwt()->>''email'', '''')) = lower(''cmbasith786@gmail.com'')
    )';
  END IF;
END $$;

-- 2c. Ensure exam_invigilators has staff_email & staff_phone columns (prevents HTTP 400 on insert)
DO $$
BEGIN
  IF to_regclass('public.exam_invigilators') IS NOT NULL THEN
    ALTER TABLE public.exam_invigilators ADD COLUMN IF NOT EXISTS staff_email TEXT;
    ALTER TABLE public.exam_invigilators ADD COLUMN IF NOT EXISTS staff_phone TEXT;
  END IF;
END $$;

-- 3. Map "Finance & Accounts" to 'finance' (explicit Accountant/Cashier/Bursar still -> 'accountant')
CREATE OR REPLACE FUNCTION public._map_staff_role(p_role TEXT, p_designation TEXT)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_raw TEXT := lower(COALESCE(p_role, '') || ' ' || COALESCE(p_designation, ''));
BEGIN
  IF v_raw ~ '\mprincipal\M' AND v_raw !~ '\m(vice|assist|deputy)\M' THEN
    RETURN 'principal';
  ELSIF v_raw ~ '\m(vice principal|coordinator|headmaster|dean|hod)\M' THEN
    RETURN 'coordinator';
  ELSIF v_raw ~ '\m(accountant|cashier|bursar)\M' THEN
    RETURN 'accountant';
  ELSIF v_raw ~ '\mfinance\M' THEN
    RETURN 'finance';
  ELSIF v_raw ~ '\maccounts\M' THEN
    RETURN 'accountant';
  ELSIF v_raw ~ '\m(hr|human resource)\M' THEN
    RETURN 'hr';
  ELSIF v_raw ~ '\m(librarian|library)\M' THEN
    RETURN 'librarian';
  ELSIF v_raw ~ '\m(admin|administrator)\M' AND v_raw !~ 'super' THEN
    RETURN 'admin';
  ELSIF v_raw ~ '\m(warden|operations|transport|supervisor|clerk)\M' THEN
    RETURN 'operations';
  ELSIF v_raw ~ '\m(office\s*boy|peon|attender)\M' THEN
    RETURN 'office_boy';
  ELSE
    RETURN 'teacher';
  END IF;
END;
$$;

-- 4. Lock Hashim Sarkar Thaibi's profile & staff record to TGCIS-MAJHIKHANDA ('tgcis')
--    as 'finance' with exam_fees-only defaults (clears accidental custom_modules overrides).
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS school_id TEXT DEFAULT 'tgcis';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS custom_modules JSONB;
ALTER TABLE public.staff ADD COLUMN IF NOT EXISTS school_id TEXT DEFAULT 'tgcis';

-- 5. Migrate legacy 'tps' default campus IDs to 'tgcis' (TGCIS-MAJHIKHANDA)
--    across core tables so no user (including Super Admin) or new record shows 'tps'.
DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'profiles', 'students', 'staff', 'facilities', 'invoices',
    'attendance_records', 'student_leaves', 'admissions_applications', 'notices'
  ] LOOP
    IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS school_id TEXT DEFAULT ''tgcis''', v_tbl);
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN school_id SET DEFAULT ''tgcis''', v_tbl);
      EXECUTE format('UPDATE public.%I SET school_id = ''tgcis'' WHERE school_id IS NULL OR trim(school_id) = '''' OR lower(trim(school_id)) = ''tps''', v_tbl);
    END IF;
  END LOOP;
END $$;

UPDATE public.profiles
SET
  role = 'finance',
  scope = 'finance_scope',
  school_id = 'tgcis',
  custom_modules = NULL,
  updated_at = NOW()
WHERE lower(trim(email)) = 'hasimsarkar555@gmail.com';

UPDATE public.staff
SET
  role = 'finance',
  designation = COALESCE(NULLIF(trim(designation), ''), 'Finance'),
  department = COALESCE(NULLIF(trim(department), ''), 'Finance & Accounts'),
  school_id = 'tgcis',
  status = 'Active',
  updated_at = NOW()
WHERE lower(trim(email)) = 'hasimsarkar555@gmail.com';
