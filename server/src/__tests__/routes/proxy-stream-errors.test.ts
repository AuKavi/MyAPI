import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb, getDb, getUnifiedApiKey } from '../../db/index.js';
import { encrypt } from '../../lib/crypto.js';
import { applyProxyUrl } from '../../lib/proxy.js';

function seedKey(platform: string, rawKey: string, label: string) {
  const enc = encrypt(rawKey);
  getDb().prepare(`
    INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled)
    VALUES (?, ?, ?, ?, ?, 'healthy', 1)
  `).run(platform, label, enc.encrypted, enc.iv, enc.authTag);
}

async function postChat(app: Express, body: unknown, extraHeaders: Record<string, string> = {}) {
  const server = app.listen(0, '127.0.0.1');
  if (!server.listening) await new Promise<void>(resolve => server.once('listening', () => resolve()));
  const addr = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${addr.port}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getUnifiedApiKey()}`,
        ...extraHeaders,
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, text };
  } finally {
    server.close();
  }
}

const PROXY_ENV_KEYS = ['PROXY_URL', 'HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'] as const;

describe('POST /v1/chat/completions X-FreeLLM-Stream-Errors: sse', () => {
  let app: Express;
  const savedProxyEnv: Record<string, string | undefined> = {};

  beforeAll(() => {
    for (const k of PROXY_ENV_KEYS) {
      savedProxyEnv[k] = process.env[k];
      delete process.env[k];
    }
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
    applyProxyUrl('');
  });

  afterAll(() => {
    for (const k of PROXY_ENV_KEYS) {
      if (savedProxyEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedProxyEnv[k];
    }
  });

  beforeEach(() => {
    const db = getDb();
    db.prepare('DELETE FROM api_keys').run();
    db.prepare('DELETE FROM requests').run();
    db.prepare('DELETE FROM rate_limit_cooldowns').run();
    db.prepare('DELETE FROM rate_limit_usage').run();
    seedKey('groq', 'gsk_stream_err_test', 'k1');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('delivers 502 upstream exhaustion as HTTP 200 SSE when X-FreeLLM-Stream-Errors: sse is set', async () => {
    const origFetch = global.fetch;
    vi.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
      const urlStr = typeof url === 'string' ? url : url.toString();
      if (/127\.0\.0\.1|localhost/.test(urlStr)) return origFetch(url as any, init);
      return new Response(
        JSON.stringify({ error: { message: 'upstream unavailable' } }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const sseRes = await postChat(
      app,
      { stream: true, messages: [{ role: 'user', content: 'hello' }] },
      { 'X-FreeLLM-Stream-Errors': 'sse' },
    );
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');
    const dataLine = sseRes.text.split('\n').find(l => l.startsWith('data: ') && l.trim() !== 'data: [DONE]');
    expect(dataLine).toBeTruthy();
    const frame = JSON.parse(dataLine!.slice(6));
    expect(frame.error?.message).toBeTruthy();
    expect(frame.execution_id).toBeTruthy();
    expect(sseRes.text).toContain('data: [DONE]');

    // Reset cooldowns/penalties and verify default callers without the header still get HTTP 502 JSON.
    getDb().prepare('DELETE FROM rate_limit_cooldowns').run();
    const jsonRes = await postChat(app, { stream: true, messages: [{ role: 'user', content: 'hello' }] });
    expect(jsonRes.status).toBe(502);
    expect(jsonRes.headers.get('content-type')).toContain('application/json');
  });

  it('preserves HTTP 429 JSON responses even when X-FreeLLM-Stream-Errors: sse is set', async () => {
    getDb().prepare("UPDATE models SET enabled = CASE WHEN platform = 'groq' AND model_id = 'llama-3.3-70b-versatile' THEN 1 ELSE 0 END").run();
    try {
      const origFetch = global.fetch;
      vi.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
        const urlStr = typeof url === 'string' ? url : url.toString();
        if (/127\.0\.0\.1|localhost/.test(urlStr)) return origFetch(url as any, init);
        return new Response(
          JSON.stringify({ error: { message: 'rate limit exceeded' } }),
          { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '15' } },
        );
      });

      const res = await postChat(
        app,
        { stream: true, messages: [{ role: 'user', content: 'rate limit me' }] },
        { 'X-FreeLLM-Stream-Errors': 'sse' },
      );
      expect(res.status).toBe(429);
      expect(res.headers.get('content-type')).toContain('application/json');
      const json = JSON.parse(res.text);
      expect(json.error?.code).toBe('rate_limit_exceeded');
    } finally {
      getDb().prepare('UPDATE models SET enabled = 1').run();
    }
  });

  it('delivers 503 no_providers_configured for a strict pinned model over SSE when opted in', async () => {
    getDb().prepare('DELETE FROM api_keys').run();
    const res = await postChat(
      app,
      { model: 'llama-3.3-70b-versatile', stream: true, messages: [{ role: 'user', content: 'hello' }] },
      { 'X-FreeLLM-Stream-Errors': 'sse' },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const dataLine = res.text.split('\n').find(l => l.startsWith('data: ') && l.trim() !== 'data: [DONE]');
    const frame = JSON.parse(dataLine!.slice(6));
    expect(frame.error?.code).toBe('no_providers_configured');
    expect(res.text).toContain('data: [DONE]');
  });
});
