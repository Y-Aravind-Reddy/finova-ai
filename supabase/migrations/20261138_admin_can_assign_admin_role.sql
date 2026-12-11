-- ==============================================================================
-- FINOVA AI — ROLE GOVERNANCE
-- Migration ID: 20261138_admin_can_assign_admin_role
--
-- Rules enforced in the database:
--
--   SUPER_ADMIN (aravindvicky629@gmail.com only)
--     * may CREATE profiles with role ADMIN only
--     * may still change existing users' roles (SUPER_ADMIN stays exclusive to
--       aravindvicky629@gmail.com)
--
--   ADMIN (Company Admin, own tenant only)
--     * may change a CUSTOMER to SUPPORT_EXECUTIVE or FINANCE_ANALYST - nothing else
--     * may still edit non-role fields of Customer / Support / Finance accounts
--     * may NOT touch Admin or Super Admin accounts, other tenants, or own role
--
--   Everyone else: cannot change roles (self-updates can never change role).
--
-- Safe to re-run. Replaces the earlier draft of this migration.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. RLS: Admin writes limited to non-admin accounts in their tenant
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "admin_manage_tenant_profiles" ON public.profiles;
CREATE POLICY "admin_manage_tenant_profiles" ON public.profiles
    FOR ALL TO authenticated
    USING (public.get_auth_role() = 'ADMIN' AND tenant_id = public.get_auth_tenant())
    WITH CHECK (
        public.get_auth_role() = 'ADMIN'
        AND tenant_id = public.get_auth_tenant()
        AND role NOT IN ('ADMIN', 'SUPER_ADMIN')
    );

-- ------------------------------------------------------------------------------
-- 2. UPDATE trigger: role-change rules
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_profile_privileges()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    caller_role TEXT;
    caller_tenant TEXT;
    caller_email TEXT;
    caller_status TEXT;
BEGIN
    -- Allow trusted SQL migrations / service_role sessions with no JWT UID
    IF auth.uid() IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT p.role::text, p.tenant_id, p.email, p.status::text
    INTO caller_role, caller_tenant, caller_email, caller_status
    FROM public.profiles p
    WHERE p.id = auth.uid();

    IF caller_role IS NULL OR caller_status <> 'Active' THEN
        RAISE EXCEPTION 'Access Denied: Unverified or inactive caller profile.';
    END IF;

    -- 1. Platform Super Admin (strictly single authorized email)
    IF caller_role = 'SUPER_ADMIN' THEN
        IF LOWER(TRIM(caller_email)) <> 'aravindvicky629@gmail.com' THEN
            RAISE EXCEPTION 'Access Denied: Unverified Super Admin identity.';
        END IF;
        IF NEW.role = 'SUPER_ADMIN' AND LOWER(TRIM(NEW.email)) <> 'aravindvicky629@gmail.com' THEN
            RAISE EXCEPTION 'Access Denied: Only aravindvicky629@gmail.com may hold the SUPER_ADMIN role.';
        END IF;
        RETURN NEW;
    END IF;

    -- 2. Self-updates: block privilege, tenant, status, tier, email, and ID changes
    IF auth.uid() = OLD.id THEN
        IF NEW.role IS DISTINCT FROM OLD.role THEN
            RAISE EXCEPTION 'Permission Denied: Users cannot alter their security role.';
        END IF;
        IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
            RAISE EXCEPTION 'Permission Denied: Users cannot alter their tenant workspace.';
        END IF;
        IF NEW.status IS DISTINCT FROM OLD.status THEN
            RAISE EXCEPTION 'Permission Denied: Users cannot modify their account status.';
        END IF;
        IF NEW.tier IS DISTINCT FROM OLD.tier THEN
            RAISE EXCEPTION 'Permission Denied: Account tier modification requires authorized staff action.';
        END IF;
        IF NEW.email IS DISTINCT FROM OLD.email THEN
            RAISE EXCEPTION 'Permission Denied: Email address changes require verified authentication flows.';
        END IF;
        IF NEW.id IS DISTINCT FROM OLD.id THEN
            RAISE EXCEPTION 'Permission Denied: User ID cannot be modified.';
        END IF;
        RETURN NEW;
    END IF;

    -- 3. Company Admin
    IF caller_role = 'ADMIN' THEN
        IF OLD.tenant_id <> caller_tenant OR NEW.tenant_id <> OLD.tenant_id THEN
            RAISE EXCEPTION 'Access Denied: Cross-tenant profile modification is forbidden.';
        END IF;
        IF OLD.role IN ('ADMIN', 'SUPER_ADMIN') THEN
            RAISE EXCEPTION 'Access Denied: Company Admins cannot modify Admin or Super Admin accounts.';
        END IF;
        IF NEW.role IS DISTINCT FROM OLD.role THEN
            IF OLD.role <> 'CUSTOMER' OR NEW.role NOT IN ('SUPPORT_EXECUTIVE', 'FINANCE_ANALYST') THEN
                RAISE EXCEPTION 'Access Denied: Company Admins can only change a CUSTOMER to SUPPORT_EXECUTIVE or FINANCE_ANALYST.';
            END IF;
        END IF;
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Access Denied: Unauthorized profile modification attempt.';
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_privileges ON public.profiles;
CREATE TRIGGER trg_protect_profile_privileges
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_profile_privileges();

-- ------------------------------------------------------------------------------
-- 3. INSERT trigger: Super Admin may only create ADMIN profiles
--    (self sign-up and server/service inserts run without a caller UID or as
--     the new user themselves, so they are not affected)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_profile_creation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    caller_role TEXT;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() = NEW.id THEN
        RETURN NEW;
    END IF;

    SELECT p.role::text INTO caller_role FROM public.profiles p WHERE p.id = auth.uid();

    IF caller_role = 'SUPER_ADMIN' AND NEW.role::text <> 'ADMIN' THEN
        RAISE EXCEPTION 'Access Denied: Super Admin can only create Company Admin (ADMIN) accounts.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_creation ON public.profiles;
CREATE TRIGGER trg_protect_profile_creation
    BEFORE INSERT ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_profile_creation();
