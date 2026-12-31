-- BookBinder Database Initialization Schema

-- 1. Users Table
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(50) DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    avatar_url VARCHAR(255),
    is_disabled BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. Global Books Catalog Table
CREATE TABLE IF NOT EXISTS books (
    id SERIAL PRIMARY KEY,
    isbn VARCHAR(50) UNIQUE NOT NULL,
    title VARCHAR(255) NOT NULL,
    author VARCHAR(255),
    publisher VARCHAR(255),
    cover_image_url TEXT,
    page_count INTEGER,
    publication_date VARCHAR(100),
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 3. Bookshelves Table
CREATE TABLE IF NOT EXISTS bookshelves (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    is_wishlist BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 4. User Books Association Table (Maps a catalog book to a specific bookshelf)
CREATE TABLE IF NOT EXISTS user_books (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    bookshelf_id INTEGER NOT NULL REFERENCES bookshelves(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    physical_location TEXT,
    notes TEXT,
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 5. Shelf Shares Junction Table
CREATE TABLE IF NOT EXISTS shelf_shares (
    id SERIAL PRIMARY KEY,
    bookshelf_id INTEGER NOT NULL REFERENCES bookshelves(id) ON DELETE CASCADE,
    shared_with_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    permission VARCHAR(50) NOT NULL CHECK (permission IN ('view', 'collaborator')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (bookshelf_id, shared_with_user_id)
);

-- 6. System Settings Key-Value Table
CREATE TABLE IF NOT EXISTS system_settings (
    key VARCHAR(255) PRIMARY KEY,
    value VARCHAR(255) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 7. Seed Initial System Settings
-- DO NOTHING (not DO UPDATE) is required: init.sql re-runs on every boot, so
-- overwriting here would reset admin-configured switches — notably
-- allow_open_registration — back to their defaults on each container restart.
INSERT INTO system_settings (key, value)
VALUES
    ('allow_open_registration', 'false'),
    ('enable_google_books', 'true'),
    ('enable_open_library', 'true')
ON CONFLICT (key) DO NOTHING;

-- 8. Migration: Add columns to existing databases safely
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_disabled BOOLEAN DEFAULT FALSE;
ALTER TABLE bookshelves ADD COLUMN IF NOT EXISTS is_wishlist BOOLEAN DEFAULT FALSE;
ALTER TABLE user_books ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT FALSE;
ALTER TABLE books ADD COLUMN IF NOT EXISTS description TEXT;

-- Corrections one person made to their copy, laid over the shared books row.
-- See backend/src/utils/copyDetails.js.
ALTER TABLE user_books ADD COLUMN IF NOT EXISTS edits JSONB;

-- 9. Migration: Add theme and palette columns to the users table safely
-- No theme means follow the device (PRD Req 4.1.2). Databases made before this
-- saved 'dark' for every new account, so the default is taken off those too.
ALTER TABLE users ADD COLUMN IF NOT EXISTS theme VARCHAR(50);
ALTER TABLE users ALTER COLUMN theme DROP DEFAULT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS palette VARCHAR(50) DEFAULT 'indigo';

-- 10. Barcode Alias Table: maps a scanned non-ISBN barcode to a catalog book.
--
-- Older mass-market paperbacks carry a UPC-A rather than a Bookland EAN, and no
-- free metadata provider indexes book UPCs (Google Books has no upc: qualifier;
-- OpenLibrary carries UPC identifiers on a handful of editions). The catalog
-- therefore learns them: the first scan of an unknown UPC goes to the manual
-- form, and the barcode entered alongside it resolves every later scan locally.
--
-- barcode holds the 12-digit UPC core only — the 5-digit price add-on differs
-- between printings of the same edition and must not fragment the mapping.
CREATE TABLE IF NOT EXISTS book_barcodes (
    id SERIAL PRIMARY KEY,
    barcode VARCHAR(50) UNIQUE NOT NULL,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_book_barcodes_book_id ON book_barcodes(book_id);

-- 11. Holdings lookup: "which of my shelves already carry this book?"
--
-- Asked on every scan, against the table that grows fastest in the app. Postgres
-- builds indexes for PRIMARY KEY and UNIQUE constraints only, and user_books
-- declares neither on book_id — so without this the question costs a sequential
-- scan of every mapping every user has ever filed.
CREATE INDEX IF NOT EXISTS idx_user_books_book_id ON user_books(book_id);

-- Every shelf page, count and preview reads by shelf.
CREATE INDEX IF NOT EXISTS idx_user_books_bookshelf_id ON user_books(bookshelf_id);

-- 12. API Tokens: machine credentials for automated backups.
--
-- The browser session is a cookie carrying a signature derived from the user's
-- password hash, so it dies on every password change — correct for a browser,
-- useless for a scheduled backup job. These are independent credentials: revoked
-- explicitly, never implicitly.
--
-- Only the SHA-256 hash is stored. The plaintext is shown once at creation and
-- is unrecoverable afterwards. SHA-256 rather than bcrypt is deliberate: the
-- input is 32 bytes of server-generated entropy, not a human-chosen password,
-- so there is nothing to brute-force and a per-request KDF cost would tax only
-- legitimate callers.
CREATE TABLE IF NOT EXISTS api_tokens (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    token_hash VARCHAR(64) UNIQUE NOT NULL,
    last_used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    revoked_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_api_tokens_hash ON api_tokens(token_hash);


-- 13. Migration: upgrade stored cover URLs from http to https.
--
-- Google Books hands back `imageLinks.thumbnail` as plain http, and rows
-- written before normalizeCoverUrl() existed still carry it. Behind TLS a
-- browser blocks those as mixed content, so every affected cover renders as
-- the placeholder — invisibly, since the app looks correct over
-- http://localhost during development.
--
-- Anchored to the scheme so an http:// inside a query string is left alone,
-- and self-limiting: once rewritten, no row matches the WHERE clause again.
UPDATE books
   SET cover_image_url = regexp_replace(cover_image_url, '^http://', 'https://')
 WHERE cover_image_url LIKE 'http://%';

-- 14. One-time links. Only the SHA-256 of each link's code is kept, as with
-- api_tokens, so nobody reading the database can use one.
--
-- An invite lets one person in while sign-up is closed, puts a shelf in front
-- of them, or both.
CREATE TABLE IF NOT EXISTS invites (
    id SERIAL PRIMARY KEY,
    token_hash VARCHAR(64) UNIQUE NOT NULL,
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    bookshelf_id INTEGER REFERENCES bookshelves(id) ON DELETE CASCADE,
    permission VARCHAR(50) CHECK (permission IN ('view', 'collaborator')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    used_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS password_resets (
    id SERIAL PRIMARY KEY,
    token_hash VARCHAR(64) UNIQUE NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL
);

-- Off unless an administrator says otherwise: closing sign-up would mean little
-- if every member could let people in anyway.
INSERT INTO system_settings (key, value) VALUES ('allow_member_invites', 'false') ON CONFLICT (key) DO NOTHING;

-- 15. Activity log. People are stored by name rather than linked, so the record
-- of what someone did outlives their account.
CREATE TABLE IF NOT EXISTS audit_log (
    id SERIAL PRIMARY KEY,
    at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    who VARCHAR(255) NOT NULL,
    acting_as VARCHAR(255),
    what TEXT NOT NULL
);

-- 16. Two-step sign-in. The secret is set when someone starts setting up and
-- only counts once totp_enabled. Recovery codes are kept as SHA-256 hashes.
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret VARCHAR(64);
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_step BIGINT DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_recovery JSONB DEFAULT '[]'::jsonb;

INSERT INTO system_settings (key, value) VALUES ('backup_schedule', 'daily'), ('backup_error', '') ON CONFLICT (key) DO NOTHING;

-- 17. Reading. "Finished" is is_read, as it always was; this adds the two states
-- before it, when it happened, and what the reader thought. Like the read tick,
-- it belongs to the copy.
ALTER TABLE user_books ADD COLUMN IF NOT EXISTS reading_status VARCHAR(20) CHECK (reading_status IN ('want', 'reading'));
ALTER TABLE user_books ADD COLUMN IF NOT EXISTS started_on DATE;
ALTER TABLE user_books ADD COLUMN IF NOT EXISTS finished_on DATE;
ALTER TABLE user_books ADD COLUMN IF NOT EXISTS rating SMALLINT CHECK (rating BETWEEN 1 AND 5);

-- 18. Lending. A copy can be out to one person at a time.
CREATE TABLE IF NOT EXISTS loans (
    id SERIAL PRIMARY KEY,
    user_book_id INTEGER NOT NULL REFERENCES user_books(id) ON DELETE CASCADE,
    borrower VARCHAR(255) NOT NULL,
    lent_on DATE NOT NULL,
    due_on DATE,
    returned_on DATE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_loans_one_open ON loans(user_book_id) WHERE returned_on IS NULL;

-- 19. Series and genre, looked up in the background. details_checked_at marks a
-- book as looked up, whether or not anything was found. See services/bookFacts.js.
ALTER TABLE books ADD COLUMN IF NOT EXISTS series VARCHAR(255);
ALTER TABLE books ADD COLUMN IF NOT EXISTS series_number VARCHAR(20);
ALTER TABLE books ADD COLUMN IF NOT EXISTS genre VARCHAR(100);
ALTER TABLE books ADD COLUMN IF NOT EXISTS details_checked_at TIMESTAMP WITH TIME ZONE;
