-- ONE-TIME RESET: wipe every customer and all of their money records,
-- keep the staff (workers/admins) exactly as they are.
--
-- Requested by the business owner (via Patrick, 2026-10-15) so the system
-- can restart fresh with the existing paper-card IDs.
--
-- THIS IS NOT A MIGRATION. It must never run automatically. Run it by hand,
-- once, ONLY after taking a fresh pg_dump backup.
--
-- Removed: customers, accounts, ledger entries (deposits/withdrawals/fees/
--          corrections), the book photos attached to them, withdrawal
--          requests + approvals, SMS notification records, monthly fee
--          records.
-- Kept:    users (all workers/admins, plus the SYS-001 billing system user),
--          roles, sessions/devices, audit log, security events.
--
-- TRUNCATE does not fire the "ledger rows can't be deleted" triggers, which
-- is why this is the one supported way to clear the ledger. Everything runs
-- in ONE transaction: if any step fails, nothing is changed.

\set ON_ERROR_STOP on

BEGIN;

-- 1. Show what is about to be erased (read this before it commits).
SELECT 'customers' AS what, COUNT(*) AS rows_to_delete FROM customers
UNION ALL SELECT 'accounts', COUNT(*) FROM accounts
UNION ALL SELECT 'ledger_entries', COUNT(*) FROM ledger_entries
UNION ALL SELECT 'withdrawal_requests', COUNT(*) FROM withdrawal_requests
UNION ALL SELECT 'approvals', COUNT(*) FROM approvals
UNION ALL SELECT 'sms_notifications', COUNT(*) FROM sms_notifications
UNION ALL SELECT 'monthly_fees', COUNT(*) FROM monthly_fees
UNION ALL SELECT 'book_photos', COUNT(*) FROM book_photos
UNION ALL SELECT 'users (KEPT, not deleted)', COUNT(*) FROM users;

-- 2. Wipe. All related tables are listed in one statement so Postgres lets
--    the foreign keys between them be cleared together.
TRUNCATE TABLE book_photos, monthly_fees, sms_notifications, approvals, withdrawal_requests,
               ledger_entries, accounts, customers;

-- 3. Restart auto-generated IDs (SUS-000001, ...) for customers who have no
--    old card.
ALTER SEQUENCE customer_code_seq RESTART WITH 1;

-- 3b. Only transactions recorded from now on need a book photo.
UPDATE book_photo_policy SET effective_from = now();

-- 4. Leave a permanent trace in the audit log that a reset happened.
INSERT INTO audit_logs (action, entity_type, details)
VALUES ('CUSTOMER_DATA_RESET', 'system', '{"note":"All customers and money records wiped by request; staff kept."}');

-- 5. Confirm: customers side is empty, staff untouched.
SELECT 'customers' AS what, COUNT(*) AS rows_after FROM customers
UNION ALL SELECT 'ledger_entries', COUNT(*) FROM ledger_entries
UNION ALL SELECT 'users (should be unchanged)', COUNT(*) FROM users;

COMMIT;
