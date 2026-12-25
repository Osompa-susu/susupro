-- Migration 013: Photo of the customer's susu book for every deposit/withdrawal
--
-- Requested by the business owner (via Patrick, 2026-12-25): workers
-- sometimes record a transaction in the system but forget to write it in
-- the customer's book, or write it in the book but not in the system. To
-- make the two match, every deposit and withdrawal gets a photo of the
-- book page taken right after it is recorded. If the photo is skipped
-- (e.g. an admin pays out a withdrawal and the book is with a worker),
-- the transaction shows up on a "missing book photo" list until it is
-- added.
--
-- The photo lives in its OWN table, linked to the ledger entry, because
-- ledger_entries rows are immutable (migration 004's triggers) — a photo
-- can be attached later without ever touching the money record.
--
-- Photos are evidence, so like the ledger they can never be edited or
-- deleted through the application, and the database itself blocks it.
-- (TRUNCATE, used by the one-off reset script, is deliberately not
-- blocked — the same way it works for ledger_entries.)

CREATE TABLE book_photos (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ledger_entry_id UUID NOT NULL UNIQUE REFERENCES ledger_entries(id),
    image           BYTEA NOT NULL,
    content_type    TEXT NOT NULL DEFAULT 'image/jpeg' CHECK (content_type = 'image/jpeg'),
    size_bytes      INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 1048576),
    taken_by        UUID NOT NULL REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE FUNCTION book_photos_immutable() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'book_photos rows are immutable evidence and cannot be % ', lower(TG_OP);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_book_photos_no_update BEFORE UPDATE ON book_photos
    FOR EACH ROW EXECUTE FUNCTION book_photos_immutable();
CREATE TRIGGER trg_book_photos_no_delete BEFORE DELETE ON book_photos
    FOR EACH ROW EXECUTE FUNCTION book_photos_immutable();

-- Only transactions recorded AFTER this migration count as "missing a
-- photo" — nothing recorded before the feature existed is ever flagged.
-- A single-row table so the cutoff is data, not a hard-coded date.
CREATE TABLE book_photo_policy (
    id             BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
    effective_from TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO book_photo_policy DEFAULT VALUES;
