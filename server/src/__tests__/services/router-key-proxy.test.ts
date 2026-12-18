import { describe, it, expect, beforeAll, beforeEach, vi, afterEach } from 'vitest';
import { initDb, getDb } from '../../db/index.js';
import { encrypt } from '../../lib/crypto.js';
import { encryptProxyUrl, getKeyProxyRole, resolveEffectiveKeyProxy } from '../../lib/key-proxy.js';
import {
  DIRECT_PROXY_SENTINEL,
  applyProxyEnabled,
  applyProxyExtraKeysOnly,
  applyProxyMode,
  applyProxyUrl,
  proxyFetch,
  withKeyProxy,
} from '../../lib/proxy.js';
import { routeRequest, setRoutingStrategy } from '../../services/router.js';

// Per-key proxy override (#590): the URL rides on the RouteResult the router
// already builds, so the dispatch loop needs neither a query nor a decrypt per
// attempt. These pin that contract — the loop reads route.proxyUrl and nothing
// else.
describe('Router — per-key proxy override (#590)', () => {
  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
  });

  beforeEach(() => {
    const db = getDb();
    setRoutingStrategy('priority');
    db.prepare('DELETE FROM api_keys').run();
    db.prepare("DELETE FROM settings WHERE key = 'active_profile_id'").run();
    applyProxyUrl('');
    applyProxyMode('forward');
    applyProxyEnabled(true);
    applyProxyExtraKeysOnly(false);
  });

  afterEach(() => {
    applyProxyUrl('');
    applyProxyMode('forward');
    applyProxyEnabled(true);
    applyProxyExtraKeysOnly(false);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function insertKey(
    proxyColumns: { encrypted: string | null; iv: string | null; authTag: string | null },
    opts: { platform?: string; cloudId?: string | null; enabled?: number } = {},
  ): number {
    const db = getDb();
    const { encrypted, iv, authTag } = encrypt('sk-google-1');
    const result = db.prepare(`
      INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled, cloud_id, proxy_encrypted, proxy_iv, proxy_auth_tag)
      VALUES (?, 'test', ?, ?, ?, 'healthy', ?, ?, ?, ?, ?)
    `).run(
      opts.platform ?? 'google',
      encrypted,
      iv,
      authTag,
      opts.enabled ?? 1,
      opts.cloudId ?? null,
      proxyColumns.encrypted,
      proxyColumns.iv,
      proxyColumns.authTag,
    );
    return Number(result.lastInsertRowid);
  }

  it('carries the decrypted proxy URL on the route', () => {
    insertKey(encryptProxyUrl('socks5h://alice:hunter2@proxy.internal:1080'));
    const route = routeRequest();
    expect(route.platform).toBe('google');
    expect(route.proxyUrl).toBe('socks5h://alice:hunter2@proxy.internal:1080');
  });

  it("carries '' for a key with no override", () => {
    insertKey({ encrypted: null, iv: null, authTag: null });
    expect(routeRequest().proxyUrl).toBe('');
  });

  it('falls back to the global proxy when the override cannot be decrypted', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Ciphertext from a different ENCRYPTION_KEY: the key itself still works,
    // so the request must proceed on the global proxy rather than fail.
    insertKey({ encrypted: 'deadbeef', iv: '00'.repeat(16), authTag: '11'.repeat(16) });
    const route = routeRequest();
    expect(route.apiKey).toBe('sk-google-1');
    expect(route.proxyUrl).toBe('');
    expect(warn).toHaveBeenCalled();
  });

  it('routes primary/single key direct and extra keys via global fetch-relay when extraKeysOnly is true', async () => {
    const db = getDb();
    applyProxyUrl('https://worker.example.workers.dev');
    applyProxyMode('fetch-relay');
    applyProxyEnabled(true);
    applyProxyExtraKeysOnly(true);

    const k1 = insertKey({ encrypted: null, iv: null, authTag: null }, { platform: 'google', cloudId: 'key-a' });
    const k2 = insertKey({ encrypted: null, iv: null, authTag: null }, { platform: 'google', cloudId: 'key-b' });
    const k3 = insertKey(encryptProxyUrl('socks5h://oracle-vm:1080'), { platform: 'google', cloudId: 'key-c' });

    const row1 = db.prepare('SELECT * FROM api_keys WHERE id = ?').get(k1) as any;
    const row2 = db.prepare('SELECT * FROM api_keys WHERE id = ?').get(k2) as any;
    const row3 = db.prepare('SELECT * FROM api_keys WHERE id = ?').get(k3) as any;

    const p1 = resolveEffectiveKeyProxy(row1, db);
    const p2 = resolveEffectiveKeyProxy(row2, db);
    const p3 = resolveEffectiveKeyProxy(row3, db);

    expect(p1).toBe(DIRECT_PROXY_SENTINEL);
    expect(getKeyProxyRole(row1, db)).toBe('primary_direct');
    expect(p2).toBe('');
    expect(getKeyProxyRole(row2, db)).toBe('extra_relay');
    // Explicit per-key proxy (e.g. Oracle VM) always takes precedence
    expect(p3).toBe('socks5h://oracle-vm:1080');
    expect(getKeyProxyRole(row3, db)).toBe('custom');

    const fetchMock = vi.fn(async () => new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await withKeyProxy(p1, () =>
      proxyFetch('https://generativelanguage.googleapis.com/v1beta/models', { method: 'GET' }, 'google'),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://generativelanguage.googleapis.com/v1beta/models',
      expect.any(Object),
    );

    await withKeyProxy(p2, () =>
      proxyFetch('https://generativelanguage.googleapis.com/v1beta/models', { method: 'GET' }, 'google'),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://worker.example.workers.dev',
      expect.objectContaining({ redirect: 'manual' }),
    );
    const relayHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Headers;
    expect(relayHeaders.get('fetch-relay-target')).toBe('https://generativelanguage.googleapis.com/v1beta/models');
  });
});

