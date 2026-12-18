import type { Platform } from '@freellmapi/shared/types.js';
import type { Db } from '../db/types.js';
import { getDb, getSetting, setSetting } from '../db/index.js';
import { encrypt } from '../lib/crypto.js';
import { resolveCatalogCapabilities } from '../lib/model-capabilities.js';
import { isToolcallDecision } from '../lib/specialist-ids.js';
import { getAllProviders, getProvider, hasProvider } from '../providers/index.js';
import {
  applyAllModelOverrides,
  applyModelOverrides,
  deleteTombstonedCatalogModels,
  isCatalogModelTombstoned,
  refreshModelOverrideBaselines,
} from './model-state.js';
import { ensureAllModelsInProfiles } from './profile-models.js';
import { specialistTask } from './specialist-text.js';

export const SETTING_COMMUNITY_LAST_SYNC_MS = 'community_catalog_last_sync_ms';
export const SETTING_COMMUNITY_LAST_ERROR = 'community_catalog_last_error';
export const SETTING_COMMUNITY_STATS = 'community_catalog_stats';
export const SETTING_COMMUNITY_CATALOG_JSON = 'community_catalog_json';
export const SETTING_COMMUNITY_KEYLESS_SEEDED = 'community_keyless_seeded';

export const COMMUNITY_SOURCES = {
  freeLlm: 'https://raw.githubusercontent.com/nejib1/Free-LLM/main/data/providers.json',
  awesomeStatus: 'https://raw.githubusercontent.com/open-free-llm-api/awesome-freellm-apis/main/status.json',
  grexlabsModels: 'https://www.grexlabs.in/api/v1/models',
  llm7Models: 'https://api.llm7.io/v1/models',
  kiloModels: 'https://api.kilo.ai/api/gateway/models',
} as const;

const COMMUNITY_FETCH_TIMEOUT_MS = 25_000;
const MAX_COMMUNITY_BODY_BYTES = 5 * 1024 * 1024;
const ALLOWED_COMMUNITY_HOSTS = new Set([
  'raw.githubusercontent.com',
  'www.grexlabs.in',
  'api.llm7.io',
  'api.kilo.ai',
]);

// Map external repository slugs to registered freellmapi Platform identifiers.
const SLUG_TO_PLATFORM: Record<string, Platform> = {
  'agnes-ai': 'agnes',
  'ai-horde': 'aihorde',
  'aion-labs': 'aion',
  'amd-radeon-cloud-china': 'radeon',
  'amd-token-lab': 'amdtoklab',
  'architect-inference': 'architect',
  'chutes-ai': 'chutes',
  'cloudflare-workers-ai': 'cloudflare',
  'dahl-inference': 'dahl',
  'fireworks-ai': 'fireworks',
  'friendli-ai': 'friendli',
  'glhf-chat': 'glhf',
  'gonka-broker': 'gonka',
  'google-ai-studio': 'google',
  'google-gemini': 'google',
  'grok-(xai)': 'xai',
  'groq-cloud': 'groq',
  'hpc-ai': 'hpcai',
  'ibm-watsonx': 'watsonx',
  'iflytek-spark': 'xfyun',
  'inception-labs': 'inception',
  'jina-ai': 'jina',
  'kilo-code': 'kilo',
  'kilo-gateway': 'kilo',
  'llm-kiwi': 'llmkiwi',
  'llm7-io': 'llm7',
  'mistral-ai': 'mistral',
  'nlp-cloud': 'nlpcloud',
  'nous-portal': 'nous',
  'novita-ai': 'novita',
  'nvidia-nim': 'nvidia',
  'ollama-cloud': 'ollama',
  opentyphoon: 'typhoon',
  'ovh-ai': 'ovh',
  'ovhcloud-ai-endpoints': 'ovh',
  'pollinations-ai': 'pollinations',
  'qwen-alibaba': 'alibaba',
  'regolo-ai': 'regolo',
  'sail-research': 'sail',
  'sarvam-ai': 'sarvam',
  'sea-lion': 'sealion',
  'tencent-tokenhub': 'tokenhub',
  'token-harbor': 'tokenharbor',
  'vercel-ai-gateway': 'vercel',
  'vertex-ai-express': 'vertex',
  'vlm-run': 'vlmrun',
  'volcengine-ark': 'volcengine',
  'voyage-ai': 'voyage',
  'z-ai': 'zhipu',
  'z-ai-zhipu-ai': 'zhipu',
  'zhipu-bigmodel': 'zhipu',
};

export interface CommunityModelCandidate {
  platform: Platform;
  modelId: string;
  displayName: string;
  intelligenceRank: number;
  speedRank: number;
  sizeLabel: string;
  contextWindow: number | null;
  monthlyTokenBudget: string;
  supportsVision: boolean | null;
  supportsTools: boolean | null;
}

export interface CommunitySyncStats {
  providers: number;
  operationalProviders: number;
  models: number;
  inserted: number;
  updated: number;
  removed: number;
  keylessActivated: string[];
  sources: string[];
}

export interface CommunitySyncResult {
  ok: boolean;
  stats?: CommunitySyncStats;
  error?: string;
}

export interface CommunitySyncState {
  lastSyncMs: number | null;
  lastError: string | null;
  stats: CommunitySyncStats | null;
}

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

function resolvePlatformSlug(slug: unknown): Platform | null {
  if (typeof slug !== 'string') return null;
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return null;
  const direct = SLUG_TO_PLATFORM[normalized] ?? normalized;
  if (!hasProvider(direct as Platform)) return null;
  const adapter = getProvider(direct as Platform);
  if (!adapter || !adapter.supportsChat || direct === 'custom') return null;
  return direct as Platform;
}

async function fetchAllowlistedJson(urlStr: string, fetchImpl: FetchLike = fetch): Promise<unknown> {
  const url = new URL(urlStr);
  if (url.protocol !== 'https:' || !ALLOWED_COMMUNITY_HOSTS.has(url.hostname)) {
    throw new Error(`Disallowed community catalog host: ${url.hostname}`);
  }
  const res = await fetchImpl(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(COMMUNITY_FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`${url.hostname}${url.pathname} returned HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > MAX_COMMUNITY_BODY_BYTES) {
    throw new Error(`${url.hostname}${url.pathname} exceeded ${MAX_COMMUNITY_BODY_BYTES} bytes`);
  }
  return JSON.parse(buf.toString('utf8'));
}

function inferTierAndRanks(modelId: string, contextWindow: number | null): {
  intelligenceRank: number;
  speedRank: number;
  sizeLabel: string;
} {
  const lower = modelId.toLowerCase();
  if (/(auto:free|vaaya\/free|v4|k4|ultra|405b|480b|550b|glm-5\.3(?!-flash)|opus|pro\b)/.test(lower)) {
    return { intelligenceRank: 3, speedRank: 4, sizeLabel: 'Frontier' };
  }
  if (/(70b|72b|120b|235b|253b|flint|super|large|flash|aplomb|mimo-v2)/.test(lower)) {
    return { intelligenceRank: 4, speedRank: 3, sizeLabel: 'Large' };
  }
  if (/(mini|nano|small|3b|4b|7b|8b|9b|12b|14b|lite)/.test(lower)) {
    return { intelligenceRank: 7, speedRank: 2, sizeLabel: 'Small' };
  }
  if (contextWindow && contextWindow >= 256_000) {
    return { intelligenceRank: 5, speedRank: 3, sizeLabel: 'Large' };
  }
  return { intelligenceRank: 5, speedRank: 3, sizeLabel: 'Medium' };
}

function parseContextTokens(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  return null;
}

function cleanDisplayName(rawName: unknown, fallbackId: string): string {
  const base = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : fallbackId;
  return base.length <= 120 ? base : base.slice(0, 117) + '...';
}

export function parseFreeLlmProviders(payload: unknown): {
  candidates: CommunityModelCandidate[];
  providers: Set<Platform>;
} {
  const out: CommunityModelCandidate[] = [];
  const providers = new Set<Platform>();
  if (!payload || typeof payload !== 'object') return { candidates: out, providers };
  const list = (payload as { providers?: unknown }).providers;
  if (!Array.isArray(list)) return { candidates: out, providers };

  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const rec = p as Record<string, unknown>;
    if (rec.verified === false || rec.free_tier === 'paid') continue;
    const platform = resolvePlatformSlug(rec.slug);
    if (!platform) continue;
    providers.add(platform);

    const models = rec.models;
    if (!Array.isArray(models)) continue;
    const budgetLabel = typeof rec.rate_limit === 'string' && rec.rate_limit.trim()
      ? rec.rate_limit.trim().slice(0, 48)
      : 'Rate-limited';

    for (const m of models) {
      if (!m || typeof m !== 'object') continue;
      const mr = m as Record<string, unknown>;
      const kind = typeof mr.kind === 'string' ? mr.kind.trim().toLowerCase() : 'chat';
      if (kind && kind !== 'chat') continue;
      if (mr.status === 'deprecated' || mr.status === 'offline' || mr.status === 'disabled') continue;
      const modelId = typeof mr.id === 'string' ? mr.id.trim() : '';
      if (!modelId) continue;
      if (specialistTask(modelId, platform) || isToolcallDecision(platform, modelId)) continue;

      const ctx = parseContextTokens(mr.context_tokens ?? mr.context_length);
      const ranks = inferTierAndRanks(modelId, ctx);

      out.push({
        platform,
        modelId,
        displayName: cleanDisplayName(mr.name, modelId),
        ...ranks,
        contextWindow: ctx,
        monthlyTokenBudget: budgetLabel,
        supportsVision: typeof mr.vision === 'boolean' ? mr.vision : null,
        supportsTools: typeof mr.tools === 'boolean' ? mr.tools : null,
      });
    }
  }
  return { candidates: out, providers };
}

export function parseAwesomeStatus(payload: unknown): {
  operationalPlatforms: Set<Platform>;
  downPlatforms: Set<Platform>;
} {
  const operationalPlatforms = new Set<Platform>();
  const downPlatforms = new Set<Platform>();
  if (!payload || typeof payload !== 'object') return { operationalPlatforms, downPlatforms };
  const list = (payload as { providers?: unknown }).providers;
  if (!Array.isArray(list)) return { operationalPlatforms, downPlatforms };

  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const rec = p as Record<string, unknown>;
    const platform = resolvePlatformSlug(rec.slug);
    if (!platform) continue;
    const status = typeof rec.status === 'string' ? rec.status.trim().toLowerCase() : '';
    if (status === 'operational') {
      operationalPlatforms.add(platform);
    } else if (status === 'down' || status === 'offline' || status === 'retired') {
      downPlatforms.add(platform);
    }
  }
  return { operationalPlatforms, downPlatforms };
}

export function parseGrexLabsModels(payload: unknown): CommunityModelCandidate[] {
  const rows = Array.isArray(payload) ? payload : (payload as { data?: unknown })?.data;
  if (!Array.isArray(rows)) return [];
  const out: CommunityModelCandidate[] = [];
  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const modelId = typeof r.id === 'string' ? r.id.trim() : '';
    // Only zero-cost ':free' routes belong in the free router pool.
    if (!modelId || !modelId.endsWith(':free')) continue;
    if (specialistTask(modelId, 'grexlabs') || isToolcallDecision('grexlabs', modelId)) continue;

    const ctx = parseContextTokens(r.context_length);
    const ranks = inferTierAndRanks(modelId, ctx);
    const modality = String((r.architecture as { modality?: unknown } | undefined)?.modality ?? '');
    const inputModality = modality.split('->')[0] ?? modality;
    const supportsVision = inputModality.includes('image') ? true : null;

    out.push({
      platform: 'grexlabs',
      modelId,
      displayName: cleanDisplayName(r.name, modelId),
      ...ranks,
      contextWindow: ctx,
      monthlyTokenBudget: 'Rate-limited',
      supportsVision,
      supportsTools: null,
    });
  }
  return out;
}

export function parseLlm7Models(payload: unknown): CommunityModelCandidate[] {
  const rows = Array.isArray(payload) ? payload : (payload as { data?: unknown })?.data;
  if (!Array.isArray(rows)) return [];
  const out: CommunityModelCandidate[] = [];
  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const modelId = typeof r.id === 'string' ? r.id.trim() : '';
    if (!modelId) continue;
    // Exclude paid/pro-only models and non-chat modalities.
    if (String(r.tier ?? '').toLowerCase() === 'pro') continue;
    const modelType = typeof r.model_type === 'string' ? r.model_type.toLowerCase() : 'chat';
    if (modelType && modelType !== 'chat') continue;
    const status = typeof r.status === 'string' ? r.status.toLowerCase() : '';
    if (status === 'deprecated' || status === 'disabled' || status === 'offline') continue;
    if (specialistTask(modelId, 'llm7') || isToolcallDecision('llm7', modelId)) continue;

    const ctxObj = r.context_window as { tokens?: unknown } | undefined;
    const ctx = parseContextTokens(ctxObj?.tokens ?? r.context_length);
    const ranks = inferTierAndRanks(modelId, ctx);
    const modalities = r.modalities as { input?: unknown } | undefined;
    const inputList = Array.isArray(modalities?.input) ? modalities.input : [];
    const supportsVision = inputList.includes('image') ? true : null;
    const supportsTools = typeof r.tools_calling === 'boolean' ? r.tools_calling : null;

    out.push({
      platform: 'llm7',
      modelId,
      displayName: cleanDisplayName(r.name, modelId),
      ...ranks,
      contextWindow: ctx,
      monthlyTokenBudget: '100 req/hr',
      supportsVision,
      supportsTools,
    });
  }
  return out;
}

export function parseKiloModels(payload: unknown): CommunityModelCandidate[] {
  const rows = Array.isArray(payload) ? payload : (payload as { data?: unknown })?.data;
  if (!Array.isArray(rows)) return [];
  const out: CommunityModelCandidate[] = [];
  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const modelId = typeof r.id === 'string' ? r.id.trim() : '';
    if (!modelId || !modelId.endsWith(':free')) continue;
    if (specialistTask(modelId, 'kilo') || isToolcallDecision('kilo', modelId)) continue;

    const top = r.top_provider as { context_length?: unknown } | undefined;
    const ctx = parseContextTokens(top?.context_length ?? r.context_length);
    const ranks = inferTierAndRanks(modelId, ctx);
    const arch = r.architecture as { input_modalities?: unknown } | undefined;
    const inputs = Array.isArray(arch?.input_modalities) ? arch.input_modalities : [];
    const supportsVision = inputs.includes('image') ? true : null;

    out.push({
      platform: 'kilo',
      modelId,
      displayName: cleanDisplayName(r.name, modelId),
      ...ranks,
      contextWindow: ctx,
      monthlyTokenBudget: '200 req/hr',
      supportsVision,
      supportsTools: null,
    });
  }
  return out;
}

function addSentinelKey(db: Db, platform: string): void {
  const { encrypted, iv, authTag } = encrypt('no-key');
  db.prepare(`
    INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled)
    VALUES (?, '', ?, ?, ?, 'unknown', 1)
  `).run(platform, encrypted, iv, authTag);
}

/**
 * Ensure working keyless providers have an enabled sentinel row in `api_keys`
 * (using the anonymous 'no-key' sentinel), provided the platform has enabled
 * models and was not intentionally removed by the user after auto-seeding.
 */
export function applyCommunityKeylessDefaults(db: Db = getDb()): string[] {
  const existing = new Set(
    (db.prepare('SELECT DISTINCT platform FROM api_keys').all() as { platform: string }[]).map(r => r.platform),
  );
  let seededHistory: Set<string>;
  try {
    const raw = (db.prepare('SELECT value FROM settings WHERE key = ?').get(SETTING_COMMUNITY_KEYLESS_SEEDED) as { value: string } | undefined)?.value;
    const parsed = raw ? JSON.parse(raw) : [];
    seededHistory = new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    seededHistory = new Set();
  }

  const chatPlatforms = new Set(
    (db.prepare("SELECT DISTINCT platform FROM models WHERE enabled = 1 AND platform != 'custom' AND key_id IS NULL").all() as { platform: string }[])
      .map(r => r.platform),
  );
  const mediaPlatforms = new Set(
    (db.prepare('SELECT DISTINCT platform FROM media_models WHERE enabled = 1').all() as { platform: string }[])
      .map(r => r.platform),
  );
  const embedPlatforms = new Set(
    (db.prepare('SELECT DISTINCT platform FROM embedding_models WHERE enabled = 1').all() as { platform: string }[])
      .map(r => r.platform),
  );

  const activated: string[] = [];
  db.transaction(() => {
    for (const p of getAllProviders()) {
      if (!p.keyless || p.platform === 'sttai') continue;
      if (existing.has(p.platform) || seededHistory.has(p.platform)) continue;
      const hasAnyEnabledModel =
        chatPlatforms.has(p.platform) || mediaPlatforms.has(p.platform) || embedPlatforms.has(p.platform);
      if (!hasAnyEnabledModel) continue;
      addSentinelKey(db, p.platform);
      seededHistory.add(p.platform);
      activated.push(p.platform);
    }
    db.prepare(`
      INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(SETTING_COMMUNITY_KEYLESS_SEEDED, JSON.stringify([...seededHistory].sort()));
  })();

  if (activated.length > 0) {
    console.log(`[community-sync] activated ${activated.length} working keyless provider(s): ${activated.join(', ')}`);
  }
  return activated;
}

export function getCommunitySyncState(): CommunitySyncState {
  const lastSyncMs = Number(getSetting(SETTING_COMMUNITY_LAST_SYNC_MS)) || null;
  const lastError = getSetting(SETTING_COMMUNITY_LAST_ERROR) || null;
  let stats: CommunitySyncStats | null = null;
  const rawStats = getSetting(SETTING_COMMUNITY_STATS);
  if (rawStats) {
    try {
      stats = JSON.parse(rawStats) as CommunitySyncStats;
    } catch {
      stats = null;
    }
  }
  return { lastSyncMs, lastError, stats };
}

export function applyCommunityModels(
  db: Db,
  candidates: CommunityModelCandidate[],
  liveVerifiedPlatforms: ReadonlySet<Platform>,
): { inserted: number; updated: number; removed: number } {
  let inserted = 0;
  let updated = 0;
  let removed = 0;

  // Deduplicate by platform:modelId (later live entries win over earlier repo entries).
  const deduped = new Map<string, CommunityModelCandidate>();
  for (const c of candidates) {
    deduped.set(`${c.platform}:${c.modelId}`, c);
  }

  const selectExisting = db.prepare(
    "SELECT id, enabled, source FROM models WHERE platform = ? AND model_id = ? AND endpoint_scope = ''",
  );
  const updateCommunity = db.prepare(`
    UPDATE models SET
      display_name = @displayName,
      intelligence_rank = @intelligenceRank,
      speed_rank = @speedRank,
      size_label = @sizeLabel,
      monthly_token_budget = @monthlyTokenBudget,
      context_window = COALESCE(@contextWindow, context_window),
      supports_vision = @supportsVision,
      supports_tools = @supportsTools
    WHERE id = @id AND source = 'community'
  `);
  const insertCommunity = db.prepare(`
    INSERT INTO models
      (platform, model_id, display_name, intelligence_rank, speed_rank, size_label,
       rpm_limit, rpd_limit, tpm_limit, tpd_limit, monthly_token_budget, context_window,
       enabled, supports_vision, supports_tools, source, endpoint_scope)
    VALUES
      (@platform, @modelId, @displayName, @intelligenceRank, @speedRank, @sizeLabel,
       NULL, NULL, NULL, NULL, @monthlyTokenBudget, @contextWindow,
       1, @supportsVision, @supportsTools, 'community', '')
  `);

  db.transaction(() => {
    const liveSeenIds = new Set<string>();

    for (const c of deduped.values()) {
      if (isCatalogModelTombstoned(db, 'chat', c.platform, c.modelId)) continue;
      if (specialistTask(c.modelId, c.platform) || isToolcallDecision(c.platform, c.modelId)) continue;
      if (liveVerifiedPlatforms.has(c.platform)) {
        liveSeenIds.add(`${c.platform}:${c.modelId}`);
      }

      const row = selectExisting.get(c.platform, c.modelId) as
        | { id: number; enabled: number; source: string }
        | undefined;
      const caps = resolveCatalogCapabilities({
        modelId: c.modelId,
        supportsVision: c.supportsVision,
        supportsTools: c.supportsTools,
      });

      if (row) {
        // User-added and signed-catalog rows are left untouched to preserve authoritative ownership.
        if (row.source !== 'community') continue;
        updateCommunity.run({
          id: row.id,
          displayName: c.displayName,
          intelligenceRank: c.intelligenceRank,
          speedRank: c.speedRank,
          sizeLabel: c.sizeLabel,
          monthlyTokenBudget: c.monthlyTokenBudget,
          contextWindow: c.contextWindow,
          supportsVision: caps.supportsVision,
          supportsTools: caps.supportsTools,
        });
        refreshModelOverrideBaselines(db, c.platform, c.modelId);
        applyModelOverrides(db, c.platform, c.modelId);
        updated++;
      } else {
        insertCommunity.run({
          platform: c.platform,
          modelId: c.modelId,
          displayName: c.displayName,
          intelligenceRank: c.intelligenceRank,
          speedRank: c.speedRank,
          sizeLabel: c.sizeLabel,
          monthlyTokenBudget: c.monthlyTokenBudget,
          contextWindow: c.contextWindow,
          supportsVision: caps.supportsVision,
          supportsTools: caps.supportsTools,
        });
        refreshModelOverrideBaselines(db, c.platform, c.modelId);
        applyModelOverrides(db, c.platform, c.modelId);
        inserted++;
      }
    }

    // For live-verified keyless endpoints that returned a fresh roster this run,
    // prune stale community rows no longer offered by that endpoint.
    if (liveVerifiedPlatforms.size > 0) {
      const candidatesForPrune = db
        .prepare("SELECT id, platform, model_id FROM models WHERE source = 'community' AND endpoint_scope = '' AND key_id IS NULL")
        .all() as { id: number; platform: string; model_id: string }[];
      const delFb = db.prepare('DELETE FROM fallback_config WHERE model_db_id = ?');
      const delModel = db.prepare('DELETE FROM models WHERE id = ?');
      for (const row of candidatesForPrune) {
        if (!liveVerifiedPlatforms.has(row.platform as Platform)) continue;
        if (liveSeenIds.has(`${row.platform}:${row.model_id}`)) continue;
        delFb.run(row.id);
        delModel.run(row.id);
        removed++;
      }
    }

    removed += deleteTombstonedCatalogModels(db);
    applyAllModelOverrides(db);

    const missingFb = db
      .prepare('SELECT m.id FROM models m LEFT JOIN fallback_config f ON m.id = f.model_db_id WHERE f.id IS NULL')
      .all() as { id: number }[];
    if (missingFb.length > 0) {
      const maxPriority = (db.prepare('SELECT COALESCE(MAX(priority), 0) AS mx FROM fallback_config').get() as { mx: number }).mx;
      const addFb = db.prepare('INSERT INTO fallback_config (model_db_id, priority, enabled) VALUES (?, ?, 1)');
      missingFb.forEach((r, i) => addFb.run(r.id, maxPriority + 1 + i));
    }
    ensureAllModelsInProfiles(db);
  })();

  return { inserted, updated, removed };
}

/**
 * Sync community repositories (Free-LLM + awesome-freellm-apis) and live
 * keyless endpoints (GrexLabs, LLM7, Kilo), then activate working keyless
 * providers cleanly without hardcoding private secrets.
 */
export async function syncCommunityCatalog(
  db: Db = getDb(),
  fetchImpl: FetchLike = fetch,
): Promise<CommunitySyncResult> {
  const sources: string[] = [];
  const errors: string[] = [];
  const repoCandidates: CommunityModelCandidate[] = [];
  const liveCandidates: CommunityModelCandidate[] = [];
  const discoveredPlatforms = new Set<Platform>();
  const liveVerifiedPlatforms = new Set<Platform>();
  let operationalProviders = 0;

  const [freeLlmRes, awesomeRes, grexRes, llm7Res, kiloRes] = await Promise.allSettled([
    fetchAllowlistedJson(COMMUNITY_SOURCES.freeLlm, fetchImpl),
    fetchAllowlistedJson(COMMUNITY_SOURCES.awesomeStatus, fetchImpl),
    fetchAllowlistedJson(COMMUNITY_SOURCES.grexlabsModels, fetchImpl),
    fetchAllowlistedJson(COMMUNITY_SOURCES.llm7Models, fetchImpl),
    fetchAllowlistedJson(COMMUNITY_SOURCES.kiloModels, fetchImpl),
  ]);

  if (freeLlmRes.status === 'fulfilled') {
    const parsed = parseFreeLlmProviders(freeLlmRes.value);
    repoCandidates.push(...parsed.candidates);
    for (const p of parsed.providers) discoveredPlatforms.add(p);
    sources.push('Free-LLM');
  } else {
    errors.push(`Free-LLM: ${freeLlmRes.reason instanceof Error ? freeLlmRes.reason.message : String(freeLlmRes.reason)}`);
  }

  let downPlatforms = new Set<Platform>();
  if (awesomeRes.status === 'fulfilled') {
    const parsed = parseAwesomeStatus(awesomeRes.value);
    operationalProviders = parsed.operationalPlatforms.size;
    downPlatforms = parsed.downPlatforms;
    for (const p of parsed.operationalPlatforms) discoveredPlatforms.add(p);
    sources.push('awesome-freellm-apis');
  } else {
    errors.push(`awesome-freellm-apis: ${awesomeRes.reason instanceof Error ? awesomeRes.reason.message : String(awesomeRes.reason)}`);
  }

  if (grexRes.status === 'fulfilled') {
    const models = parseGrexLabsModels(grexRes.value);
    if (models.length > 0) {
      liveCandidates.push(...models);
      liveVerifiedPlatforms.add('grexlabs');
      discoveredPlatforms.add('grexlabs');
      sources.push('grexlabs-live');
    }
  } else {
    errors.push(`grexlabs: ${grexRes.reason instanceof Error ? grexRes.reason.message : String(grexRes.reason)}`);
  }

  if (llm7Res.status === 'fulfilled') {
    const models = parseLlm7Models(llm7Res.value);
    if (models.length > 0) {
      liveCandidates.push(...models);
      liveVerifiedPlatforms.add('llm7');
      discoveredPlatforms.add('llm7');
      sources.push('llm7-live');
    }
  } else {
    errors.push(`llm7: ${llm7Res.reason instanceof Error ? llm7Res.reason.message : String(llm7Res.reason)}`);
  }

  if (kiloRes.status === 'fulfilled') {
    const models = parseKiloModels(kiloRes.value);
    if (models.length > 0) {
      liveCandidates.push(...models);
      liveVerifiedPlatforms.add('kilo');
      discoveredPlatforms.add('kilo');
      sources.push('kilo-live');
    }
  } else {
    errors.push(`kilo: ${kiloRes.reason instanceof Error ? kiloRes.reason.message : String(kiloRes.reason)}`);
  }

  if (sources.length === 0) {
    const errMsg = errors.join('; ') || 'All community catalog feeds failed';
    setSetting(SETTING_COMMUNITY_LAST_ERROR, errMsg);
    // Still ensure bundled keyless providers are activated even if offline.
    const activated = applyCommunityKeylessDefaults(db);
    return { ok: false, error: errMsg, stats: { providers: 0, operationalProviders: 0, models: 0, inserted: 0, updated: 0, removed: 0, keylessActivated: activated, sources: [] } };
  }

  // Live endpoint rosters take precedence over repo mirrors for those platforms.
  // Also skip repo-listed providers marked explicitly offline/down in awesome-freellm-apis.
  const combined = [
    ...repoCandidates.filter(c => !liveVerifiedPlatforms.has(c.platform) && !downPlatforms.has(c.platform)),
    ...liveCandidates,
  ];

  const applied = applyCommunityModels(db, combined, liveVerifiedPlatforms);
  const keylessActivated = applyCommunityKeylessDefaults(db);

  const stats: CommunitySyncStats = {
    providers: discoveredPlatforms.size,
    operationalProviders,
    models: combined.length,
    inserted: applied.inserted,
    updated: applied.updated,
    removed: applied.removed,
    keylessActivated,
    sources,
  };

  setSetting(SETTING_COMMUNITY_LAST_SYNC_MS, String(Date.now()));
  setSetting(SETTING_COMMUNITY_LAST_ERROR, errors.length > 0 ? errors.join('; ') : '');
  setSetting(SETTING_COMMUNITY_STATS, JSON.stringify(stats));
  setSetting(
    SETTING_COMMUNITY_CATALOG_JSON,
    JSON.stringify({
      models: [...discoveredPlatforms].sort().map(platform => ({ platform, enabled: true })),
    }),
  );

  console.log(
    `[community-sync] synced ${stats.models} model(s) across ${stats.providers} provider(s) from [${sources.join(', ')}]: ` +
      `${stats.inserted} inserted, ${stats.updated} updated, ${stats.removed} removed`,
  );

  return { ok: true, stats };
}
