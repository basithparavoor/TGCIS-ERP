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

  IF to_regclass('public.institutions') IS NOT NULL THEN
    UPDATE public.institutions
       SET principal_name = 'BASITH ADANY'
     WHERE lower(trim(COALESCE(principal_name, ''))) IN ('c. m. basith', 'cm basith', 'c.m. basith');
  END IF;

  IF to_regclass('public.schools') IS NOT NULL THEN
    UPDATE public.schools
       SET principal = 'BASITH ADANY'
     WHERE lower(trim(COALESCE(principal, ''))) IN ('c. m. basith', 'cm basith', 'c.m. basith');
  END IF;
END $$;
