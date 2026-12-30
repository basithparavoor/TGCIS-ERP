-- ============================================================================
-- THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES — Schema Migration Update 7
-- Adds missing Biometrics, Face ID, NFC, Leave, Sickbay, Hostel, Level,
-- Orphan, Pocket Money & Photo columns to `public.students`.
-- Fixes 400 Bad Request (PGRST204) on student updates (e.g. stu-cis040).
-- Safe & idempotent: uses ADD COLUMN IF NOT EXISTS.
-- ============================================================================

ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS school_id TEXT DEFAULT 'tgcis';
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS level TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'GENERAL';
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS is_orphan BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS residential_status TEXT DEFAULT 'Hosteller';
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS hostel_block TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS hostel_room TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS hostel_bed TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS pocket_balance NUMERIC DEFAULT 0;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS photo TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS avatar TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS allergies TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS medical_conditions TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS emergency_contact TEXT;

-- Leave & Outpass tracking
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS leave_status TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS active_leave_id TEXT;

-- Sickbay / Infirmary tracking
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS is_sick BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS sick_reason TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS sick_notes TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS sick_since TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS sick_marked_by TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS recovered_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS recovered_by TEXT;

-- Biometrics, Face ID, NFC / RFID & Fingerprint
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS rfid_card_id TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS rfid_uid TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS nfc_uid TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS nfc_enabled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS nfc_card_type TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS nfc_issued_date DATE;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS face_id_enrolled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS face_token TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS face_confidence TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS fingerprint_enrolled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS fingerprint_token TEXT;
ALTER TABLE IF EXISTS public.students ADD COLUMN IF NOT EXISTS biometric_status TEXT DEFAULT 'Unenrolled';

NOTIFY pgrst, 'reload schema';
