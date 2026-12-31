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

-- Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
