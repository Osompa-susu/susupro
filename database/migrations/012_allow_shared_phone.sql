-- Migration 012: Allow customers to share a phone number
--
-- Confirmed with the business owner (via Patrick, 2026-09-28):
-- household members often share a single phone, so two different
-- customer accounts must be allowed to use the same phone number. The
-- registration form still warns a worker when a phone is already in
-- use and asks them to explicitly confirm it's a different person, so
-- an accidental duplicate registration doesn't slip through unnoticed
-- — but the database itself no longer blocks it outright.

DROP INDEX idx_customers_phone;
CREATE INDEX idx_customers_phone ON customers(phone);
