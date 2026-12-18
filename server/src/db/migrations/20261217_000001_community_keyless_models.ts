// Migration: seed protected community & live keyless chat models (grexlabs, llm7, kilo, vaaya, architect)
// Created: 2026-12-17
//
// DOWN: reversible (snapshots seeded rows in settings before deleting)

import type { Db } from '../types.js';

const ROLLBACK_SETTING_KEY = 'migration_20261217_community_keyless_rollback';

interface ChatSeed {
  platform: string;
  model_id: string;
  display_name: string;
  intelligence_rank: number;
  speed_rank: number;
  size_label: string;
  rpm_limit: number | null;
  rpd_limit: number | null;
  tpm_limit: number | null;
  tpd_limit: number | null;
  monthly_token_budget: string;
  context_window: number | null;
  supports_vision: number;
  supports_tools: number;
}

function seed(
  platform: string,
  model_id: string,
  display_name: string,
  opts: Partial<Omit<ChatSeed, 'platform' | 'model_id' | 'display_name'>> = {},
): ChatSeed {
  return {
    platform,
    model_id,
    display_name,
    intelligence_rank: opts.intelligence_rank ?? 5,
    speed_rank: opts.speed_rank ?? 4,
    size_label: opts.size_label ?? 'Large',
    rpm_limit: opts.rpm_limit ?? null,
    rpd_limit: opts.rpd_limit ?? null,
    tpm_limit: opts.tpm_limit ?? null,
    tpd_limit: opts.tpd_limit ?? null,
    monthly_token_budget: opts.monthly_token_budget ?? 'Rate-limited',
    context_window: opts.context_window ?? 131072,
    supports_vision: opts.supports_vision ?? 0,
    supports_tools: opts.supports_tools ?? 1,
  };
}

const COMMUNITY_CHAT_SEEDS: readonly ChatSeed[] = [
  // GrexLabs (keyless :free gateway)
  seed('grexlabs', 'auto:free', 'GrexLabs Auto Free', { intelligence_rank: 3, speed_rank: 3, size_label: 'Frontier', context_window: 262144 }),
  seed('grexlabs', 'deepseek/deepseek-v4:free', 'DeepSeek V4 (GrexLabs Free)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', context_window: 163840 }),
  seed('grexlabs', 'google/gemma-4-31b-it:free', 'Gemma 4 31B IT (GrexLabs Free)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', context_window: 262144, supports_vision: 1 }),
  seed('grexlabs', 'moonshotai/kimi-k4:free', 'Kimi K4 (GrexLabs Free)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', context_window: 262144, supports_vision: 1 }),
  seed('grexlabs', 'nvidia/nemotron-3-ultra-550b:free', 'Nemotron 3 Ultra 550B (GrexLabs Free)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', context_window: 262144 }),

  // LLM7 (keyless anonymous tier — verified non-pro active models)
  seed('llm7', 'XiaomiMiMo/MiMo-V2.6-Pro', 'MiMo V2.6 Pro (LLM7)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Large', context_window: 131072 }),
  seed('llm7', 'gemma4:31b', 'Gemma 4 31B (LLM7)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', context_window: 131072, supports_vision: 1 }),
  seed('llm7', 'gpt-oss:20b', 'GPT-OSS 20B (LLM7)', { intelligence_rank: 7, speed_rank: 2, size_label: 'Medium', context_window: 131072 }),
  seed('llm7', 'mistral-Nemo-Instruct-2407', 'Mistral Nemo 12B (LLM7)', { intelligence_rank: 8, speed_rank: 2, size_label: 'Small', context_window: 131072 }),

  // Kilo Gateway (keyless :free non-toolcall chat routes)
  seed('kilo', 'recursive/flint-v1.1:free', 'Flint v1.1 (Kilo Free)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Large', context_window: 131072 }),
  seed('kilo', 'nvidia/nemotron-3.5-super-vl:free', 'Nemotron 3.5 Super VL (Kilo Free)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Large', context_window: 131072, supports_vision: 1 }),
  seed('kilo', 'z-ai/glm-5.3:free', 'GLM 5.3 (Kilo Free)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', context_window: 200000 }),
  seed('kilo', 'nvidia/nemotron-3.5-lightning:free', 'Nemotron 3.5 Lightning (Kilo Free)', { intelligence_rank: 5, speed_rank: 2, size_label: 'Medium', context_window: 131072 }),

  // Vaaya (free API key)
  seed('vaaya', 'vaaya/free', 'Vaaya Auto Free', { intelligence_rank: 3, speed_rank: 3, size_label: 'Frontier', context_window: 131072 }),
  seed('vaaya', 'openai/gpt-oss-120b:free', 'GPT-OSS 120B (Vaaya Free)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Large', context_window: 131072 }),
  seed('vaaya', 'deepseek/deepseek-v4-flash:free', 'DeepSeek V4 Flash (Vaaya Free)', { intelligence_rank: 3, speed_rank: 3, size_label: 'Frontier', context_window: 131072 }),
  seed('vaaya', 'google/gemma-4-26b-a4b-it:free', 'Gemma 4 26B A4B IT (Vaaya Free)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', context_window: 131072, supports_vision: 1 }),
  seed('vaaya', 'openai/gpt-oss-20b:free', 'GPT-OSS 20B (Vaaya Free)', { intelligence_rank: 7, speed_rank: 2, size_label: 'Medium', context_window: 131072 }),

  // Architect Inference (free API key)
  seed('architect', 'gpt-oss-120b', 'GPT-OSS 120B (Architect)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Large', context_window: 131072 }),
  seed('architect', 'deepseek-v4.1-flash', 'DeepSeek V4.1 Flash (Architect)', { intelligence_rank: 3, speed_rank: 3, size_label: 'Frontier', context_window: 131072 }),
  seed('architect', 'qwen3.8-27b', 'Qwen3.8 27B (Architect)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', context_window: 131072, supports_vision: 1 }),
  seed('architect', 'glm-5.3-flash', 'GLM 5.3 Flash (Architect)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', context_window: 131072 }),
  seed('architect', 'aplomb-1', 'Aplomb 1 (Architect)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Large', context_window: 131072 }),
];

type Row = Record<string, unknown>;

interface RollbackSnapshot {
  models: Row[];
  fallback_config: Row[];
  profile_models: Row[];
}

export function up(db: Db): void {
  const rollback = db.prepare('SELECT value FROM settings WHERE key = ?').get(ROLLBACK_SETTING_KEY) as { value: string } | undefined;
  if (rollback) {
    const snap = JSON.parse(rollback.value) as RollbackSnapshot;
    const insertRow = (table: keyof RollbackSnapshot) => {
      for (const row of snap[table] ?? []) {
        const cols = Object.keys(row);
        if (cols.length === 0) continue;
        db.prepare(`INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
          .run(...cols.map(col => row[col]));
      }
    };
    insertRow('models');
    insertRow('fallback_config');
    insertRow('profile_models');
    db.prepare('DELETE FROM settings WHERE key = ?').run(ROLLBACK_SETTING_KEY);
    return;
  }

  const isTombstoned = db.prepare(
    "SELECT 1 FROM catalog_model_tombstones WHERE kind = 'chat' AND platform = ? AND model_id = ? AND source = 'user'",
  );
  const insertChat = db.prepare(`
    INSERT OR IGNORE INTO models
      (platform, model_id, display_name, intelligence_rank, speed_rank, size_label,
       rpm_limit, rpd_limit, tpm_limit, tpd_limit, monthly_token_budget, context_window,
       supports_vision, supports_tools, enabled, source, endpoint_scope)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'community', '')
  `);

  for (const s of COMMUNITY_CHAT_SEEDS) {
    if (isTombstoned.get(s.platform, s.model_id)) continue;
    insertChat.run(
      s.platform, s.model_id, s.display_name, s.intelligence_rank, s.speed_rank, s.size_label,
      s.rpm_limit, s.rpd_limit, s.tpm_limit, s.tpd_limit, s.monthly_token_budget, s.context_window,
      s.supports_vision, s.supports_tools,
    );
  }

  const missingFb = db.prepare(`
    SELECT m.id FROM models m
    LEFT JOIN fallback_config f ON f.model_db_id = m.id
    WHERE f.id IS NULL
    ORDER BY m.intelligence_rank ASC, m.id ASC
  `).all() as { id: number }[];
  if (missingFb.length > 0) {
    const maxFb = (db.prepare('SELECT COALESCE(MAX(priority), 0) AS m FROM fallback_config').get() as { m: number }).m;
    const addFb = db.prepare('INSERT INTO fallback_config (model_db_id, priority, enabled) VALUES (?, ?, 1)');
    missingFb.forEach((row, i) => addFb.run(row.id, maxFb + i + 1));
  }

  const profiles = db.prepare('SELECT id FROM profiles WHERE auto_include_new_models = 1 ORDER BY id ASC').all() as { id: number }[];
  const missingProfile = db.prepare(`
    SELECT f.model_db_id, f.enabled
      FROM fallback_config f
      LEFT JOIN profile_models pm ON pm.profile_id = ? AND pm.model_db_id = f.model_db_id
     WHERE pm.id IS NULL
     ORDER BY f.priority ASC, f.model_db_id ASC
  `);
  const maxProfilePri = db.prepare('SELECT COALESCE(MAX(priority), 0) AS m FROM profile_models WHERE profile_id = ?');
  const addProfile = db.prepare('INSERT OR IGNORE INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, ?, ?)');
  for (const p of profiles) {
    const rows = missingProfile.all(p.id) as { model_db_id: number; enabled: number }[];
    if (rows.length === 0) continue;
    const base = (maxProfilePri.get(p.id) as { m: number }).m;
    rows.forEach((r, idx) => addProfile.run(p.id, r.model_db_id, base + idx + 1, r.enabled));
  }
}

export function down(db: Db): void {
  const selectChat = db.prepare("SELECT * FROM models WHERE platform = ? AND model_id = ? AND endpoint_scope = '' AND source = 'community'");
  const modelRows: Row[] = [];
  for (const s of COMMUNITY_CHAT_SEEDS) {
    const r = selectChat.get(s.platform, s.model_id) as Row | undefined;
    if (r) modelRows.push(r);
  }
  const modelIds = modelRows.map(r => Number(r.id));
  const fbRows: Row[] = [];
  const pmRows: Row[] = [];
  if (modelIds.length > 0) {
    const placeholders = modelIds.map(() => '?').join(',');
    fbRows.push(...(db.prepare(`SELECT * FROM fallback_config WHERE model_db_id IN (${placeholders})`).all(...modelIds) as Row[]));
    pmRows.push(...(db.prepare(`SELECT * FROM profile_models WHERE model_db_id IN (${placeholders})`).all(...modelIds) as Row[]));
  }

  const snap: RollbackSnapshot = {
    models: modelRows,
    fallback_config: fbRows,
    profile_models: pmRows,
  };

  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(ROLLBACK_SETTING_KEY, JSON.stringify(snap));

  if (modelIds.length > 0) {
    const placeholders = modelIds.map(() => '?').join(',');
    db.prepare(`DELETE FROM profile_models WHERE model_db_id IN (${placeholders})`).run(...modelIds);
    db.prepare(`DELETE FROM fallback_config WHERE model_db_id IN (${placeholders})`).run(...modelIds);
    db.prepare(`DELETE FROM models WHERE id IN (${placeholders})`).run(...modelIds);
  }
}
