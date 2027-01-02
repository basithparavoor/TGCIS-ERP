-- ============================================================================
-- TGCIS ERP — Schema Update 12: Add MANZAR SAQAFI as Teacher (TGCIS-MAJHIKHANDA)
-- Safe & idempotent: run once in Supabase SQL Editor.
--   - Inserts/updates public.staff with auto-computed next TMS-EMP-XXX ID.
--   - If Manzar has already signed in via Google, promotes public.profiles
--     immediately to role = 'teacher', school_id = 'tgcis', is_active = true.
--   - If he hasn't signed in yet, handle_new_user() (schema-update-5.sql)
--     automatically verifies & assigns role = 'teacher' on first Google sign-in.
-- ============================================================================

ALTER TABLE public.staff ADD COLUMN IF NOT EXISTS school_id TEXT DEFAULT 'tgcis';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS school_id TEXT DEFAULT 'tgcis';

DO $$
DECLARE
  v_max_seq INT := 0;
  v_emp_id  TEXT;
  v_email   TEXT := 'manzar1.9292@gmail.com';
  v_staff_id TEXT;
BEGIN
  SELECT COALESCE(MAX((regexp_match(emp_id, '(\d+)\s*$'))[1]::INT), 0)
    INTO v_max_seq
    FROM public.staff;

  v_emp_id := 'TMS-EMP-' || LPAD((v_max_seq + 1)::TEXT, 3, '0');
  v_staff_id := 'stf_manzar_saqafi';

  INSERT INTO public.staff (
    id, emp_id, name, email, role, department, designation,
    joining_date, status, school_id
  ) VALUES (
    v_staff_id, v_emp_id, 'MANZAR SAQAFI', v_email,
    'Teacher', 'Academics', 'Teacher',
    CURRENT_DATE, 'Active', 'tgcis'
  )
  ON CONFLICT (email) DO UPDATE SET
    name = 'MANZAR SAQAFI',
    role = 'Teacher',
    department = 'Academics',
    designation = 'Teacher',
    status = 'Active',
    school_id = 'tgcis';

  -- If he already signed in with Google before this script ran, activate his profile now.
  UPDATE public.profiles
     SET name = 'MANZAR SAQAFI',
         role = 'teacher',
         scope = 'own_records',
         title = 'Teacher',
         department = 'Academics',
         school_id = 'tgcis',
         is_active = true,
         updated_at = NOW()
   WHERE lower(trim(email)) = lower(v_email);
END $$;
