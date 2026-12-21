-- ==============================================================================
-- Realtime on notifications: publish only the columns browsers may see
-- ==============================================================================
-- Supabase Realtime checks RLS per row, but sends the whole published row to
-- every subscriber who may read it. The email_* columns and recipient_email are
-- server-only (STEP8 section 4), so they are left out of the publication.
--
-- Published columns:
--   * the display fields the app reads: id, severity, title, body, link,
--     is_read, created_at;
--   * the columns the RLS policy uses to decide who gets a row: tenant_id,
--     recipient_user_id, recipient_role;
--   * alert_id (no personal data).
-- id is the primary key (replica identity), so UPDATE events keep working.
--
-- Column lists on publications need PostgreSQL 15+ (Supabase default).
-- Safe to run more than once.
-- ==============================================================================

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        RAISE NOTICE 'supabase_realtime publication not found; nothing to do.';
        RETURN;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'notifications'
    ) THEN
        ALTER PUBLICATION supabase_realtime DROP TABLE public.notifications;
    END IF;

    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications
        (id, tenant_id, recipient_user_id, recipient_role, severity, title, body, link, alert_id, is_read, created_at);
END $$;

-- Check: attnames should list only the columns above.
-- SELECT * FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'notifications';
