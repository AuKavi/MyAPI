import { describe, it, expect, beforeEach } from 'vitest';
import { initDb, getDb } from '../../db/index.js';
import { decrypt } from '../../lib/crypto.js';
import { applyCatalog } from '../../services/catalog-sync.js';
import {
  applyCommunityKeylessDefaults,
  COMMUNITY_SOURCES,
  parseAwesomeStatus,
  parseFreeLlmProviders,
  parseGrexLabsModels,
  parseKiloModels,
  parseLlm7Models,
  syncCommunityCatalog,
  type FetchLike,
} from '../../services/community-catalog-sync.js';
import { recordCatalogModelTombstone } from '../../services/model-state.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('community-catalog-sync parsers', () => {
  it('filters Free-LLM providers by verified, free tier, chat kind, and non-specialist ids', () => {
    const { candidates, providers } = parseFreeLlmProviders({
      providers: [
        {
          slug: 'groq-cloud',
          verified: true,
          free_tier: 'free',
          rate_limit: '30 rpm',
          models: [
            { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B', kind: 'chat', context_tokens: 131072, tools: true },
            { id: 'whisper-large-v3', name: 'Whisper', kind: 'audio' },
          ],
        },
        {
          slug: 'ovh-ai',
          verified: true,
          free_tier: 'free',
          models: [
            { id: 'Olala-v1.0-translate', name: 'Olala Translate', kind: 'chat' },
            { id: 'Meta-Llama-3_3-70B-Instruct', name: 'Llama 3.3 70B', kind: 'chat' },
          ],
        },
        {
          slug: 'mistral-ai',
          verified: false,
          free_tier: 'free',
          models: [{ id: 'mistral-small-latest', kind: 'chat' }],
        },
        {
          slug: 'fireworks-ai',
          verified: true,
          free_tier: 'paid',
          models: [{ id: 'paid-model', kind: 'chat' }],
        },
      ],
    });

    expect([...providers]).toEqual(['groq', 'ovh']);
    expect(candidates.map(c => `${c.platform}:${c.modelId}`)).toEqual([
      'groq:llama-3.3-70b-versatile',
      'ovh:Meta-Llama-3_3-70B-Instruct',
    ]);
    expect(candidates[0].supportsTools).toBe(true);
    expect(candidates[0].contextWindow).toBe(131072);
  });

  it('tracks operational vs down/offline/retired platforms from awesome-freellm-apis', () => {
    const parsed = parseAwesomeStatus({
      providers: [
        { slug: 'groq-cloud', status: 'operational' },
        { slug: 'llm7-io', status: 'operational' },
        { slug: 'glhf-chat', status: 'down' },
        { slug: 'nous-portal', status: 'offline' },
      ],
    });

    expect([...parsed.operationalPlatforms].sort()).toEqual(['groq', 'llm7']);
    expect([...parsed.downPlatforms].sort()).toEqual(['glhf', 'nous']);
  });

  it('filters GrexLabs exclusively to :free chat routes', () => {
    const models = parseGrexLabsModels({
      data: [
        { id: 'auto', name: 'Auto Router', context_length: 128000 },
        { id: 'nvidia/nemotron-3-ultra-550b:free', name: 'Nemotron 3 Ultra (free)', context_length: 131072, architecture: { modality: 'text->text' } },
        { id: 'openai/gpt-5-paid', name: 'Paid Route', context_length: 128000 },
        { id: 'google/gemma-4-vision:free', name: 'Gemma 4 Vision (free)', architecture: { modality: 'text+image->text' } },
      ],
    });

    expect(models.map(m => m.modelId)).toEqual([
      'nvidia/nemotron-3-ultra-550b:free',
      'google/gemma-4-vision:free',
    ]);
    expect(models[1].supportsVision).toBe(true);
  });

  it('excludes pro-tier, non-chat, and deprecated models from LLM7', () => {
    const models = parseLlm7Models([
      { id: 'default-fast', name: 'Default Fast', tier: 'free', model_type: 'chat', modalities: { input: ['text', 'image'] }, tools_calling: true },
      { id: 'pro-model', name: 'Pro Model', tier: 'pro', model_type: 'chat' },
      { id: 'embed-model', name: 'Embed Model', tier: 'free', model_type: 'embedding' },
      { id: 'old-model', name: 'Old Model', tier: 'free', status: 'deprecated' },
    ]);

    expect(models).toHaveLength(1);
    expect(models[0].modelId).toBe('default-fast');
    expect(models[0].supportsVision).toBe(true);
    expect(models[0].supportsTools).toBe(true);
  });

  it('filters Kilo exclusively to :free non-specialist routes', () => {
    const models = parseKiloModels({
      data: [
        { id: 'kilo/auto:free', name: 'Kilo Auto Free', top_provider: { context_length: 256000 } },
        { id: 'scaledown/toolcall-fast:free', name: 'Toolcall Fast' },
        { id: 'anthropic/claude-paid', name: 'Paid Claude' },
      ],
    });

    expect(models.map(m => m.modelId)).toEqual(['kilo/auto:free']);
    expect(models[0].contextWindow).toBe(256000);
  });
});

describe('syncCommunityCatalog and applyCommunityKeylessDefaults', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
  });

  function buildMockFetch(overrides: Partial<Record<string, Response>> = {}): FetchLike {
    const defaults: Record<string, Response> = {
      [COMMUNITY_SOURCES.freeLlm]: jsonResponse({
        providers: [
          {
            slug: 'grexlabs',
            verified: true,
            free_tier: 'free',
            models: [{ id: 'stale-repo-model:free', kind: 'chat' }],
          },
          {
            slug: 'glhf-chat',
            verified: true,
            free_tier: 'free',
            models: [{ id: 'hf:down-provider-model', kind: 'chat' }],
          },
          {
            slug: 'vaaya',
            verified: true,
            free_tier: 'free',
            models: [{ id: 'vaaya/community-test-model', kind: 'chat' }],
          },
        ],
      }),
      [COMMUNITY_SOURCES.awesomeStatus]: jsonResponse({
        providers: [
          { slug: 'llm7-io', status: 'operational' },
          { slug: 'glhf-chat', status: 'down' },
        ],
      }),
      [COMMUNITY_SOURCES.grexlabsModels]: jsonResponse({
        data: [{ id: 'grexlabs/live-model:free', name: 'GrexLabs Live', context_length: 131072 }],
      }),
      [COMMUNITY_SOURCES.llm7Models]: jsonResponse([
        { id: 'llm7-live-free', name: 'LLM7 Live Free', tier: 'free', model_type: 'chat' },
      ]),
      [COMMUNITY_SOURCES.kiloModels]: jsonResponse({
        data: [{ id: 'kilo/live-free:free', name: 'Kilo Live Free' }],
      }),
    };

    return async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url in overrides && overrides[url]) return overrides[url]!;
      if (url in defaults) return defaults[url];
      return new Response('Not Found', { status: 404 });
    };
  }

  it('prefers live endpoint rosters, skips down repo providers, and prunes stale live community rows', async () => {
    const db = getDb();
    // Seed a stale community row on grexlabs, plus user-owned and catalog-owned rows that must survive.
    db.prepare(`
      INSERT INTO models (platform, model_id, display_name, intelligence_rank, speed_rank, size_label, enabled, source, endpoint_scope)
      VALUES
        ('grexlabs', 'stale-community-grex:free', 'Stale Community', 5, 3, 'Medium', 1, 'community', ''),
        ('grexlabs', 'user-pinned-grex:free', 'User Pinned', 5, 3, 'Medium', 1, 'user', ''),
        ('groq', 'signed-catalog-model', 'Catalog Model', 5, 3, 'Medium', 1, 'catalog', '')
    `).run();

    const result = await syncCommunityCatalog(db, buildMockFetch());
    expect(result.ok).toBe(true);
    expect(result.stats?.models).toBe(4);

    // Live grexlabs model landed; stale community model was pruned; repo mirror did not override live roster.
    expect(
      db.prepare("SELECT id FROM models WHERE platform = 'grexlabs' AND model_id = 'grexlabs/live-model:free'").get(),
    ).toBeDefined();
    expect(
      db.prepare("SELECT id FROM models WHERE platform = 'grexlabs' AND model_id = 'stale-community-grex:free'").get(),
    ).toBeUndefined();
    expect(
      db.prepare("SELECT id FROM models WHERE platform = 'grexlabs' AND model_id = 'stale-repo-model:free'").get(),
    ).toBeUndefined();

    // Down provider from awesome-freellm-apis was skipped; operational/repo provider vaaya was added.
    expect(
      db.prepare("SELECT id FROM models WHERE platform = 'glhf' AND model_id = 'hf:down-provider-model'").get(),
    ).toBeUndefined();
    expect(
      db.prepare("SELECT id FROM models WHERE platform = 'vaaya' AND model_id = 'vaaya/community-test-model'").get(),
    ).toBeDefined();

    // User and signed-catalog rows remain untouched.
    expect(
      db.prepare("SELECT source FROM models WHERE platform = 'grexlabs' AND model_id = 'user-pinned-grex:free'").get(),
    ).toEqual({ source: 'user' });
    expect(
      db.prepare("SELECT source FROM models WHERE platform = 'groq' AND model_id = 'signed-catalog-model'").get(),
    ).toEqual({ source: 'catalog' });
  });

  it('respects user tombstones across community syncs and preserves community rows during signed applyCatalog', async () => {
    const db = getDb();
    await syncCommunityCatalog(db, buildMockFetch());

    recordCatalogModelTombstone(db, 'chat', 'llm7', 'llm7-live-free');
    await syncCommunityCatalog(db, buildMockFetch());
    expect(
      db.prepare("SELECT id FROM models WHERE platform = 'llm7' AND model_id = 'llm7-live-free'").get(),
    ).toBeUndefined();

    // Snapshot existing catalog rows and run signed applyCatalog — community rows must not be pruned.
    const existingCatalog = db
      .prepare(`
        SELECT platform, model_id, display_name, intelligence_rank, speed_rank, size_label,
               rpm_limit, rpd_limit, tpm_limit, tpd_limit, monthly_token_budget, context_window,
               enabled, supports_vision, supports_tools
          FROM models WHERE source = 'catalog' AND platform != 'custom' AND key_id IS NULL
      `)
      .all() as Array<Record<string, unknown>>;

    applyCatalog(db, {
      version: '2099.05.01',
      generatedAt: new Date().toISOString(),
      tier: 'live',
      models: existingCatalog.map(r => ({
        platform: r.platform as string,
        modelId: r.model_id as string,
        displayName: r.display_name as string,
        intelligenceRank: r.intelligence_rank as number,
        speedRank: r.speed_rank as number,
        sizeLabel: r.size_label as string,
        limits: {
          rpm: r.rpm_limit as number | null,
          rpd: r.rpd_limit as number | null,
          tpm: r.tpm_limit as number | null,
          tpd: r.tpd_limit as number | null,
        },
        monthlyTokenBudget: r.monthly_token_budget as string,
        contextWindow: r.context_window as number | null,
        enabled: (r.enabled as number) === 1,
        supportsVision: (r.supports_vision as number) === 1,
        supportsTools: (r.supports_tools as number) === 1,
      })),
      quirks: [],
    });

    expect(
      db.prepare("SELECT source FROM models WHERE platform = 'grexlabs' AND model_id = 'grexlabs/live-model:free'").get(),
    ).toEqual({ source: 'community' });
  });

  it('activates anonymous working keyless sentinels cleanly and respects user deletions', async () => {
    const db = getDb();
    await syncCommunityCatalog(db, buildMockFetch());

    const grexKey = db
      .prepare("SELECT encrypted_key, iv, auth_tag, enabled FROM api_keys WHERE platform = 'grexlabs'")
      .get() as { encrypted_key: string; iv: string; auth_tag: string; enabled: number } | undefined;
    expect(grexKey).toBeDefined();
    expect(grexKey!.enabled).toBe(1);
    expect(decrypt(grexKey!.encrypted_key, grexKey!.iv, grexKey!.auth_tag)).toBe('no-key');

    // STT.ai stays manual on Keys page.
    expect(db.prepare("SELECT id FROM api_keys WHERE platform = 'sttai'").get()).toBeUndefined();

    // If user deletes grexlabs sentinel, subsequent syncs must not re-add it.
    db.prepare("DELETE FROM api_keys WHERE platform = 'grexlabs'").run();
    const reactivated = applyCommunityKeylessDefaults(db);
    expect(reactivated).not.toContain('grexlabs');
    expect(db.prepare("SELECT id FROM api_keys WHERE platform = 'grexlabs'").get()).toBeUndefined();
  });
});
