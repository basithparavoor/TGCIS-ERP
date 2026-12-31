-- ============================================================================
-- THAIBA GARDEN COLLEGE OF INTEGRATED STUDIES — Schema Migration Update 9
-- Add missing Leave & Gate Pass columns to public.student_leaves
-- Fixes PostgREST 400 error on INSERT / UPDATE from Student Leave & Outpass.
-- Safe & idempotent (ADD COLUMN IF NOT EXISTS).
-- ============================================================================

ALTER TABLE IF EXISTS public.student_leaves
  ADD COLUMN IF NOT EXISTS school_id TEXT DEFAULT 'tgcis',
  ADD COLUMN IF NOT EXISTS level TEXT,
  ADD COLUMN IF NOT EXISTS destination TEXT,
  ADD COLUMN IF NOT EXISTS out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS issued_by_role TEXT,
  ADD COLUMN IF NOT EXISTS returned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS duration_out TEXT,
  ADD COLUMN IF NOT EXISTS duration_minutes INT,
  ADD COLUMN IF NOT EXISTS rejected_by TEXT,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

-- Ensure corresponding student status columns also exist
ALTER TABLE IF EXISTS public.students
  ADD COLUMN IF NOT EXISTS leave_status TEXT,
  ADD COLUMN IF NOT EXISTS active_leave_id TEXT;

-- Ensure staff_level_assignments has all required columns for Level Teachers & Duty Permissions
CREATE TABLE IF NOT EXISTS public.staff_level_assignments (
  id TEXT PRIMARY KEY,
  school_id TEXT DEFAULT 'tgcis',
  staff_id TEXT NOT NULL,
  staff_name TEXT,
  level TEXT NOT NULL,
  role_label TEXT DEFAULT 'Level Teacher',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE IF EXISTS public.staff_level_assignments
  ADD COLUMN IF NOT EXISTS school_id TEXT DEFAULT 'tgcis',
  ADD COLUMN IF NOT EXISTS staff_id TEXT,
  ADD COLUMN IF NOT EXISTS staff_name TEXT,
  ADD COLUMN IF NOT EXISTS level TEXT,
  ADD COLUMN IF NOT EXISTS role_label TEXT DEFAULT 'Level Teacher',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Fix any leave records saved while in Central Group HQ mode (school_id = 'all' or NULL)
UPDATE public.student_leaves
SET school_id = 'tgcis'
WHERE school_id IS NULL OR lower(school_id) = 'all';

-- Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
