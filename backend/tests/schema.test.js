/**
 * Static assertions over init.sql (PRD 4.2.2, 4.4.2).
 *
 * initDb() replays this script on every boot, so the statements it contains have
 * to be safe to re-run against a populated database.
 */
const fs = require('fs');
const path = require('path');

const schema = fs.readFileSync(path.join(__dirname, '../src/db/init.sql'), 'utf8');
const normalized = schema.replace(/\s+/g, ' ');

describe('Foundational tables (Req 4.2.2)', () => {
  it.each([
    'users',
    'books',
    'bookshelves',
    'user_books',
    'shelf_shares',
    'system_settings',
    'book_barcodes',
    'api_tokens',
  ])('defines the %s table idempotently', (table) => {
    expect(normalized).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`, 'i'));
  });
});

describe('Settings seeding is re-run safe', () => {
  it('seeds allow_open_registration closed by default (Req 4.4.2)', () => {
    expect(normalized).toMatch(/\('allow_open_registration', 'false'\)/);
  });

  it('does not overwrite existing settings values on re-seed', () => {
    // Regression guard: ON CONFLICT DO UPDATE reset the admin's registration
    // toggle back to 'false' on every container restart (Req 4.4.3).
    const seedBlock = normalized.match(/INSERT INTO system_settings[\s\S]*?;/)[0];
    expect(seedBlock).toMatch(/ON CONFLICT \(key\) DO NOTHING/i);
    expect(seedBlock).not.toMatch(/DO UPDATE/i);
  });
});

describe('Data integrity constraints', () => {
  it('deduplicates the global catalog on isbn (Req 4.2.1)', () => {
    expect(normalized).toMatch(/isbn VARCHAR\(\d+\) UNIQUE NOT NULL/i);
  });

  it('constrains roles to the two-tier RBAC model (PRD §2)', () => {
    expect(normalized).toMatch(/CHECK \(role IN \('user', 'admin'\)\)/i);
  });

  it('constrains share scopes to view and collaborator (Req 4.2.2)', () => {
    expect(normalized).toMatch(/CHECK \(permission IN \('view', 'collaborator'\)\)/i);
  });

  it('permits only one share row per shelf/recipient pair', () => {
    expect(normalized).toMatch(/UNIQUE \(bookshelf_id, shared_with_user_id\)/i);
  });

  it('stores physical_location as unbounded free text (Req 4.2.3)', () => {
    expect(normalized).toMatch(/physical_location TEXT/i);
  });

  it('cascades shelf and mapping rows when a user is removed', () => {
    const cascades = normalized.match(/REFERENCES users\(id\) ON DELETE CASCADE/gi) || [];
    expect(cascades.length).toBeGreaterThanOrEqual(3);
  });
});

describe('Migrations are additive', () => {
  it('adds later columns with IF NOT EXISTS so existing deployments survive upgrades', () => {
    const alters = normalized.match(/ALTER TABLE \w+ ADD COLUMN[^;]*/gi) || [];
    expect(alters.length).toBeGreaterThan(0);
    for (const alter of alters) {
      expect(alter).toMatch(/IF NOT EXISTS/i);
    }
  });

  it('leaves the theme of a new account unset, so it follows the device (Req 4.1.2)', () => {
    expect(normalized).toMatch(/ADD COLUMN IF NOT EXISTS theme VARCHAR\(50\);/);
    expect(normalized).toMatch(/ALTER COLUMN theme DROP DEFAULT/);
  });

  it('never drops a column or table', () => {
    expect(normalized).not.toMatch(/DROP (TABLE|COLUMN)/i);
  });
});

describe('API tokens (backup automation credentials)', () => {
  it('stores only a hash, never the token itself', () => {
    const block = normalized.match(/CREATE TABLE IF NOT EXISTS api_tokens[\s\S]*?\);/)[0];
    expect(block).toMatch(/token_hash VARCHAR\(64\) UNIQUE NOT NULL/i);
    expect(block).not.toMatch(/token VARCHAR/i);
  });

  it('cascades tokens away with their owning user', () => {
    const block = normalized.match(/CREATE TABLE IF NOT EXISTS api_tokens[\s\S]*?\);/)[0];
    expect(block).toMatch(/user_id INTEGER NOT NULL REFERENCES users\(id\) ON DELETE CASCADE/i);
  });

  it('revokes by timestamp rather than deletion, so last_used_at survives audit', () => {
    const block = normalized.match(/CREATE TABLE IF NOT EXISTS api_tokens[\s\S]*?\);/)[0];
    expect(block).toMatch(/revoked_at TIMESTAMP WITH TIME ZONE/i);
    expect(block).toMatch(/last_used_at TIMESTAMP WITH TIME ZONE/i);
  });
});

describe('Cover URL migration (mixed-content fix)', () => {
  const migration = normalized.match(/UPDATE books SET cover_image_url[\s\S]*?;/)[0];

  it('anchors the rewrite to the scheme, so an http:// inside a query string survives', () => {
    expect(migration).toMatch(/regexp_replace\(cover_image_url, '\^http:\/\/', 'https:\/\/'\)/);
    expect(migration).not.toMatch(/replace\(cover_image_url, 'http:\/\/'/);
  });

  it('is re-run safe: after one pass no row matches its own WHERE clause', () => {
    expect(migration).toMatch(/WHERE cover_image_url LIKE 'http:\/\/%'/);
  });
});
