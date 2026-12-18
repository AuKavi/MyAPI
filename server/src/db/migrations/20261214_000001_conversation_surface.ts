// Migration: add surface ('playground' | 'school') and tutor columns to playground_conversations
// Created: 2026-12-14
//
// DOWN: reversible (DROP INDEX + DROP COLUMN)

import type { Db } from '../types.js';

function hasColumn(db: Db, table: string, column: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return columns.some(col => col.name === column);
}

export function up(db: Db): void {
  if (!hasColumn(db, 'playground_conversations', 'surface')) {
    db.prepare(`ALTER TABLE playground_conversations ADD COLUMN surface TEXT NOT NULL DEFAULT 'playground'`).run();
  }
  if (!hasColumn(db, 'playground_conversations', 'tutor')) {
    db.prepare('ALTER TABLE playground_conversations ADD COLUMN tutor TEXT').run();
  }
  db.prepare(`
    CREATE INDEX IF NOT EXISTS idx_playground_conversations_surface_updated
      ON playground_conversations(surface, updated_at_ms DESC, id DESC)
  `).run();
}

export function down(db: Db): void {
  db.prepare('DROP INDEX IF EXISTS idx_playground_conversations_surface_updated').run();
  if (hasColumn(db, 'playground_conversations', 'tutor')) {
    db.prepare('ALTER TABLE playground_conversations DROP COLUMN tutor').run();
  }
  if (hasColumn(db, 'playground_conversations', 'surface')) {
    db.prepare('ALTER TABLE playground_conversations DROP COLUMN surface').run();
  }
}
