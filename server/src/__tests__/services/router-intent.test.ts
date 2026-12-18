import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb, getDb, getUnifiedApiKey } from '../../db/index.js';
import { addToActiveChain } from '../helpers/chain.js';
import {
  buildIntentClarifyingFrame,
  classifyPromptIntent,
} from '../../lib/prompt-intent.js';
import { modelClassAffinity } from '../../services/scoring.js';
import {
  refreshStatsCache,
  routeRequest,
  setRoutingStrategy,
} from '../../services/router.js';
import { buildJudgeMessages, selectPanel } from '../../services/fusion.js';
import * as ratelimit from '../../services/ratelimit.js';

vi.mock('../../services/ratelimit.js', async () => {
  const actual = await vi.importActual('../../services/ratelimit.js');
  return {
    ...actual,
    canMakeRequest: vi.fn(() => true),
    canUseTokens: vi.fn(() => true),
    isOnCooldown: vi.fn(() => false),
  };
});

vi.mock('../../lib/crypto.js', async () => {
  const actual = await vi.importActual('../../lib/crypto.js');
  return { ...actual, decrypt: vi.fn(() => 'mocked-api-key') };
});

const ORIGINAL_DEV_MODE = process.env.DEV_MODE;
const ORIGINAL_NODE_ENV = process.env.NODE_ENV;

function addModel(opts: {
  platform: string;
  modelId: string;
  name: string;
  intelligenceRank: number;
  speedRank: number;
  sizeLabel: string;
  priority: number;
  supportsVision?: boolean;
  supportsTools?: boolean;
}) {
  const db = getDb();
  db.prepare(`
    INSERT INTO models (
      platform, model_id, display_name, intelligence_rank, speed_rank,
      size_label, monthly_token_budget, enabled, supports_vision, supports_tools
    )
    VALUES (?, ?, ?, ?, ?, ?, '~50M', 1, ?, ?)
  `).run(
    opts.platform,
    opts.modelId,
    opts.name,
    opts.intelligenceRank,
    opts.speedRank,
    opts.sizeLabel,
    opts.supportsVision ? 1 : 0,
    opts.supportsTools === false ? 0 : 1,
  );
  const id = (db.prepare('SELECT id FROM models WHERE platform = ? AND model_id = ?')
    .get(opts.platform, opts.modelId) as { id: number }).id;
  db.prepare('INSERT INTO fallback_config (model_db_id, priority, enabled) VALUES (?, ?, 1)').run(id, opts.priority);
  addToActiveChain(id, opts.priority);

  const existingKey = db.prepare('SELECT id FROM api_keys WHERE platform = ?').get(opts.platform);
  if (!existingKey) {
    db.prepare(`
      INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled)
      VALUES (?, 'k', 'enc', 'iv', 'tag', 'healthy', 1)
    `).run(opts.platform);
  }

  db.prepare(`
    INSERT INTO requests (platform, model_id, key_id, status, input_tokens, output_tokens, latency_ms, error, ttfb_ms)
    VALUES (?, ?, 1, 'success', 100, 100, 1000, NULL, 100)
  `).run(opts.platform, opts.modelId);
}

async function request(app: Express, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const server = app.listen(0, '127.0.0.1');
  if (!server.listening) await new Promise<void>(resolve => server.once('listening', () => resolve()));
  const addr = server.address() as { port: number };
  const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  server.close();
  let json: unknown = null;
  try { json = JSON.parse(text); } catch { /* SSE or empty */ }
  return { status: res.status, headers: res.headers, body: json, text };
}

describe('prompt intent classification, routing affinity, and verification', () => {
  beforeEach(() => {
    process.env.DEV_MODE = 'true';
    process.env.NODE_ENV = 'test';
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    createApp();
    getDb().exec('DELETE FROM profile_models; DELETE FROM fallback_config; DELETE FROM api_keys; DELETE FROM models; DELETE FROM requests;');
    vi.clearAllMocks();
    (ratelimit.canMakeRequest as any).mockReturnValue(true);
    (ratelimit.canUseTokens as any).mockReturnValue(true);
    (ratelimit.isOnCooldown as any).mockReturnValue(false);
  });

  afterEach(() => {
    if (ORIGINAL_DEV_MODE === undefined) delete process.env.DEV_MODE; else process.env.DEV_MODE = ORIGINAL_DEV_MODE;
    if (ORIGINAL_NODE_ENV === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = ORIGINAL_NODE_ENV;
    vi.restoreAllMocks();
  });

  it('classifies math_proof, coding, vision_ocr, translation, creative, and trivial greetings accurately', () => {
    const greeting = classifyPromptIntent('Hello');
    expect(greeting.intent).toBe('general_qa');
    expect(greeting.difficulty).toBe('simple');
    expect(greeting.hardPrompt).toBe(false);
    expect(buildIntentClarifyingFrame(greeting)).toBeNull();

    const math = classifyPromptIntent(
      'Solve dy/dx = x/y with y(0) = 2, state the domain of validity, and verify by substitution.',
    );
    expect(math.intent).toBe('math_proof');
    expect(math.isMultiPart).toBe(true);
    expect(math.hardPrompt).toBe(true);
    const mathFrame = buildIntentClarifyingFrame(math);
    expect(mathFrame).toContain('[Intent Guidance — math_proof]');
    expect(mathFrame).toContain('numbered sections');

    const code = classifyPromptIntent(
      'Fix this TypeScript async race condition in our auth handler. Must never drop expired tokens and must include unit test edge cases.',
    );
    expect(code.intent).toBe('coding');
    expect(code.hardPrompt).toBe(true);

    const ocr = classifyPromptIntent('Transcribe what does this receipt image say', { hasImage: true });
    expect(ocr.intent).toBe('vision_ocr');
    expect(buildIntentClarifyingFrame(ocr)).toContain('[unclear]');

    const translation = classifyPromptIntent('Translate this paragraph into French keeping technical terms intact.');
    expect(translation.intent).toBe('translation');

    const creative = classifyPromptIntent('Brainstorm three tagline ideas for an acoustic coffee shop.');
    expect(creative.intent).toBe('creative');
  });

  it('flags ambiguous underspecified prompts and injects explicit assumption guidance', () => {
    const ambiguous = classifyPromptIntent('Fix my script');
    expect(ambiguous.isAmbiguous).toBe(true);
    const frame = buildIntentClarifyingFrame(ambiguous);
    expect(frame).toContain('state your assumptions explicitly first');
  });

  it('scores model class affinity according to task intent and penalizes tiny models on hard math/coding', () => {
    expect(
      modelClassAffinity('deepseek/deepseek-r1', 'Large', { intent: 'math_proof', hardPrompt: true }),
    ).toBeGreaterThan(
      modelClassAffinity('llama-3.2-3b-instruct', 'Small', { intent: 'math_proof', hardPrompt: true }),
    );
    expect(
      modelClassAffinity('qwen/qwen-2.5-coder-32b', 'Large', { intent: 'coding', hardPrompt: true }),
    ).toBeGreaterThan(
      modelClassAffinity('gemma-3-4b-it', 'Small', { intent: 'coding', hardPrompt: false }),
    );
    expect(
      modelClassAffinity('meta-llama/llama-4-scout-17b-16e-instruct', 'Medium', { intent: 'vision_ocr', hardPrompt: false }),
    ).toBeGreaterThan(
      modelClassAffinity('gemma-3-4b-it', 'Small', { intent: 'vision_ocr', hardPrompt: false }),
    );
    expect(
      modelClassAffinity('any-model', 'Small', { intent: 'general_qa', hardPrompt: false }),
    ).toBe(1.0);
  });

  it('routes math_proof and coding requests to specialized/frontier models in balanced mode', () => {
    // Seed a weak Small model at priority 1 (fastest) and a Frontier reasoning/coder model at priority 2
    addModel({
      platform: 'groq',
      modelId: 'llama-3.1-8b-instant',
      name: 'Llama 8B',
      intelligenceRank: 80,
      speedRank: 1,
      sizeLabel: 'Small',
      priority: 1,
    });
    addModel({
      platform: 'openrouter',
      modelId: 'deepseek/deepseek-r1',
      name: 'DeepSeek R1',
      intelligenceRank: 1,
      speedRank: 5,
      sizeLabel: 'Frontier',
      priority: 2,
    });
    addModel({
      platform: 'groq',
      modelId: 'qwen-2.5-coder-32b',
      name: 'Qwen Coder',
      intelligenceRank: 2,
      speedRank: 2,
      sizeLabel: 'Large',
      priority: 3,
    });

    setRoutingStrategy('balanced');
    refreshStatsCache(getDb(), true);

    const mathIntent = classifyPromptIntent(
      'Prove by induction that the sum of the first n odd integers equals n^2 and verify n=1.',
    );
    let r1MathPicks = 0;
    for (let i = 0; i < 60; i++) {
      const picked = routeRequest(200, undefined, undefined, false, false, undefined, undefined, false, undefined, 0, 'code', undefined, undefined, mathIntent);
      if (picked.modelId === 'deepseek/deepseek-r1') r1MathPicks++;
    }
    expect(r1MathPicks).toBeGreaterThan(35);

    const codeIntent = classifyPromptIntent(
      'Refactor this TypeScript async endpoint to avoid race conditions and add unit tests.',
    );
    let smallPicks = 0;
    for (let i = 0; i < 60; i++) {
      const picked = routeRequest(200, undefined, undefined, false, false, undefined, undefined, false, undefined, 0, 'code', undefined, undefined, codeIntent);
      if (picked.modelId === 'llama-3.1-8b-instant') smallPicks++;
    }
    expect(smallPicks).toBeLessThan(10);
  });

  it('builds Fusion panel using intent affinity and attaches a verification checklist to judge messages', () => {
    addModel({
      platform: 'groq',
      modelId: 'llama-3.1-8b-instant',
      name: 'Llama 8B',
      intelligenceRank: 80,
      speedRank: 1,
      sizeLabel: 'Small',
      priority: 1,
    });
    addModel({
      platform: 'google',
      modelId: 'gemini-2.5-pro',
      name: 'Gemini Pro',
      intelligenceRank: 1,
      speedRank: 3,
      sizeLabel: 'Frontier',
      priority: 2,
    });
    addModel({
      platform: 'openrouter',
      modelId: 'deepseek/deepseek-r1',
      name: 'DeepSeek R1',
      intelligenceRank: 2,
      speedRank: 4,
      sizeLabel: 'Frontier',
      priority: 3,
    });

    setRoutingStrategy('balanced');
    refreshStatsCache(getDb(), true);

    const hardMath = classifyPromptIntent(
      'Solve dy/dx = x/y with y(0) = 2, state the domain of validity, and verify each constraint.',
    );
    const selected = selectPanel({ k: 2, strategy: 'synthesize', expose_panel: true }, hardMath);
    expect(selected.panel).toHaveLength(2);
    expect(selected.panel.some(p => p.modelId === 'llama-3.1-8b-instant')).toBe(false);

    const judgeMsgs = buildJudgeMessages(
      [{ role: 'user', content: 'Solve dy/dx = x/y' }],
      [{ platform: 'google', model: 'gemini-2.5-pro', content: 'y = sqrt(x^2 + 4)', ok: true }],
      'synthesize',
      hardMath,
    );
    expect(judgeMsgs[0].role).toBe('system');
    expect(String(judgeMsgs[0].content)).toContain('Verification checklist:');
    expect(String(judgeMsgs[0].content)).toContain('verify all math/logic steps');
  });

  it('sets X-FreeLLM-Intent on auto completions and only injects server intent frame when X-FreeLLM-Intent-Frame: 1', async () => {
    addModel({
      platform: 'groq',
      modelId: 'llama-3.3-70b-versatile',
      name: 'Llama 3.3 70B',
      intelligenceRank: 1,
      speedRank: 1,
      sizeLabel: 'Large',
      priority: 1,
    });
    setRoutingStrategy('priority');
    refreshStatsCache(getDb(), true);

    const forwardedBodies: any[] = [];
    const origFetch = global.fetch;
    vi.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
      const u = typeof url === 'string' ? url : url.toString();
      if (u.startsWith('http://127.0.0.1:')) {
        return origFetch(url as any, init as any);
      }
      if (typeof (init as any)?.body === 'string') {
        forwardedBodies.push(JSON.parse((init as any).body));
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          id: 'c-1',
          object: 'chat.completion',
          created: 1,
          model: 'llama-3.3-70b-versatile',
          choices: [{ index: 0, message: { role: 'assistant', content: 'done' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }),
      } as any;
    });

    const app = createApp();
    const auth = { Authorization: `Bearer ${getUnifiedApiKey()}` };

    // Default /v1/chat/completions preserves exact messages (no extra system frame)
    const plain = await request(app, 'POST', '/v1/chat/completions', {
      model: 'auto',
      messages: [{ role: 'user', content: 'Prove the Pythagorean theorem clearly.' }],
    }, auth);
    expect(plain.status).toBe(200);
    expect(plain.headers.get('x-freellm-intent')).toBe('math_proof');
    expect(forwardedBodies[0].messages).toHaveLength(1);

    // Opt-in header X-FreeLLM-Intent-Frame: 1 prepends the intent-clarifying system frame
    const framed = await request(app, 'POST', '/v1/chat/completions', {
      model: 'auto',
      messages: [{ role: 'user', content: 'Prove the Pythagorean theorem clearly.' }],
    }, { ...auth, 'X-FreeLLM-Intent-Frame': '1' });
    expect(framed.status).toBe(200);
    expect(framed.headers.get('x-freellm-intent')).toBe('math_proof');
    expect(forwardedBodies[1].messages).toHaveLength(2);
    expect(forwardedBodies[1].messages[0].role).toBe('system');
    expect(forwardedBodies[1].messages[0].content).toContain('[Intent Guidance — math_proof]');
  });
});
