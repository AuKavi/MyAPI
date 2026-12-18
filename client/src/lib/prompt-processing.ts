import { apiFetch } from './api'
import { toMessageContent, type ImageDetail } from './attachments'
import type { ChatMessage } from './playground-conversations'
import {
  reasoningRequestParams,
  type ReasoningChoice,
  type ReasoningControl,
  type ReasoningRequestParams,
} from './playground-reasoning'
import {
  clampSampling,
  samplingRequestParams,
  type SamplingRequestParams,
  type SamplingSettings,
} from './playground-sampling'

export const PROMPT_PROCESSING_PREFS_KEY = 'promptProcessing.prefs'
export const SCAN_MODE_PREF_KEY = 'attachments.scanMode'

export interface PromptProcessingPrefs {
  autoStructurePrompt: boolean
  taskAwareDefaults: boolean
  smartContextTrimming: boolean
  intentFraming: boolean
  verifyHardPrompts: boolean
  twoStageVision: boolean
  visionScaffolding: boolean
}

export const DEFAULT_PROMPT_PROCESSING_PREFS: PromptProcessingPrefs = {
  autoStructurePrompt: true,
  taskAwareDefaults: true,
  smartContextTrimming: true,
  intentFraming: true,
  verifyHardPrompts: true,
  twoStageVision: true,
  visionScaffolding: true,
}

export type TaskProfileId = 'code_math_precision' | 'creative_brainstorm' | 'general'
export type TaskSubType = 'code' | 'math' | 'ocr' | 'translation' | 'creative' | 'general'

export type PromptIntentClass =
  | 'math_proof'
  | 'coding'
  | 'vision_ocr'
  | 'translation'
  | 'creative'
  | 'general_qa'

export type PromptDifficulty = 'simple' | 'standard' | 'hard'

export interface PromptIntent {
  intent: PromptIntentClass
  difficulty: PromptDifficulty
  isMultiPart: boolean
  isAmbiguous: boolean
  hardPrompt: boolean
  hardReasons: string[]
  constraintCount: number
}

export interface TaskClassification {
  profile: TaskProfileId
  subType: TaskSubType
  recommendedTemperature?: number
  recommendedTopP?: number
  recommendedReasoningEffort?: 'low' | 'medium' | 'high'
  reason: string
}

export interface EnhancePromptResponse {
  enhancedPrompt: string
  goal: string
  constraints: string[]
  expectedFormat: string
  edgeCases: string[]
  method: 'llm' | 'template'
  modelUsed?: string
  task: TaskClassification
}

export interface ContextSummaryState {
  summarizedCount: number
  summary: string
  keyFacts: string[]
  method: 'llm' | 'deterministic'
}

export const SMART_CONTEXT_RECENT_COUNT = 6
export const SMART_CONTEXT_TRIGGER_COUNT = 8
export const SMART_CONTEXT_TRIGGER_CHARS = 12_000

const CODE_HINT_RE =
  /```|\b(?:const|let|var|function|def|class|import|export|async|await|SELECT|INSERT|UPDATE|DELETE|typescript|javascript|python|rust|golang|sql|regex|refactor|debug|stack\s*trace|traceback|compile|endpoint|schema|algorithm|unit\s*test|api|docker|kubernetes|git)\b|[A-Za-z_][\w/.-]*\.(?:[jt]sx?|py|go|rs|java|kt|sql|css|html|json|ya?ml)\b/i

const MATH_HINT_RE =
  /\$[^$\n]+\$|\\\(|\\\[|\\frac|\\int|\\sum|\\lim|\\sqrt|\\ce\{|\b(?:proof|prove|disprove|theorem|lemma|corollary|induction|contradiction|solve|derive|derivation|derivative|integral|differentiate|differential|equation|eigenvalue|matrix|determinant|calculus|algebra|geometry|trigonometry|stoichiometry|enthalpy|entropy|equilibrium|molarity|kinematics|thermodynamics|maxwell|schrodinger|domain\s+of\s+validity|slope\s+field|boundary\s+condition|calculate|compute|pH|limit)\b/i

const OCR_HINT_RE =
  /\b(?:ocr|transcribe|extract\s+text|read\s+(?:the\s+)?text|handwriting|scan\s+text|image\s+to\s+text|what\s+does\s+(?:this|the)\s+(?:image|screenshot|photo|document|receipt|page)\s+say)\b/i

const TRANSLATION_HINT_RE =
  /\b(?:translate|translation|localize|localization|in\s+(?:sinhala|singlish|spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|arabic|russian|hindi|polish|dutch|turkish|vietnamese)|to\s+(?:sinhala|singlish|spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|arabic|russian|hindi|polish|dutch|turkish|vietnamese)|into\s+(?:english|sinhala|singlish|spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|arabic|russian|hindi))\b/i

const CREATIVE_HINT_RE =
  /\b(?:brainstorm|creative\s+writing|write\s+a\s+(?:story|poem|novel|song|script|monologue|dialogue|essay|pitch|slogan)|short\s+story|fiction|narrative|improv|improvise|improvisation|roleplay|worldbuild|character\s+concept|plot\s+twist|tagline|ideas\s+for|metaphor|screenplay|comedy|lyrics|fantasy|sci-fi)\b/i

const TRIVIAL_CHAT_RE =
  /^(?:hi|hello|hey|yo|sup|ok|okay|thanks|thank\s+you|thx|yes|no|yep|nope|cool|nice|great|bye|goodbye|good\s+(?:morning|afternoon|evening))[\s!?.]*$/i

const HARD_SIGNAL_RE =
  /\b(?:prove|proof|rigorous|formal(?:ly)?|verify|verification|contradiction|induction|edge\s+cases?|trade-?offs?|architect(?:ure)?|concurrency|race\s+condition|deadlock|security\s+audit|vulnerabilit(?:y|ies)|root\s+cause|compare\s+and\s+contrast|step-?by-?step\s+derivation|differential\s+equation|eigen|optimize\s+for|without\s+approximat)\b/i

const CONSTRAINT_TOKEN_RE =
  /\b(?:must|never|always|only|without|avoid|do\s+not|don't|at\s+least|at\s+most|no\s+more\s+than|under\s+\d+|within\s+\d+|exactly|strictly|exclusively|limit\s+to|return\s+json|valid\s+json)\b/gi

const AMBIGUITY_PRONOUN_RE =
  /\b(?:this|that|it|these|those|the\s+above|the\s+code|the\s+error|the\s+problem|my\s+app|my\s+script|something|anything)\b/i

const AMBIGUITY_OPEN_VERB_RE =
  /^(?:fix|improve|optimize|check|review|explain|help(?:\s+me)?(?:\s+with)?|debug|clean\s+up|rewrite|make\s+better|why\s+doesn't|what's\s+wrong)\b/i

export function normalizePromptProcessingPrefs(raw: unknown): PromptProcessingPrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_PROMPT_PROCESSING_PREFS }
  }
  const r = raw as Record<string, unknown>
  return {
    autoStructurePrompt: typeof r.autoStructurePrompt === 'boolean'
      ? r.autoStructurePrompt
      : DEFAULT_PROMPT_PROCESSING_PREFS.autoStructurePrompt,
    taskAwareDefaults: typeof r.taskAwareDefaults === 'boolean'
      ? r.taskAwareDefaults
      : DEFAULT_PROMPT_PROCESSING_PREFS.taskAwareDefaults,
    smartContextTrimming: typeof r.smartContextTrimming === 'boolean'
      ? r.smartContextTrimming
      : DEFAULT_PROMPT_PROCESSING_PREFS.smartContextTrimming,
    intentFraming: typeof r.intentFraming === 'boolean'
      ? r.intentFraming
      : DEFAULT_PROMPT_PROCESSING_PREFS.intentFraming,
    verifyHardPrompts: typeof r.verifyHardPrompts === 'boolean'
      ? r.verifyHardPrompts
      : DEFAULT_PROMPT_PROCESSING_PREFS.verifyHardPrompts,
    twoStageVision: typeof r.twoStageVision === 'boolean'
      ? r.twoStageVision
      : DEFAULT_PROMPT_PROCESSING_PREFS.twoStageVision,
    visionScaffolding: typeof r.visionScaffolding === 'boolean'
      ? r.visionScaffolding
      : DEFAULT_PROMPT_PROCESSING_PREFS.visionScaffolding,
  }
}

export function readPromptProcessingPrefs(): PromptProcessingPrefs {
  try {
    const raw = localStorage.getItem(PROMPT_PROCESSING_PREFS_KEY)
    if (!raw) return { ...DEFAULT_PROMPT_PROCESSING_PREFS }
    return normalizePromptProcessingPrefs(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_PROMPT_PROCESSING_PREFS }
  }
}

export function writePromptProcessingPrefs(prefs: PromptProcessingPrefs): void {
  try {
    localStorage.setItem(PROMPT_PROCESSING_PREFS_KEY, JSON.stringify(normalizePromptProcessingPrefs(prefs)))
  } catch {
    // Private mode / quota exceeded
  }
}

export function readScanModePref(): boolean {
  try {
    return localStorage.getItem(SCAN_MODE_PREF_KEY) === 'true'
  } catch {
    return false
  }
}

export function writeScanModePref(enabled: boolean): void {
  try {
    localStorage.setItem(SCAN_MODE_PREF_KEY, enabled ? 'true' : 'false')
  } catch {
    // Private mode / quota exceeded
  }
}

export function classifyTaskProfile(
  text: string,
  opts?: { surface?: 'playground' | 'school'; hasImages?: boolean },
): TaskClassification {
  const sample = text.slice(0, 4000).trim()
  const school = opts?.surface === 'school'

  if (OCR_HINT_RE.test(sample) || (opts?.hasImages && /\b(?:read|text|extract|transcribe|copy|what does it say)\b/i.test(sample))) {
    return {
      profile: 'code_math_precision',
      subType: 'ocr',
      recommendedTemperature: 0.1,
      recommendedReasoningEffort: 'high',
      reason: 'OCR / text extraction uses low temperature and high reasoning.',
    }
  }

  if (TRANSLATION_HINT_RE.test(sample)) {
    return {
      profile: 'code_math_precision',
      subType: 'translation',
      recommendedTemperature: 0.2,
      recommendedReasoningEffort: 'high',
      reason: 'Translation uses low temperature and careful fidelity checks.',
    }
  }

  if (CODE_HINT_RE.test(sample)) {
    return {
      profile: 'code_math_precision',
      subType: 'code',
      recommendedTemperature: 0.1,
      recommendedReasoningEffort: 'high',
      reason: 'Coding uses deterministic sampling and deeper reasoning.',
    }
  }

  if (MATH_HINT_RE.test(sample) || (school && sample.length > 0 && !TRIVIAL_CHAT_RE.test(sample) && !CREATIVE_HINT_RE.test(sample))) {
    return {
      profile: 'code_math_precision',
      subType: 'math',
      recommendedTemperature: 0.1,
      recommendedReasoningEffort: 'high',
      reason: 'Math & STEM reasoning uses low temperature and higher reasoning effort.',
    }
  }

  if (CREATIVE_HINT_RE.test(sample)) {
    return {
      profile: 'creative_brainstorm',
      subType: 'creative',
      recommendedTemperature: 0.7,
      recommendedTopP: 0.9,
      reason: 'Creative & brainstorming tasks use moderate temperature for broader ideation.',
    }
  }

  return {
    profile: 'general',
    subType: 'general',
    reason: 'General conversation keeps model defaults.',
  }
}

export function detectMultiPart(text: string): boolean {
  const questionMarks = (text.match(/\?/g) ?? []).length
  if (questionMarks >= 2) return true
  const numberedLines = text.match(/^\s*(?:\d+[.)]|[-*•])\s+\S/gm)
  if (numberedLines && numberedLines.length >= 2) return true
  const clauses = text.split(/\b(?:and\s+also|additionally|furthermore|secondly|thirdly|moreover|finally)\b/i)
  if (clauses.length >= 2 && text.length >= 60) return true
  if (/\b(?:solve|find|prove|state|explain|compare|list|compute|show|verify|plot|implement|write|analyze)\b[^.?!]{8,},\s+(?:and\s+)?\b(?:state|explain|compare|list|compute|show|verify|plot|derive|give|include|check|write|test)\b/i.test(text)) {
    return true
  }
  return false
}

export function detectAmbiguous(text: string, hasContextHistory: boolean, hasImages: boolean): boolean {
  const trimmed = text.trim()
  if (!trimmed || TRIVIAL_CHAT_RE.test(trimmed)) return false
  const words = trimmed.split(/\s+/).filter(Boolean)
  if (words.length <= 8 && AMBIGUITY_OPEN_VERB_RE.test(trimmed) && !hasImages) {
    return true
  }
  if (!hasContextHistory && !hasImages && AMBIGUITY_PRONOUN_RE.test(trimmed) && words.length < 18 && !/```/.test(trimmed)) {
    return true
  }
  if (/\b(?:best|better|fast|good|appropriate|right\s+way|recommended|optimal)\b/i.test(trimmed) && words.length < 18 && !/\b(?:for|given|under|within|constraint)\b/i.test(trimmed)) {
    return true
  }
  return false
}

export function classifyPromptIntentClient(
  text: string,
  opts?: {
    surface?: 'playground' | 'school'
    hasImages?: boolean
    hasContextHistory?: boolean
  },
): PromptIntent {
  const sample = text.slice(0, 4500).trim()
  const hasImage = Boolean(opts?.hasImages)
  const school = opts?.surface === 'school'

  if (!sample && !hasImage) {
    return {
      intent: 'general_qa',
      difficulty: 'simple',
      isMultiPart: false,
      isAmbiguous: false,
      hardPrompt: false,
      hardReasons: [],
      constraintCount: 0,
    }
  }

  if (TRIVIAL_CHAT_RE.test(sample) && !hasImage) {
    return {
      intent: 'general_qa',
      difficulty: 'simple',
      isMultiPart: false,
      isAmbiguous: false,
      hardPrompt: false,
      hardReasons: [],
      constraintCount: 0,
    }
  }

  let intent: PromptIntentClass = 'general_qa'
  if (
    OCR_HINT_RE.test(sample) ||
    (hasImage && (/\b(?:read|text|extract|transcribe|copy|ocr|what\s+does|scan|handwriting)\b/i.test(sample) || sample.length < 120))
  ) {
    intent = 'vision_ocr'
  } else if (TRANSLATION_HINT_RE.test(sample)) {
    intent = 'translation'
  } else if (CODE_HINT_RE.test(sample)) {
    intent = 'coding'
  } else if (MATH_HINT_RE.test(sample) || (school && sample.length > 0 && !CREATIVE_HINT_RE.test(sample))) {
    intent = 'math_proof'
  } else if (CREATIVE_HINT_RE.test(sample)) {
    intent = 'creative'
  }

  const isMultiPart = detectMultiPart(sample)
  const isAmbiguous = detectAmbiguous(sample, Boolean(opts?.hasContextHistory), hasImage)
  const constraintMatches = sample.match(CONSTRAINT_TOKEN_RE) ?? []
  const constraintCount = constraintMatches.length

  const hardReasons: string[] = []
  if (isMultiPart) hardReasons.push('multi-part question')
  if (constraintCount >= 3) hardReasons.push('dense constraints')
  if (HARD_SIGNAL_RE.test(sample)) hardReasons.push('formal proof / deep verification')
  if (intent === 'math_proof' && (/\b(?:prove|proof|theorem|lemma|induction|contradiction|differential|integral|eigen|maxwell|schrodinger)\b/i.test(sample) || isMultiPart)) {
    if (!hardReasons.includes('formal proof / deep verification')) {
      hardReasons.push('symbolic math / derivation')
    }
  }
  if (intent === 'coding' && sample.length >= 260 && (isMultiPart || constraintCount >= 2 || /\b(?:debug|race|concurrency|security|architecture|refactor)\b/i.test(sample))) {
    hardReasons.push('complex engineering / debugging')
  }
  if (sample.length >= 900 && !CREATIVE_HINT_RE.test(sample)) {
    hardReasons.push('long multi-constraint specification')
  }

  const hardPrompt = hardReasons.length >= 2 || (
    hardReasons.length === 1 && (
      hardReasons[0] === 'formal proof / deep verification' ||
      hardReasons[0] === 'complex engineering / debugging' ||
      (isMultiPart && (intent === 'math_proof' || intent === 'coding' || constraintCount >= 1))
    )
  )

  const words = sample.split(/\s+/).filter(Boolean).length
  const difficulty: PromptDifficulty = hardPrompt
    ? 'hard'
    : (words <= 12 && !isMultiPart && constraintCount === 0 && intent === 'general_qa')
      ? 'simple'
      : 'standard'

  return {
    intent,
    difficulty,
    isMultiPart,
    isAmbiguous,
    hardPrompt,
    hardReasons,
    constraintCount,
  }
}

export function buildIntentClarifyingFrame(
  classification: PromptIntent,
  opts?: { surface?: 'playground' | 'school' },
): string | null {
  if (classification.difficulty === 'simple' && !classification.isAmbiguous && !classification.isMultiPart) {
    return null
  }

  const rules: string[] = [
    "Follow the user's explicit goal and every stated constraint strictly; never invent missing numbers, files, APIs, or results.",
  ]

  if (classification.isAmbiguous) {
    rules.push('If any requirement, scope, or parameter is ambiguous or underspecified, state your assumptions explicitly first before answering.')
  }

  if (classification.isMultiPart) {
    rules.push('Decompose multi-part questions into clearly numbered sections matching every sub-question and deliverable.')
  }

  switch (classification.intent) {
    case 'math_proof':
      rules.push('State given assumptions and domain constraints up front, prove or derive symbolically before numeric evaluation, and verify the final answer against the original problem.')
      break
    case 'coding':
      rules.push('Provide runnable, self-contained code using only verified identifiers/APIs, and address edge cases and error handling explicitly.')
      break
    case 'vision_ocr':
      rules.push('Transcribe strictly what is visible in the image; preserve exact spelling, numbers, and symbols, and mark illegible spans as [unclear] instead of guessing.')
      break
    case 'translation':
      rules.push('Preserve original meaning, tone, numbers, units, and technical terms faithfully without dropping or adding claims.')
      break
    case 'creative':
      rules.push('Honor all stylistic, structural, and length constraints while keeping ideas original and specific.')
      break
    case 'general_qa':
      if (opts?.surface === 'school') {
        rules.push('Show clear reasoning steps and verify units and boundary conditions.')
      }
      break
  }

  return `[Intent Guidance — ${classification.intent}]\n${rules.map(r => `- ${r}`).join('\n')}`
}

export function shouldEscalateAutoToFusion(opts: {
  selectedModel: string
  intent: PromptIntent
  prefs: PromptProcessingPrefs
  availableModelCount: number
  skipVerification?: boolean
}): boolean {
  if (opts.skipVerification) return false
  if (opts.selectedModel !== 'auto') return false
  if (!opts.prefs.verifyHardPrompts) return false
  if (!opts.intent.hardPrompt) return false
  return opts.availableModelCount >= 2
}

export function resolveTaskAwareRequestParams(opts: {
  prompt: string
  surface: 'playground' | 'school'
  sampling: SamplingSettings
  reasoningChoice: ReasoningChoice | null
  reasoningControl: ReasoningControl | null
  hasExplicitReasoningPref: boolean
  hasImages?: boolean
  prefs: PromptProcessingPrefs
}): {
  samplingParams: SamplingRequestParams
  reasoningParams: ReasoningRequestParams
  classification: TaskClassification
  appliedSampling: boolean
  appliedReasoning: boolean
} {
  const baseSampling = samplingRequestParams(opts.sampling)
  const baseReasoning = reasoningRequestParams(opts.reasoningChoice)
  const classification = classifyTaskProfile(opts.prompt, {
    surface: opts.surface,
    hasImages: opts.hasImages,
  })

  if (!opts.prefs.taskAwareDefaults || classification.profile === 'general') {
    return {
      samplingParams: baseSampling,
      reasoningParams: baseReasoning,
      classification,
      appliedSampling: false,
      appliedReasoning: false,
    }
  }

  let appliedSampling = false
  const samplingParams: SamplingRequestParams = { ...baseSampling }

  if (!opts.sampling.temperature.enabled && classification.recommendedTemperature !== undefined) {
    samplingParams.temperature = clampSampling('temperature', classification.recommendedTemperature)
    appliedSampling = true
  }
  if (!opts.sampling.topP.enabled && classification.recommendedTopP !== undefined) {
    samplingParams.top_p = clampSampling('topP', classification.recommendedTopP)
    appliedSampling = true
  }

  let appliedReasoning = false
  const reasoningParams: ReasoningRequestParams = { ...baseReasoning }
  if (
    opts.reasoningChoice !== null &&
    opts.reasoningControl !== null &&
    !opts.hasExplicitReasoningPref &&
    classification.recommendedReasoningEffort === 'high' &&
    opts.reasoningControl.efforts.includes('high') &&
    reasoningParams.reasoning_effort !== 'high'
  ) {
    reasoningParams.reasoning_effort = 'high'
    appliedReasoning = true
  }

  return {
    samplingParams,
    reasoningParams,
    classification,
    appliedSampling,
    appliedReasoning,
  }
}

export function isAlreadyStructuredPrompt(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return true
  if (/(?:^|\n)#{1,3}\s*Goal\b/i.test(trimmed) && /(?:^|\n)#{1,3}\s*(?:Constraints|Expected Format)\b/i.test(trimmed)) {
    return true
  }
  if (/\bGoal:\s+/i.test(trimmed) && /\b(?:Constraints|Format):/i.test(trimmed)) {
    return true
  }
  const numberedItems = trimmed.match(/^\s*\d+[.)]\s+\S/gm)
  return Boolean(numberedItems && numberedItems.length >= 3)
}

export function shouldAutoStructurePrompt(
  text: string,
  opts: {
    enabled: boolean
    alreadyEnhanced?: boolean
    skipAutoStructure?: boolean
  },
): boolean {
  if (!opts.enabled || opts.alreadyEnhanced || opts.skipAutoStructure) return false
  const trimmed = text.trim()
  if (!trimmed) return false
  if (TRIVIAL_CHAT_RE.test(trimmed)) return false
  if (isAlreadyStructuredPrompt(trimmed)) return false

  const words = trimmed.split(/\s+/).filter(Boolean)
  if (words.length < 4 && trimmed.length < 24) {
    return CODE_HINT_RE.test(trimmed) || MATH_HINT_RE.test(trimmed) || OCR_HINT_RE.test(trimmed) || TRANSLATION_HINT_RE.test(trimmed)
  }
  return true
}

export function buildClientStructuredFallback(
  prompt: string,
  opts?: { surface?: 'playground' | 'school'; hasImages?: boolean },
): EnhancePromptResponse {
  const trimmed = prompt.trim()
  const task = classifyTaskProfile(trimmed, opts)
  const goal = trimmed.replace(/\s+/g, ' ').slice(0, 220)

  const constraints: string[] = []
  const sentences = trimmed.split(/(?<=[.!?\n])\s+/).map(s => s.trim()).filter(Boolean)
  for (const s of sentences) {
    if (/\b(?:must|only|without|avoid|never|do not|don't|limit|using|with|within|under)\b/i.test(s)) {
      constraints.push(s.slice(0, 180))
      if (constraints.length >= 3) break
    }
  }
  if (constraints.length === 0) {
    constraints.push(
      task.subType === 'code'
        ? 'Provide working, self-contained code and handle invalid inputs.'
        : task.subType === 'math'
          ? 'Keep derivations symbolic before numeric evaluation and verify domain constraints.'
          : 'Stay accurate, concise, and state any necessary assumptions explicitly.',
    )
  }

  const expectedFormat = /\bjson\b/i.test(trimmed)
    ? 'Valid JSON matching the requested schema.'
    : opts?.surface === 'school' || task.subType === 'math'
      ? 'Numbered steps with LaTeX (`$...$` / `$$...$$`), an explicit verification check, and Final Answer.'
      : task.subType === 'code'
        ? 'Clean runnable code with brief notes on key edge cases.'
        : 'Clear, structured response with headings or concise bullets.'

  const edgeCases = task.subType === 'code'
    ? ['Handle empty/null inputs and boundary error cases.']
    : task.subType === 'math'
      ? ['Check domain restrictions, boundary limits, and verify by substitution.']
      : ['Note ambiguities or edge cases before concluding.']

  const enhancedPrompt = [
    '## Goal',
    goal,
    '',
    '## Constraints',
    ...constraints.map(c => `- ${c}`),
    '',
    '## Expected Format',
    expectedFormat,
    '',
    '## Edge Cases & Checks',
    ...edgeCases.map(e => `- ${e}`),
    '',
    '## Original Request',
    trimmed,
  ].join('\n')

  return {
    enhancedPrompt,
    goal,
    constraints,
    expectedFormat,
    edgeCases,
    method: 'template',
    task,
  }
}

export async function enhancePromptRequest(opts: {
  prompt: string
  surface: 'playground' | 'school'
  tutor?: 'mathgpt' | 'physicsgpt' | 'chemgpt' | null
  hasImages?: boolean
  mode?: 'llm' | 'template'
  signal?: AbortSignal
}): Promise<EnhancePromptResponse> {
  const fallback = buildClientStructuredFallback(opts.prompt, {
    surface: opts.surface,
    hasImages: opts.hasImages,
  })
  if (opts.mode === 'template') return fallback
  try {
    const res = await apiFetch<EnhancePromptResponse>('/api/prompts/enhance', {
      method: 'POST',
      body: JSON.stringify({
        prompt: opts.prompt.slice(0, 32_000),
        surface: opts.surface,
        ...(opts.tutor ? { tutor: opts.tutor } : {}),
        ...(opts.hasImages ? { hasImages: true } : {}),
        ...(opts.mode ? { mode: opts.mode } : {}),
      }),
      ...(opts.signal ? { signal: opts.signal } : {}),
    })
    if (res && typeof res.enhancedPrompt === 'string' && res.enhancedPrompt.trim().length > 0) {
      return res
    }
    return fallback
  } catch (err) {
    if (opts.signal?.aborted || (opts.signal && err instanceof Error && err.name === 'AbortError')) {
      throw err
    }
    return fallback
  }
}

export function extractClientKeyFactsAndEquations(messages: ReadonlyArray<Pick<ChatMessage, 'role' | 'content'>>): string[] {
  const facts = new Set<string>()
  const add = (item: string) => {
    const clean = item.replace(/\s+/g, ' ').trim()
    if (clean.length >= 3 && clean.length <= 240) facts.add(clean)
  }

  for (const m of messages) {
    const text = m.content ?? ''
    if (!text) continue
    for (const match of text.matchAll(/\$\$[\s\S]{1,220}?\$\$|\$[^$\n]{1,160}\$/g)) {
      add(match[0])
    }
    for (const match of text.matchAll(/\b[A-Za-z_][A-Za-z0-9_().[\]]*\s*=\s*[^\s,;]+(?:\s*[+\-*/^]\s*[^\s,;]+)*/g)) {
      add(match[0])
    }
    for (const line of text.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      if (/\b(?:must|never|always|constraint|assume|assumption|given|domain|final answer|limit)\b/i.test(trimmed)) {
        add(trimmed.slice(0, 200))
      }
      if (facts.size >= 16) break
    }
    for (const match of text.matchAll(/`([^`\n]{2,80})`/g)) {
      add(`\`${match[1]}\``)
      if (facts.size >= 18) break
    }
    if (facts.size >= 18) break
  }

  return [...facts].slice(0, 18)
}

function formatDeterministicDigest(older: ReadonlyArray<ChatMessage>, cached?: ContextSummaryState | null): string {
  const deterministicFacts = extractClientKeyFactsAndEquations(older)
  const mergedFacts = [...new Set([...(cached?.keyFacts ?? []), ...deterministicFacts])].slice(0, 18)

  let summaryBody = ''
  if (cached && cached.summarizedCount >= older.length && cached.summary.trim().length > 0) {
    summaryBody = cached.summary.trim()
  } else {
    const bullets: string[] = []
    if (cached && cached.summary.trim().length > 0) {
      bullets.push(cached.summary.trim())
    }
    const unsummarizedStart = cached ? Math.min(cached.summarizedCount, older.length) : 0
    for (const msg of older.slice(unsummarizedStart)) {
      const line = msg.content.split('\n').map(s => s.trim()).find(s => s.length > 0 && !s.startsWith('```')) ?? ''
      if (!line) continue
      const prefix = msg.role === 'user' ? 'User' : 'Assistant'
      const clipped = line.length > 160 ? `${line.slice(0, 157).trimEnd()}...` : line
      bullets.push(`- ${prefix}: ${clipped}`)
      if (bullets.length >= 8) break
    }
    summaryBody = bullets.join('\n') || 'Earlier turns summarized.'
  }

  const lines = [
    '[Smart Context Summary of Earlier Turns]',
    summaryBody,
  ]
  if (mergedFacts.length > 0) {
    lines.push('', 'Preserved Key Facts, Equations & Constraints:', ...mergedFacts.map(f => `- ${f}`))
  }
  return lines.join('\n')
}

export interface VisionTranscribeResponse {
  transcription: string | null
  modelUsed?: string
  platform?: string
  imageCount: number
  hasUnclearSpans: boolean
  fallbackToDirectVision: boolean
  reason?: string
}

export async function transcribeImagesForReasoningRequest(opts: {
  images: string[]
  userPrompt?: string
  surface: 'playground' | 'school'
  tutor?: 'mathgpt' | 'physicsgpt' | 'chemgpt' | null
  scanMode?: boolean
  signal?: AbortSignal
}): Promise<VisionTranscribeResponse> {
  if (opts.images.length === 0) {
    return {
      transcription: null,
      imageCount: 0,
      hasUnclearSpans: false,
      fallbackToDirectVision: true,
    }
  }
  try {
    const res = await apiFetch<VisionTranscribeResponse>('/api/prompts/vision-transcribe', {
      method: 'POST',
      body: JSON.stringify({
        images: opts.images.slice(0, 5),
        ...(opts.userPrompt ? { userPrompt: opts.userPrompt.slice(0, 4000) } : {}),
        surface: opts.surface,
        ...(opts.tutor ? { tutor: opts.tutor } : {}),
        ...(opts.scanMode ? { scanMode: true } : {}),
      }),
      ...(opts.signal ? { signal: opts.signal } : {}),
    })
    if (res && typeof res.transcription === 'string' && res.transcription.trim().length > 0) {
      return {
        ...res,
        transcription: res.transcription.trim(),
        fallbackToDirectVision: false,
      }
    }
    return {
      transcription: null,
      imageCount: opts.images.length,
      hasUnclearSpans: false,
      fallbackToDirectVision: true,
      reason: res?.reason,
    }
  } catch (err) {
    if (opts.signal?.aborted || (opts.signal && err instanceof Error && err.name === 'AbortError')) {
      throw err
    }
    return {
      transcription: null,
      imageCount: opts.images.length,
      hasUnclearSpans: false,
      fallbackToDirectVision: true,
    }
  }
}

export function buildVisionScaffoldingPrompt(opts?: {
  twoStageUsed?: boolean
  hasUnclearSpans?: boolean
  surface?: 'playground' | 'school'
}): string {
  if (opts?.twoStageUsed) {
    return [
      '[Vision -> Reasoning Pipeline]',
      '- Stage 1 transcribed the attached image(s) verbatim at temperature 0 so you can focus purely on reasoning and verification.',
      '- Treat the Stage 1 transcription as the primary visual source; never invent missing values or silently alter transcribed numbers, bounds, or symbols.',
      opts.hasUnclearSpans
        ? '- Some characters/regions were marked `[unclear]` during scanning — highlight any ambiguity clearly instead of guessing.'
        : '- If any step depends on a potentially ambiguous handwritten symbol, state the assumption explicitly.',
    ].join('\n')
  }

  return [
    '[High-Detail Vision & OCR Scaffolding]',
    '- Inspect the attached high-detail image(s) carefully line by line before answering.',
    '- Preserve exact numbers, units, exponents, subscripts, signs, code indentation, and diagram/axis labels.',
    opts?.surface === 'school'
      ? '- Transcribe or quote the exact problem statement and any student work visible before solving step by step.'
      : '- Ground every claim strictly in what is clearly readable in the image.',
    '- Mark any blurry, cropped, shadowed, or illegible text/numbers explicitly as `[unclear]` instead of guessing or hallucinating.',
  ].join('\n')
}

export function composeUserContentWithVisionTranscript(
  userContent: string,
  transcription: string,
  modelUsed?: string,
): string {
  const header = `[Image Scan Transcription${modelUsed ? ` · ${modelUsed}` : ''}]`
  const block = `${header}\n${transcription.trim()}`
  return userContent.trim() ? `${userContent.trim()}\n\n${block}` : block
}

export function buildSmartContextMessages(opts: {
  systemMessages: Array<{ role: 'system'; content: string }>
  historyMessages: ChatMessage[]
  overrideLastUserContent?: string
  summaryState?: ContextSummaryState | null
  enabled: boolean
  imageDetail?: ImageDetail
  stripCurrentTurnImages?: boolean
}): {
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: unknown }>
  trimmed: boolean
  summarizedOlderCount: number
} {
  const {
    systemMessages,
    historyMessages,
    overrideLastUserContent,
    summaryState,
    enabled,
    imageDetail,
    stripCurrentTurnImages,
  } = opts

  const prepared = historyMessages.map((m, idx) => {
    const isLastUser = m.role === 'user' && idx === historyMessages.length - 1
    let effectiveContent = isLastUser && overrideLastUserContent ? overrideLastUserContent : m.content
    let images = m.images

    if (m.visionTranscription) {
      if (!isLastUser) {
        // Prior turns with persisted Stage 1 transcriptions stay text-friendly so
        // Stage 2 reasoning models (even text-only) keep full visual context.
        effectiveContent = composeUserContentWithVisionTranscript(
          effectiveContent,
          m.visionTranscription,
        )
        images = undefined
      } else if (stripCurrentTurnImages) {
        images = undefined
      }
    } else if (isLastUser && stripCurrentTurnImages) {
      images = undefined
    }

    return {
      ...m,
      effectiveContent,
      effectiveImages: images,
    }
  })

  const totalChars = prepared.reduce((sum, m) => sum + (m.effectiveContent?.length ?? 0), 0)
  const needsTrim = enabled && (prepared.length > SMART_CONTEXT_TRIGGER_COUNT || totalChars > SMART_CONTEXT_TRIGGER_CHARS)
  const msgOpts = imageDetail ? { detail: imageDetail } : undefined

  if (!needsTrim || prepared.length <= SMART_CONTEXT_RECENT_COUNT) {
    return {
      messages: [
        ...systemMessages,
        ...prepared.map(m => ({
          role: m.role,
          content: toMessageContent(m.effectiveContent, m.effectiveImages, msgOpts),
        })),
      ],
      trimmed: false,
      summarizedOlderCount: 0,
    }
  }

  const splitIdx = Math.max(1, prepared.length - SMART_CONTEXT_RECENT_COUNT)
  const older = prepared.slice(0, splitIdx)
  const recent = prepared.slice(splitIdx)

  const summaryContent = formatDeterministicDigest(
    older.map(m => ({ ...m, content: m.effectiveContent })),
    summaryState,
  )

  return {
    messages: [
      ...systemMessages,
      { role: 'system', content: summaryContent },
      ...recent.map(m => ({
        role: m.role,
        content: toMessageContent(m.effectiveContent, m.effectiveImages, msgOpts),
      })),
    ],
    trimmed: true,
    summarizedOlderCount: older.length,
  }
}

export async function summarizeOlderTurnsInBackground(opts: {
  historyMessages: ChatMessage[]
  existing?: ContextSummaryState | null
  signal?: AbortSignal
}): Promise<ContextSummaryState | null> {
  const { historyMessages, existing, signal } = opts
  const totalChars = historyMessages.reduce((sum, m) => sum + (m.content?.length ?? 0), 0)
  if (
    historyMessages.length <= SMART_CONTEXT_RECENT_COUNT + 1 &&
    totalChars <= SMART_CONTEXT_TRIGGER_CHARS
  ) {
    return null
  }

  const olderCount = Math.max(0, historyMessages.length - SMART_CONTEXT_RECENT_COUNT)
  if (olderCount === 0) return null
  if (existing && existing.summarizedCount >= olderCount) return existing

  const startIdx = existing ? Math.min(existing.summarizedCount, olderCount) : 0
  const slice = historyMessages.slice(startIdx, olderCount)
  if (slice.length === 0) return existing ?? null

  try {
    const res = await apiFetch<{
      summary: string
      keyFacts: string[]
      method: 'llm' | 'deterministic'
    }>('/api/prompts/summarize', {
      method: 'POST',
      body: JSON.stringify({
        turns: slice.map(m => ({ role: m.role, content: m.content.slice(0, 30_000) })),
        ...(existing?.summary ? { previousSummary: existing.summary.slice(0, 8_000) } : {}),
      }),
      ...(signal ? { signal } : {}),
    })
    if (!res || typeof res.summary !== 'string') return existing ?? null
    const mergedFacts = [...new Set([...(existing?.keyFacts ?? []), ...(res.keyFacts ?? [])])].slice(0, 20)
    return {
      summarizedCount: olderCount,
      summary: res.summary,
      keyFacts: mergedFacts,
      method: res.method ?? 'deterministic',
    }
  } catch {
    return existing ?? null
  }
}
