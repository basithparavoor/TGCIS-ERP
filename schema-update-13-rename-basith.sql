-- ============================================================================
-- TGCIS ERP — Schema Update 13: Rename display name to BASITH ADANY
-- Email (cmbasith786@gmail.com) remains UNCHANGED for auth & RLS.
-- Safe & idempotent: run once in Supabase SQL Editor.
-- ============================================================================

UPDATE public.profiles
   SET name = 'BASITH ADANY',
       updated_at = NOW()
 WHERE lower(trim(email)) = 'cmbasith786@gmail.com'
    OR lower(trim(COALESCE(name, ''))) IN ('c. m. basith', 'cm basith', 'c.m. basith');

DO $$
DECLARE
  v_rec RECORD;
BEGIN
  -- Helper list of (table, text column) pairs to rename safely if they exist
  FOR v_rec IN
    SELECT * FROM (VALUES
      ('staff',                  'name'),
      ('schools',                'principal_name'),
      ('institutions',           'principal_name'),
      ('exam_invigilators',      'staff_name'),
      ('exam_halls',             'invigilator_name'),
      ('quran_exam_halls',       'invigilator_name'),
      ('exam_timetable',         'assigned_teacher_name'),
      ('exam_marks',             'entered_by'),
      ('exam_fee_payments',      'collected_by_name'),
      ('exam_fee_configs',       'assigned_collector_name'),
      ('quran_exam_evaluations', 'evaluated_by'),
      ('staff_tasks',            'assigned_to_name'),
      ('staff_tasks',            'assigned_by_name')
    ) AS t(tbl, col)
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = v_rec.tbl AND column_name = v_rec.col
    ) THEN
      EXECUTE format(
        'UPDATE public.%I SET %I = ''BASITH ADANY'' WHERE lower(trim(COALESCE(%I, ''''))) IN (''c. m. basith'', ''cm basith'', ''c.m. basith'')',
        v_rec.tbl, v_rec.col, v_rec.col
      );
    END IF;
  END LOOP;

  -- Also match by email where available
  IF to_regclass('public.staff') IS NOT NULL THEN
    UPDATE public.staff SET name = 'BASITH ADANY' WHERE lower(trim(email)) = 'cmbasith786@gmail.com';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'schools' AND column_name = 'principal_email'
  ) THEN
    UPDATE public.schools SET principal_name = 'BASITH ADANY' WHERE lower(trim(COALESCE(principal_email, ''))) = 'cmbasith786@gmail.com';
  END IF;

  -- JSONB columns (app_settings & exam_day_arrangements)
  IF to_regclass('public.app_settings') IS NOT NULL THEN
    UPDATE public.app_settings
       SET value = replace(replace(replace(value::text, 'C. M. Basith', 'BASITH ADANY'), 'CM Basith', 'BASITH ADANY'), 'C.M. Basith', 'BASITH ADANY')::jsonb
     WHERE id IN ('institution_profile', 'group_profile', 'group_schools_registry')
       AND value::text ~* 'c\.?\s*m\.?\s*basith';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'exam_day_arrangements' AND column_name = 'invigilators'
  ) THEN
    UPDATE public.exam_day_arrangements
       SET invigilators = replace(replace(replace(invigilators::text, 'C. M. Basith', 'BASITH ADANY'), 'CM Basith', 'BASITH ADANY'), 'C.M. Basith', 'BASITH ADANY')::jsonb
     WHERE invigilators::text ~* 'c\.?\s*m\.?\s*basith';
  END IF;
END $$;
