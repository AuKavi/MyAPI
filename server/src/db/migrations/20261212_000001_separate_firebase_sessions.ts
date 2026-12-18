// Migration: Separate Firebase Google Auth sessions from local dashboard users
// Created: 2026-12-12
//
// DOWN: reversible (DROP INDEX + DROP TABLE)

import type { Db } from '../types.js';

export function up(db: Db): void {
  db.prepare(`
    CREATE TABLE IF NOT EXISTS firebase_sessions (
      token_hash TEXT PRIMARY KEY,
      firebase_uid TEXT NOT NULL,
      email TEXT NOT NULL,
      expires_at_ms INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `).run();
  db.prepare(`
    CREATE INDEX IF NOT EXISTS idx_firebase_sessions_expires
      ON firebase_sessions(expires_at_ms)
  `).run();

  // Preserve active Firebase Google sessions by moving them out of `sessions`.
  const hasAuthSource = (db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[])
    .some(col => col.name === 'auth_source');
  if (hasAuthSource) {
    db.prepare(`
      INSERT OR IGNORE INTO firebase_sessions (token_hash, firebase_uid, email, expires_at_ms, created_at)
      SELECT s.token_hash, '', u.email, s.expires_at_ms, s.created_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.auth_source = 'firebase'
    `).run();

    db.prepare(`DELETE FROM sessions WHERE auth_source = 'firebase'`).run();
  }

  // Clean up any leftover passwordless Firebase-only shadow row in `users` so
  // local setup remains completely independent from Google/Firestore sign-in.
  const hasLocalPwCol = (db.prepare('PRAGMA table_info(users)').all() as { name: string }[])
    .some(col => col.name === 'has_local_password');
  const hasOidcTable = Boolean(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user_oidc_identities'").get(),
  );
  if (hasLocalPwCol) {
    const oidcClause = hasOidcTable
      ? 'AND id NOT IN (SELECT user_id FROM user_oidc_identities)'
      : '';
    db.prepare(`
      DELETE FROM users
      WHERE has_local_password = 0
        AND LOWER(TRIM(email)) = 'mymoneyinbank911@gmail.com'
        AND id NOT IN (SELECT user_id FROM sessions)
        ${oidcClause}
    `).run();
  }
}

export function down(db: Db): void {
  db.prepare('DROP INDEX IF EXISTS idx_firebase_sessions_expires').run();
  db.prepare('DROP TABLE IF EXISTS firebase_sessions').run();
}
