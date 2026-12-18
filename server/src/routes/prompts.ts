import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  classifyPromptTask,
  enhanceUserPrompt,
  summarizeConversationContext,
  transcribeImagesForReasoning,
} from '../services/prompt-processor.js';
import {
  detectSinhala,
  translateSinhalaToEnglish,
} from '../services/sinhala-language.js';

export const promptsRouter = Router();

const DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const PRIVATE_HOST_RE = /^(?:localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|\[?::1\]?|0\.0\.0\.0)$/i;

function isSafeVisionImageUri(value: string): boolean {
  if (value.length === 0 || value.length > 5_000_000) return false;
  if (DATA_IMAGE_RE.test(value)) return true;
  if (!value.startsWith('https://')) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !PRIVATE_HOST_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

const enhanceSchema = z.object({
  prompt: z.string().trim().min(1).max(32_000),
  surface: z.enum(['playground', 'school']).optional(),
  tutor: z.enum(['mathgpt', 'physicsgpt', 'chemgpt']).nullable().optional(),
  mode: z.enum(['llm', 'template']).optional(),
  hasImages: z.boolean().optional(),
}).strict();

const summarizeSchema = z.object({
  turns: z.array(z.object({
    role: z.enum(['user', 'assistant', 'system']),
    content: z.string().max(32_000),
  })).min(1).max(200),
  previousSummary: z.string().max(8_000).optional(),
}).strict();

const classifySchema = z.object({
  prompt: z.string().max(32_000),
  surface: z.enum(['playground', 'school']).optional(),
  hasImages: z.boolean().optional(),
}).strict();

const visionTranscribeSchema = z.object({
  images: z.array(z.string().refine(isSafeVisionImageUri, 'Invalid image URI')).min(1).max(5),
  userPrompt: z.string().max(4_000).optional(),
  surface: z.enum(['playground', 'school']).optional(),
  tutor: z.enum(['mathgpt', 'physicsgpt', 'chemgpt']).nullable().optional(),
  scanMode: z.boolean().optional(),
}).strict();

const detectSinhalaSchema = z.object({
  text: z.string().max(32_000),
  allowModelFallback: z.boolean().optional(),
}).strict();

const translateSiEnSchema = z.object({
  text: z.string().trim().min(1).max(32_000),
  tone: z.enum(['literal', 'formal', 'natural']).optional(),
  glossary: z.array(z.object({
    term: z.string().trim().min(1).max(200),
    translation: z.string().trim().min(1).max(200),
  }).strict()).max(50).optional(),
  backTranslate: z.boolean().optional(),
  preferSpecialist: z.boolean().optional(),
}).strict();

promptsRouter.post('/classify', (req: Request, res: Response) => {
  const parsed = classifySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'Invalid classification payload' } });
    return;
  }
  const task = classifyPromptTask(parsed.data.prompt, {
    surface: parsed.data.surface,
    hasImages: parsed.data.hasImages,
  });
  res.json(task);
});

promptsRouter.post('/enhance', async (req: Request, res: Response) => {
  const parsed = enhanceSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'Invalid prompt enhancement payload' } });
    return;
  }
  try {
    const result = await enhanceUserPrompt(parsed.data);
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: { message: err instanceof Error ? err.message : 'Prompt enhancement failed' },
    });
  }
});

promptsRouter.post('/summarize', async (req: Request, res: Response) => {
  const parsed = summarizeSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'Invalid context summary payload' } });
    return;
  }
  try {
    const result = await summarizeConversationContext(
      parsed.data.turns,
      parsed.data.previousSummary,
    );
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: { message: err instanceof Error ? err.message : 'Context summarization failed' },
    });
  }
});

promptsRouter.post('/vision-transcribe', async (req: Request, res: Response) => {
  const parsed = visionTranscribeSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'Invalid vision transcription payload' } });
    return;
  }
  try {
    const result = await transcribeImagesForReasoning(parsed.data);
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: { message: err instanceof Error ? err.message : 'Vision transcription failed' },
    });
  }
});

promptsRouter.post('/detect-sinhala', async (req: Request, res: Response) => {
  const parsed = detectSinhalaSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'Invalid Sinhala language detection payload' } });
    return;
  }
  try {
    const result = await detectSinhala(parsed.data.text, {
      allowModelFallback: parsed.data.allowModelFallback,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: { message: err instanceof Error ? err.message : 'Sinhala language detection failed' },
    });
  }
});

promptsRouter.post('/translate-si-en', async (req: Request, res: Response) => {
  const parsed = translateSiEnSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'Invalid Sinhala-to-English translation payload' } });
    return;
  }
  try {
    const result = await translateSinhalaToEnglish(parsed.data);
    res.json(result);
  } catch (err) {
    const status = typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : 500;
    res.status(status).json({
      error: { message: err instanceof Error ? err.message : 'Sinhala-to-English translation failed' },
    });
  }
});
