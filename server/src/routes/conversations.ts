import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';

// Playground conversation storage, mounted under /api/conversations behind the
// dashboard session gate like every other admin route. The Playground page is
// the only client: it lists conversations in its sidebar (summaries, no
// bodies), loads one when you switch to it, and PUTs the whole transcript back
// after each completed exchange.
//
// The transcript is stored as the client's own ChatMessage[] — `meta` routing
// info and `reasoning` included — so a restored conversation renders exactly
// like the live one. Validation is therefore shape-checking, not
// normalisation: unknown keys are stripped, everything the page draws survives.

export const conversationsRouter = Router();

const MAX_TITLE_LEN = 200;
// A conversation is prose plus, occasionally, inlined image data URIs. 2 MB of
// serialised JSON is far more than any readable chat and still small enough to
// hand back on every switch without thinking about it. Over that we refuse the
// write rather than silently truncating someone's history.
export const MAX_MESSAGES_BYTES = 2 * 1024 * 1024;

// Mirrors the client's ChatMessage. Kept permissive on `content` (an empty
// assistant bubble is legitimate mid-fusion) and strict on `role`, which is the
// one field the renderer branches on.
const metaSchema = z.object({
  platform: z.string().optional(),
  model: z.string().optional(),
  latency: z.number().optional(),
  fallbackAttempts: z.number().optional(),
  fusionPanel: z.array(z.object({
    platform: z.string(),
    model: z.string(),
    status: z.enum(['ok', 'failed']).optional(),
    content: z.string().optional(),
    error: z.string().optional(),
  })).optional(),
  fusionJudge: z.object({ platform: z.string(), model: z.string() }).nullable().optional(),
  // Playground "Search the web" (#1174): the engine that ran and the sources
  // shown under the answer, so a reloaded chat keeps its citations.
  webSearch: z.object({
    engine: z.string().max(200).optional(),
    latency: z.number().optional(),
    sources: z.array(z.object({ title: z.string().max(1000), url: z.string().max(4000) })).max(50).optional(),
  }).optional(),
  promptProcessing: z.object({
    taskProfile: z.string().max(80).optional(),
    subType: z.string().max(80).optional(),
    intent: z.string().max(80).optional(),
    enhanced: z.boolean().optional(),
    enhancedPrompt: z.string().max(32_000).optional(),
    contextTrimmed: z.boolean().optional(),
    intentFramed: z.boolean().optional(),
    verifiedByFusion: z.boolean().optional(),
    hardReasons: z.array(z.string().max(120)).max(8).optional(),
    visionTwoStage: z.boolean().optional(),
    visionModel: z.string().max(200).optional(),
    visionTranscription: z.string().max(32_000).optional(),
    visionScanMode: z.boolean().optional(),
    visionHighDetail: z.boolean().optional(),
    sinhalaDetected: z.boolean().optional(),
    sinhalaScript: z.enum(['Sinhala', 'Latin', 'Mixed', 'Unknown']).optional(),
    sinhalaConfidence: z.number().min(0).max(1).optional(),
    sinhalaDetectionMethod: z.enum(['local', 'model']).optional(),
    sinhalaAutoReply: z.boolean().optional(),
    translationMode: z.boolean().optional(),
    translationTone: z.enum(['literal', 'formal', 'natural']).optional(),
    translationMethod: z.enum(['specialist', 'llm']).optional(),
    translationSpecialist: z.string().max(200).optional(),
    translationPreservedStructure: z.boolean().optional(),
    translationGlossaryCount: z.number().int().min(0).max(50).optional(),
    backTranslation: z.string().max(32_000).optional(),
    backTranslationModel: z.string().max(200).optional(),
  }).optional(),
});

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  images: z.array(z.string()).optional(),
  visionTranscription: z.string().max(32_000).optional(),
  isError: z.boolean().optional(),
  reasoning: z.string().optional(),
  meta: metaSchema.optional(),
});
// `streaming: true` is deliberately absent above (and so stripped): a stored
// message is finished by definition, and persisting the flag would restore a
// transcript stuck mid-answer.

const messagesSchema = z.array(messageSchema);

// 'auto', 'fusion', or a canonical model id — whatever the picker held. Not
// enumerated: the catalog changes under us, and a conversation pinned to a
// model that has since gone away should still load.
const modelSchema = z.string().max(200).nullable();
const systemPromptSchema = z.string().max(32_000).nullable();

const cloudIdSchema = z.string().trim().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const surfaceSchema = z.enum(['playground', 'school']);
const tutorSchema = z.enum(['mathgpt', 'physicsgpt', 'chemgpt']).nullable();

const createSchema = z.object({
  cloudId: cloudIdSchema.optional(),
  surface: surfaceSchema.optional(),
  tutor: tutorSchema.optional(),
  title: z.string().max(MAX_TITLE_LEN).optional(),
  messages: messagesSchema.optional(),
  model: modelSchema.optional(),
  systemPrompt: systemPromptSchema.optional(),
  createdAt: z.number().int().nonnegative().optional(),
  updatedAt: z.number().int().nonnegative().optional(),
}).strict();

// PUT is a full upsert of the mutable state: every field the page owns, written
// in one statement. Fields left out keep their stored value, so a rename does
// not have to re-send the transcript (and cannot race one away).
const updateSchema = z.object({
  cloudId: cloudIdSchema.optional(),
  surface: surfaceSchema.optional(),
  tutor: tutorSchema.optional(),
  title: z.string().max(MAX_TITLE_LEN).optional(),
  messages: messagesSchema.optional(),
  model: modelSchema.optional(),
  systemPrompt: systemPromptSchema.optional(),
  updatedAt: z.number().int().nonnegative().optional(),
}).strict();

type ConversationSurface = z.infer<typeof surfaceSchema>;
type ConversationTutor = 'mathgpt' | 'physicsgpt' | 'chemgpt';

interface ConversationRow {
  id: number;
  cloud_id: string | null;
  surface: string | null;
  tutor: string | null;
  title: string;
  messages_json: string;
  model: string | null;
  system_prompt: string | null;
  created_at_ms: number;
  updated_at_ms: number;
}

interface SummaryRow {
  id: number;
  cloud_id: string | null;
  surface: string | null;
  tutor: string | null;
  title: string;
  model: string | null;
  message_count: number | null;
  created_at_ms: number;
  updated_at_ms: number;
}

function normalizeSurface(value: string | null | undefined): ConversationSurface {
  return value === 'school' ? 'school' : 'playground';
}

function normalizeTutor(value: string | null | undefined): ConversationTutor | null {
  if (value === 'mathgpt' || value === 'physicsgpt' || value === 'chemgpt') return value;
  return null;
}

function parseSurfaceQuery(req: Request, res: Response): ConversationSurface | undefined | null {
  const raw = req.query.surface;
  if (raw === undefined) return undefined;
  const parsed = surfaceSchema.safeParse(raw);
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'Invalid conversation surface' } });
    return null;
  }
  return parsed.data;
}

function toJson(row: ConversationRow) {
  return {
    id: row.id,
    cloudId: row.cloud_id ?? null,
    surface: normalizeSurface(row.surface),
    tutor: normalizeTutor(row.tutor),
    title: row.title,
    // Stored JSON is only ever written from a validated array, so a parse
    // failure means the row was corrupted outside this router: hand back an
    // empty transcript rather than 500-ing the whole sidebar.
    messages: parseMessages(row.messages_json),
    model: row.model,
    systemPrompt: row.system_prompt,
    createdAt: row.created_at_ms,
    updatedAt: row.updated_at_ms,
  };
}

function parseMessages(json: string): unknown[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getConversation(id: number): ConversationRow | undefined {
  return getDb()
    .prepare('SELECT * FROM playground_conversations WHERE id = ?')
    .get(id) as ConversationRow | undefined;
}

function parseId(req: Request, res: Response): number | null {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: { message: 'Invalid conversation id' } });
    return null;
  }
  return id;
}

function notFound(res: Response): void {
  res.status(404).json({ error: { message: 'Conversation not found' } });
}

/**
 * Serialise a validated transcript, refusing anything past the storage cap.
 * Returns null after answering with a 413 so callers can `return` on it.
 */
function serialiseMessages(messages: unknown[], res: Response): string | null {
  const json = JSON.stringify(messages);
  const bytes = Buffer.byteLength(json, 'utf8');
  if (bytes > MAX_MESSAGES_BYTES) {
    res.status(413).json({
      error: {
        message:
          `Conversation is too large to save (${Math.round(bytes / 1024)} KB; the limit is ` +
          `${Math.round(MAX_MESSAGES_BYTES / 1024)} KB). Start a new conversation to keep going.`,
        type: 'conversation_too_large',
      },
    });
    return null;
  }
  return json;
}

// Summaries for the sidebar: no message bodies cross the wire, so the list stays
// small no matter how long the conversations are. json_array_length reads the
// count straight out of the stored blob (SQLite's JSON1, present in both the
// better-sqlite3 and node:sqlite drivers) instead of parsing every transcript.
conversationsRouter.get('/', (req: Request, res: Response) => {
  const surface = parseSurfaceQuery(req, res);
  if (surface === null) return;

  const baseSelect = `
    SELECT id,
           cloud_id,
           surface,
           tutor,
           title,
           model,
           json_array_length(messages_json) AS message_count,
           created_at_ms,
           updated_at_ms
      FROM playground_conversations
  `;
  const rows = surface
    ? (getDb().prepare(`
        ${baseSelect}
        WHERE surface = ?
        ORDER BY updated_at_ms DESC, id DESC
      `).all(surface) as SummaryRow[])
    : (getDb().prepare(`
        ${baseSelect}
        ORDER BY updated_at_ms DESC, id DESC
      `).all() as SummaryRow[]);

  res.json(rows.map(row => ({
    id: row.id,
    cloudId: row.cloud_id ?? null,
    surface: normalizeSurface(row.surface),
    tutor: normalizeTutor(row.tutor),
    title: row.title,
    model: row.model,
    messageCount: row.message_count ?? 0,
    createdAt: row.created_at_ms,
    updatedAt: row.updated_at_ms,
  })));
});

conversationsRouter.get('/:id', (req: Request, res: Response) => {
  const id = parseId(req, res);
  if (id === null) return;
  const surface = parseSurfaceQuery(req, res);
  if (surface === null) return;
  const row = getConversation(id);
  if (!row) return notFound(res);
  if (surface && normalizeSurface(row.surface) !== surface) return notFound(res);
  res.json(toJson(row));
});

conversationsRouter.post('/', (req: Request, res: Response) => {
  const parsed = createSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'Invalid conversation' } });
    return;
  }
  const messagesJson = serialiseMessages(parsed.data.messages ?? [], res);
  if (messagesJson === null) return;

  const db = getDb();
  const cloudId = parsed.data.cloudId ?? crypto.randomUUID();
  const existingByCloudId = db.prepare('SELECT id FROM playground_conversations WHERE cloud_id = ?').get(cloudId) as { id: number } | undefined;
  if (existingByCloudId) {
    res.status(200).json(toJson(getConversation(existingByCloudId.id)!));
    return;
  }

  const surface = parsed.data.surface ?? 'playground';
  const tutor = surface === 'school' ? (parsed.data.tutor ?? null) : null;
  const now = Date.now();
  const createdAtMs = parsed.data.createdAt ?? now;
  const updatedAtMs = parsed.data.updatedAt ?? createdAtMs;
  const info = db.prepare(`
    INSERT INTO playground_conversations
      (cloud_id, surface, tutor, title, messages_json, model, system_prompt, created_at_ms, updated_at_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    cloudId,
    surface,
    tutor,
    parsed.data.title ?? '',
    messagesJson,
    parsed.data.model ?? null,
    parsed.data.systemPrompt ?? null,
    createdAtMs,
    updatedAtMs,
  );
  res.status(201).json(toJson(getConversation(Number(info.lastInsertRowid))!));
});

conversationsRouter.put('/:id', (req: Request, res: Response) => {
  const id = parseId(req, res);
  if (id === null) return;
  const parsed = updateSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: { message: 'Invalid conversation update' } });
    return;
  }
  const row = getConversation(id);
  if (!row) return notFound(res);

  const { cloudId, surface, tutor, title, messages, model, systemPrompt, updatedAt } = parsed.data;
  const messagesJson = messages === undefined
    ? row.messages_json
    : serialiseMessages(messages, res);
  if (messagesJson === null) return;

  const nextSurface = surface ?? normalizeSurface(row.surface);
  const nextTutor = nextSurface === 'school'
    ? (tutor === undefined ? normalizeTutor(row.tutor) : tutor)
    : null;

  // One statement for the whole conversation: title, transcript, model and
  // system prompt always move together, so a save can never leave a row half
  // updated (the transcript of one exchange under the title of another).
  getDb().prepare(`
    UPDATE playground_conversations
       SET cloud_id = COALESCE(?, cloud_id),
           surface = ?,
           tutor = ?,
           title = ?,
           messages_json = ?,
           model = ?,
           system_prompt = ?,
           updated_at_ms = ?
     WHERE id = ?
  `).run(
    cloudId ?? null,
    nextSurface,
    nextTutor,
    title ?? row.title,
    messagesJson,
    model === undefined ? row.model : model,
    systemPrompt === undefined ? row.system_prompt : systemPrompt,
    updatedAt ?? Date.now(),
    id,
  );
  res.json(toJson(getConversation(id)!));
});

conversationsRouter.delete('/:id', (req: Request, res: Response) => {
  const id = parseId(req, res);
  if (id === null) return;
  const info = getDb().prepare('DELETE FROM playground_conversations WHERE id = ?').run(id);
  if (info.changes === 0) return notFound(res);
  res.json({ success: true });
});
