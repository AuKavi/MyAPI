// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_PROMPT_PROCESSING_PREFS,
  PROMPT_PROCESSING_PREFS_KEY,
  SMART_CONTEXT_RECENT_COUNT,
  buildClientStructuredFallback,
  buildIntentClarifyingFrame,
  buildSmartContextMessages,
  buildVisionScaffoldingPrompt,
  classifyPromptIntentClient,
  classifyTaskProfile,
  composeUserContentWithVisionTranscript,
  readPromptProcessingPrefs,
  resolveTaskAwareRequestParams,
  shouldAutoStructurePrompt,
  shouldEscalateAutoToFusion,
  writePromptProcessingPrefs,
} from './prompt-processing'
import type { ChatMessage } from './playground-conversations'
import { DEFAULT_SAMPLING } from './playground-sampling'

describe('prompt-processing helpers', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('defaults all seven prompt & vision processing behaviors to enabled', () => {
    expect(DEFAULT_PROMPT_PROCESSING_PREFS).toEqual({
      autoStructurePrompt: true,
      taskAwareDefaults: true,
      smartContextTrimming: true,
      intentFraming: true,
      verifyHardPrompts: true,
      twoStageVision: true,
      visionScaffolding: true,
    })
    expect(readPromptProcessingPrefs()).toEqual(DEFAULT_PROMPT_PROCESSING_PREFS)
  })

  it('persists prefs safely and tolerates corrupt storage', () => {
    writePromptProcessingPrefs({
      autoStructurePrompt: false,
      taskAwareDefaults: true,
      smartContextTrimming: false,
      intentFraming: false,
      verifyHardPrompts: true,
      twoStageVision: false,
      visionScaffolding: true,
    })
    expect(readPromptProcessingPrefs()).toEqual({
      autoStructurePrompt: false,
      taskAwareDefaults: true,
      smartContextTrimming: false,
      intentFraming: false,
      verifyHardPrompts: true,
      twoStageVision: false,
      visionScaffolding: true,
    })

    localStorage.setItem(PROMPT_PROCESSING_PREFS_KEY, '{broken')
    expect(readPromptProcessingPrefs()).toEqual(DEFAULT_PROMPT_PROCESSING_PREFS)
  })

  it('applies low temperature + high reasoning for code/math/ocr/translation and keeps general chat untouched', () => {
    const codeParams = resolveTaskAwareRequestParams({
      prompt: 'Debug this TypeScript async function and add a unit test',
      surface: 'playground',
      sampling: DEFAULT_SAMPLING,
      reasoningChoice: { effort: 'medium', budgetOn: false, budget: 8192 },
      reasoningControl: { efforts: ['none', 'low', 'medium', 'high'] },
      hasExplicitReasoningPref: false,
      prefs: DEFAULT_PROMPT_PROCESSING_PREFS,
    })
    expect(codeParams.classification.subType).toBe('code')
    expect(codeParams.samplingParams.temperature).toBe(0.1)
    expect(codeParams.reasoningParams.reasoning_effort).toBe('high')
    expect(codeParams.appliedSampling).toBe(true)
    expect(codeParams.appliedReasoning).toBe(true)

    const creativeParams = resolveTaskAwareRequestParams({
      prompt: 'Brainstorm tagline ideas and write a creative short story opening',
      surface: 'playground',
      sampling: DEFAULT_SAMPLING,
      reasoningChoice: { effort: 'medium', budgetOn: false, budget: 8192 },
      reasoningControl: { efforts: ['none', 'low', 'medium', 'high'] },
      hasExplicitReasoningPref: false,
      prefs: DEFAULT_PROMPT_PROCESSING_PREFS,
    })
    expect(creativeParams.classification.subType).toBe('creative')
    expect(creativeParams.samplingParams.temperature).toBe(0.7)
    expect(creativeParams.samplingParams.top_p).toBe(0.9)
    expect(creativeParams.reasoningParams.reasoning_effort).toBe('medium')

    const generalParams = resolveTaskAwareRequestParams({
      prompt: 'Hello',
      surface: 'playground',
      sampling: DEFAULT_SAMPLING,
      reasoningChoice: { effort: 'medium', budgetOn: false, budget: 8192 },
      reasoningControl: { efforts: ['none', 'low', 'medium', 'high'] },
      hasExplicitReasoningPref: false,
      prefs: DEFAULT_PROMPT_PROCESSING_PREFS,
    })
    expect(generalParams.classification.profile).toBe('general')
    expect(generalParams.appliedSampling).toBe(false)
    expect(generalParams.appliedReasoning).toBe(false)
    expect(generalParams.samplingParams).toEqual({})
    expect(generalParams.reasoningParams.reasoning_effort).toBe('medium')
  })

  it('respects explicit user temperature and per-model reasoning overrides', () => {
    const manualSampling = {
      ...DEFAULT_SAMPLING,
      temperature: { enabled: true, value: 0.4 },
    }
    const resolved = resolveTaskAwareRequestParams({
      prompt: 'Solve dy/dx = x/y with y(0) = 2',
      surface: 'school',
      sampling: manualSampling,
      reasoningChoice: { effort: 'low', budgetOn: false, budget: 8192 },
      reasoningControl: { efforts: ['low', 'medium', 'high'] },
      hasExplicitReasoningPref: true,
      prefs: DEFAULT_PROMPT_PROCESSING_PREFS,
    })
    expect(resolved.samplingParams.temperature).toBe(0.4)
    expect(resolved.reasoningParams.reasoning_effort).toBe('low')
    expect(resolved.appliedSampling).toBe(false)
    expect(resolved.appliedReasoning).toBe(false)
  })

  it('auto-structures messy requests while skipping trivial greetings and already-structured prompts', () => {
    expect(shouldAutoStructurePrompt('Hello', { enabled: true })).toBe(false)
    expect(shouldAutoStructurePrompt('yes', { enabled: true })).toBe(false)
    expect(
      shouldAutoStructurePrompt('build a rate limiter in express without redis', { enabled: true }),
    ).toBe(true)
    expect(
      shouldAutoStructurePrompt('build a rate limiter in express without redis', {
        enabled: true,
        alreadyEnhanced: true,
      }),
    ).toBe(false)

    const structured = buildClientStructuredFallback(
      'Solve dy/dx = x/y with y(0) = 2 without approximations',
      { surface: 'school' },
    )
    expect(structured.enhancedPrompt).toContain('## Goal')
    expect(structured.enhancedPrompt).toContain('## Constraints')
    expect(structured.enhancedPrompt).toContain('## Expected Format')
    expect(structured.enhancedPrompt).toContain('## Edge Cases')
    expect(shouldAutoStructurePrompt(structured.enhancedPrompt, { enabled: true })).toBe(false)
  })

  it('preserves system prompts, latest turns, and key facts/equations during smart context trimming', () => {
    const history: ChatMessage[] = [
      {
        role: 'user',
        content: 'Solve $y(0) = 2$ with dy/dx = x/y. You must keep the domain y > 0 explicit.',
      },
      { role: 'assistant', content: 'We separate variables and get $y^2 - x^2 = 4$.' },
      { role: 'user', content: 'Turn 3 question about checking `server/src/app.ts`.' },
      { role: 'assistant', content: 'Turn 4 answer' },
      { role: 'user', content: 'Turn 5 question' },
      { role: 'assistant', content: 'Turn 6 answer' },
      { role: 'user', content: 'Turn 7 question' },
      { role: 'assistant', content: 'Turn 8 answer' },
      { role: 'user', content: 'Latest turn 9 question' },
    ]

    const result = buildSmartContextMessages({
      systemMessages: [{ role: 'system', content: 'Base system instructions' }],
      historyMessages: history,
      enabled: true,
    })

    expect(result.trimmed).toBe(true)
    expect(result.summarizedOlderCount).toBe(history.length - SMART_CONTEXT_RECENT_COUNT)
    expect(result.messages[0]).toEqual({ role: 'system', content: 'Base system instructions' })
    const summaryMsg = result.messages[1]
    expect(summaryMsg.role).toBe('system')
    expect(String(summaryMsg.content)).toContain('[Smart Context Summary of Earlier Turns]')
    expect(String(summaryMsg.content)).toContain('$y(0) = 2$')
    expect(String(summaryMsg.content)).toContain('$y^2 - x^2 = 4$')
    expect(String(summaryMsg.content)).toContain('`server/src/app.ts`')
    // Recent 6 turns preserved verbatim after the two system messages
    expect(result.messages.slice(2)).toHaveLength(SMART_CONTEXT_RECENT_COUNT)
    expect(result.messages[result.messages.length - 1]).toEqual({
      role: 'user',
      content: 'Latest turn 9 question',
    })
  })

  it('detects OCR tasks with image attachments', () => {
    const ocr = classifyTaskProfile('Read the text from this receipt', { hasImages: true })
    expect(ocr.subType).toBe('ocr')
    expect(ocr.recommendedTemperature).toBe(0.1)
    expect(ocr.recommendedReasoningEffort).toBe('high')
  })

  it('classifies prompt intent, builds clarifying frames for ambiguous/multi-part prompts, and skips framing on greetings', () => {
    const greeting = classifyPromptIntentClient('Hello', { surface: 'playground' })
    expect(greeting.intent).toBe('general_qa')
    expect(greeting.difficulty).toBe('simple')
    expect(greeting.hardPrompt).toBe(false)
    expect(buildIntentClarifyingFrame(greeting)).toBeNull()
    expect(shouldEscalateAutoToFusion({
      selectedModel: 'auto',
      intent: greeting,
      prefs: DEFAULT_PROMPT_PROCESSING_PREFS,
      availableModelCount: 3,
    })).toBe(false)

    const ambiguous = classifyPromptIntentClient('Fix my script')
    expect(ambiguous.isAmbiguous).toBe(true)
    const ambFrame = buildIntentClarifyingFrame(ambiguous)
    expect(ambFrame).toContain('state your assumptions explicitly first')

    const hardMath = classifyPromptIntentClient(
      'Solve dy/dx = x/y with y(0) = 2, state the domain of validity, and plot its slope field.',
      { surface: 'school' },
    )
    expect(hardMath.intent).toBe('math_proof')
    expect(hardMath.isMultiPart).toBe(true)
    expect(hardMath.hardPrompt).toBe(true)
    const mathFrame = buildIntentClarifyingFrame(hardMath, { surface: 'school' })
    expect(mathFrame).toContain('[Intent Guidance — math_proof]')
    expect(mathFrame).toContain('numbered sections')

    expect(shouldEscalateAutoToFusion({
      selectedModel: 'auto',
      intent: hardMath,
      prefs: DEFAULT_PROMPT_PROCESSING_PREFS,
      availableModelCount: 3,
    })).toBe(true)
    // Only escalates when >= 2 enabled models are available and user selected 'auto'
    expect(shouldEscalateAutoToFusion({
      selectedModel: 'auto',
      intent: hardMath,
      prefs: DEFAULT_PROMPT_PROCESSING_PREFS,
      availableModelCount: 1,
    })).toBe(false)
    expect(shouldEscalateAutoToFusion({
      selectedModel: 'gemini-2.5-flash',
      intent: hardMath,
      prefs: DEFAULT_PROMPT_PROCESSING_PREFS,
      availableModelCount: 3,
    })).toBe(false)
    expect(shouldEscalateAutoToFusion({
      selectedModel: 'auto',
      intent: hardMath,
      prefs: { ...DEFAULT_PROMPT_PROCESSING_PREFS, verifyHardPrompts: false },
      availableModelCount: 3,
    })).toBe(false)
  })

  it('builds high-detail image blocks, Stage 1->2 vision scaffolding, and strips raw pixels after transcription', () => {
    const directScaffold = buildVisionScaffoldingPrompt({ twoStageUsed: false, surface: 'school' })
    expect(directScaffold).toContain('[unclear]')
    expect(directScaffold).toContain('high-detail')

    const twoStageScaffold = buildVisionScaffoldingPrompt({ twoStageUsed: true, hasUnclearSpans: true })
    expect(twoStageScaffold).toContain('Stage 1')
    expect(twoStageScaffold).toContain('[unclear]')

    const directContext = buildSmartContextMessages({
      systemMessages: [],
      historyMessages: [
        { role: 'user', content: 'Solve this', images: ['data:image/png;base64,AA'] },
      ],
      enabled: true,
      imageDetail: 'high',
    })
    expect(directContext.messages[0]?.content).toEqual([
      { type: 'text', text: 'Solve this' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AA', detail: 'high' } },
    ])

    const twoStageOutbound = composeUserContentWithVisionTranscript('Solve this', 'Find $\\int_0^1 x^2\\,dx$', 'google/gemini-2.5-flash')
    const twoStageContext = buildSmartContextMessages({
      systemMessages: [],
      historyMessages: [
        {
          role: 'user',
          content: 'First photo question',
          images: ['data:image/png;base64,OLD'],
          visionTranscription: 'Given $a = 3$, find $a^2$.',
        },
        { role: 'assistant', content: '$a^2 = 9$' },
        {
          role: 'user',
          content: 'Solve this',
          images: ['data:image/png;base64,NEW'],
          visionTranscription: 'Find $\\int_0^1 x^2\\,dx$',
        },
      ],
      overrideLastUserContent: twoStageOutbound,
      enabled: true,
      imageDetail: 'high',
      stripCurrentTurnImages: true,
    })

    // Earlier turn preserves its Stage 1 transcription as text (no raw pixels)
    expect(typeof twoStageContext.messages[0]?.content).toBe('string')
    expect(String(twoStageContext.messages[0]?.content)).toContain('Given $a = 3$, find $a^2$.')
    // Current turn strips raw pixels when two-stage succeeded and embeds Stage 1 transcript
    expect(typeof twoStageContext.messages[2]?.content).toBe('string')
    expect(String(twoStageContext.messages[2]?.content)).toContain('[Image Scan Transcription · google/gemini-2.5-flash]')
    expect(String(twoStageContext.messages[2]?.content)).toContain('Find $\\int_0^1 x^2\\,dx$')
  })
})
