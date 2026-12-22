-- ==============================================================================
-- alert_rules: let the tenant ADMIN edit the SMS settings (STEP8 section 5)
-- ==============================================================================
-- The SMS columns (sms_enabled, max_sms_per_hour) belong to the agents service.
-- The foundation migration grants UPDATE only on the threshold columns, so the
-- Alert Rules page could not save the SMS settings without this grant.
-- RLS still limits updates to the ADMIN of the row's tenant.
--
-- Safe to run more than once and safe before the SMS columns exist:
--   * the grant runs only when both columns exist;
--   * the 1-500 check is added only when no check on max_sms_per_hour exists.
-- No new tables. sms_deliveries stays server-only (no grant to authenticated).
-- ==============================================================================

DO $$
BEGIN
    IF (SELECT count(*) FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'alert_rules'
          AND column_name IN ('sms_enabled', 'max_sms_per_hour')) < 2 THEN
        RAISE NOTICE 'alert_rules has no SMS columns yet; nothing to do.';
        RETURN;
    END IF;

    GRANT UPDATE (sms_enabled, max_sms_per_hour) ON TABLE public.alert_rules TO authenticated;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.alert_rules'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%max_sms_per_hour%'
    ) THEN
        ALTER TABLE public.alert_rules ADD CONSTRAINT chk_alert_rules_max_sms_per_hour
            CHECK (max_sms_per_hour BETWEEN 1 AND 500);
    END IF;
END $$;

-- Check: both columns should show UPDATE for authenticated.
-- SELECT column_name, privilege_type FROM information_schema.column_privileges
-- WHERE table_schema = 'public' AND table_name = 'alert_rules'
--   AND grantee = 'authenticated' AND column_name LIKE '%sms%';
