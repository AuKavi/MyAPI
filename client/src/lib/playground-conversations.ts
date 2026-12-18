// Saved Playground conversations: the shapes the transcript is stored in, the
// pure helpers the sidebar renders with, and thin wrappers over
// /api/conversations.
//
// Everything derivable (the auto-title, the relative time, what is safe to
// persist) lives here as a plain function so it can be unit-tested without a
// component — the page below only wires it up.

// Relative, not the `@/` alias: the unit tests run under the standalone
// vitest config, which does not carry the app's path aliases.
import { apiFetch } from './api'

export interface FusionPanelEntry {
  platform: string
  model: string
  status?: 'ok' | 'failed'
  content?: string
  error?: string
}

/**
 * One bubble in the Playground transcript. Persisted verbatim (minus
 * `streaming`, see `toStoredMessages`) so a restored conversation renders
 * identically to the live one: routing meta, reasoning and image thumbnails
 * included.
 */
export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  // Data URIs of the images attached to this turn: rendered as thumbnails in
  // the bubble and replayed as `image_url` parts on every follow-up request.
  images?: string[]
  // Verbatim Stage 1 Vision transcription of attached images so follow-up
  // turns can also reason over scanned text with text-only models.
  visionTranscription?: string
  // Request-level failure rendered as a distinct error bubble, not a fake
  // assistant reply.
  isError?: boolean
  // Ephemeral paused-keys metadata attached to a 429 rate-limit error bubble;
  // stripped before saving to /api/conversations (whose schema is strict).
  pauseInfo?: {
    pausedKeyCount?: number
    retryAtMs?: number | null
    allReturnSameMinute?: boolean
  }
  // Thinking tokens (`delta.reasoning_content`) accumulated separately from the
  // answer, shown as a collapsible aside above it.
  reasoning?: string
  // True while this bubble is still being filled in by an open stream. Never
  // stored — a saved message is finished by definition.
  streaming?: boolean
  meta?: {
    platform?: string
    model?: string
    latency?: number
    fallbackAttempts?: number
    // Fusion responses: the panel models (with their answers, for the
    // collapsible trace) and the judge that synthesized them (null when not
    // synthesized — single survivor / best_of). `fusionStreaming` is true while
    // panel/judge frames are still arriving.
    fusionPanel?: FusionPanelEntry[]
    fusionJudge?: { platform: string; model: string } | null
    fusionStreaming?: boolean
    // Set when the question was looked up on the web first (#1174).
    webSearch?: WebSearchMeta
    // Prompt processing telemetry: task profile, auto-structured prompt, intent understanding, context trimming, and two-stage vision.
    promptProcessing?: {
      taskProfile?: string
      subType?: string
      intent?: string
      intentFramed?: boolean
      verifiedByFusion?: boolean
      hardReasons?: string[]
      enhanced?: boolean
      enhancedPrompt?: string
      contextTrimmed?: boolean
      visionTwoStage?: boolean
      visionModel?: string
      visionTranscription?: string
      visionScanMode?: boolean
      visionHighDetail?: boolean
      sinhalaDetected?: boolean
      sinhalaScript?: 'Sinhala' | 'Latin' | 'Mixed' | 'Unknown'
      sinhalaConfidence?: number
      sinhalaDetectionMethod?: 'local' | 'model'
      sinhalaAutoReply?: boolean
      translationMode?: boolean
      translationTone?: 'literal' | 'formal' | 'natural'
      translationMethod?: 'specialist' | 'llm'
      translationSpecialist?: string
      translationPreservedStructure?: boolean
      translationGlossaryCount?: number
      backTranslation?: string
      backTranslationModel?: string
    }
  }
}

/** The web search an answer was grounded on: engine, timing, numbered sources. */
export interface WebSearchMeta {
  engine: string
  latency: number
  sources: { title: string; url: string }[]
}

export type ConversationSurface = 'playground' | 'school'
export type ConversationTutor = 'mathgpt' | 'physicsgpt' | 'chemgpt'

/** Sidebar row: enough to list a conversation, never its transcript. */
export interface ConversationSummary {
  id: number
  cloudId?: string | null
  surface: ConversationSurface
  tutor: ConversationTutor | null
  title: string
  model: string | null
  messageCount: number
  createdAt: number
  updatedAt: number
}

/** A conversation with its transcript, as returned by GET /:id. */
export interface Conversation extends Omit<ConversationSummary, 'messageCount'> {
  messages: ChatMessage[]
  systemPrompt: string | null
}

export interface ConversationPatch {
  cloudId?: string
  surface?: ConversationSurface
  tutor?: ConversationTutor | null
  title?: string
  messages?: ChatMessage[]
  model?: string | null
  systemPrompt?: string | null
  createdAt?: number
  updatedAt?: number
}

export function conversationsQueryKey(surface: ConversationSurface) {
  return ['conversations', surface] as const
}

/** localStorage key holding the conversation the Playground had open. */
export const ACTIVE_CONVERSATION_KEY = 'playground.conversationId'
/** localStorage key holding whether the conversation sidebar is expanded. */
export const SIDEBAR_OPEN_KEY = 'playground.sidebarOpen'

/** Roughly a sidebar row's worth of text. */
export const AUTO_TITLE_MAX = 40

/**
 * The title a conversation gets on its first save: the opening user message,
 * first line only, squeezed onto one row. Returns '' when there is nothing to
 * name it after yet — the caller then leaves the stored title empty, and the
 * next save gets another go at it.
 *
 * Only ever applied to a conversation with no title, so a rename sticks
 * permanently: once the title is non-empty nothing recomputes it.
 */
export function autoTitle(messages: ChatMessage[]): string {
  const first = messages.find(m => m.role === 'user')
  if (!first) return ''
  // Attachments are appended to the typed text as fenced blocks, so the first
  // line is the part the person actually wrote.
  const line = first.content.split('\n').map(s => s.trim()).find(Boolean) ?? ''
  const text = line.replace(/\s+/g, ' ').trim()
  if (text.length <= AUTO_TITLE_MAX) return text
  return `${text.slice(0, AUTO_TITLE_MAX - 1).trimEnd()}…`
}

/**
 * Drop the in-flight-only fields before a save. `streaming` marks a bubble the
 * reader is still filling in; storing it would restore a transcript frozen
 * mid-answer, and the same goes for the fusion trace's own streaming flag.
 */
export function toStoredMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.map(message => {
    const stored: ChatMessage = { ...message }
    delete stored.streaming
    delete stored.pauseInfo
    if (stored.meta && stored.meta.fusionStreaming !== undefined) {
      stored.meta = { ...stored.meta }
      delete stored.meta.fusionStreaming
    }
    return stored
  })
}

export type RelativeTimeKey = 'justNow' | 'minutesAgo' | 'hoursAgo' | 'daysAgo'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/**
 * Coarse "how long ago" for a sidebar row, as an i18n key plus its count —
 * formatting stays in the component so every locale writes its own phrasing.
 * Anything under a minute (a clock skewed into the future included) is "just
 * now"; beyond that it steps minutes → hours → days and stops, because a
 * conversation from last March does not need its own unit.
 */
export function relativeTime(timestamp: number, now: number = Date.now()): {
  key: RelativeTimeKey
  count: number
} {
  const elapsed = Math.max(0, now - timestamp)
  if (elapsed < MINUTE) return { key: 'justNow', count: 0 }
  if (elapsed < HOUR) return { key: 'minutesAgo', count: Math.floor(elapsed / MINUTE) }
  if (elapsed < DAY) return { key: 'hoursAgo', count: Math.floor(elapsed / HOUR) }
  return { key: 'daysAgo', count: Math.floor(elapsed / DAY) }
}

/** The stored active-conversation id, or null when there isn't a usable one. */
export function readActiveConversationId(): number | null {
  try {
    const raw = localStorage.getItem(ACTIVE_CONVERSATION_KEY)
    if (!raw) return null
    const id = Number(raw)
    return Number.isInteger(id) && id > 0 ? id : null
  } catch {
    return null
  }
}

export function writeActiveConversationId(id: number | null): void {
  try {
    if (id === null) localStorage.removeItem(ACTIVE_CONVERSATION_KEY)
    else localStorage.setItem(ACTIVE_CONVERSATION_KEY, String(id))
  } catch {
    // Private-mode / quota failures are not worth breaking a chat over.
  }
}

export interface ConversationCloudSyncHooks {
  onSaved?: (conversation: Conversation) => void | Promise<void>
  onDeleted?: (cloudId: string | null | undefined) => void | Promise<void>
}

let cloudSyncHooks: ConversationCloudSyncHooks | null = null

export function registerConversationSyncHooks(hooks: ConversationCloudSyncHooks | null): void {
  cloudSyncHooks = hooks
}

export function listConversations(surface?: ConversationSurface): Promise<ConversationSummary[]> {
  const path = surface
    ? `/api/conversations?surface=${encodeURIComponent(surface)}`
    : '/api/conversations'
  return apiFetch<ConversationSummary[]>(path)
}

export function getConversation(id: number, surface?: ConversationSurface): Promise<Conversation> {
  const path = surface
    ? `/api/conversations/${id}?surface=${encodeURIComponent(surface)}`
    : `/api/conversations/${id}`
  return apiFetch<Conversation>(path)
}

export async function createConversation(
  patch: ConversationPatch,
  options?: { skipCloudSync?: boolean },
): Promise<Conversation> {
  const created = await apiFetch<Conversation>('/api/conversations', {
    method: 'POST',
    body: JSON.stringify(patch),
  })
  if (!options?.skipCloudSync && cloudSyncHooks?.onSaved) {
    void cloudSyncHooks.onSaved(created)
  }
  return created
}

export async function updateConversation(
  id: number,
  patch: ConversationPatch,
  options?: { skipCloudSync?: boolean },
): Promise<Conversation> {
  const updated = await apiFetch<Conversation>(`/api/conversations/${id}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  })
  if (!options?.skipCloudSync && cloudSyncHooks?.onSaved) {
    void cloudSyncHooks.onSaved(updated)
  }
  return updated
}

export async function deleteConversation(
  id: number,
  cloudId?: string | null,
  options?: { skipCloudSync?: boolean },
): Promise<{ success: boolean }> {
  let resolvedCloudId = cloudId
  if (!options?.skipCloudSync && resolvedCloudId === undefined && cloudSyncHooks?.onDeleted) {
    try {
      const existing = await getConversation(id)
      resolvedCloudId = existing.cloudId
    } catch { /* ignore */ }
  }
  const res = await apiFetch<{ success: boolean }>(`/api/conversations/${id}`, { method: 'DELETE' })
  if (!options?.skipCloudSync && res?.success && resolvedCloudId && cloudSyncHooks?.onDeleted) {
    void cloudSyncHooks.onDeleted(resolvedCloudId)
  }
  return res
}
