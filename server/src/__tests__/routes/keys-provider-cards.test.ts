import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb, getDb } from '../../db/index.js';
import { mintDashboardToken, isGatedApiPath } from '../helpers/auth.js';

const realFetch = globalThis.fetch;
let dashToken = '';

async function request(app: Express, method: string, path: string, body?: unknown) {
  const server = app.listen(0, '127.0.0.1');
  if (!server.listening) await new Promise<void>(resolve => server.once('listening', () => resolve()));
  const addr = server.address() as { port: number };
  const res = await realFetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(isGatedApiPath(path) ? { Authorization: `Bearer ${dashToken}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => null);
  server.close();
  return { status: res.status, body: data as any };
}

describe('Provider card backend routes & keyless failover toggle', () => {
  let app: Express;

  beforeEach(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
    dashToken = mintDashboardToken();
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  it('toggles allow_keyless_failover via GET/PUT /api/settings/keyless-failover', async () => {
    const initial = await request(app, 'GET', '/api/settings/keyless-failover');
    expect(initial.status).toBe(200);
    expect(initial.body).toEqual({ enabled: true });

    const off = await request(app, 'PUT', '/api/settings/keyless-failover', { enabled: false });
    expect(off.status).toBe(200);
    expect(off.body).toEqual({ enabled: false });

    const readBack = await request(app, 'GET', '/api/settings/keyless-failover');
    expect(readBack.body).toEqual({ enabled: false });

    const invalid = await request(app, 'PUT', '/api/settings/keyless-failover', { enabled: 'no' });
    expect(invalid.status).toBe(400);
  });

  it('includes apiUrl and multi-table modelCount in GET /api/keys/providers', async () => {
    const { status, body } = await request(app, 'GET', '/api/keys/providers');
    expect(status).toBe(200);
    const jina = body.providers.find((p: any) => p.platform === 'jina');
    expect(jina).toBeTruthy();
    expect(jina.apiUrl).toBe('https://api.jina.ai/v1');
    expect(jina.modelCount).toBeGreaterThan(0);

    const kilo = body.providers.find((p: any) => p.platform === 'kilo');
    expect(kilo).toBeTruthy();
    expect(kilo.keyless).toBe(true);
    expect(kilo.apiUrl).toBe('https://api.kilo.ai/api/gateway/v1');
  });

  it('probes keyless gateways anonymously without creating dummy api_keys rows', async () => {
    globalThis.fetch = vi.fn(async () => new Response(
      JSON.stringify({ object: 'list', data: [{ id: 'kilo-auto/free' }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )) as any;

    const { status, body } = await request(app, 'POST', '/api/keys/provider/kilo/probe');
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.poolSize).toBe(0);
    expect(body.keyless).toBe(true);
    expect(typeof body.latencyMs).toBe('number');
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM api_keys WHERE platform = 'kilo'").get()).toEqual({ n: 0 });
  });

  it('probes all keys in a BYOK provider pool and reports operational pool count', async () => {
    await request(app, 'POST', '/api/keys', { platform: 'groq', key: 'gsk_key_one' });
    await request(app, 'POST', '/api/keys', { platform: 'groq', key: 'gsk_key_two' });

    globalThis.fetch = vi.fn(async () => new Response(
      JSON.stringify({ object: 'list', data: [{ id: 'llama-3.3-70b-versatile' }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )) as any;

    const { status, body } = await request(app, 'POST', '/api/keys/provider/groq/probe');
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, poolSize: 2, healthyCount: 2, keyless: false });
    expect(body.modelCount).toBeGreaterThan(0);
  });

  it('returns chat, embedding, and media models and supports live /models discovery + batch registration', async () => {
    const modelsRes = await request(app, 'GET', '/api/keys/provider/ovh/models');
    expect(modelsRes.status).toBe(200);
    expect(modelsRes.body.canDiscoverLive).toBe(true);
    expect(modelsRes.body.chat.length).toBeGreaterThan(0);
    expect(modelsRes.body.embedding.length).toBeGreaterThan(0);
    expect(modelsRes.body.media.length).toBeGreaterThan(0);

    globalThis.fetch = vi.fn(async () => new Response(
      JSON.stringify({ object: 'list', data: [{ id: 'live-ovh-new-model', owned_by: 'ovh' }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )) as any;

    const discoverRes = await request(app, 'POST', '/api/keys/provider/ovh/models/discover');
    expect(discoverRes.status).toBe(200);
    expect(discoverRes.body.models).toEqual([
      expect.objectContaining({ id: 'live-ovh-new-model', registered: false }),
    ]);

    const regRes = await request(app, 'POST', '/api/keys/provider/ovh/models/register', {
      models: ['live-ovh-new-model'],
    });
    expect(regRes.status).toBe(200);
    expect(regRes.body.created).toBe(1);
    expect(regRes.body.registered).toEqual(['live-ovh-new-model']);
  });
});
