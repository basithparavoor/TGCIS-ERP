-- ============================================================================
-- THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES — Schema Migration Update 8
-- Rename SUHAIRUDHEEN K -> SUHAIRUDHEEN NURANI (Founder, NOT Principal)
-- across staff, profiles, and schools tables.
-- ============================================================================

UPDATE public.staff
SET name = 'SUHAIRUDHEEN NURANI',
    designation = 'Founder',
    role = CASE WHEN lower(role) = 'principal' THEN 'founder' ELSE role END,
    updated_at = NOW()
WHERE name ILIKE '%suhair%';

UPDATE public.profiles
SET name = 'SUHAIRUDHEEN NURANI',
    title = 'Founder',
    role = CASE WHEN lower(role) = 'principal' THEN 'chairman' ELSE role END,
    updated_at = NOW()
WHERE name ILIKE '%suhair%';

-- Ensure schools table does not list Founder as campus Principal
DO $$
BEGIN
  IF to_regclass('public.schools') IS NOT NULL THEN
    UPDATE public.schools
    SET principal_name = CASE
      WHEN lower(id) LIKE '%choumini%' THEN 'Murshid Alimi'
      ELSE 'Naseeb Nurani'
    END
    WHERE principal_name ILIKE '%suhair%';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
