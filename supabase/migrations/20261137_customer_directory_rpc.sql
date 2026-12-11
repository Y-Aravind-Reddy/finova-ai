-- ==============================================================================
-- FINOVA AI — CUSTOMER DIRECTORY (ADMIN CUSTOMER MANAGEMENT)
-- Migration ID: 20261137_customer_directory_rpc
--
-- The Admin "Customer Management" page only listed portal LOGIN accounts
-- (public.profiles with role CUSTOMER). The bank's customer records live in
-- public.transactions.customer_id / account_id and public.fraud_cases
-- (customer_id, customer_name). This RPC builds a paged, searchable customer
-- directory from those tables.
--
-- Access: SUPER_ADMIN (verified identity), ADMIN, FINANCE_ANALYST.
--         Non-super-admins are locked to their own tenant.
-- Safe to re-run.
-- ==============================================================================

CREATE INDEX IF NOT EXISTS idx_transactions_tenant_customer
    ON public.transactions (tenant_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_fraud_cases_tenant_customer
    ON public.fraud_cases (tenant_id, customer_id);

DROP FUNCTION IF EXISTS public.get_customer_directory(TEXT, TEXT, INT, INT);

CREATE OR REPLACE FUNCTION public.get_customer_directory(
    p_tenant_id TEXT DEFAULT NULL,
    p_search    TEXT DEFAULT NULL,
    p_limit     INT  DEFAULT 50,
    p_offset    INT  DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_caller_id     UUID := auth.uid();
    v_caller_role   TEXT;
    v_caller_tenant TEXT;
    v_caller_email  TEXT;
    v_caller_status TEXT;
    v_tenant        TEXT;
    v_search        TEXT := NULLIF(TRIM(COALESCE(p_search, '')), '');
    v_limit         INT  := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
    v_offset        INT  := GREATEST(COALESCE(p_offset, 0), 0);
    v_total         INT  := 0;
    v_rows          JSONB := '[]'::jsonb;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Access Denied: Authentication required.' USING ERRCODE = '42501';
    END IF;

    SELECT role::text, tenant_id, email, status::text
    INTO v_caller_role, v_caller_tenant, v_caller_email, v_caller_status
    FROM public.profiles
    WHERE id = v_caller_id;

    IF v_caller_role IS NULL OR v_caller_status <> 'Active' THEN
        RAISE EXCEPTION 'Access Denied: Unverified or inactive caller profile.' USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'SUPER_ADMIN' THEN
        IF LOWER(TRIM(COALESCE(v_caller_email, ''))) <> 'aravindvicky629@gmail.com' THEN
            RAISE EXCEPTION 'Access Denied: Unverified Super Admin identity.' USING ERRCODE = '42501';
        END IF;
        v_tenant := CASE
            WHEN p_tenant_id IS NULL OR p_tenant_id IN ('', 'ALL', 'platform_root') THEN NULL
            ELSE p_tenant_id
        END;
    ELSIF v_caller_role IN ('ADMIN', 'FINANCE_ANALYST') THEN
        IF p_tenant_id IS NOT NULL AND p_tenant_id NOT IN ('', 'ALL') AND p_tenant_id <> v_caller_tenant THEN
            RAISE EXCEPTION 'Access Denied: Cross-tenant customer directory violation.' USING ERRCODE = '42501';
        END IF;
        v_tenant := v_caller_tenant;
    ELSE
        RAISE EXCEPTION 'Access Denied: Role "%" cannot view the customer directory.', v_caller_role
            USING ERRCODE = '42501';
    END IF;

    WITH tx AS (
        SELECT
            t.customer_id,
            MIN(t.tenant_id)                AS tenant_id,
            COUNT(*)::int                   AS tx_count,
            COUNT(DISTINCT t.account_id)::int AS account_count,
            MAX(t.date)                     AS last_tx_date,
            ROUND(COALESCE(SUM(
                CASE
                    WHEN t.amount_inr IS NOT NULL THEN t.amount_inr
                    WHEN t.currency = 'INR' THEN t.amount
                    ELSE NULL
                END), 0), 2)                AS volume_inr,
            COUNT(*) FILTER (WHERE COALESCE(t.is_flagged_fraud, FALSE))::int AS flagged_tx
        FROM public.transactions t
        WHERE (v_tenant IS NULL OR t.tenant_id = v_tenant)
          AND t.customer_id IS NOT NULL AND t.customer_id <> ''
        GROUP BY t.customer_id
    ),
    fc AS (
        SELECT
            f.customer_id,
            MIN(f.tenant_id)                AS tenant_id,
            MAX(NULLIF(f.customer_name, '')) AS customer_name,
            COUNT(*)::int                   AS fraud_cases
        FROM public.fraud_cases f
        WHERE (v_tenant IS NULL OR f.tenant_id = v_tenant)
          AND f.customer_id IS NOT NULL AND f.customer_id <> ''
        GROUP BY f.customer_id
    ),
    merged AS (
        SELECT
            COALESCE(tx.customer_id, fc.customer_id) AS customer_id,
            fc.customer_name,
            COALESCE(tx.tenant_id, fc.tenant_id)     AS tenant_id,
            COALESCE(tx.tx_count, 0)                 AS tx_count,
            COALESCE(tx.account_count, 0)            AS account_count,
            tx.last_tx_date,
            COALESCE(tx.volume_inr, 0)               AS volume_inr,
            COALESCE(tx.flagged_tx, 0)               AS flagged_tx,
            COALESCE(fc.fraud_cases, 0)              AS fraud_cases
        FROM tx
        FULL OUTER JOIN fc ON fc.customer_id = tx.customer_id
    ),
    filtered AS (
        SELECT *
        FROM merged m
        WHERE v_search IS NULL
           OR m.customer_id ILIKE '%' || v_search || '%'
           OR COALESCE(m.customer_name, '') ILIKE '%' || v_search || '%'
    ),
    counted AS (
        SELECT COUNT(*)::int AS total FROM filtered
    ),
    paged AS (
        SELECT *
        FROM filtered
        ORDER BY last_tx_date DESC NULLS LAST, customer_id
        LIMIT v_limit OFFSET v_offset
    )
    SELECT
        (SELECT total FROM counted),
        COALESCE(jsonb_agg(jsonb_build_object(
            'customerId',   p.customer_id,
            'customerName', p.customer_name,
            'tenantId',     p.tenant_id,
            'txCount',      p.tx_count,
            'accountCount', p.account_count,
            'lastTxDate',   p.last_tx_date,
            'volumeInr',    p.volume_inr,
            'flaggedTx',    p.flagged_tx,
            'fraudCases',   p.fraud_cases
        ) ORDER BY p.last_tx_date DESC NULLS LAST, p.customer_id), '[]'::jsonb)
    INTO v_total, v_rows
    FROM paged p;

    RETURN jsonb_build_object(
        'total',    COALESCE(v_total, 0),
        'limit',    v_limit,
        'offset',   v_offset,
        'tenantId', COALESCE(v_tenant, 'ALL'),
        'rows',     v_rows
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_customer_directory(TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_customer_directory(TEXT, TEXT, INT, INT) TO authenticated;

NOTIFY pgrst, 'reload schema';
