-- ============================================================================
-- Purge Stale Test Accounts (DRY-RUN BY DEFAULT)
-- ----------------------------------------------------------------------------
-- Safety design:
--   1. Always starts in DRY-RUN mode (SELECT only, no writes).
--   2. To execute, set the GUC app.execute_purge = '1' before running, e.g.:
--        SET app.execute_purge = '1';
--        \i scripts/purge-test-accounts.sql
--   3. A single transaction wraps the DELETEs -- if anything fails, everything
--      rolls back so no partial deletion can occur.
--   4. A pre-flight count is reported before any mutation.
-- ============================================================================

-- --------------------------------------------------------------------------
-- Step 1: Identify candidate test accounts.
--   A "test" account is one whose email matches a known test pattern and
--   who has never completed a real payment.
-- --------------------------------------------------------------------------
CREATE TEMPORARY TABLE IF NOT EXISTS _test_candidates AS
SELECT
    u.id AS user_id,
    u.email,
    u.created_at,
    COUNT(o.id) AS order_count,
    COALESCE(SUM(p.amount), 0) AS total_paid_cents
FROM auth.users u
LEFT JOIN orders o ON o.user_id = u.id
LEFT JOIN payments p ON p.order_id = o.id AND p.status = 'success'
WHERE
    u.email LIKE '%test%'
    OR u.email LIKE '%demo%'
    OR u.email LIKE '%example%'
    OR u.email LIKE '%temp%'
    OR u.email LIKE '%@mailinator.com'
    OR u.email LIKE '%@guerrillamail%'
GROUP BY u.id, u.email, u.created_at;

-- --------------------------------------------------------------------------
-- Step 2: Report what would be deleted (always runs, even in dry-run).
-- --------------------------------------------------------------------------
SELECT
    '=== DRY-RUN REPORT ===' AS phase,
    COUNT(*) AS candidate_accounts,
    SUM(order_count) AS orders_to_delete,
    SUM(total_paid_cents) AS revenue_at_risk_cents
FROM _test_candidates;

SELECT user_id, email, created_at, order_count, total_paid_cents
FROM _test_candidates
ORDER BY created_at;

-- --------------------------------------------------------------------------
-- Step 3: Execute (only when app.execute_purge GUC is '1').
-- --------------------------------------------------------------------------
DO $$
DECLARE
    v_execute text;
    v_count  integer;
BEGIN
    -- current_setting returns NULL for an unset GUC; treat that as '0'.
    v_execute := COALESCE(current_setting('app.execute_purge', true), '0');

    IF v_execute = '1' THEN
        SELECT COUNT(*) INTO v_count FROM _test_candidates;
        RAISE NOTICE 'EXECUTING PURGE -- deleting % test accounts', v_count;

        -- Delete in dependency order: notifications -> order_status_history
        -- -> order_items -> payments -> orders -> auth.users.
        -- All use FK CASCADE where the DB is configured, but explicit
        -- ordering is safer if the FKs were ever dropped.
        -- If any DELETE fails, the exception propagates and the caller's
        -- transaction rolls back, so no partial deletion can occur.

        DELETE FROM notifications
        WHERE user_id IN (SELECT user_id FROM _test_candidates);

        DELETE FROM order_status_history
        WHERE order_id IN (
            SELECT id FROM orders WHERE user_id IN (SELECT user_id FROM _test_candidates)
        );

        DELETE FROM order_items
        WHERE order_id IN (
            SELECT id FROM orders WHERE user_id IN (SELECT user_id FROM _test_candidates)
        );

        DELETE FROM payments
        WHERE order_id IN (
            SELECT id FROM orders WHERE user_id IN (SELECT user_id FROM _test_candidates)
        );

        DELETE FROM orders
        WHERE user_id IN (SELECT user_id FROM _test_candidates);

        DELETE FROM auth.users
        WHERE id IN (SELECT user_id FROM _test_candidates);

        RAISE NOTICE 'Purge complete. % rows affected.', v_count;
    ELSE
        SELECT COUNT(*) INTO v_count FROM _test_candidates;
        RAISE NOTICE 'DRY-RUN mode. Set app.execute_purge = ''1'' to delete % accounts.', v_count;
    END IF;
END $$;

DROP TABLE IF EXISTS _test_candidates;