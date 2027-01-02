-- ============================================================================
-- THAIBA COLLEGE OF INTEGRATED STUDIES (TGCIS) ERP — Schema Migration Update 4
-- Fixes 404 schema-cache errors (including exam_fee_configs) & enables cloud
-- sync for Exam Logistics, Pocket Money, Admissions Desks, Dormitories,
-- Sickbay, Campus Geofencing, and User Session Logs.
-- Safe & idempotent: uses CREATE TABLE IF NOT EXISTS + DROP POLICY IF EXISTS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Exam Logistics & Fees Suite
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.exam_halls (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    hall_code TEXT NOT NULL,
    hall_name TEXT NOT NULL,
    bench_count INTEGER DEFAULT 8,
    seats_per_bench INTEGER DEFAULT 2,
    benches_per_row INTEGER DEFAULT 2,
    capacity INTEGER DEFAULT 16,
    seating_rule TEXT DEFAULT 'mix_levels',
    room_location TEXT,
    invigilator_id TEXT,
    invigilator_name TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.exam_halls ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "exam_halls_select" ON public.exam_halls;
CREATE POLICY "exam_halls_select" ON public.exam_halls FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "exam_halls_manage" ON public.exam_halls;
CREATE POLICY "exam_halls_manage" ON public.exam_halls FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','coordinator','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','coordinator','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.exam_halls TO authenticated;
GRANT SELECT ON TABLE public.exam_halls TO anon;

CREATE TABLE IF NOT EXISTS public.exam_timetable (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    term TEXT,
    exam_stream TEXT DEFAULT 'Hostel / Madrassa Exam',
    exam_date DATE,
    start_time TEXT,
    end_time TEXT,
    level_or_class TEXT,
    subject TEXT NOT NULL,
    max_marks NUMERIC DEFAULT 100,
    pass_marks NUMERIC DEFAULT 33,
    assigned_teacher_id TEXT,
    assigned_teacher_name TEXT,
    handed_over_at TIMESTAMPTZ,
    marks_status TEXT DEFAULT 'pending',
    marks_submitted_at TIMESTAMPTZ,
    verified_by TEXT,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_exam_timetable_date ON public.exam_timetable(exam_date);
CREATE INDEX IF NOT EXISTS idx_exam_timetable_term ON public.exam_timetable(term);
ALTER TABLE public.exam_timetable ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "exam_timetable_select" ON public.exam_timetable;
CREATE POLICY "exam_timetable_select" ON public.exam_timetable FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "exam_timetable_manage" ON public.exam_timetable;
CREATE POLICY "exam_timetable_manage" ON public.exam_timetable FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','coordinator','teacher','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','coordinator','teacher','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.exam_timetable TO authenticated;
GRANT SELECT ON TABLE public.exam_timetable TO anon;

CREATE TABLE IF NOT EXISTS public.exam_invigilators (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    staff_id TEXT,
    staff_name TEXT,
    staff_email TEXT,
    staff_phone TEXT,
    role_label TEXT DEFAULT 'Invigilator',
    hall_id TEXT,
    hall_name TEXT,
    exam_date DATE,
    subject TEXT,
    start_time TEXT,
    end_time TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.exam_invigilators ADD COLUMN IF NOT EXISTS staff_email TEXT;
ALTER TABLE public.exam_invigilators ADD COLUMN IF NOT EXISTS staff_phone TEXT;
ALTER TABLE public.exam_invigilators ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "exam_invigilators_select" ON public.exam_invigilators;
CREATE POLICY "exam_invigilators_select" ON public.exam_invigilators FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "exam_invigilators_manage" ON public.exam_invigilators;
CREATE POLICY "exam_invigilators_manage" ON public.exam_invigilators FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','coordinator','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','coordinator','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.exam_invigilators TO authenticated;
GRANT SELECT ON TABLE public.exam_invigilators TO anon;

CREATE TABLE IF NOT EXISTS public.exam_day_arrangements (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    exam_date DATE NOT NULL,
    seats JSONB DEFAULT '[]',
    invigilators JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_exam_day_arr_date ON public.exam_day_arrangements(exam_date);
ALTER TABLE public.exam_day_arrangements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "exam_day_arrangements_select" ON public.exam_day_arrangements;
CREATE POLICY "exam_day_arrangements_select" ON public.exam_day_arrangements FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "exam_day_arrangements_manage" ON public.exam_day_arrangements;
CREATE POLICY "exam_day_arrangements_manage" ON public.exam_day_arrangements FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','coordinator','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','coordinator','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.exam_day_arrangements TO authenticated;
GRANT SELECT ON TABLE public.exam_day_arrangements TO anon;

CREATE TABLE IF NOT EXISTS public.exam_marks (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    paper_id TEXT,
    exam_date DATE,
    term TEXT,
    exam_stream TEXT,
    level_or_class TEXT,
    subject TEXT,
    max_marks NUMERIC DEFAULT 100,
    pass_marks NUMERIC DEFAULT 33,
    student_id TEXT NOT NULL,
    admission_no TEXT,
    student_name TEXT,
    marks_obtained NUMERIC DEFAULT 0,
    is_absent BOOLEAN DEFAULT false,
    grade TEXT,
    result TEXT,
    entered_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_exam_marks_paper ON public.exam_marks(paper_id);
CREATE INDEX IF NOT EXISTS idx_exam_marks_student ON public.exam_marks(student_id);
ALTER TABLE public.exam_marks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "exam_marks_select" ON public.exam_marks;
CREATE POLICY "exam_marks_select" ON public.exam_marks FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "exam_marks_manage" ON public.exam_marks;
CREATE POLICY "exam_marks_manage" ON public.exam_marks FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','coordinator','teacher','finance','accountant','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','coordinator','teacher','finance','accountant','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.exam_marks TO authenticated;
GRANT SELECT ON TABLE public.exam_marks TO anon;

-- exam_fee_configs (fixes the 404 error)
CREATE TABLE IF NOT EXISTS public.exam_fee_configs (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    term TEXT NOT NULL,
    level_or_class TEXT DEFAULT 'All',
    amount NUMERIC DEFAULT 0,
    assigned_collector_id TEXT,
    assigned_collector_name TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.exam_fee_configs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "exam_fee_configs_select" ON public.exam_fee_configs;
CREATE POLICY "exam_fee_configs_select" ON public.exam_fee_configs FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "exam_fee_configs_manage" ON public.exam_fee_configs;
CREATE POLICY "exam_fee_configs_manage" ON public.exam_fee_configs FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','finance','accountant','coordinator','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','finance','accountant','coordinator','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.exam_fee_configs TO authenticated;
GRANT SELECT ON TABLE public.exam_fee_configs TO anon;

CREATE TABLE IF NOT EXISTS public.exam_fee_payments (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    term TEXT NOT NULL,
    student_id TEXT NOT NULL,
    admission_no TEXT,
    student_name TEXT,
    level TEXT,
    amount NUMERIC DEFAULT 0,
    mode TEXT DEFAULT 'Cash',
    receipt_no TEXT,
    status TEXT DEFAULT 'paid',
    collected_by TEXT,
    collected_by_id TEXT,
    paid_at TIMESTAMPTZ,
    paid_at_display TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_exam_fee_payments_student ON public.exam_fee_payments(student_id);
CREATE INDEX IF NOT EXISTS idx_exam_fee_payments_term ON public.exam_fee_payments(term);
ALTER TABLE public.exam_fee_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "exam_fee_payments_select" ON public.exam_fee_payments;
CREATE POLICY "exam_fee_payments_select" ON public.exam_fee_payments FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "exam_fee_payments_manage" ON public.exam_fee_payments;
CREATE POLICY "exam_fee_payments_manage" ON public.exam_fee_payments FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','finance','accountant','coordinator','teacher','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','finance','accountant','coordinator','teacher','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.exam_fee_payments TO authenticated;
GRANT SELECT ON TABLE public.exam_fee_payments TO anon;

-- ----------------------------------------------------------------------------
-- 2. Admissions 3-Desk Pipeline
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.admission_desk_duties (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    user_name TEXT,
    user_email TEXT,
    desks JSONB DEFAULT '[]',
    assigned_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.admission_desk_duties ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admission_desk_duties_select" ON public.admission_desk_duties;
CREATE POLICY "admission_desk_duties_select" ON public.admission_desk_duties FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "admission_desk_duties_manage" ON public.admission_desk_duties;
CREATE POLICY "admission_desk_duties_manage" ON public.admission_desk_duties FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.admission_desk_duties TO authenticated;
GRANT SELECT ON TABLE public.admission_desk_duties TO anon;

CREATE TABLE IF NOT EXISTS public.induccion_passed_candidates (
    id TEXT PRIMARY KEY,
    registration_no TEXT,
    admission_no TEXT,
    full_name TEXT,
    class_grade TEXT,
    gender TEXT,
    dob DATE,
    parent_name TEXT,
    parent_phone TEXT,
    address TEXT,
    campus_id TEXT,
    campus_label TEXT,
    intake_batch TEXT,
    pipeline_stage TEXT DEFAULT 'desk1_pending',
    enrollment_status TEXT DEFAULT 'pending',
    written_marks NUMERIC,
    viva_marks NUMERIC,
    total_marks NUMERIC,
    fee_amount NUMERIC DEFAULT 0,
    fee_paid NUMERIC DEFAULT 0,
    fee_mode TEXT,
    receipt_no TEXT,
    fee_paid_at TIMESTAMPTZ,
    photo_data_url TEXT,
    documents JSONB DEFAULT '{}',
    extra_data JSONB DEFAULT '{}',
    eligibility_remarks TEXT,
    principal_remarks TEXT,
    admitted_student_id TEXT,
    desk1_by TEXT,
    desk2_by TEXT,
    desk2_at TIMESTAMPTZ,
    enrolled_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.induccion_passed_candidates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "induccion_passed_candidates_select" ON public.induccion_passed_candidates;
CREATE POLICY "induccion_passed_candidates_select" ON public.induccion_passed_candidates FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "induccion_passed_candidates_manage" ON public.induccion_passed_candidates;
CREATE POLICY "induccion_passed_candidates_manage" ON public.induccion_passed_candidates FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','coordinator','accountant','staff','teacher','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','coordinator','accountant','staff','teacher','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.induccion_passed_candidates TO authenticated;
GRANT SELECT ON TABLE public.induccion_passed_candidates TO anon;

-- ----------------------------------------------------------------------------
-- 3. Dormitories & Sickbay
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.dormitories (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    room_name TEXT NOT NULL,
    gender_scope TEXT DEFAULT 'ALL',
    max_seats INTEGER DEFAULT 10,
    seat_prefix TEXT DEFAULT '',
    seat_start_number INTEGER DEFAULT 1,
    seat_numbers JSONB DEFAULT '[]',
    display_order INTEGER DEFAULT 1,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.dormitories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "dormitories_select" ON public.dormitories;
CREATE POLICY "dormitories_select" ON public.dormitories FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "dormitories_manage" ON public.dormitories;
CREATE POLICY "dormitories_manage" ON public.dormitories FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','coordinator','warden','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','coordinator','warden','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.dormitories TO authenticated;
GRANT SELECT ON TABLE public.dormitories TO anon;

CREATE TABLE IF NOT EXISTS public.student_sick_logs (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    student_id TEXT NOT NULL,
    student_name TEXT,
    admission_no TEXT,
    reason TEXT,
    notes TEXT,
    status TEXT DEFAULT 'sick',
    marked_by TEXT,
    marked_at TIMESTAMPTZ DEFAULT NOW(),
    recovered_by TEXT,
    recovered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.student_sick_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "student_sick_logs_select" ON public.student_sick_logs;
CREATE POLICY "student_sick_logs_select" ON public.student_sick_logs FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "student_sick_logs_manage" ON public.student_sick_logs;
CREATE POLICY "student_sick_logs_manage" ON public.student_sick_logs FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','coordinator','teacher','warden','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','coordinator','teacher','warden','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.student_sick_logs TO authenticated;
GRANT SELECT ON TABLE public.student_sick_logs TO anon;

-- ----------------------------------------------------------------------------
-- 4. Student Pocket Money & Staff Wallets
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.pocket_money_transactions (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    student_id TEXT NOT NULL,
    student_name TEXT,
    admission_no TEXT,
    level TEXT,
    tx_type TEXT NOT NULL,
    amount NUMERIC NOT NULL,
    category TEXT,
    payment_mode TEXT DEFAULT 'Cash',
    remarks TEXT,
    tx_date DATE,
    status TEXT DEFAULT 'verified',
    wallet_holder_type TEXT DEFAULT 'treasury',
    staff_id TEXT,
    staff_name TEXT,
    given_by_staff_id TEXT,
    given_by_staff_name TEXT,
    recorded_by TEXT,
    verified_by TEXT,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pm_tx_student ON public.pocket_money_transactions(student_id);
CREATE INDEX IF NOT EXISTS idx_pm_tx_date ON public.pocket_money_transactions(tx_date);
ALTER TABLE public.pocket_money_transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pocket_money_transactions_select" ON public.pocket_money_transactions;
CREATE POLICY "pocket_money_transactions_select" ON public.pocket_money_transactions FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "pocket_money_transactions_manage" ON public.pocket_money_transactions;
CREATE POLICY "pocket_money_transactions_manage" ON public.pocket_money_transactions FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','accountant','coordinator','teacher','staff','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','accountant','coordinator','teacher','staff','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.pocket_money_transactions TO authenticated;
GRANT SELECT ON TABLE public.pocket_money_transactions TO anon;

CREATE TABLE IF NOT EXISTS public.staff_level_assignments (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    staff_id TEXT NOT NULL,
    staff_name TEXT,
    level TEXT NOT NULL,
    role_label TEXT DEFAULT 'Level Custodian',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.staff_level_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "staff_level_assignments_select" ON public.staff_level_assignments;
CREATE POLICY "staff_level_assignments_select" ON public.staff_level_assignments FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "staff_level_assignments_manage" ON public.staff_level_assignments;
CREATE POLICY "staff_level_assignments_manage" ON public.staff_level_assignments FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','accountant','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','accountant','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.staff_level_assignments TO authenticated;
GRANT SELECT ON TABLE public.staff_level_assignments TO anon;

CREATE TABLE IF NOT EXISTS public.staff_wallet_handovers (
    id TEXT PRIMARY KEY,
    school_id TEXT DEFAULT 'tgcis',
    from_staff_id TEXT,
    from_staff_name TEXT,
    to_staff_id TEXT,
    to_staff_name TEXT,
    amount NUMERIC NOT NULL,
    payment_mode TEXT DEFAULT 'Cash',
    remarks TEXT,
    handover_date DATE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.staff_wallet_handovers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "staff_wallet_handovers_select" ON public.staff_wallet_handovers;
CREATE POLICY "staff_wallet_handovers_select" ON public.staff_wallet_handovers FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "staff_wallet_handovers_manage" ON public.staff_wallet_handovers;
CREATE POLICY "staff_wallet_handovers_manage" ON public.staff_wallet_handovers FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','accountant','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','accountant','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.staff_wallet_handovers TO authenticated;
GRANT SELECT ON TABLE public.staff_wallet_handovers TO anon;

-- ----------------------------------------------------------------------------
-- 5. Campus Geofence & WiFi + User Session Logs
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.campus_wifi_networks (
    id TEXT PRIMARY KEY,
    ssid TEXT NOT NULL,
    bssid TEXT,
    block TEXT,
    status TEXT DEFAULT 'Active',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.campus_wifi_networks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "campus_wifi_networks_select" ON public.campus_wifi_networks;
CREATE POLICY "campus_wifi_networks_select" ON public.campus_wifi_networks FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "campus_wifi_networks_manage" ON public.campus_wifi_networks;
CREATE POLICY "campus_wifi_networks_manage" ON public.campus_wifi_networks FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.campus_wifi_networks TO authenticated;
GRANT SELECT ON TABLE public.campus_wifi_networks TO anon;

CREATE TABLE IF NOT EXISTS public.campus_geofence_zones (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    radius_meters INTEGER DEFAULT 300,
    campus TEXT,
    is_primary BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.campus_geofence_zones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "campus_geofence_zones_select" ON public.campus_geofence_zones;
CREATE POLICY "campus_geofence_zones_select" ON public.campus_geofence_zones FOR SELECT TO authenticated, anon USING (true);
DROP POLICY IF EXISTS "campus_geofence_zones_manage" ON public.campus_geofence_zones;
CREATE POLICY "campus_geofence_zones_manage" ON public.campus_geofence_zones FOR ALL TO authenticated USING (
    public.has_role(ARRAY['admin','principal','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
) WITH CHECK (
    public.has_role(ARRAY['admin','principal','super_admin'])
    OR lower(COALESCE(auth.jwt()->>'email', '')) = lower('cmbasith786@gmail.com')
);
GRANT ALL ON TABLE public.campus_geofence_zones TO authenticated;
GRANT SELECT ON TABLE public.campus_geofence_zones TO anon;

CREATE TABLE IF NOT EXISTS public.user_session_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    user_name TEXT,
    user_email TEXT,
    user_role TEXT,
    event_type TEXT,
    user_agent TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_session_logs_user ON public.user_session_logs(user_id);
ALTER TABLE public.user_session_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "user_session_logs_select" ON public.user_session_logs;
CREATE POLICY "user_session_logs_select" ON public.user_session_logs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "user_session_logs_insert" ON public.user_session_logs;
CREATE POLICY "user_session_logs_insert" ON public.user_session_logs FOR INSERT TO authenticated WITH CHECK (true);
GRANT ALL ON TABLE public.user_session_logs TO authenticated;
GRANT SELECT, INSERT ON TABLE public.user_session_logs TO anon;

-- ----------------------------------------------------------------------------
-- 6. Reload PostgREST schema cache
-- ----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
