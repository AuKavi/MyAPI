import { describe, expect, it } from 'vitest';
import { connectDb } from '../../db/index.js';
import { runMigrations } from '../../db/migrate/runner.js';
import { up, down } from '../../db/migrations/20261212_000001_separate_firebase_sessions.js';

describe('20261212_000001_separate_firebase_sessions migration', () => {
  it('moves legacy firebase sessions out of sessions and removes orphan passwordless owner row', async () => {
    const db = connectDb(':memory:');
    try {
      await runMigrations(db, 'up');
      await runMigrations(db, 'down');

      // Simulate legacy DB state before separation:
      // 1) An owner row created implicitly by Google sign-in (has_local_password = 0)
      // 2) An active firebase session referencing that user
      // 3) A separate local password user whose session must remain untouched
      db.prepare(`
        INSERT INTO users (id, email, password_hash, has_local_password, created_at)
        VALUES (10, 'mymoneyinbank911@gmail.com', 'random-hash', 0, datetime('now'))
      `).run();
      db.prepare(`
        INSERT INTO users (id, email, password_hash, has_local_password, created_at)
        VALUES (11, 'local@example.com', 'local-hash', 1, datetime('now'))
      `).run();

      const futureMs = Date.now() + 3_600_000;
      db.prepare(`
        INSERT INTO sessions (token_hash, user_id, expires_at_ms, created_at, auth_source)
        VALUES ('fb_hash_1', 10, ?, '2026-12-12 00:00:00', 'firebase')
      `).run(futureMs);
      db.prepare(`
        INSERT INTO sessions (token_hash, user_id, expires_at_ms, created_at, auth_source)
        VALUES ('local_hash_1', 11, ?, '2026-12-12 00:00:00', 'password')
      `).run(futureMs);

      await runMigrations(db, 'up');

      const fbSession = db.prepare(`
        SELECT token_hash, email, expires_at_ms FROM firebase_sessions WHERE token_hash = 'fb_hash_1'
      `).get() as { token_hash: string; email: string; expires_at_ms: number } | undefined;
      expect(fbSession).toEqual({
        token_hash: 'fb_hash_1',
        email: 'mymoneyinbank911@gmail.com',
        expires_at_ms: futureMs,
      });

      const oldFbSession = db.prepare(`
        SELECT token_hash FROM sessions WHERE token_hash = 'fb_hash_1'
      `).get();
      expect(oldFbSession).toBeUndefined();

      const remainingUsers = db.prepare('SELECT id, email FROM users ORDER BY id').all() as Array<{
        id: number;
        email: string;
      }>;
      expect(remainingUsers).toEqual([{ id: 11, email: 'local@example.com' }]);

      const localSession = db.prepare(`
        SELECT token_hash, user_id FROM sessions WHERE token_hash = 'local_hash_1'
      `).get() as { token_hash: string; user_id: number } | undefined;
      expect(localSession).toEqual({ token_hash: 'local_hash_1', user_id: 11 });

      // Down migration drops firebase_sessions cleanly and is reversible
      down(db);
      const tableAfterDown = db.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'firebase_sessions'",
      ).get();
      expect(tableAfterDown).toBeUndefined();

      // Re-running up() recreates firebase_sessions cleanly
      up(db);
      const tableAfterUp = db.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'firebase_sessions'",
      ).get();
      expect(tableAfterUp).toEqual({ name: 'firebase_sessions' });
    } finally {
      db.close();
    }
  });

  it('preserves passwordless owner user if linked to OIDC identity', async () => {
    const db = connectDb(':memory:');
    try {
      await runMigrations(db, 'up');
      await runMigrations(db, 'down');

      db.prepare(`
        INSERT INTO users (id, email, password_hash, has_local_password, created_at)
        VALUES (20, 'mymoneyinbank911@gmail.com', 'random-hash', 0, datetime('now'))
      `).run();
      db.prepare(`
        INSERT INTO user_oidc_identities (user_id, issuer, subject)
        VALUES (20, 'https://accounts.example.com', 'sub-20')
      `).run();

      await runMigrations(db, 'up');

      const owner = db.prepare('SELECT id, email FROM users WHERE id = 20').get() as {
        id: number;
        email: string;
      } | undefined;
      expect(owner).toEqual({ id: 20, email: 'mymoneyinbank911@gmail.com' });
    } finally {
      db.close();
    }
  });
});
