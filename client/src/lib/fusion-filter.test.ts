import { describe, expect, it } from 'vitest'
import {
  filterFusionModels,
  fusionProviders,
  isTransientPanelFailure,
  partitionFusionTracePanel,
  type FusionTraceEntry,
} from './fusion-filter'
import type { ModelOption } from './model-groups'

const opt = (value: string, label: string, platform: string, platforms: string[] = [platform]): ModelOption => ({
  value,
  label,
  platform,
  platforms,
  providerCount: platforms.length,
  sizeTier: 3,
  intelligenceRank: 50,
})

const options: ModelOption[] = [
  opt('gpt-4.1', 'GPT-4.1', 'OpenAI', ['OpenAI']),
  opt('claude-sonnet-4', 'Claude Sonnet 4', 'Anthropic', ['Anthropic']),
  opt('deepseek-v3', 'DeepSeek V3', 'DeepSeek', ['DeepSeek', 'NVIDIA']),
]

describe('filterFusionModels (#872)', () => {
  it('keeps everything when query and provider are empty', () => {
    expect(filterFusionModels(options, '', null)).toHaveLength(3)
  })

  it('matches a case-insensitive substring on the display name', () => {
    expect(filterFusionModels(options, 'claude', null).map(o => o.value)).toEqual(['claude-sonnet-4'])
  })

  it('matches on the canonical id', () => {
    expect(filterFusionModels(options, 'deepseek-v3', null).map(o => o.value)).toEqual(['deepseek-v3'])
  })

  it('filters to a single provider', () => {
    expect(filterFusionModels(options, '', 'OpenAI').map(o => o.value)).toEqual(['gpt-4.1'])
  })

  it('keeps multi-provider rows when any listed provider matches', () => {
    expect(filterFusionModels(options, '', 'NVIDIA').map(o => o.value)).toEqual(['deepseek-v3'])
  })

  it('combines query and provider filters', () => {
    expect(filterFusionModels(options, 'v3', 'DeepSeek').map(o => o.value)).toEqual(['deepseek-v3'])
    expect(filterFusionModels(options, 'claude', 'OpenAI')).toHaveLength(0)
  })

  it('trims the query', () => {
    expect(filterFusionModels(options, '  sonnet  ', null).map(o => o.value)).toEqual(['claude-sonnet-4'])
  })
})

describe('fusionProviders (#872)', () => {
  it('collects and sorts every distinct provider name', () => {
    expect(fusionProviders(options)).toEqual(['Anthropic', 'DeepSeek', 'NVIDIA', 'OpenAI'])
  })
})

describe('partitionFusionTracePanel', () => {
  const samplePanel: FusionTraceEntry[] = [
    { platform: 'aihorde', model: 'koboldcpp/gemma-4-31B-it-heretic', status: 'failed', error: 'AI Horde API error 503: No worker is currently serving the model' },
    { platform: 'ovh', model: 'Qwen3.8-27B', status: 'failed', error: 'OVH AI Endpoints API error 400: Bad Request' },
    { platform: 'ovh', model: 'Qwen3.6-27B', status: 'failed', error: 'OVH AI Endpoints API error 429: Too Many Requests' },
    { platform: 'ovh', model: 'gpt-oss-120b', status: 'ok', content: 'Solution steps...' },
    { platform: 'ovh', model: 'Meta-Llama-3_3-70B-Instruct', status: 'ok', content: 'Slope field...' },
  ]

  it('recognizes transient 429/503/400/timeout/aborted/empty slot failures', () => {
    expect(isTransientPanelFailure({ platform: 'ovh', model: 'qwen', status: 'failed', error: 'OVH AI Endpoints API error 400: Bad Request' })).toBe(true)
    expect(isTransientPanelFailure({ platform: 'ovh', model: 'qwen', status: 'failed', error: 'OVH AI Endpoints API error 429: Too Many Requests' })).toBe(true)
    expect(isTransientPanelFailure({ platform: 'aihorde', model: 'gemma', status: 'failed', error: 'AI Horde API error 503: No worker' })).toBe(true)
    expect(isTransientPanelFailure({ platform: 'kilo', model: 'nemotron', status: 'failed', error: 'The operation was aborted' })).toBe(true)
    expect(isTransientPanelFailure({ platform: 'kilo', model: 'x', status: 'failed', error: '' })).toBe(true)
    expect(isTransientPanelFailure({ platform: 'ovh', model: 'gpt-oss-120b', status: 'ok', content: 'hi' })).toBe(false)
  })

  it('hides transient 429/503/400 failed slots from visible list when an answer succeeds', () => {
    const { visible, collapsedTransient } = partitionFusionTracePanel(samplePanel, { answerStarted: true, streaming: false })
    expect(visible.map(p => p.model)).toEqual(['gpt-oss-120b', 'Meta-Llama-3_3-70B-Instruct'])
    expect(collapsedTransient.map(p => p.model)).toEqual(['koboldcpp/gemma-4-31B-it-heretic', 'Qwen3.8-27B', 'Qwen3.6-27B'])
  })

  it('keeps transient failed slots out of the live list while streaming', () => {
    const onlyFailedSoFar = samplePanel.slice(0, 3)
    const { visible, collapsedTransient } = partitionFusionTracePanel(onlyFailedSoFar, { answerStarted: false, streaming: true })
    expect(visible).toEqual([])
    expect(collapsedTransient).toHaveLength(3)
  })

  it('shows failed entries directly when streaming ended without an answer or any ok entry', () => {
    const onlyFailed = samplePanel.slice(0, 3)
    const { visible, collapsedTransient } = partitionFusionTracePanel(onlyFailed, { answerStarted: false, streaming: false })
    expect(visible).toHaveLength(3)
    expect(collapsedTransient).toEqual([])
  })
})

