import type {
  ChatCompletionChunk,
  ChatCompletionResponse,
  ChatMessage,
} from '@freellmapi/shared/types.js';
import { BaseProvider, providerHttpError, type CompletionOptions, type KeyValidationResult } from './base.js';
import { contentToString } from '../lib/content.js';
import { resolveMaxTokens } from '../lib/sampling-params.js';
import { providerTimeoutMs } from '../lib/provider-timeout.js';
import { proxyFetch } from '../lib/proxy.js';
import type { QuotaObservationContext } from '../services/provider-quota.js';

const WATSONX_API_VERSION = '2025-02-11';
const WATSONX_DEFAULT_HOST = 'https://us-south.ml.cloud.ibm.com';
const IAM_TOKEN_URL = 'https://iam.cloud.ibm.com/identity/token';

interface ParsedWatsonxCredential {
  secret: string;
  projectId: string | null;
}

/**
 * Accepts `iamApiKey:projectId`, `bearerToken:projectId`, or a bare API key
 * paired with WATSONX_PROJECT_ID in env.
 */
function parseWatsonxCredential(raw: string): ParsedWatsonxCredential {
  const trimmed = raw.trim();
  const colon = trimmed.indexOf(':');
  if (colon > 0 && colon < trimmed.length - 1) {
    return {
      secret: trimmed.slice(0, colon).trim(),
      projectId: trimmed.slice(colon + 1).trim(),
    };
  }
  return {
    secret: trimmed,
    projectId: process.env.WATSONX_PROJECT_ID?.trim() || null,
  };
}

const iamTokenCache = new Map<string, { token: string; expiresAtMs: number }>();

async function resolveBearerToken(secret: string): Promise<string> {
  // JWTs from IBM IAM or temporary bearer tokens start with eyJ and are long.
  if (secret.startsWith('eyJ') && secret.length > 80) {
    return secret;
  }
  const cached = iamTokenCache.get(secret);
  if (cached && cached.expiresAtMs - 60_000 > Date.now()) {
    return cached.token;
  }
  const res = await proxyFetch(
    IAM_TOKEN_URL,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({
        grant_type: 'urn:ibm:params:oauth:grant-type:apikey',
        apikey: secret,
      }).toString(),
      signal: AbortSignal.timeout(15_000),
    },
    'watsonx',
    'chat',
    15_000,
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { errorMessage?: string; errorCode?: string };
    throw providerHttpError(res, `IBM IAM token exchange failed (${res.status}): ${body?.errorMessage ?? res.statusText}`, body);
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('IBM IAM returned no access_token');
  }
  const ttlMs = typeof data.expires_in === 'number' && data.expires_in > 0 ? data.expires_in * 1000 : 3_000_000;
  iamTokenCache.set(secret, { token: data.access_token, expiresAtMs: Date.now() + ttlMs });
  return data.access_token;
}

function toWatsonxMessages(messages: ChatMessage[]) {
  return messages.map(m => ({
    role: m.role,
    content: contentToString(m.content),
    ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
    ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
  }));
}

export class WatsonxProvider extends BaseProvider {
  readonly platform = 'watsonx' as const;
  readonly name = 'IBM watsonx.ai';
  private readonly timeoutMs = providerTimeoutMs('watsonx', 60_000);

  override get apiBaseUrl(): string {
    return `${WATSONX_DEFAULT_HOST}/ml/v1`;
  }

  async chatCompletion(
    apiKey: string,
    messages: ChatMessage[],
    modelId: string,
    options?: CompletionOptions,
    _quotaContext?: QuotaObservationContext,
  ): Promise<ChatCompletionResponse> {
    const { secret, projectId } = parseWatsonxCredential(apiKey);
    const bearer = await resolveBearerToken(secret);

    const body: Record<string, unknown> = {
      model_id: modelId,
      messages: toWatsonxMessages(messages),
      max_tokens: resolveMaxTokens(this.platform, options?.max_tokens, options?.contextBudget),
      ...(projectId ? { project_id: projectId } : {}),
      ...(options?.temperature !== undefined ? { temperature: options.temperature } : {}),
      ...(options?.top_p !== undefined ? { top_p: options.top_p } : {}),
      ...(options?.stop !== undefined ? { stop: Array.isArray(options.stop) ? options.stop : [options.stop] } : {}),
      ...(options?.tools?.length ? { tools: options.tools } : {}),
    };

    const res = await this.fetchWithTimeout(
      `${WATSONX_DEFAULT_HOST}/ml/v1/text/chat?version=${WATSONX_API_VERSION}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${bearer}`,
        },
        body: JSON.stringify(body),
      },
      options?.timeoutMs ?? this.timeoutMs,
      { signal: options?.signal, timeoutBounds: 'request' },
    );

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw providerHttpError(res, `watsonx.ai error ${res.status}: ${(err as any)?.errors?.[0]?.message ?? res.statusText}`, err);
    }

    const data = (await res.json()) as ChatCompletionResponse;
    return {
      ...data,
      model: modelId,
      _routed_via: { platform: 'watsonx', model: modelId },
    };
  }

  async *streamChatCompletion(
    apiKey: string,
    messages: ChatMessage[],
    modelId: string,
    options?: CompletionOptions,
    _quotaContext?: QuotaObservationContext,
  ): AsyncGenerator<ChatCompletionChunk> {
    const { secret, projectId } = parseWatsonxCredential(apiKey);
    const bearer = await resolveBearerToken(secret);

    const body: Record<string, unknown> = {
      model_id: modelId,
      messages: toWatsonxMessages(messages),
      max_tokens: resolveMaxTokens(this.platform, options?.max_tokens, options?.contextBudget),
      ...(projectId ? { project_id: projectId } : {}),
      ...(options?.temperature !== undefined ? { temperature: options.temperature } : {}),
      ...(options?.top_p !== undefined ? { top_p: options.top_p } : {}),
    };

    const chatTimeout = options?.timeoutMs ?? this.timeoutMs;
    const res = await this.fetchWithTimeout(
      `${WATSONX_DEFAULT_HOST}/ml/v1/text/chat_stream?version=${WATSONX_API_VERSION}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Authorization: `Bearer ${bearer}`,
        },
        body: JSON.stringify(body),
      },
      chatTimeout,
      { signal: options?.signal },
    );

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw providerHttpError(res, `watsonx.ai stream error ${res.status}: ${(err as any)?.errors?.[0]?.message ?? res.statusText}`, err);
    }

    yield* this.readSseStream(res, { firstByteTimeoutMs: chatTimeout });
  }

  async validateKey(apiKey: string): Promise<KeyValidationResult> {
    const { secret } = parseWatsonxCredential(apiKey);
    try {
      const bearer = await resolveBearerToken(secret);
      const res = await this.fetchWithTimeout(
        `${WATSONX_DEFAULT_HOST}/ml/v1/foundation_model_specs?version=${WATSONX_API_VERSION}&limit=1`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${bearer}`, Accept: 'application/json' },
        },
        10_000,
        { timeoutBounds: 'request' },
      );
      if (res.ok) return true;
      return this.validationResult(res);
    } catch (err: any) {
      if (err?.status === 400 || err?.status === 401 || err?.status === 403) {
        return { valid: false, error: err.message };
      }
      throw err;
    }
  }
}
