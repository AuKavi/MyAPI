import { beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb, getUnifiedApiKey } from '../../db/index.js';
import { mintDashboardToken } from '../helpers/auth.js';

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

describe('prompt processing routes (/api/prompts)', () => {
  let app: Express;
  let dashToken: string;
  let unifiedKey: string;

  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
    unifiedKey = getUnifiedApiKey();
    dashToken = mintDashboardToken('prompts@example.com');
  });

  describe('auth & validation', () => {
    it('requires dashboard authentication on all endpoints', async () => {
      for (const [path, body] of [
        ['/api/prompts/classify', { prompt: 'hello' }],
        ['/api/prompts/enhance', { prompt: 'fix my bug' }],
        ['/api/prompts/summarize', { turns: [{ role: 'user', content: 'hi' }] }],
        ['/api/prompts/vision-transcribe', { images: ['data:image/png;base64,iVBORw0KGgo='] }],
      ] as const) {
        const unauth = await request(app, 'POST', path, { body });
        expect(unauth.status).toBe(401);

        const unified = await request(app, 'POST', path, { token: unifiedKey, body });
        expect(unified.status).toBe(401);
      }
    });

    it('rejects malformed or unexpected fields with 400', async () => {
      const emptyEnhance = await request(app, 'POST', '/api/prompts/enhance', {
        token: dashToken,
        body: { prompt: '   ' },
      });
      expect(emptyEnhance.status).toBe(400);

      const unknownField = await request(app, 'POST', '/api/prompts/classify', {
        token: dashToken,
        body: { prompt: 'test', extra: true },
      });
      expect(unknownField.status).toBe(400);

      const badTurns = await request(app, 'POST', '/api/prompts/summarize', {
        token: dashToken,
        body: { turns: [] },
      });
      expect(badTurns.status).toBe(400);

      const badImageUri = await request(app, 'POST', '/api/prompts/vision-transcribe', {
        token: dashToken,
        body: { images: ['http://127.0.0.1/secret.png'] },
      });
      expect(badImageUri.status).toBe(400);

      const emptyImages = await request(app, 'POST', '/api/prompts/vision-transcribe', {
        token: dashToken,
        body: { images: [] },
      });
      expect(emptyImages.status).toBe(400);
    });
  });

  describe('POST /api/prompts/classify', () => {
    it('classifies code, math, ocr, translation, creative, and general prompts', async () => {
      const code = await request(app, 'POST', '/api/prompts/classify', {
        token: dashToken,
        body: { prompt: 'Refactor this TypeScript function and write a unit test.' },
      });
      expect(code.status).toBe(200);
      expect(code.body).toMatchObject({
        profile: 'code_math_precision',
        subType: 'code',
        recommendedTemperature: 0.1,
        recommendedReasoningEffort: 'high',
      });

      const translation = await request(app, 'POST', '/api/prompts/classify', {
        token: dashToken,
        body: { prompt: 'Translate this legal paragraph into French.' },
      });
      expect(translation.status).toBe(200);
      expect(translation.body).toMatchObject({
        profile: 'code_math_precision',
        subType: 'translation',
        recommendedTemperature: 0.2,
        recommendedReasoningEffort: 'high',
      });

      const schoolMath = await request(app, 'POST', '/api/prompts/classify', {
        token: dashToken,
        body: { prompt: 'Solve dy/dx = x/y with y(0) = 2', surface: 'school' },
      });
      expect(schoolMath.status).toBe(200);
      expect(schoolMath.body).toMatchObject({
        profile: 'code_math_precision',
        subType: 'math',
        recommendedTemperature: 0.1,
        recommendedReasoningEffort: 'high',
      });

      const creative = await request(app, 'POST', '/api/prompts/classify', {
        token: dashToken,
        body: { prompt: 'Brainstorm 10 creative ideas for a sci-fi short story.' },
      });
      expect(creative.status).toBe(200);
      expect(creative.body).toMatchObject({
        profile: 'creative_brainstorm',
        subType: 'creative',
        recommendedTemperature: 0.7,
        recommendedTopP: 0.9,
      });

      const general = await request(app, 'POST', '/api/prompts/classify', {
        token: dashToken,
        body: { prompt: 'Hello' },
      });
      expect(general.status).toBe(200);
      expect(general.body.profile).toBe('general');
    });
  });

  describe('POST /api/prompts/enhance', () => {
    it('structures messy user input into Goal, Constraints, Expected Format, and Edge Cases', async () => {
      const res = await request(app, 'POST', '/api/prompts/enhance', {
        token: dashToken,
        body: {
          prompt: 'build a parser for csv in python must not use pandas handle empty lines',
          surface: 'playground',
        },
      });
      expect(res.status).toBe(200);
      expect(res.body.method).toBe('template');
      expect(res.body.goal).toContain('build a parser for csv in python');
      expect(res.body.constraints.length).toBeGreaterThan(0);
      expect(res.body.expectedFormat.length).toBeGreaterThan(0);
      expect(res.body.edgeCases.length).toBeGreaterThan(0);
      expect(res.body.enhancedPrompt).toContain('## Goal');
      expect(res.body.enhancedPrompt).toContain('## Constraints');
      expect(res.body.enhancedPrompt).toContain('## Expected Format');
      expect(res.body.enhancedPrompt).toContain('## Edge Cases');
      expect(res.body.task.subType).toBe('code');
    });
  });

  describe('POST /api/prompts/summarize', () => {
    it('preserves key facts, equations, constraints, and code symbols in deterministic fallback', async () => {
      const res = await request(app, 'POST', '/api/prompts/summarize', {
        token: dashToken,
        body: {
          turns: [
            {
              role: 'user',
              content: 'Solve $y(0) = 2$ for dy/dx = x/y. You must keep the domain explicit and inspect `server/src/app.ts`.',
            },
            {
              role: 'assistant',
              content: 'Separating variables gives $$y^2 - x^2 = 4$$ with domain y > 0.',
            },
          ],
        },
      });
      expect(res.status).toBe(200);
      expect(res.body.method).toBe('deterministic');
      expect(res.body.summary).toContain('User asked:');
      expect(res.body.keyFacts).toEqual(
        expect.arrayContaining([
          expect.stringContaining('$y(0) = 2$'),
          expect.stringContaining('$$y^2 - x^2 = 4$$'),
          expect.stringContaining('`server/src/app.ts`'),
        ]),
      );
    });
  });

  describe('POST /api/prompts/vision-transcribe', () => {
    it('gracefully signals direct-vision fallback when no vision model key is configured', async () => {
      const res = await request(app, 'POST', '/api/prompts/vision-transcribe', {
        token: dashToken,
        body: {
          images: ['data:image/png;base64,iVBORw0KGgo='],
          userPrompt: 'Solve the integral on this whiteboard',
          surface: 'school',
          tutor: 'mathgpt',
          scanMode: true,
        },
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        transcription: null,
        imageCount: 1,
        hasUnclearSpans: false,
        fallbackToDirectVision: true,
      });
    });
  });
});
