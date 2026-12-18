-- ==============================================================================
-- FINOVA AI — KYC GATE CHECK (main website, spec section 7 + 3.5.3)
-- Migration ID: 20261218090000_kyc_gate_check
--
-- public.kyc_gate_check(p_user_id, p_action) is called by the web app before a
-- transfer, card action or large payment:
--   { "allowed": true }
--   { "allowed": false, "code": "KYC01", "message": "Please upload your KYC documents to continue." }
--
-- When KYC is not verified it also writes a KYC_MISSING alert (ORANGE, once per
-- customer per day) and notifies the customer and the tenant's ADMIN role.
--
-- Design note: the function RETURNS the result instead of RAISE-ing KYC01.
-- A RAISE would roll back the alert and notifications in the same transaction,
-- and the client contract expects a JSON result.
--
-- Safe to re-run (CREATE OR REPLACE / IF NOT EXISTS).
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.kyc_gate_check(
    p_user_id UUID,
    p_action  TEXT DEFAULT 'transfer'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_tenant_id   TEXT;
    v_action      TEXT := LEFT(COALESCE(NULLIF(TRIM(p_action), ''), 'transfer'), 60);
    v_verified    BOOLEAN;
    v_alert_id    UUID;
    v_new_alert   BOOLEAN := FALSE;
    v_message     CONSTANT TEXT := 'Please upload your KYC documents to continue.';
BEGIN
    -- Customers may only check their own gate.
    IF auth.uid() IS NULL OR auth.uid() <> p_user_id THEN
        RAISE EXCEPTION 'Not allowed to check KYC for another user' USING ERRCODE = '42501';
    END IF;

    SELECT p.tenant_id INTO v_tenant_id
    FROM public.profiles p
    WHERE p.id = p_user_id AND p.status = 'Active';

    IF v_tenant_id IS NULL THEN
        RAISE EXCEPTION 'Active profile not found' USING ERRCODE = '42501';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.kyc_records k
        WHERE k.user_id = p_user_id AND k.status = 'Verified'
    ) INTO v_verified;

    IF v_verified THEN
        RETURN jsonb_build_object('allowed', TRUE);
    END IF;

    -- One KYC_MISSING alert per customer per India business day (no spam).
    SELECT a.id INTO v_alert_id
    FROM public.alerts a
    WHERE a.tenant_id = v_tenant_id
      AND a.customer_user_id = p_user_id
      AND a.rule_code = 'KYC_MISSING'
      AND a.alert_date = (timezone('Asia/Kolkata'::text, now()))::date
    LIMIT 1;

    IF v_alert_id IS NULL THEN
        INSERT INTO public.alerts (tenant_id, customer_user_id, rule_code, severity, details)
        VALUES (
            v_tenant_id,
            p_user_id,
            'KYC_MISSING',
            'ORANGE',
            jsonb_build_object('action', v_action, 'reason', 'KYC not verified')
        )
        RETURNING id INTO v_alert_id;
        v_new_alert := TRUE;
    END IF;

    IF v_new_alert THEN
        INSERT INTO public.notifications (tenant_id, recipient_user_id, severity, title, body, link, alert_id)
        VALUES (
            v_tenant_id, p_user_id, 'ORANGE',
            'KYC documents required',
            v_message,
            '/customer/kyc',
            v_alert_id
        );

        INSERT INTO public.notifications (tenant_id, recipient_role, severity, title, body, link, alert_id)
        VALUES (
            v_tenant_id, 'ADMIN', 'ORANGE',
            'Action held: KYC not verified',
            'A customer action (' || v_action || ') was held because KYC is not verified.',
            '/admin/kyc-verification',
            v_alert_id
        );

        PERFORM public.write_system_audit_log(v_tenant_id, 'KYC_GATE_HELD', 'alert:' || v_alert_id::text);
    END IF;

    RETURN jsonb_build_object('allowed', FALSE, 'code', 'KYC01', 'message', v_message);
END;
$$;

REVOKE ALL ON FUNCTION public.kyc_gate_check(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kyc_gate_check(UUID, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
