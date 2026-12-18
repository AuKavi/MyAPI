// Migration: add cloud_id columns for Firestore cross-restart synchronization
// Created: 2026-12-10
//
// DOWN: reversible (DROP INDEX + DROP COLUMN)

import type { Db } from '../types.js';

function hasColumn(db: Db, table: string, column: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return columns.some(col => col.name === column);
}

export function up(db: Db): void {
  if (!hasColumn(db, 'api_keys', 'cloud_id')) {
    db.prepare('ALTER TABLE api_keys ADD COLUMN cloud_id TEXT').run();
  }
  db.prepare(`
    CREATE INDEX IF NOT EXISTS idx_api_keys_cloud_id
      ON api_keys(cloud_id)
  `).run();

  if (!hasColumn(db, 'playground_conversations', 'cloud_id')) {
    db.prepare('ALTER TABLE playground_conversations ADD COLUMN cloud_id TEXT').run();
  }
  db.prepare(`
    CREATE INDEX IF NOT EXISTS idx_playground_conversations_cloud_id
      ON playground_conversations(cloud_id)
  `).run();
}

export function down(db: Db): void {
  db.prepare('DROP INDEX IF EXISTS idx_playground_conversations_cloud_id').run();
  if (hasColumn(db, 'playground_conversations', 'cloud_id')) {
    db.prepare('ALTER TABLE playground_conversations DROP COLUMN cloud_id').run();
  }

  db.prepare('DROP INDEX IF EXISTS idx_api_keys_cloud_id').run();
  if (hasColumn(db, 'api_keys', 'cloud_id')) {
    db.prepare('ALTER TABLE api_keys DROP COLUMN cloud_id').run();
  }
}
