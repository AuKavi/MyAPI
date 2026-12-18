import type { ChatMessage, ConversationSurface, ConversationTutor } from './playground-conversations'
import type { ContextSummaryState } from './prompt-processing'

export interface BackgroundChatRun {
  runId: number
  surface: ConversationSurface
  conversationId: number | null
  title: string
  createPromise: Promise<number | null> | null
  messages: ChatMessage[]
  loading: boolean
  abortController: AbortController
  model: string
  systemPrompt: string
  tutor: ConversationTutor | null
  contextSummary: ContextSummaryState | null
  finishedWhileUnmounted: boolean
  mounted: boolean
}

type RunListener = (run: BackgroundChatRun | null) => void

let nextRunId = 1

const runs: Record<ConversationSurface, BackgroundChatRun | null> = {
  playground: null,
  school: null,
}

const listeners: Record<ConversationSurface, Set<RunListener>> = {
  playground: new Set(),
  school: new Set(),
}

const deletingIds: Record<ConversationSurface, Set<number>> = {
  playground: new Set(),
  school: new Set(),
}

function notify(surface: ConversationSurface): void {
  const snapshot = runs[surface] ? { ...runs[surface]! } : null
  for (const listener of listeners[surface]) {
    listener(snapshot)
  }
}

export function markConversationDeleting(surface: ConversationSurface, id: number): void {
  deletingIds[surface].add(id)
}

export function unmarkConversationDeleting(surface: ConversationSurface, id: number): void {
  deletingIds[surface].delete(id)
}

export function isConversationDeleting(surface: ConversationSurface, id: number): boolean {
  return deletingIds[surface].has(id)
}

export function getBackgroundRun(surface: ConversationSurface): BackgroundChatRun | null {
  return runs[surface]
}

/**
 * Returns the current run if it is still streaming or finished while the page
 * was unmounted (so a returning tab immediately renders the live or completed
 * exchange without flashing an empty screen).
 */
export function peekRestorableBackgroundRun(surface: ConversationSurface): BackgroundChatRun | null {
  const run = runs[surface]
  if (!run) return null
  if (run.loading || run.finishedWhileUnmounted) return run
  return null
}

/**
 * Subscribes a mounted Playground/School page to background run updates.
 * Leaving the page (unmount) intentionally keeps an in-flight stream alive so
 * switching tabs never cancels generation.
 */
export function attachBackgroundRun(
  surface: ConversationSurface,
  listener: RunListener,
): { run: BackgroundChatRun | null; detach: () => void } {
  listeners[surface].add(listener)

  const current = runs[surface]
  let restored: BackgroundChatRun | null = null
  if (current && (current.loading || current.finishedWhileUnmounted)) {
    current.mounted = true
    if (current.finishedWhileUnmounted) {
      queueMicrotask(() => {
        if (runs[surface] === current && current.mounted) {
          current.finishedWhileUnmounted = false
        }
      })
    }
    restored = { ...current }
  } else if (current) {
    runs[surface] = null
  }

  const detach = () => {
    listeners[surface].delete(listener)
    const active = runs[surface]
    if (!active) return
    if (listeners[surface].size === 0) {
      active.mounted = false
      if (!active.loading && !active.finishedWhileUnmounted) {
        runs[surface] = null
      }
    }
  }

  return { run: restored, detach }
}

export function startBackgroundRun(params: {
  surface: ConversationSurface
  conversationId: number | null
  title: string
  createPromise: Promise<number | null> | null
  messages: ChatMessage[]
  model: string
  systemPrompt: string
  tutor: ConversationTutor | null
  contextSummary: ContextSummaryState | null
}): { runId: number; signal: AbortSignal } {
  const prev = runs[params.surface]
  if (prev) {
    prev.abortController.abort()
  }

  const runId = nextRunId++
  const abortController = new AbortController()

  runs[params.surface] = {
    runId,
    surface: params.surface,
    conversationId: params.conversationId,
    title: params.title,
    createPromise: params.createPromise,
    messages: params.messages,
    loading: true,
    abortController,
    model: params.model,
    systemPrompt: params.systemPrompt,
    tutor: params.tutor,
    contextSummary: params.contextSummary,
    finishedWhileUnmounted: false,
    mounted: listeners[params.surface].size > 0,
  }
  notify(params.surface)
  return { runId, signal: abortController.signal }
}

export function isBackgroundRunCurrent(surface: ConversationSurface, runId: number): boolean {
  const run = runs[surface]
  return Boolean(run && run.runId === runId && !run.abortController.signal.aborted)
}

export function updateBackgroundRunMessages(
  surface: ConversationSurface,
  runId: number,
  messages: ChatMessage[],
): void {
  const run = runs[surface]
  if (!run || run.runId !== runId || run.abortController.signal.aborted) return
  run.messages = messages
  notify(surface)
}

export function updateBackgroundRunConversation(
  surface: ConversationSurface,
  runId: number,
  patch: {
    conversationId?: number | null
    title?: string
    createPromise?: Promise<number | null> | null
  },
): void {
  const run = runs[surface]
  if (!run || run.runId !== runId) return
  if (patch.conversationId !== undefined) run.conversationId = patch.conversationId
  if (patch.title !== undefined) run.title = patch.title
  if (patch.createPromise !== undefined) run.createPromise = patch.createPromise
  notify(surface)
}

export function updateActiveRunTitle(
  surface: ConversationSurface,
  conversationId: number,
  title: string,
): void {
  const run = runs[surface]
  if (!run || run.conversationId !== conversationId) return
  run.title = title
  notify(surface)
}

export function updateBackgroundRunContextSummary(
  surface: ConversationSurface,
  runId: number,
  summary: ContextSummaryState | null,
): void {
  const run = runs[surface]
  if (!run || run.runId !== runId) return
  run.contextSummary = summary
  notify(surface)
}

export function finishBackgroundRun(surface: ConversationSurface, runId: number): void {
  const run = runs[surface]
  if (!run || run.runId !== runId) return
  run.loading = false
  if (!run.mounted) {
    run.finishedWhileUnmounted = true
  }
  notify(surface)
}

export function abortBackgroundRun(surface: ConversationSurface): void {
  const run = runs[surface]
  if (!run) return
  run.abortController.abort()
  runs[surface] = null
  notify(surface)
}
