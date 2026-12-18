import { Router } from 'express';
import type { Request, Response } from 'express';
import { getDb, isKeyStoreDecryptable } from '../db/index.js';
import { checkKeyHealth, checkAllKeys, pollKeyQuota, supportsQuotaPolling, visibleHealthError } from '../services/health.js';
import { getDegradationStatus } from '../services/degradation.js';
import { runModelProbePass } from '../services/model-probe.js';
import { hasProvider, resolveProvider } from '../providers/index.js';
import { getQuotaStateForKeys } from '../services/provider-quota.js';
import { byokDisabledResponse, isLocalPasswordSession, isNonByokRow } from '../lib/account-isolation.js';
import type { Platform } from '@freellmapi/shared/types.js';

export const healthRouter = Router();

// Get health status for all platforms
healthRouter.get('/', (req: Request, res: Response) => {
  const db = getDb();
  const localOnly = isLocalPasswordSession(req);

  const rawKeys = db.prepare(`
    SELECT id, platform, base_url, label, status, enabled, created_at, last_checked_at, last_healthy_at, last_health_error,
           encrypted_key, iv, auth_tag
    FROM api_keys
    ORDER BY platform, created_at DESC
  `).all() as any[];

  const keys = localOnly ? rawKeys.filter(isNonByokRow) : rawKeys;
  const visibleKeyIds = new Set(keys.map(k => Number(k.id)));

  const platformBuckets = new Map<string, {
    platform: string;
    total_keys: number;
    healthy_keys: number;
    rate_limited_keys: number;
    invalid_keys: number;
    error_keys: number;
    unknown_keys: number;
    enabled_keys: number;
  }>();
  for (const k of keys) {
    let bucket = platformBuckets.get(k.platform);
    if (!bucket) {
      bucket = {
        platform: k.platform,
        total_keys: 0,
        healthy_keys: 0,
        rate_limited_keys: 0,
        invalid_keys: 0,
        error_keys: 0,
        unknown_keys: 0,
        enabled_keys: 0,
      };
      platformBuckets.set(k.platform, bucket);
    }
    bucket.total_keys += 1;
    if (k.status === 'healthy') bucket.healthy_keys += 1;
    else if (k.status === 'rate_limited') bucket.rate_limited_keys += 1;
    else if (k.status === 'invalid') bucket.invalid_keys += 1;
    else if (k.status === 'error') bucket.error_keys += 1;
    else if (k.status === 'unknown') bucket.unknown_keys += 1;
    if (k.enabled === 1) bucket.enabled_keys += 1;
  }

  const allQuotaStates = getQuotaStateForKeys();
  const quotaStates = localOnly
    ? allQuotaStates.filter(q => q.keyId != null && visibleKeyIds.has(q.keyId))
    : allQuotaStates;

  res.json({
    platforms: [...platformBuckets.values()].map(p => ({
      platform: p.platform,
      hasProvider: hasProvider(p.platform as Platform),
      totalKeys: p.total_keys,
      healthyKeys: p.healthy_keys,
      rateLimitedKeys: p.rate_limited_keys,
      invalidKeys: p.invalid_keys,
      errorKeys: p.error_keys,
      unknownKeys: p.unknown_keys,
      enabledKeys: p.enabled_keys,
    })),
    keys: keys.map(k => ({
      id: k.id,
      platform: k.platform,
      label: k.label,
      status: k.status,
      enabled: k.enabled === 1,
      createdAt: k.created_at,
      lastCheckedAt: k.last_checked_at,
      lastHealthyAt: k.last_healthy_at ?? null,
      lastHealthError: visibleHealthError(k.platform, k.base_url, k.last_health_error),
    })),
    quotaStates,
    degradation: getDegradationStatus(),
    // false means the encryption key no longer matches the stored ciphertext,
    // so every key below fails with a decrypt error for the same reason.
    keyStore: { decryptable: isKeyStoreDecryptable() },
  });
});

// Check a specific key
healthRouter.post('/check/:keyId', async (req: Request, res: Response) => {
  const keyId = parseInt(req.params.keyId as string, 10);
  if (isNaN(keyId)) {
    res.status(400).json({ error: { message: 'Invalid key ID' } });
    return;
  }
  if (isLocalPasswordSession(req)) {
    const row = getDb().prepare('SELECT platform, encrypted_key, iv, auth_tag FROM api_keys WHERE id = ?').get(keyId) as any;
    if (!row) {
      res.status(404).json({ error: { message: 'Key not found' } });
      return;
    }
    if (!isNonByokRow(row)) {
      byokDisabledResponse(res);
      return;
    }
  }

  const status = await checkKeyHealth(keyId);
  res.json({ keyId, status });
});

// Check all keys. Forced: someone pressed the button and wants an answer about
// every key now, so the scheduled pass' recency skip and provider spacing (#553)
// don't apply, and providers that must not be polled (#1599) are checked too.
healthRouter.post('/check-all', async (_req: Request, res: Response) => {
  await checkAllKeys({ force: true, manual: true });
  res.json({ success: true });
});

// Verify only newly added / cloud-restored keys still in 'unknown' status.
healthRouter.post('/check-pending', async (_req: Request, res: Response) => {
  const result = await checkAllKeys({ onlyUnknown: true });
  res.json({ success: true, checked: result.checkedKeyIds.length });
});

// Poll one key's provider-reported balance now (#1403). The health pass only
// piggybacks the quota probe at most once per 15 minutes; this is the manual
// override — an operator adding a key wants the balance immediately instead
// of waiting for the next healthy pass after the throttle. Returns what the
// probe recorded (or the fresh state when the provider reported nothing, so
// the caller can tell "no quota endpoint / probe failed" from "fresh number").
healthRouter.post('/quota/:keyId', async (req: Request, res: Response) => {
  const keyId = parseInt(req.params.keyId as string, 10);
  if (isNaN(keyId)) {
    res.status(400).json({ error: { message: 'Invalid key ID' } });
    return;
  }
  const db = getDb();
  const row = db.prepare('SELECT * FROM api_keys WHERE id = ?').get(keyId) as any;
  if (!row) {
    res.status(404).json({ error: { message: 'Key not found' } });
    return;
  }
  if (isLocalPasswordSession(req) && !isNonByokRow(row)) {
    byokDisabledResponse(res);
    return;
  }
  const provider = resolveProvider(row.platform as Platform, row.base_url);
  if (!provider || !supportsQuotaPolling(provider)) {
    res.status(400).json({ error: { message: `${row.platform} has no provider-reported quota endpoint` } });
    return;
  }
  // pollKeyQuota is failure-silent by design; its boolean tells us whether a
  // quota_api row was written, and the state query returns the fresh reading.
  const recorded = await pollKeyQuota(keyId, row, provider);
  const state = getQuotaStateForKeys().filter(
    q => q.keyId === keyId && q.source === 'quota_api',
  );
  res.json({ keyId, recorded, quotaStates: state });
});

// Run one proactive model-probe pass now (#1438 PR 1). The scheduled pass runs
// every 30 minutes; this is the manual override — an operator wanting fresh
// labels immediately instead of waiting for the next pass. Same shape as
// POST /check-all: the operator pressed the button, so run a full pass.
healthRouter.post('/probe-models', async (_req: Request, res: Response) => {
  const result = await runModelProbePass();
  res.json({
    probed: result.probed.map(c => ({
      platform: c.platform,
      modelId: c.modelId,
      keyId: c.keyId,
      endpointScope: c.endpointScope,
    })),
    outcomes: result.outcomes.map(o => ({
      platform: o.platform,
      modelId: o.modelId,
      keyId: o.keyId,
      status: o.outcome.status,
      latencyMs: o.outcome.latencyMs ?? null,
      error: o.outcome.error ?? null,
    })),
  });
});
