import { createHash } from 'node:crypto';
import type { Platform } from '@freellmapi/shared/types.js';
import { OpenAICompatProvider } from './openai-compat.js';
import type { KeyValidationResult } from './base.js';
import { bearerAuthHeader, isAnonymousCredential } from '../lib/credential.js';
import { recordQuotaObservationsFromResponse, type QuotaObservationContext } from '../services/provider-quota.js';

const DEFAULT_VALIDATE_CACHE_MS = 24 * 60 * 60 * 1000;

export interface ValidatedChatProbeOptions {
  platform: Platform;
  name: string;
  baseUrl: string;
  extraHeaders?: Record<string, string>;
  timeoutMs?: number;
  probeCacheMs?: number;
}

/**
 * OpenAI-compatible provider whose GET /models endpoint answers 200 without auth
 * while POST /chat/completions enforces the API key. Key validation picks the
 * first model returned by /models and caches a successful 1-token probe per
 * credential fingerprint for 24h to avoid wasting request quota on routine checks.
 */
export class ValidatedChatProbeProvider extends OpenAICompatProvider {
  private readonly lastValidatedAt = new Map<string, number>();
  private readonly probeCacheMs: number;

  constructor(opts: ValidatedChatProbeOptions) {
    super({
      platform: opts.platform,
      name: opts.name,
      baseUrl: opts.baseUrl,
      extraHeaders: opts.extraHeaders,
      timeoutMs: opts.timeoutMs,
      keyless: false,
    });
    this.probeCacheMs = opts.probeCacheMs ?? DEFAULT_VALIDATE_CACHE_MS;
  }

  override async validateKey(apiKey: string, quotaContext?: QuotaObservationContext): Promise<KeyValidationResult> {
    if (isAnonymousCredential(apiKey)) {
      return { valid: false, error: `${this.name} API key is required.` };
    }

    const fingerprint = createHash('sha256').update(apiKey.trim()).digest('hex');
    if (this.probeCacheMs > 0) {
      const last = this.lastValidatedAt.get(fingerprint);
      if (last !== undefined && Date.now() - last < this.probeCacheMs) {
        return true;
      }
    }

    const modelsRes = await this.fetchCatalogEndpoint(this.modelsUrl, apiKey, quotaContext);
    if (modelsRes.status === 401 || modelsRes.status === 403) {
      return this.validationResult(modelsRes);
    }
    if (!modelsRes.ok) {
      throw new Error(`${this.name} /models returned HTTP ${modelsRes.status} while picking a validation probe model`);
    }

    const roster = await modelsRes.json().catch(() => null) as { data?: Array<{ id?: string }> } | null;
    const probeModel = roster?.data?.find(m => typeof m?.id === 'string' && m.id.trim().length > 0)?.id?.trim();
    if (!probeModel) {
      throw new Error(`${this.name} /models returned no models to probe key validity against`);
    }

    const res = await this.fetchWithTimeout(`${this.apiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        ...bearerAuthHeader(apiKey),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: probeModel,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 1,
      }),
    }, 30_000, { timeoutBounds: 'request' });

    recordQuotaObservationsFromResponse(res, {
      platform: this.platform,
      keyId: quotaContext?.keyId,
      providerAccountId: quotaContext?.providerAccountId,
      modelId: probeModel,
      quotaPoolKey: quotaContext?.quotaPoolKey,
      endpoint: 'chat/completions',
    });

    const result = await this.validationResult(res);
    if (result === true && this.probeCacheMs > 0) {
      this.lastValidatedAt.set(fingerprint, Date.now());
    }
    return result;
  }
}
