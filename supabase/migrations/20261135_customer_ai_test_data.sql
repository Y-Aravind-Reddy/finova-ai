-- ==============================================================================
-- FINOVA AI — CUSTOMER TEST DATA FOR THE AI ASSISTANT (DB ANSWERS)
-- Migration ID: 20261135_customer_ai_test_data
--
-- Seeds a known, fixed set of rows for each demo customer login so you can ask
-- the AI Assistant questions and check its answers against expected numbers.
--
-- Customers seeded (only if their profile exists in public.profiles):
--   customer@croftcapital.com, customer@rostovacapital.co.uk, customer@sterlingsfo.ch,
--   saahithyapac@gmail.com
--
-- Per customer it adds:
--   * 11 transactions  (3 credits, 8 debits; INR / USD / EUR; 10 settled, 1 clearing)
--   * 4 support tickets (Open, In Progress, Pending Client, Resolved)
--   * 3 KYC records     (Verified, Under Review, Pending)
--
-- Safe to re-run: fixed IDs + ON CONFLICT DO NOTHING.
-- Remove later with the DELETE block at the bottom of this file.
-- ==============================================================================

DO $$
DECLARE
    p RECORD;
    v_tag TEXT;
    v_tenant_name TEXT;
    v_usd_inr CONSTANT NUMERIC := 84.07;   -- INR per 1 USD
    v_eur_inr CONSTANT NUMERIC := 91.12;   -- INR per 1 EUR
BEGIN
    FOR p IN
        SELECT id, email, full_name_guess, tenant_id
        FROM (
            SELECT pr.id,
                   pr.email,
                   COALESCE(NULLIF(to_jsonb(pr) ->> 'full_name', ''), NULLIF(to_jsonb(pr) ->> 'name', ''), pr.email) AS full_name_guess,
                   pr.tenant_id
            FROM public.profiles pr
            WHERE LOWER(pr.email) IN (
                'customer@croftcapital.com',
                'customer@rostovacapital.co.uk',
                'customer@sterlingsfo.ch',
                'saahithyapac@gmail.com'
            )
        ) s
    LOOP
        v_tag := upper(substr(replace(p.id::text, '-', ''), 1, 6));
        SELECT name INTO v_tenant_name FROM public.tenant_workspaces WHERE id = p.tenant_id;

        RAISE NOTICE 'Seeding AI test data for % (tenant %)', p.email, p.tenant_id;

        -- ------------------------------------------------------------------
        -- Transactions
        -- ------------------------------------------------------------------
        INSERT INTO public.transactions
            (id, user_id, tenant_id, tenant_name, date, merchant, category,
             amount, currency, exchange_rate, amount_inr, amount_usd, type, status, reference_no)
        SELECT
            'TXN-AITEST-' || v_tag || '-' || t.n,
            p.id, p.tenant_id, v_tenant_name,
            CURRENT_DATE - t.days_ago,
            t.merchant, t.category,
            t.amount, t.currency,
            t.rate,
            ROUND(t.amount * t.rate, 2),
            ROUND(t.amount * t.rate / v_usd_inr, 2),
            t.type, t.status,
            'AITEST-REF-' || t.n
        FROM (VALUES
            ('01',  2, 'Croft Family Office Payroll', 'Salary Income',        450000.00, 'INR', 1.0,       'Credit', 'Settled'),
            ('02',  5, 'BlackRock Dividend Desk',     'Dividend Income',       12000.00, 'USD', v_usd_inr, 'Credit', 'Settled'),
            ('03',  7, 'Prestige Estates',            'Rent & Housing',       125000.00, 'INR', 1.0,       'Debit',  'Settled'),
            ('04',  9, 'Air France La Premiere',      'Luxury Travel',          3200.00, 'EUR', v_eur_inr, 'Debit',  'Settled'),
            ('05', 11, 'Tata CLiQ Luxury',            'Shopping',              48500.00, 'INR', 1.0,       'Debit',  'Settled'),
            ('06', 13, 'Tata Power',                  'Utilities',              8200.00, 'INR', 1.0,       'Debit',  'Settled'),
            ('07', 15, 'HDFC Mutual Fund',            'Investment Redemption', 300000.00, 'INR', 1.0,      'Credit', 'Settled'),
            ('08', 18, 'ICICI Lombard',               'Insurance',             36000.00, 'INR', 1.0,       'Debit',  'Settled'),
            ('09', 20, 'Nobu Dubai',                  'Dining',                  450.00, 'USD', v_usd_inr, 'Debit',  'Settled'),
            ('10',  1, 'SWIFT Outbound - Zurich',     'Wire Transfer',        750000.00, 'INR', 1.0,       'Debit',  'Clearing'),
            ('11',  3, 'Zerodha Coin',                'Investment',           200000.00, 'INR', 1.0,       'Debit',  'Escrow Secured')
        ) AS t(n, days_ago, merchant, category, amount, currency, rate, type, status)
        ON CONFLICT (id) DO NOTHING;

        -- ------------------------------------------------------------------
        -- Support tickets
        -- ------------------------------------------------------------------
        INSERT INTO public.support_tickets
            (ticket_id, user_id, tenant_id, tenant_name, customer_name, account_tier,
             category, priority, status, assigned_executive, opened_at,
             sla_target_hours, hours_open, csat_rating)
        SELECT
            'TCK-AITEST-' || v_tag || '-' || s.n,
            p.id, p.tenant_id, v_tenant_name, p.full_name_guess, 'Private Wealth Tier 3',
            s.category, s.priority, s.status, s.exec,
            timezone('utc', now()) - make_interval(hours => s.hours_open),
            s.sla, s.hours_open, s.csat
        FROM (VALUES
            ('01', 'Card Services',          'High',   'Open',           'Priya Nair',    4,  3, NULL::int),
            ('02', 'Wire Transfer Delay',    'Urgent', 'In Progress',    'Daniel Okafor', 2,  6, NULL::int),
            ('03', 'KYC Documentation',      'Medium', 'Pending Client', 'Priya Nair',    8, 30, NULL::int),
            ('04', 'Statement Request',      'Low',    'Resolved',       'Mei Lin',      24, 10, 5)
        ) AS s(n, category, priority, status, exec, sla, hours_open, csat)
        ON CONFLICT (ticket_id) DO NOTHING;

        -- ------------------------------------------------------------------
        -- KYC records
        -- ------------------------------------------------------------------
        INSERT INTO public.kyc_records
            (id, user_id, tenant_id, tenant_name, title, document_type, file_size,
             status, verified_by, uploaded_at)
        SELECT
            'KYC-AITEST-' || v_tag || '-' || k.n,
            p.id, p.tenant_id, v_tenant_name,
            k.title, k.doc_type, k.size, k.status, k.verified_by,
            timezone('utc', now()) - make_interval(days => k.days_ago)
        FROM (VALUES
            ('01', 'Passport Verification',         'Passport',              '2.1 MB', 'Verified',     'Onboarding Desk', 40),
            ('02', 'Proof of Address',              'Utility Bill',          '0.8 MB', 'Under Review', NULL,               6),
            ('03', 'Source of Wealth Declaration',  'Source of Funds Letter','1.4 MB', 'Pending',      NULL,               2)
        ) AS k(n, title, doc_type, size, status, verified_by, days_ago)
        ON CONFLICT (id) DO NOTHING;
    END LOOP;

    IF NOT FOUND THEN
        RAISE NOTICE 'No demo customer profiles found - create the customer login in Supabase Auth first.';
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- Check what was seeded (per customer)
-- ------------------------------------------------------------------------------
SELECT pr.email,
       (SELECT count(*) FROM public.transactions    t WHERE t.user_id = pr.id) AS transactions_total,
       (SELECT count(*) FROM public.transactions    t WHERE t.user_id = pr.id AND t.id LIKE 'TXN-AITEST-%') AS transactions_test,
       (SELECT count(*) FROM public.support_tickets s WHERE s.user_id = pr.id) AS tickets_total,
       (SELECT count(*) FROM public.kyc_records     k WHERE k.user_id = pr.id) AS kyc_total,
       pr.status AS profile_status
FROM public.profiles pr
WHERE LOWER(pr.email) IN ('customer@croftcapital.com', 'customer@rostovacapital.co.uk', 'customer@sterlingsfo.ch', 'saahithyapac@gmail.com');

-- ------------------------------------------------------------------------------
-- To REMOVE the test data later, run:
--   DELETE FROM public.transactions    WHERE id        LIKE 'TXN-AITEST-%';
--   DELETE FROM public.support_tickets WHERE ticket_id LIKE 'TCK-AITEST-%';
--   DELETE FROM public.kyc_records     WHERE id        LIKE 'KYC-AITEST-%';
-- ------------------------------------------------------------------------------
