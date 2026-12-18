// Filtering helpers for the Fusion panel model picker (issue #872).
// The explicit panel can list hundreds of models once several providers are
// connected, so it needs a search box plus a provider filter instead of an
// unscrollable wall of rows. Pure functions so the UI stays thin and the
// matching rules are unit-testable.

import type { ModelOption } from './model-groups'

/**
 * Match a model option against a free-text query (case-insensitive substring
 * over name, canonical id, and every provider name) and an optional provider
 * filter. A null/empty provider means "all providers".
 */
export function filterFusionModels(
  options: ModelOption[],
  query: string,
  provider: string | null,
): ModelOption[] {
  const q = query.trim().toLowerCase()
  return options.filter(o => {
    if (provider && !(o.platform === provider || o.platforms.includes(provider))) {
      return false
    }
    if (!q) return true
    const haystack = `${o.label} ${o.value} ${o.platform} ${o.platforms.join(' ')}`.toLowerCase()
    return haystack.includes(q)
  })
}

/** Distinct provider names across the options, sorted for a stable Select list. */
export function fusionProviders(options: ModelOption[]): string[] {
  const seen = new Set<string>()
  for (const o of options) {
    seen.add(o.platform)
    for (const p of o.platforms) seen.add(p)
  }
  return [...seen].sort((a, b) => a.localeCompare(b))
}

export interface FusionTraceEntry {
  platform: string
  model: string
  status?: 'ok' | 'failed'
  content?: string
  error?: string
}

const TRANSIENT_PANEL_FAILURE_RE =
  /\b(400|404|408|409|425|429|500|502|503|504)\b|too many requests|rate[- ]limit|bad request|no worker|unavailable|overloaded|capacity|aborted|timeout|timed out|busy|retry later|unknown model|not known|empty response|econn|socket|network|fetch failed/i

/**
 * True when a failed Fusion panel slot reflects a transient/slot-level error
 * (429, 503, 400, timeout, aborted, empty no-response, etc.) rather than a
 * unique non-transient failure.
 */
export function isTransientPanelFailure(entry: FusionTraceEntry): boolean {
  if (entry.status !== 'failed') return false
  const err = entry.error?.trim() ?? ''
  if (!err) return true
  return TRANSIENT_PANEL_FAILURE_RE.test(err)
}

export interface PartitionedFusionTrace<T extends FusionTraceEntry> {
  visible: T[]
  collapsedTransient: T[]
}

/**
 * Partition Fusion panel trace entries so transient failed slots are hidden
 * behind a collapsed disclosure whenever the panel has successful responses or
 * a final answer is streaming/succeeded, while still surfacing errors directly
 * when a request fails with no answer.
 */
export function partitionFusionTracePanel<T extends FusionTraceEntry>(
  panel: readonly T[],
  opts: { answerStarted?: boolean; streaming?: boolean } = {},
): PartitionedFusionTrace<T> {
  const hasOk = panel.some(p => p.status !== 'failed')
  const shouldHideTransient = Boolean(opts.answerStarted || opts.streaming || hasOk)
  if (!shouldHideTransient) {
    return { visible: [...panel], collapsedTransient: [] }
  }
  const visible: T[] = []
  const collapsedTransient: T[] = []
  for (const entry of panel) {
    if (isTransientPanelFailure(entry)) {
      collapsedTransient.push(entry)
    } else {
      visible.push(entry)
    }
  }
  return { visible, collapsedTransient }
}

