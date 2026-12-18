import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';

const {
  mockRunFastInternalCompletion,
  mockListSpecialists,
  mockExecuteTranslationSpecialist,
} = vi.hoisted(() => ({
  mockRunFastInternalCompletion: vi.fn(),
  mockListSpecialists: vi.fn(),
  mockExecuteTranslationSpecialist: vi.fn(),
}));

vi.mock('../../services/prompt-processor.js', async () => {
  const actual = await vi.importActual<typeof import('../../services/prompt-processor.js')>(
    '../../services/prompt-processor.js',
  );
  return {
    ...actual,
    runFastInternalCompletion: mockRunFastInternalCompletion,
  };
});

vi.mock('../../services/specialist-text.js', async () => {
  const actual = await vi.importActual<typeof import('../../services/specialist-text.js')>(
    '../../services/specialist-text.js',
  );
  return {
    ...actual,
    listSpecialists: mockListSpecialists,
    executeTranslationSpecialist: mockExecuteTranslationSpecialist,
  };
});

import { createApp } from '../../app.js';
import { initDb, getUnifiedApiKey } from '../../db/index.js';
import { mintDashboardToken } from '../helpers/auth.js';
import { maskPreservedSpans, restorePreservedSpans } from '../../services/sinhala-language.js';

async function request(
  app: Express,
  method: string,
  path: string,
  opts: { body?: unknown; token?: string } = {},
) {
  const server = app.listen(0, '127.0.0.1');
  if (!server.listening) await new Promise<void>(resolve => server.once('listening', () => resolve()));
  const addr = server.address() as { port: number };
  const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: {
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const body = await res.json().catch(() => null);
  server.close();
  return { status: res.status, body };
}

describe('Sinhala language detection, auto-reply setting & SI->EN translation', () => {
  let app: Express;
  let dashToken: string;
  let unifiedKey: string;

  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
    unifiedKey = getUnifiedApiKey();
    dashToken = mintDashboardToken('sinhala@example.com');
  });

  beforeEach(() => {
    mockRunFastInternalCompletion.mockReset();
    mockListSpecialists.mockReset();
    mockExecuteTranslationSpecialist.mockReset();
  });

  describe('settings /api/settings/sinhala-auto-reply', () => {
    it('defaults to false, persists updates, and rejects invalid bodies', async () => {
      const initial = await request(app, 'GET', '/api/settings/sinhala-auto-reply', { token: dashToken });
      expect(initial.status).toBe(200);
      expect(initial.body).toEqual({ enabled: false });

      const bad = await request(app, 'PUT', '/api/settings/sinhala-auto-reply', {
        token: dashToken,
        body: { enabled: 'yes' },
      });
      expect(bad.status).toBe(400);

      const enabled = await request(app, 'PUT', '/api/settings/sinhala-auto-reply', {
        token: dashToken,
        body: { enabled: true },
      });
      expect(enabled.status).toBe(200);
      expect(enabled.body).toEqual({ enabled: true });

      const readBack = await request(app, 'GET', '/api/settings/sinhala-auto-reply', { token: dashToken });
      expect(readBack.status).toBe(200);
      expect(readBack.body).toEqual({ enabled: true });

      const disabled = await request(app, 'PUT', '/api/settings/sinhala-auto-reply', {
        token: dashToken,
        body: { enabled: false },
      });
      expect(disabled.status).toBe(200);
      expect(disabled.body).toEqual({ enabled: false });
    });
  });

  describe('auth on Sinhala prompt endpoints', () => {
    it('requires dashboard auth (rejects unauth and unified keys)', async () => {
      for (const [path, body] of [
        ['/api/prompts/detect-sinhala', { text: 'මම ගෙදර යනවා' }],
        ['/api/prompts/translate-si-en', { text: 'මම ගෙදර යනවා' }],
      ] as const) {
        const unauth = await request(app, 'POST', path, { body });
        expect(unauth.status).toBe(401);

        const unified = await request(app, 'POST', path, { token: unifiedKey, body });
        expect(unified.status).toBe(401);
      }
    });
  });

  describe('POST /api/prompts/detect-sinhala', () => {
    it('detects Sinhala Unicode script locally at zero API cost', async () => {
      const res = await request(app, 'POST', '/api/prompts/detect-sinhala', {
        token: dashToken,
        body: { text: 'මට මේ ගණිත ගැටළුව විසඳන්න උදව් කරන්න.' },
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        language: 'si',
        script: 'Sinhala',
        isSinhala: true,
        method: 'local',
      });
      expect(res.body.confidence).toBeGreaterThanOrEqual(0.8);
      expect(mockRunFastInternalCompletion).not.toHaveBeenCalled();
    });

    it('returns non-Sinhala for English/French/code without model fallback', async () => {
      const res = await request(app, 'POST', '/api/prompts/detect-sinhala', {
        token: dashToken,
        body: {
          text: 'Bonjour! Please check ```ts\nconst api = fetch("https://example.com");\n``` and $\\int_0^1 x dx$.',
        },
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        language: 'other',
        isSinhala: false,
        method: 'local',
      });
      expect(mockRunFastInternalCompletion).not.toHaveBeenCalled();
    });

    it('falls back to a fast model returning strict JSON for Singlish / mixed-language text', async () => {
      mockRunFastInternalCompletion.mockResolvedValueOnce({
        content: '{"language":"si","script":"Latin","confidence":0.91}',
        modelUsed: 'groq/llama-3.1-8b-instant',
      });

      const res = await request(app, 'POST', '/api/prompts/detect-sinhala', {
        token: dashToken,
        body: { text: 'Kohomada machan ada exam eka thiyenawada?' },
      });
      expect(res.status).toBe(200);
      expect(mockRunFastInternalCompletion).toHaveBeenCalledTimes(1);
      expect(res.body).toMatchObject({
        language: 'si',
        script: 'Latin',
        confidence: 0.91,
        isSinhala: true,
        method: 'model',
        modelUsed: 'groq/llama-3.1-8b-instant',
      });
    });
  });

  describe('POST /api/prompts/translate-si-en', () => {
    it('auto-routes plain Sinhala prose to compatible translation specialist (excluding indictrans2)', async () => {
      mockListSpecialists.mockReturnValue([
        { platform: 'cloudflare', id: '@cf/ai4bharat/indictrans2-en-indic-1B', task: 'translation', displayName: 'IndicTrans2' },
        { platform: 'ovh', id: 'Olala-v1.0-translate', task: 'translation', displayName: 'Olala' },
      ]);
      mockExecuteTranslationSpecialist.mockResolvedValueOnce('I am going to school today.');

      const res = await request(app, 'POST', '/api/prompts/translate-si-en', {
        token: dashToken,
        body: { text: 'Translate මම අද පාසල් යනවා to English' },
      });
      expect(res.status).toBe(200);
      expect(mockExecuteTranslationSpecialist).toHaveBeenCalledWith({
        platform: 'ovh',
        model: 'Olala-v1.0-translate',
        input: 'මම අද පාසල් යනවා',
        sourceLanguage: 'si',
        targetLanguage: 'en',
      });
      expect(mockRunFastInternalCompletion).not.toHaveBeenCalled();
      expect(res.body).toMatchObject({
        translation: 'I am going to school today.',
        sourceText: 'මම අද පාසල් යනවා',
        sourceLanguage: 'si',
        targetLanguage: 'en',
        tone: 'natural',
        method: 'specialist',
        modelUsed: 'ovh/Olala-v1.0-translate',
        specialistModel: 'ovh/Olala-v1.0-translate',
        preservedStructure: false,
        glossaryApplied: 0,
      });
    });

    it('preserves LaTeX math, chemistry formulas, code blocks, URLs, tone & glossary via LLM translation + back-translation', async () => {
      mockListSpecialists.mockReturnValue([
        { platform: 'ovh', id: 'Olala-v1.0-translate', task: 'translation', displayName: 'Olala' },
      ]);

      mockRunFastInternalCompletion
        .mockImplementationOnce(async (messages: Array<{ role: string; content: string }>) => {
          const sys = messages[0]!.content;
          const usr = messages[1]!.content;
          expect(sys).toContain('FORMAL');
          expect(sys).toContain('"සමීකරණය" => "equation"');
          expect(sys).toContain('NEVER alter');
          // Verify placeholders masked code/latex/url cleanly
          expect(usr).toContain('[[KEEP_0]]');
          expect(usr).toContain('[[KEEP_1]]');
          expect(usr).toContain('[[KEEP_2]]');
          expect(usr).not.toContain('const x = 1');
          return {
            content: 'Here is the equation [[KEEP_1]] and reaction [[KEEP_2]]:\n[[KEEP_0]]\nSee [[KEEP_3]].',
            modelUsed: 'gemini/gemini-2.5-flash',
          };
        })
        .mockImplementationOnce(async (messages: Array<{ role: string; content: string }>) => {
          const usr = messages[1]!.content;
          expect(usr).toContain('[[KEEP_0]]');
          return {
            content: 'මෙහි සමීකරණය [[KEEP_1]] සහ ප්‍රතික්‍රියාව [[KEEP_2]] ඇත:\n[[KEEP_0]]\nබලන්න [[KEEP_3]].',
            modelUsed: 'gemini/gemini-2.5-flash-lite',
          };
        });

      const source = [
        'මෙම සමීකරණය $\\int_0^1 x^2 dx = \\frac{1}{3}$ සහ \\ce{H2SO4 + 2NaOH -> Na2SO4 + 2H2O} බලන්න:',
        '```ts',
        'const x = 1;',
        '```',
        'https://example.com/docs?v=1',
      ].join('\n');

      const res = await request(app, 'POST', '/api/prompts/translate-si-en', {
        token: dashToken,
        body: {
          text: source,
          tone: 'formal',
          glossary: [{ term: 'සමීකරණය', translation: 'equation' }],
          backTranslate: true,
        },
      });

      expect(res.status).toBe(200);
      expect(mockExecuteTranslationSpecialist).not.toHaveBeenCalled();
      expect(res.body.method).toBe('llm');
      expect(res.body.preservedStructure).toBe(true);
      expect(res.body.glossaryApplied).toBe(1);
      expect(res.body.translation).toContain('$\\int_0^1 x^2 dx = \\frac{1}{3}$');
      expect(res.body.translation).toContain('\\ce{H2SO4 + 2NaOH -> Na2SO4 + 2H2O}');
      expect(res.body.translation).toContain('```ts\nconst x = 1;\n```');
      expect(res.body.translation).toContain('https://example.com/docs?v=1');
      expect(res.body.backTranslation).toContain('$\\int_0^1 x^2 dx = \\frac{1}{3}$');
      expect(res.body.backTranslationModel).toBe('gemini/gemini-2.5-flash-lite');
    });

    it('round-trips masked placeholders losslessly', () => {
      const sample = 'Formula $$E = mc^2$$ and `inlineCode()` with \\ce{CO2} at https://freellm.dev/test.';
      const { maskedText, placeholders } = maskPreservedSpans(sample);
      expect(placeholders).toHaveLength(4);
      expect(maskedText).not.toContain('mc^2');
      expect(restorePreservedSpans(maskedText, placeholders)).toBe(sample);
    });
  });

  describe('conversations persistence for Sinhala & translation trace', () => {
    it('stores and returns Sinhala auto-reply and back-translation metadata', async () => {
      const created = await request(app, 'POST', '/api/conversations', {
        token: dashToken,
        body: {
          surface: 'playground',
          title: 'Sinhala test',
          messages: [
            { role: 'user', content: 'මම හොඳින් ඉන්නවා' },
            {
              role: 'assistant',
              content: 'I am doing well.',
              meta: {
                platform: 'ovh',
                model: 'Olala-v1.0-translate',
                latency: 120,
                promptProcessing: {
                  taskProfile: 'code_math_precision',
                  subType: 'translation',
                  intent: 'translation',
                  sinhalaDetected: true,
                  sinhalaScript: 'Sinhala',
                  sinhalaConfidence: 0.99,
                  sinhalaDetectionMethod: 'local',
                  translationMode: true,
                  translationTone: 'natural',
                  translationMethod: 'specialist',
                  translationSpecialist: 'ovh/Olala-v1.0-translate',
                  translationPreservedStructure: false,
                  translationGlossaryCount: 0,
                  backTranslation: 'මම හොඳින් ඉන්නවා.',
                  backTranslationModel: 'ovh/Olala-v1.0-translate',
                },
              },
            },
          ],
        },
      });
      expect(created.status).toBe(201);
      expect(created.body.messages[1].meta.promptProcessing).toMatchObject({
        sinhalaDetected: true,
        translationMode: true,
        translationSpecialist: 'ovh/Olala-v1.0-translate',
        backTranslation: 'මම හොඳින් ඉන්නවා.',
      });
    });
  });
});
