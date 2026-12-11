-- ==============================================================================
-- FINOVA AI — BANK CUSTOMER ACCOUNTS (Customer Management)
-- Migration ID: 20261139_customer_accounts
--
--   1. public.customer_accounts  - one row per bank account (name, segment, status...)
--   2. RLS                       - read: Super Admin (all), Admin / Finance Analyst (own tenant)
--                                  no direct writes from the app
--   3. set_customer_account_status(account_id, status)
--                                - the ONLY way the app changes account_status
--                                  (Admin: own tenant, Super Admin: any)
--   4. get_customer_directory    - now lists accounts from customer_accounts
--
-- Load data after running this file:
--   Supabase Dashboard -> Table Editor -> customer_accounts -> Insert -> Import data from CSV
--   file: datasets/customer_accounts_import.csv
--
-- Safe to re-run.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Table
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_accounts (
    account_id       TEXT PRIMARY KEY,
    customer_id      TEXT NOT NULL,
    customer_name    TEXT NOT NULL DEFAULT '',
    customer_segment TEXT,
    account_type     TEXT,
    account_status   TEXT NOT NULL DEFAULT 'Active',
    kyc_status       TEXT,
    credit_score     INT,
    branch_city      TEXT,
    tenant_id        TEXT NOT NULL DEFAULT 'tenant_apex_bank'
                     REFERENCES public.tenant_workspaces(id) ON DELETE RESTRICT,
    status_updated_at TIMESTAMPTZ,
    status_updated_by UUID,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

DO $$ BEGIN
    ALTER TABLE public.customer_accounts
        ADD CONSTRAINT chk_customer_accounts_status
        CHECK (account_status IN ('Active', 'Dormant', 'Frozen', 'Closed'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_customer_accounts_tenant        ON public.customer_accounts (tenant_id);
CREATE INDEX IF NOT EXISTS idx_customer_accounts_customer      ON public.customer_accounts (customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_accounts_tenant_status ON public.customer_accounts (tenant_id, account_status);
CREATE INDEX IF NOT EXISTS idx_transactions_account_id         ON public.transactions (account_id);

-- ------------------------------------------------------------------------------
-- 2. RLS (read only from the app; writes go through the RPC below)
-- ------------------------------------------------------------------------------
ALTER TABLE public.customer_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "super_admin_read_customer_accounts" ON public.customer_accounts;
CREATE POLICY "super_admin_read_customer_accounts" ON public.customer_accounts
    FOR SELECT TO authenticated
    USING (public.get_auth_role() = 'SUPER_ADMIN');

DROP POLICY IF EXISTS "staff_read_tenant_customer_accounts" ON public.customer_accounts;
CREATE POLICY "staff_read_tenant_customer_accounts" ON public.customer_accounts
    FOR SELECT TO authenticated
    USING (
        public.get_auth_role() IN ('ADMIN', 'FINANCE_ANALYST')
        AND tenant_id = public.get_auth_tenant()
    );

-- ------------------------------------------------------------------------------
-- 3. Change account status (Admin / Super Admin only)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.set_customer_account_status(TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.set_customer_account_status(
    p_account_id TEXT,
    p_status     TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_caller_id     UUID := auth.uid();
    v_caller_role   TEXT;
    v_caller_tenant TEXT;
    v_caller_email  TEXT;
    v_caller_status TEXT;
    v_row           public.customer_accounts%ROWTYPE;
    v_old_status    TEXT;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Access Denied: Authentication required.' USING ERRCODE = '42501';
    END IF;

    SELECT role::text, tenant_id, email, status::text
    INTO v_caller_role, v_caller_tenant, v_caller_email, v_caller_status
    FROM public.profiles WHERE id = v_caller_id;

    IF v_caller_role IS NULL OR v_caller_status <> 'Active' THEN
        RAISE EXCEPTION 'Access Denied: Unverified or inactive caller profile.' USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'SUPER_ADMIN' THEN
        IF LOWER(TRIM(COALESCE(v_caller_email, ''))) <> 'aravindvicky629@gmail.com' THEN
            RAISE EXCEPTION 'Access Denied: Unverified Super Admin identity.' USING ERRCODE = '42501';
        END IF;
    ELSIF v_caller_role <> 'ADMIN' THEN
        RAISE EXCEPTION 'Access Denied: Only Company Admins can change account status.' USING ERRCODE = '42501';
    END IF;

    IF p_status NOT IN ('Active', 'Dormant', 'Frozen', 'Closed') THEN
        RAISE EXCEPTION 'Invalid account status "%". Allowed: Active, Dormant, Frozen, Closed.', p_status
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_row FROM public.customer_accounts WHERE account_id = p_account_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Account % not found.', p_account_id USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'ADMIN' AND v_row.tenant_id <> v_caller_tenant THEN
        RAISE EXCEPTION 'Access Denied: Account belongs to another tenant.' USING ERRCODE = '42501';
    END IF;

    v_old_status := v_row.account_status;

    UPDATE public.customer_accounts
    SET account_status    = p_status,
        status_updated_at = timezone('utc'::text, now()),
        status_updated_by = v_caller_id
    WHERE account_id = p_account_id
    RETURNING * INTO v_row;

    RETURN jsonb_build_object(
        'accountId',       v_row.account_id,
        'customerId',      v_row.customer_id,
        'previousStatus',  v_old_status,
        'accountStatus',   v_row.account_status,
        'statusUpdatedAt', v_row.status_updated_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_customer_account_status(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_customer_account_status(TEXT, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. Customer directory (replaces the 20261137 version)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_customer_directory(TEXT, TEXT, INT, INT);
DROP FUNCTION IF EXISTS public.get_customer_directory(TEXT, TEXT, INT, INT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.get_customer_directory(
    p_tenant_id TEXT DEFAULT NULL,
    p_search    TEXT DEFAULT NULL,
    p_limit     INT  DEFAULT 50,
    p_offset    INT  DEFAULT 0,
    p_status    TEXT DEFAULT NULL,
    p_segment   TEXT DEFAULT NULL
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
    v_status        TEXT := NULLIF(NULLIF(TRIM(COALESCE(p_status, '')), ''), 'ALL');
    v_segment       TEXT := NULLIF(NULLIF(TRIM(COALESCE(p_segment, '')), ''), 'ALL');
    v_limit         INT  := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
    v_offset        INT  := GREATEST(COALESCE(p_offset, 0), 0);
    v_total         INT  := 0;
    v_rows          JSONB := '[]'::jsonb;
    v_status_counts JSONB := '{}'::jsonb;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Access Denied: Authentication required.' USING ERRCODE = '42501';
    END IF;

    SELECT role::text, tenant_id, email, status::text
    INTO v_caller_role, v_caller_tenant, v_caller_email, v_caller_status
    FROM public.profiles WHERE id = v_caller_id;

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

    -- Status counts for the current tenant + search + segment (ignores status filter)
    SELECT COALESCE(jsonb_object_agg(s.account_status, s.cnt), '{}'::jsonb)
    INTO v_status_counts
    FROM (
        SELECT ca.account_status, COUNT(*)::int AS cnt
        FROM public.customer_accounts ca
        WHERE (v_tenant IS NULL OR ca.tenant_id = v_tenant)
          AND (v_segment IS NULL OR ca.customer_segment = v_segment)
          AND (v_search IS NULL
               OR ca.customer_name ILIKE '%' || v_search || '%'
               OR ca.customer_id   ILIKE '%' || v_search || '%'
               OR ca.account_id    ILIKE '%' || v_search || '%')
        GROUP BY ca.account_status
    ) s;

    SELECT COUNT(*)::int INTO v_total
    FROM public.customer_accounts ca
    WHERE (v_tenant IS NULL OR ca.tenant_id = v_tenant)
      AND (v_status IS NULL OR ca.account_status = v_status)
      AND (v_segment IS NULL OR ca.customer_segment = v_segment)
      AND (v_search IS NULL
           OR ca.customer_name ILIKE '%' || v_search || '%'
           OR ca.customer_id   ILIKE '%' || v_search || '%'
           OR ca.account_id    ILIKE '%' || v_search || '%');

    WITH paged AS (
        SELECT ca.*
        FROM public.customer_accounts ca
        WHERE (v_tenant IS NULL OR ca.tenant_id = v_tenant)
          AND (v_status IS NULL OR ca.account_status = v_status)
          AND (v_segment IS NULL OR ca.customer_segment = v_segment)
          AND (v_search IS NULL
               OR ca.customer_name ILIKE '%' || v_search || '%'
               OR ca.customer_id   ILIKE '%' || v_search || '%'
               OR ca.account_id    ILIKE '%' || v_search || '%')
        ORDER BY ca.customer_name, ca.account_id
        LIMIT v_limit OFFSET v_offset
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'accountId',       p.account_id,
            'customerId',      p.customer_id,
            'customerName',    p.customer_name,
            'customerSegment', p.customer_segment,
            'accountType',     p.account_type,
            'accountStatus',   p.account_status,
            'kycStatus',       p.kyc_status,
            'branchCity',      p.branch_city,
            'tenantId',        p.tenant_id,
            'txCount',         COALESCE(tx.tx_count, 0),
            'lastTxDate',      tx.last_tx_date,
            'statusUpdatedAt', p.status_updated_at
        ) ORDER BY p.customer_name, p.account_id), '[]'::jsonb)
    INTO v_rows
    FROM paged p
    LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS tx_count, MAX(t.date) AS last_tx_date
        FROM public.transactions t
        WHERE t.account_id = p.account_id
    ) tx ON TRUE;

    RETURN jsonb_build_object(
        'total',        COALESCE(v_total, 0),
        'limit',        v_limit,
        'offset',       v_offset,
        'tenantId',     COALESCE(v_tenant, 'ALL'),
        'statusCounts', v_status_counts,
        'rows',         v_rows
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_customer_directory(TEXT, TEXT, INT, INT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_customer_directory(TEXT, TEXT, INT, INT, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------------------------
-- OPTIONAL - run AFTER importing the CSV, if some customers belong to tenants
-- other than tenant_apex_bank: copy each account's tenant from its transactions.
--
-- UPDATE public.customer_accounts ca
-- SET tenant_id = t.tenant_id
-- FROM (SELECT DISTINCT ON (account_id) account_id, tenant_id
--       FROM public.transactions WHERE account_id IS NOT NULL
--       ORDER BY account_id, date DESC) t
-- WHERE t.account_id = ca.account_id AND t.tenant_id IS DISTINCT FROM ca.tenant_id;
-- ------------------------------------------------------------------------------
