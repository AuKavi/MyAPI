import type { KeyValidationResult } from './base.js';
import { OpenAICompatProvider } from './openai-compat.js';

export const GONKA_BASE_URL = 'https://proxy.gonkabroker.com/v1';

/**
 * Gonka Broker — OpenAI-compatible gateway (`https://proxy.gonkabroker.com/v1`)
 * offering ~1M free tokens/month on no-card registration via
 * `https://app.gonkabroker.com/signup`.
 *
 * `GET /v1/models` is public and answers HTTP 200 even with an invalid Bearer
 * token, whereas `POST /v1/chat/completions` validates the key and rejects
 * invalid tokens. Key validation is therefore turned off so bogus keys are not
 * marked healthy by a probe; validity is established on the first real call.
 */
export class GonkaProvider extends OpenAICompatProvider {
  constructor() {
    super({ platform: 'gonka', name: 'Gonka Broker', baseUrl: GONKA_BASE_URL });
  }

  override get supportsKeyValidation(): boolean {
    return false;
  }

  override async validateKey(_apiKey: string): Promise<KeyValidationResult> {
    throw new Error('Gonka Broker /v1/models is public; key validity is established by the first completion');
  }
}
