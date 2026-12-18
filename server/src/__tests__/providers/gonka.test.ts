import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, initDb } from '../../db/index.js';
import { GonkaProvider, GONKA_BASE_URL } from '../../providers/gonka.js';
import { getProvider } from '../../providers/index.js';
import { AUTH_JSON_PROVIDER_MAP, parseKeysFromFile } from '../../lib/key-parser.js';
import { BUILTIN_DISCOVERY_PLATFORMS, isBuiltinDiscoveryEligible } from '../../services/builtin-model-discovery.js';
import { inferPoolForPlatform } from '../../services/provider-quota.js';

beforeEach(() => {
  process.env.ENCRYPTION_KEY = '0'.repeat(64);
  initDb(':memory:');
});

afterEach(() => {
  vi.restoreAllMocks();
  getDb().close();
});

describe('Gonka Broker provider', () => {
  it('registers provider, key prefixes, built-in discovery, and quota pool', () => {
    const provider = getProvider('gonka');
    expect(provider).toBeInstanceOf(GonkaProvider);
    expect(provider.baseUrl).toBe(GONKA_BASE_URL);
    expect(GONKA_BASE_URL).toBe('https://proxy.gonkabroker.com/v1');
    expect(AUTH_JSON_PROVIDER_MAP.gonka).toBe('gonka');
    expect(AUTH_JSON_PROVIDER_MAP.gonkabroker).toBe('gonka');
    expect(parseKeysFromFile('GONKA_API_KEY=test-not-a-real-key', 'keys.env').keys[0]?.platform).toBe('gonka');
    expect(BUILTIN_DISCOVERY_PLATFORMS).toContain('gonka');
    expect(isBuiltinDiscoveryEligible(getDb(), 'gonka')).toBe(true);
    expect(inferPoolForPlatform('gonka', 'deepseek-ai/DeepSeek-V4-Flash-0731')).toBe('gonka::free');
  });

  it('disables key validation because upstream /v1/models is public', async () => {
    const fetch = vi.spyOn(global, 'fetch');
    const provider = new GonkaProvider();
    expect(provider.supportsKeyValidation).toBe(false);
    await expect(provider.validateKey('test-key')).rejects.toThrow(/public/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends OpenAI-compatible chat completions to proxy.gonkabroker.com', async () => {
    const fetch = vi.spyOn(global, 'fetch').mockResolvedValue(
      Response.json({
        id: 'chatcmpl-test',
        object: 'chat.completion',
        created: 1,
        model: 'deepseek-ai/DeepSeek-V4-Flash-0731',
        choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
      }),
    );

    const response = await new GonkaProvider().chatCompletion(
      'test-key',
      [{ role: 'user', content: 'Say OK' }],
      'deepseek-ai/DeepSeek-V4-Flash-0731',
    );

    expect(fetch.mock.calls[0]?.[0]).toBe('https://proxy.gonkabroker.com/v1/chat/completions');
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('authorization')).toBe('Bearer test-key');
    expect(response._routed_via).toEqual({
      platform: 'gonka',
      model: 'deepseek-ai/DeepSeek-V4-Flash-0731',
    });
  });
});
