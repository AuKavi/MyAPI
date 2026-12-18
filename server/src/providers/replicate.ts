import type { ChatCompletionChunk, ChatCompletionResponse, ChatMessage } from '@freellmapi/shared/types.js';
import { BaseProvider, providerRequestError, type CompletionOptions, type KeyValidationResult } from './base.js';

const REPLICATE_BASE = 'https://api.replicate.com/v1';

/**
 * Replicate — hosted inference & media models. Registered for multi-BYOK key pooling
 * and validation against GET /v1/account.
 */
export class ReplicateProvider extends BaseProvider {
  readonly platform = 'replicate' as const;
  readonly name = 'Replicate';
  override readonly supportsChat = false;

  override get apiBaseUrl(): string {
    return REPLICATE_BASE;
  }

  async chatCompletion(
    _apiKey: string,
    _messages: ChatMessage[],
    _modelId: string,
    _options?: CompletionOptions,
  ): Promise<ChatCompletionResponse> {
    throw providerRequestError('Replicate does not serve OpenAI chat completions here.', 'request');
  }

  async *streamChatCompletion(
    _apiKey: string,
    _messages: ChatMessage[],
    _modelId: string,
    _options?: CompletionOptions,
  ): AsyncGenerator<ChatCompletionChunk> {
    throw providerRequestError('Replicate does not serve OpenAI chat completions here.', 'request');
    yield* [];
  }

  async validateKey(apiKey: string): Promise<KeyValidationResult> {
    const res = await this.fetchWithTimeout(
      `${REPLICATE_BASE}/account`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey.trim()}`, Accept: 'application/json' },
      },
      10_000,
      { timeoutBounds: 'request' },
    );
    if (res.ok) return true;
    return this.validationResult(res);
  }
}
