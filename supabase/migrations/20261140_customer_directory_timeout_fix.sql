-- ==============================================================================
-- FINOVA AI — FIX 57014 "canceling statement due to statement timeout"
--             on get_customer_directory (Customer Management page)
-- Migration ID: 20261140_customer_directory_timeout_fix
--
-- Cause: the RPC ran as SECURITY INVOKER, so RLS on customer_accounts and
-- transactions was evaluated for every one of ~52,000 rows. Those policies call
-- get_auth_role() / get_auth_tenant() (SECURITY DEFINER SQL functions, which
-- Postgres cannot inline), i.e. a profiles lookup per row, per scan.
--
-- Fix:
--   1. Run the RPC as SECURITY DEFINER. It already verifies the caller's role,
--      Active status and tenant itself, and forces non-super-admins to their
--      own tenant, so RLS is not needed inside it.
--   2. Rewrite customer_accounts policies with (SELECT ...) so direct reads
--      evaluate the auth helpers once per query, not once per row.
--   3. Index matching the directory sort order.
-- Safe to re-run.
-- ==============================================================================

-- 1. RPC runs with owner rights (explicit role / tenant checks stay in force)
ALTER FUNCTION public.get_customer_directory(TEXT, TEXT, INT, INT, TEXT, TEXT) SECURITY DEFINER;
ALTER FUNCTION public.get_customer_directory(TEXT, TEXT, INT, INT, TEXT, TEXT) SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.get_customer_directory(TEXT, TEXT, INT, INT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_customer_directory(TEXT, TEXT, INT, INT, TEXT, TEXT) TO authenticated;

-- 2. Policies: evaluate auth helpers once per statement
DROP POLICY IF EXISTS "super_admin_read_customer_accounts" ON public.customer_accounts;
CREATE POLICY "super_admin_read_customer_accounts" ON public.customer_accounts
    FOR SELECT TO authenticated
    USING ((SELECT public.get_auth_role()) = 'SUPER_ADMIN');

DROP POLICY IF EXISTS "staff_read_tenant_customer_accounts" ON public.customer_accounts;
CREATE POLICY "staff_read_tenant_customer_accounts" ON public.customer_accounts
    FOR SELECT TO authenticated
    USING (
        (SELECT public.get_auth_role()) IN ('ADMIN', 'FINANCE_ANALYST')
        AND tenant_id = (SELECT public.get_auth_tenant())
    );

-- 3. Indexes for the default sort and per-account transaction lookups
CREATE INDEX IF NOT EXISTS idx_customer_accounts_tenant_name
    ON public.customer_accounts (tenant_id, customer_name, account_id);
CREATE INDEX IF NOT EXISTS idx_transactions_account_id
    ON public.transactions (account_id);

ANALYZE public.customer_accounts;

NOTIFY pgrst, 'reload schema';
