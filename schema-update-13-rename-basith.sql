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
BEGIN
  IF to_regclass('public.staff') IS NOT NULL THEN
    UPDATE public.staff
       SET name = 'BASITH ADANY'
     WHERE lower(trim(email)) = 'cmbasith786@gmail.com'
        OR lower(trim(COALESCE(name, ''))) IN ('c. m. basith', 'cm basith', 'c.m. basith');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'schools' AND column_name = 'principal_name'
  ) THEN
    UPDATE public.schools
       SET principal_name = 'BASITH ADANY'
     WHERE lower(trim(COALESCE(principal_name, ''))) IN ('c. m. basith', 'cm basith', 'c.m. basith')
        OR lower(trim(COALESCE(principal_email, ''))) = 'cmbasith786@gmail.com';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'institutions' AND column_name = 'principal_name'
  ) THEN
    UPDATE public.institutions
       SET principal_name = 'BASITH ADANY'
     WHERE lower(trim(COALESCE(principal_name, ''))) IN ('c. m. basith', 'cm basith', 'c.m. basith');
  END IF;

  IF to_regclass('public.app_settings') IS NOT NULL THEN
    UPDATE public.app_settings
       SET value = replace(replace(replace(value::text, 'C. M. Basith', 'BASITH ADANY'), 'CM Basith', 'BASITH ADANY'), 'C.M. Basith', 'BASITH ADANY')::jsonb
     WHERE id IN ('institution_profile', 'group_profile', 'group_schools_registry')
       AND value::text ~* 'c\.?\s*m\.?\s*basith';
  END IF;
END $$;
