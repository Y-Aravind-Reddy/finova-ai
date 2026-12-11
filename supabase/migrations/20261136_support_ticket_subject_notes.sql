-- ==============================================================================
-- FINOVA AI — SUPPORT TICKET SUBJECT + MESSAGE
-- Migration ID: 20261136_support_ticket_subject_notes
--
-- The customer "Submit Service Request" form collects a subject and a message,
-- but public.support_tickets had no columns for them. Adds both so the text a
-- customer types is stored and can be read by support staff and the AI Assistant.
-- Safe to re-run.
-- ==============================================================================

ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS subject TEXT;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS notes TEXT;

-- Make PostgREST pick up the new columns immediately
NOTIFY pgrst, 'reload schema';
