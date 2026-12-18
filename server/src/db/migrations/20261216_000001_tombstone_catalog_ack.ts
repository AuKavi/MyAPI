// Migration: an upstream retirement survives catalog syncs until the catalog
// itself has stopped listing the model as live
// Created: 2026-12-16
//
// DOWN: reversible (drops the column; retirements then fall back to the old
// rule, where any newer catalog that lists the model enabled lifts them)

import type { Db } from '../types.js';

function hasColumn(db: Db, table: string, column: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return columns.some((candidate) => candidate.name === column);
}

export function up(db: Db): void {
  if (!hasColumn(db, 'catalog_model_tombstones', 'catalog_ack')) {
    db.prepare('ALTER TABLE catalog_model_tombstones ADD COLUMN catalog_ack INTEGER NOT NULL DEFAULT 0').run();
  }
}

export function down(db: Db): void {
  if (hasColumn(db, 'catalog_model_tombstones', 'catalog_ack')) {
    db.prepare('ALTER TABLE catalog_model_tombstones DROP COLUMN catalog_ack').run();
  }
}
