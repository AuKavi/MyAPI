import { describe, it, expect, beforeAll, vi } from 'vitest';
import type { Express } from 'express';
import { initDb } from '../../db/index.js';
import { userCount } from '../../services/auth.js';

vi.mock('../../services/firebase-auth.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/firebase-auth.js')>();
  return {
    ...actual,
    isFirebaseAuthConfigured: () => true,
    verifyFirebaseIdToken: vi.fn(async (idToken: string) => {
      if (idToken === 'valid-google-token') {
        return {
          uid: 'firebase-uid-123',
          email: 'mymoneyinbank911@gmail.com',
          emailVerified: true,
          name: 'Owner',
        };
      }
      if (idToken === 'other-google-token') {
        return {
          uid: 'firebase-uid-other',
          email: 'Alice@Example.com',
          emailVerified: true,
          name: 'Alice',
        };
      }
      return null;
    }),
  };
});

import { createApp } from '../../app.js';

async function call(
  app: Express,
  method: string,
  path: string,
  opts?: { body?: unknown; token?: string; headers?: Record<string, string> },
) {
  const server = app.listen(0, '127.0.0.1');
  if (!server.listening) await new Promise<void>(resolve => server.once('listening', () => resolve()));
  const addr = server.address() as any;
  const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: {
      ...(opts?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts?.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts?.headers ?? {}),
    },
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => null);
  server.close();
  return { status: res.status, body: data };
}

describe('Firebase Google auth & cloud sync endpoints', () => {
  let app: Express;
  let sessionToken = '';

  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
  });

  it('rejects missing, invalid, or unauthorized-email Firebase ID tokens', async () => {
    const missing = await call(app, 'POST', '/api/auth/firebase', { body: {} });
    expect(missing.status).toBe(400);

    const bad = await call(app, 'POST', '/api/auth/firebase', { body: { idToken: 'bad-token' } });
    expect(bad.status).toBe(401);
    expect(bad.body.error.type).toBe('authentication_error');

    const forbidden = await call(app, 'POST', '/api/auth/firebase', { body: { idToken: 'other-google-token' } });
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.type).toBe('forbidden_user');
  });

  it('keeps Google/Firebase sessions separate from local account creation', async () => {
    const before = await call(app, 'GET', '/api/auth/status');
    expect(before.body.needsSetup).toBe(true);
    expect(before.body.hasLocalAccount).toBe(false);
    expect(before.body.firebaseEnabled).toBe(true);

    const res = await call(app, 'POST', '/api/auth/firebase', {
      body: { idToken: 'valid-google-token' },
    });
    expect(res.status).toBe(200);
    expect(res.body.email).toBe('mymoneyinbank911@gmail.com');
    expect(typeof res.body.token).toBe('string');
    sessionToken = res.body.token;

    const after = await call(app, 'GET', '/api/auth/status', { token: sessionToken });
    expect(after.body).toMatchObject({
      needsSetup: true,
      hasLocalAccount: false,
      localAccountEmail: null,
      authenticated: true,
      email: 'mymoneyinbank911@gmail.com',
      authSource: 'firebase',
      hasLocalPassword: false,
      firebaseEnabled: true,
    });
    expect(userCount()).toBe(0);
  });

  it('gates /api/keys/cloud-snapshot behind dashboard auth and authorized owner Firebase token', async () => {
    const addKey = await call(app, 'POST', '/api/keys', {
      token: sessionToken,
      body: {
        platform: 'groq',
        key: 'gsk_test_1234567890abcdef',
        label: 'Primary',
        proxyUrl: 'socks5h://user:secret@10.0.0.5:1080',
      },
    });
    expect(addKey.status).toBe(201);
    expect(typeof addKey.body.cloudId).toBe('string');

    const unauth = await call(app, 'POST', '/api/keys/cloud-snapshot');
    expect(unauth.status).toBe(401);

    const noHeader = await call(app, 'POST', '/api/keys/cloud-snapshot', {
      token: sessionToken,
    });
    expect(noHeader.status).toBe(403);
    expect(noHeader.body.error.type).toBe('firebase_reauth_required');

    const badHeader = await call(app, 'POST', '/api/keys/cloud-snapshot', {
      token: sessionToken,
      headers: { 'X-Firebase-Id-Token': 'tampered-token' },
    });
    expect(badHeader.status).toBe(403);
    expect(badHeader.body.error.type).toBe('firebase_reauth_required');

    const otherHeader = await call(app, 'POST', '/api/keys/cloud-snapshot', {
      token: sessionToken,
      headers: { 'X-Firebase-Id-Token': 'other-google-token' },
    });
    expect(otherHeader.status).toBe(403);
    expect(otherHeader.body.error.type).toBe('forbidden_user');

    const ok = await call(app, 'POST', '/api/keys/cloud-snapshot', {
      token: sessionToken,
      headers: { 'X-Firebase-Id-Token': 'valid-google-token' },
    });
    expect(ok.status).toBe(200);
    expect(Array.isArray(ok.body.keys)).toBe(true);
    const groqKey = ok.body.keys.find((k: any) => k.platform === 'groq');
    expect(groqKey).toMatchObject({
      cloudId: addKey.body.cloudId,
      platform: 'groq',
      keyValue: 'gsk_test_1234567890abcdef',
      label: 'Primary',
      enabled: true,
      proxyUrl: 'socks5h://user:secret@10.0.0.5:1080',
    });
    expect(typeof ok.body.allowKeylessFailover).toBe('boolean');
    expect(ok.body.routingSettings).toMatchObject({
      proxyEnabled: expect.any(Boolean),
      proxyMode: expect.stringMatching(/^(forward|fetch-relay)$/),
      proxyExtraKeysOnly: expect.any(Boolean),
      proxyBypassPlatforms: expect.any(Array),
      healthCheckIntervalMs: expect.any(Number),
    });
  });

  it('deduplicates restored conversations by cloudId', async () => {
    const first = await call(app, 'POST', '/api/conversations', {
      token: sessionToken,
      body: {
        cloudId: 'conv-cloud-1',
        title: 'Synced Chat',
        messages: [{ role: 'user', content: 'hello cloud' }],
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_005_000,
      },
    });
    expect(first.status).toBe(201);
    expect(first.body.cloudId).toBe('conv-cloud-1');

    const replay = await call(app, 'POST', '/api/conversations', {
      token: sessionToken,
      body: {
        cloudId: 'conv-cloud-1',
        title: 'Synced Chat',
        messages: [{ role: 'user', content: 'hello cloud' }],
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_005_000,
      },
    });
    expect(replay.status).toBe(200);
    expect(replay.body.id).toBe(first.body.id);

    const list = await call(app, 'GET', '/api/conversations', { token: sessionToken });
    expect(list.status).toBe(200);
    expect(list.body.filter((c: any) => c.cloudId === 'conv-cloud-1')).toHaveLength(1);
  });

  it('keeps Google/Firebase sessions isolated from local accounts and disables BYOK storage in local accounts', async () => {
    const fbLocalCreate = await call(app, 'POST', '/api/auth/local-account', {
      token: sessionToken,
      headers: { 'X-Firebase-Id-Token': 'valid-google-token' },
      body: { email: 'local@example.com', password: 'password1234' },
    });
    expect(fbLocalCreate.status).toBe(403);
    expect(fbLocalCreate.body.error.type).toBe('firebase_local_isolated');

    const fbLocalReset = await call(app, 'POST', '/api/auth/reset-local-account', {
      token: sessionToken,
      headers: { 'X-Firebase-Id-Token': 'valid-google-token' },
      body: {},
    });
    expect(fbLocalReset.status).toBe(403);
    expect(fbLocalReset.body.error.type).toBe('firebase_local_isolated');
    expect(userCount()).toBe(0);

    // Local account can be created independently via setup when no local account exists yet.
    const setup = await call(app, 'POST', '/api/auth/setup', {
      body: { email: 'local@example.com', password: 'password1234' },
    });
    expect(setup.status).toBe(201);
    const localToken = setup.body.token as string;
    expect(typeof localToken).toBe('string');
    expect(userCount()).toBe(1);

    // Local session is blocked from Firebase cloud-snapshot sync.
    const snapshot = await call(app, 'POST', '/api/keys/cloud-snapshot', {
      token: localToken,
      headers: { 'X-Firebase-Id-Token': 'valid-google-token' },
    });
    expect(snapshot.status).toBe(403);
    expect(snapshot.body.error.type).toBe('firebase_session_required');

    // Local session cannot view Google BYOK keys and cannot save/import/export/reveal BYOK keys.
    const localKeysBefore = await call(app, 'GET', '/api/keys', { token: localToken });
    expect(localKeysBefore.status).toBe(200);
    expect(localKeysBefore.body.some((k: any) => k.platform === 'groq')).toBe(false);

    const localProviders = await call(app, 'GET', '/api/keys/providers', { token: localToken });
    expect(localProviders.status).toBe(200);
    const groqSummary = localProviders.body.providers.find((p: any) => p.platform === 'groq');
    expect(groqSummary.configured).toBe(false);
    expect(groqSummary.keyCount).toBe(0);

    const localHealth = await call(app, 'GET', '/api/health', { token: localToken });
    expect(localHealth.status).toBe(200);
    expect(localHealth.body.keys.some((k: any) => k.platform === 'groq')).toBe(false);

    const addByok = await call(app, 'POST', '/api/keys', {
      token: localToken,
      body: { platform: 'groq', key: 'gsk_local_blocked_123456' },
    });
    expect(addByok.status).toBe(403);
    expect(addByok.body.error.type).toBe('byok_disabled_for_local_account');

    const addKeylessWithRealKey = await call(app, 'POST', '/api/keys', {
      token: localToken,
      body: { platform: 'kilo', key: 'kilo_secret_token_should_fail' },
    });
    expect(addKeylessWithRealKey.status).toBe(403);
    expect(addKeylessWithRealKey.body.error.type).toBe('byok_disabled_for_local_account');

    const enableKeylessAnon = await call(app, 'POST', '/api/keys', {
      token: localToken,
      body: { platform: 'kilo', key: '' },
    });
    expect([200, 201]).toContain(enableKeylessAnon.status);

    const addCustomWithKey = await call(app, 'POST', '/api/keys/custom', {
      token: localToken,
      body: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        models: ['qwen3:4b'],
        apiKey: 'sk-should-not-save',
      },
    });
    expect(addCustomWithKey.status).toBe(403);
    expect(addCustomWithKey.body.error.type).toBe('byok_disabled_for_local_account');

    const addCustomAuthFree = await call(app, 'POST', '/api/keys/custom', {
      token: localToken,
      body: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        models: ['qwen3:4b'],
      },
    });
    expect(addCustomAuthFree.status).toBe(201);

    const exportRes = await call(app, 'GET', '/api/keys/export?format=json', { token: localToken });
    expect(exportRes.status).toBe(403);
    expect(exportRes.body.error.type).toBe('byok_disabled_for_local_account');

    const localRevealRes = await call(app, 'POST', '/api/keys/1/reveal', { token: localToken });
    expect(localRevealRes.status).toBe(403);
    expect(localRevealRes.body.error.type).toBe('byok_disabled_for_local_account');

    const importRes = await call(app, 'POST', '/api/keys/import-selected', {
      token: localToken,
      body: { keys: [{ platform: 'groq', keyValue: 'gsk_import_blocked' }] },
    });
    expect(importRes.status).toBe(403);
    expect(importRes.body.error.type).toBe('byok_disabled_for_local_account');

    // Resetting from a local session requires current password and signs the local session out
    // while keeping the Google Firebase session and stored Google keys/conversations intact.
    const badReset = await call(app, 'POST', '/api/auth/reset-local-account', {
      token: localToken,
      body: { currentPassword: 'wrong-password' },
    });
    expect(badReset.status).toBe(403);

    const reset = await call(app, 'POST', '/api/auth/reset-local-account', {
      token: localToken,
      body: { currentPassword: 'password1234' },
    });
    expect(reset.status).toBe(200);
    expect(reset.body).toMatchObject({
      success: true,
      needsSetup: true,
      hasLocalAccount: false,
      signedOut: true,
    });
    expect(userCount()).toBe(0);

    // Local session is invalidated, while Google Firebase session and BYOK keys stay intact.
    const localMe = await call(app, 'GET', '/api/auth/me', { token: localToken });
    expect(localMe.status).toBe(401);

    const fbKeys = await call(app, 'GET', '/api/keys', { token: sessionToken });
    expect(fbKeys.status).toBe(200);
    const groqKey = fbKeys.body.find((k: any) => k.platform === 'groq');
    expect(groqKey).toBeTruthy();

    // Firebase reveal/export require a fresh X-Firebase-Id-Token.
    const revealNoToken = await call(app, 'POST', `/api/keys/${groqKey.id}/reveal`, { token: sessionToken });
    expect(revealNoToken.status).toBe(403);
    expect(revealNoToken.body.error.type).toBe('firebase_reauth_required');

    const revealWithToken = await call(app, 'POST', `/api/keys/${groqKey.id}/reveal`, {
      token: sessionToken,
      headers: { 'X-Firebase-Id-Token': 'valid-google-token' },
    });
    expect(revealWithToken.status).toBe(200);
    expect(revealWithToken.body.key).toBe('gsk_test_1234567890abcdef');

    const exportNoToken = await call(app, 'GET', '/api/keys/export?format=json', { token: sessionToken });
    expect(exportNoToken.status).toBe(403);
    expect(exportNoToken.body.error.type).toBe('firebase_reauth_required');

    const exportWithToken = await call(app, 'GET', '/api/keys/export?format=json', {
      token: sessionToken,
      headers: { 'X-Firebase-Id-Token': 'valid-google-token' },
    });
    expect(exportWithToken.status).toBe(200);
    expect(exportWithToken.body.keys.some((k: any) => k.key === 'gsk_test_1234567890abcdef')).toBe(true);

    const convs = await call(app, 'GET', '/api/conversations', { token: sessionToken });
    expect(convs.status).toBe(200);
    expect(convs.body.some((c: any) => c.cloudId === 'conv-cloud-1')).toBe(true);
  });
});
