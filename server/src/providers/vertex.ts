import { GoogleProvider } from './google.js';
import type { KeyValidationResult } from './base.js';
import type { QuotaObservationContext } from '../services/provider-quota.js';

const VERTEX_EXPRESS_BASE = 'https://aiplatform.googleapis.com/v1/publishers/google';

/**
 * Google Vertex AI Express Mode (free-tier Gemini API without GCP billing).
 * Speaks the identical Gemini generateContent wire protocol on aiplatform.googleapis.com
 * with an `x-goog-api-key` credential.
 */
export class VertexProvider extends GoogleProvider {
  constructor() {
    super({
      platform: 'vertex',
      name: 'Google Vertex AI',
      apiBase: VERTEX_EXPRESS_BASE,
      timeoutMs: 60_000,
    });
  }

  override async validateKey(apiKey: string, quotaContext?: QuotaObservationContext): Promise<KeyValidationResult> {
    const res = await this.fetchWithTimeout(
      `${VERTEX_EXPRESS_BASE}/models/gemini-2.5-flash-lite:countTokens`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'ping' }] }] }),
      },
      10000,
      { timeoutBounds: 'request' },
    );
    if (res.ok) return true;

    type VertexErrorBody = { error?: { message?: string; status?: string; details?: Array<{ reason?: string }> } };
    let body: VertexErrorBody | null = null;
    try {
      body = (await res.json()) as VertexErrorBody;
    } catch {
      // non-JSON error
    }
    const reason = body?.error?.details?.find(d => typeof d?.reason === 'string')?.reason;
    const message = typeof body?.error?.message === 'string' ? body.error.message : '';
    const badCredentials =
      res.status === 401 ||
      reason === 'API_KEY_INVALID' ||
      /API key not valid|API key expired|API_KEY_INVALID/i.test(message);

    if (badCredentials) {
      return {
        valid: false,
        error: `Vertex AI key validation failed (HTTP ${res.status})${message ? `: ${message}` : ''}`,
      };
    }

    if (res.status === 404 && quotaContext) {
      // Endpoint reached and credential accepted
      return true;
    }

    throw new Error(`Vertex AI validation inconclusive (HTTP ${res.status})${message ? `: ${message}` : ''}`);
  }
}
