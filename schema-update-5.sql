-- ============================================================================
-- THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES — Schema Migration Update 5
-- Auto-verify & link Google Sign-In directly to existing Staff accounts
-- when the user's verified email already exists in `public.staff`.
-- Safe & idempotent: uses CREATE OR REPLACE + DROP POLICY IF EXISTS.
-- ============================================================================

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS school_id TEXT DEFAULT 'tgcis';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar TEXT;

-- 1. Allow authenticated users to read their own staff row by matching email
--    (in addition to user_id = auth.uid() or admin/principal/hr roles).
ALTER TABLE IF EXISTS public.staff ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff_select" ON public.staff;
CREATE POLICY "staff_select" ON public.staff
  FOR SELECT TO authenticated
  USING (
    public.has_role(ARRAY['admin','principal','hr','super_admin'])
    OR user_id = auth.uid()
    OR lower(email) = lower(COALESCE(auth.jwt()->>'email', ''))
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
  );

-- 2. Helper: safely map staff role/designation without ever escalating to super_admin
CREATE OR REPLACE FUNCTION public._map_staff_role(p_role TEXT, p_designation TEXT)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_raw TEXT := lower(COALESCE(p_role, '') || ' ' || COALESCE(p_designation, ''));
BEGIN
  IF v_raw ~ '\mprincipal\M' AND v_raw !~ '\m(vice|assist|deputy)\M' THEN
    RETURN 'principal';
  ELSIF v_raw ~ '\m(vice principal|coordinator|headmaster|dean|hod)\M' THEN
    RETURN 'coordinator';
  ELSIF v_raw ~ '\m(accountant|cashier|bursar|accounts)\M' THEN
    RETURN 'accountant';
  ELSIF v_raw ~ '\mfinance\M' THEN
    RETURN 'finance';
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

-- 3. Authoritative SECURITY DEFINER RPC called on Google Login by auth-service.js
--    Matches auth.jwt()->>'email' against public.staff (case-insensitive),
--    skips inactive/resigned/terminated staff, upserts public.profiles,
--    and links staff.user_id = auth.uid().
CREATE OR REPLACE FUNCTION public.claim_staff_profile_by_email()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid   UUID := auth.uid();
  v_email TEXT := lower(trim(COALESCE(auth.jwt()->>'email', '')));
  v_staff RECORD;
  v_existing RECORD;
  v_role  TEXT;
  v_scope TEXT;
  v_school_id TEXT;
  v_profile RECORD;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RETURN NULL;
  END IF;

  -- Do not override already rejected/deactivated profiles
  SELECT * INTO v_existing FROM public.profiles WHERE id = v_uid;
  IF FOUND AND (v_existing.role = 'rejected' OR v_existing.is_active = false) THEN
    RETURN NULL;
  END IF;

  -- Look up active staff record matching the verified JWT email
  SELECT * INTO v_staff
  FROM public.staff
  WHERE lower(trim(email)) = v_email
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF lower(COALESCE(v_staff.status, 'active')) ~ '(inactive|resign|terminat|suspend|blocked|rejected|left|dismiss)' THEN
    RETURN NULL;
  END IF;

  v_role := public._map_staff_role(v_staff.role, v_staff.designation);
  v_scope := CASE
    WHEN v_role IN ('principal','coordinator','admin','hr','librarian') THEN 'school_wide'
    WHEN v_role IN ('accountant','finance') THEN 'finance_scope'
    WHEN v_role = 'operations' THEN 'operations_scope'
    WHEN v_role = 'office_boy' THEN 'own_records'
    WHEN COALESCE(v_staff.assigned_class, '') <> '' THEN 'assigned_class'
    ELSE 'own_records'
  END;

  v_school_id := COALESCE(to_jsonb(v_staff)->>'school_id', 'tgcis');

  INSERT INTO public.profiles (
    id, email, name, role, scope, title, department, phone, school_id,
    assigned_class, assigned_section, is_active
  )
  VALUES (
    v_uid,
    v_email,
    COALESCE(v_staff.name, split_part(v_email, '@', 1)),
    v_role,
    v_scope,
    COALESCE(NULLIF(v_staff.designation, ''), NULLIF(v_staff.role, ''), 'Staff Member'),
    COALESCE(NULLIF(v_staff.department, ''), 'General'),
    v_staff.phone,
    v_school_id,
    v_staff.assigned_class,
    v_staff.assigned_section,
    true
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    name = COALESCE(NULLIF(EXCLUDED.name, ''), public.profiles.name),
    role = CASE WHEN public.profiles.role = 'pending' OR public.profiles.role IS NULL THEN EXCLUDED.role ELSE public.profiles.role END,
    scope = CASE WHEN public.profiles.role = 'pending' OR public.profiles.role IS NULL THEN EXCLUDED.scope ELSE public.profiles.scope END,
    title = CASE WHEN public.profiles.role = 'pending' OR public.profiles.role IS NULL THEN EXCLUDED.title ELSE public.profiles.title END,
    department = COALESCE(NULLIF(EXCLUDED.department, ''), public.profiles.department),
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    school_id = COALESCE(EXCLUDED.school_id, public.profiles.school_id),
    assigned_class = COALESCE(EXCLUDED.assigned_class, public.profiles.assigned_class),
    assigned_section = COALESCE(EXCLUDED.assigned_section, public.profiles.assigned_section),
    is_active = true
  RETURNING * INTO v_profile;

  UPDATE public.staff
  SET user_id = v_uid, updated_at = NOW()
  WHERE id = v_staff.id AND (user_id IS NULL OR user_id = v_uid);

  RETURN to_jsonb(v_profile);
END;
$$;

GRANT EXECUTE ON FUNCTION public.claim_staff_profile_by_email() TO authenticated;

-- 4. Upgrade handle_new_user() trigger so first-time Google OAuth signups whose
--    email already exists in public.staff bypass "pending" immediately at signup.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email TEXT := lower(trim(COALESCE(NEW.email, '')));
  v_staff RECORD;
  v_staff_id TEXT := NULL;
  v_name  TEXT := NULL;
  v_role  TEXT;
  v_scope TEXT;
  v_title TEXT;
  v_dept  TEXT := 'Unassigned';
  v_phone TEXT := NULL;
  v_school_id TEXT := 'tgcis';
  v_class TEXT := NULL;
  v_section TEXT := NULL;
BEGIN
  IF v_email = lower('cmbasith786@gmail.com') THEN
    v_role  := 'super_admin';
    v_scope := 'group_wide';
    v_title := 'Executive Director & Super Administrator';
    v_dept  := 'Executive Governance';
  ELSE
    SELECT * INTO v_staff
    FROM public.staff
    WHERE lower(trim(email)) = v_email
      AND lower(COALESCE(status, 'active')) !~ '(inactive|resign|terminat|suspend|blocked|rejected|left|dismiss)'
    LIMIT 1;

    IF FOUND THEN
      v_staff_id := v_staff.id;
      v_name := v_staff.name;
      v_role := public._map_staff_role(v_staff.role, v_staff.designation);
      v_scope := CASE
        WHEN v_role IN ('principal','coordinator','admin','hr','librarian') THEN 'school_wide'
        WHEN v_role IN ('accountant','finance') THEN 'finance_scope'
        WHEN v_role = 'operations' THEN 'operations_scope'
        WHEN v_role = 'office_boy' THEN 'own_records'
        WHEN COALESCE(v_staff.assigned_class, '') <> '' THEN 'assigned_class'
        ELSE 'own_records'
      END;
      v_title := COALESCE(NULLIF(v_staff.designation, ''), NULLIF(v_staff.role, ''), 'Staff Member');
      v_dept := COALESCE(NULLIF(v_staff.department, ''), 'General');
      v_phone := v_staff.phone;
      v_school_id := COALESCE(to_jsonb(v_staff)->>'school_id', 'tgcis');
      v_class := v_staff.assigned_class;
      v_section := v_staff.assigned_section;
    ELSE
      v_role  := 'pending';
      v_scope := 'own_records';
      v_title := 'Pending Google Verification';
    END IF;
  END IF;

  INSERT INTO public.profiles (
    id, email, name, role, scope, title, department, phone, school_id,
    assigned_class, assigned_section, avatar, is_active
  )
  VALUES (
    NEW.id,
    v_email,
    COALESCE(v_name, NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(v_email, '@', 1)),
    v_role,
    v_scope,
    v_title,
    v_dept,
    v_phone,
    v_school_id,
    v_class,
    v_section,
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture', NULL),
    true
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    name = COALESCE(public.profiles.name, EXCLUDED.name),
    avatar = COALESCE(public.profiles.avatar, EXCLUDED.avatar);

  IF v_staff_id IS NOT NULL THEN
    UPDATE public.staff
    SET user_id = NEW.id, updated_at = NOW()
    WHERE id = v_staff_id AND user_id IS NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 5. Keep staff_directory private (authenticated-only) and include accountant / central_admin / super_admin
DROP VIEW IF EXISTS public.staff_directory;
CREATE VIEW public.staff_directory AS
  SELECT id, emp_id, name, email, role, department, designation, phone,
         joining_date, status, assigned_class, assigned_section, assigned_subject
  FROM public.staff
  WHERE public.has_role(ARRAY['admin','super_admin','central_admin','principal','coordinator','teacher','finance','accountant','hr','librarian','operations','office_boy']);

REVOKE ALL ON public.staff_directory FROM anon;
GRANT SELECT ON public.staff_directory TO authenticated;

NOTIFY pgrst, 'reload schema';
