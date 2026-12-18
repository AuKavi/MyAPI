import { useState, useRef, useEffect, useMemo, useCallback, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BookOpen,
  Brain,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  FileText,
  Globe,
  Lightbulb,
  LineChart,
  ScanSearch,
  SquarePen,
  X,
} from 'lucide-react'
import { apiFetch, type ApiError } from '@/lib/api'
import { readErrorBody, readJsonResponse } from '@/lib/http-response'
import { buildModelOptions } from '@/lib/model-groups'
import type { Chain } from '@/components/chain-manager'
import { Markdown } from '@/components/markdown'
import { ArtifactHostContext } from '@/lib/artifact-host'
import { ArtifactPanel, ARTIFACT_PANEL_TRANSITION_MS } from '@/components/playground/artifact-panel'
import { ARTIFACT_WIDTH_STORAGE_KEY, clampArtifactWidth, readArtifactWidth } from '@/lib/artifact-panel-size'
import { extractArtifacts, type Artifact, type ArtifactKind } from '@/lib/artifacts'
import { CopyButton } from '@/components/copy-button'
import { PausedKeysBanner } from '@/components/paused-keys-banner'
import { SettingsRail } from '@/components/playground/settings-rail'
import { SearchSources } from '@/components/playground/search-sources'
import { SchoolSidebar, SchoolTutorIcon } from '@/components/school/school-sidebar'
import { SchoolComposer, type SchoolComposerHandle } from '@/components/school/school-composer'
import { MathInputKeyboard } from '@/components/school/math-input-keyboard'
import { ScientificCalculator } from '@/components/school/scientific-calculator'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from '@/lib/toast'
import {
  ACCEPT_ATTRIBUTE,
  AttachmentError,
  MAX_ATTACHMENTS,
  MAX_IMAGE_BYTES,
  MAX_TEXT_BYTES,
  MAX_TOTAL_IMAGE_BYTES,
  attachedTextBytes,
  attachmentImages,
  classifyFile,
  composeText,
  dataUrlBytes,
  formatBytes,
  readImageAttachment,
  readTextAttachment,
  remainingImageBudget,
  reprocessImageDataUrl,
  type Attachment,
} from '@/lib/attachments'
import { readChatStream } from '@/lib/playground-stream'
import { searchContextMessage, searchProviderName, searchReadinessHint, type SearchResult } from '@/lib/search'
import { GRAPH_SYSTEM_HINT, shouldIncludeGraphHint } from '@/lib/graph'
import { useSearchReadiness } from '@/hooks/use-search-readiness'
import { ModelMakerIcon } from '@/components/model-maker-icon'
import {
  DICTATION_AUTO,
  DICTATION_MODEL_STORAGE_KEY,
  hasTranscription,
  resolveDictationModel,
  transcriptionOptions,
  type TranscriptionModelRow,
} from '@/lib/transcription'
import {
  readSampling,
  writeSampling,
  type SamplingSettings,
} from '@/lib/playground-sampling'
import {
  readReasoningPrefs,
  reasoningControlFor,
  resolveReasoning,
  setReasoningChoice,
  writeReasoningPrefs,
  type ReasoningChoice,
  type ReasoningControl,
  type ReasoningPrefs,
} from '@/lib/playground-reasoning'
import {
  autoTitle,
  conversationsQueryKey,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  toStoredMessages,
  updateConversation,
  type ChatMessage,
  type WebSearchMeta,
  type ConversationSummary,
  type FusionPanelEntry,
} from '@/lib/playground-conversations'
import { partitionFusionTracePanel } from '@/lib/fusion-filter'
import {
  SCHOOL_ACADEMIC_LEVELS,
  SCHOOL_REASONING_DEPTHS,
  SCHOOL_STORAGE_KEYS,
  SCHOOL_TUTORS,
  SCHOOL_TUTOR_MODES,
  SCHOOL_TUTOR_ORDER,
  buildSchoolFollowUpPrompt,
  buildSchoolSystemPrompt,
  createTextSegment,
  parseTextToSegments,
  readSchoolActiveConversationId,
  readSchoolConversationTutors,
  readSchoolLevel,
  readSchoolMode,
  readSchoolReasoningDepth,
  readSchoolTutor,
  segmentsHasContent,
  serializeSegments,
  splitThinkContent,
  tagSchoolConversation,
  untagSchoolConversation,
  writeSchoolActiveConversationId,
  writeSchoolLevel,
  writeSchoolMode,
  writeSchoolReasoningDepth,
  writeSchoolTutor,
  type ComposerSegment,
  type MathSymbolKey,
  type SchoolAcademicLevel,
  type SchoolFollowUpAction,
  type SchoolReasoningDepth,
  type SchoolTutorId,
  type SchoolTutorMode,
} from '@/lib/school'
import {
  buildIntentClarifyingFrame,
  buildSmartContextMessages,
  buildVisionScaffoldingPrompt,
  classifyPromptIntentClient,
  composeUserContentWithVisionTranscript,
  enhancePromptRequest,
  readPromptProcessingPrefs,
  readScanModePref,
  resolveTaskAwareRequestParams,
  shouldAutoStructurePrompt,
  shouldEscalateAutoToFusion,
  summarizeOlderTurnsInBackground,
  transcribeImagesForReasoningRequest,
  writePromptProcessingPrefs,
  writeScanModePref,
  type ContextSummaryState,
  type PromptProcessingPrefs,
} from '@/lib/prompt-processing'
import { useI18n } from '@/i18n'
import { SinhalaTranslateBar } from '@/components/playground/sinhala-translate-bar'
import {
  SINHALA_AUTO_REPLY_DIRECTIVE,
  detectSinhalaWithServerFallback,
  fetchSinhalaAutoReplySetting,
  isSinhalaToEnglishTranslationPrompt,
  parseGlossaryText,
  readSinhalaAutoReplyOverride,
  resolveSinhalaAutoReplyEnabled,
  translateSinhalaToEnglishRequest,
  writeSinhalaAutoReplyOverride,
  type SinhalaAutoReplyOverride,
  type SinhalaTranslationTone,
} from '@/lib/sinhala'
import {
  abortBackgroundRun,
  attachBackgroundRun,
  finishBackgroundRun,
  getBackgroundRun,
  isBackgroundRunCurrent,
  isConversationDeleting,
  markConversationDeleting,
  peekRestorableBackgroundRun,
  startBackgroundRun,
  unmarkConversationDeleting,
  updateActiveRunTitle,
  updateBackgroundRunContextSummary,
  updateBackgroundRunConversation,
  updateBackgroundRunMessages,
  type BackgroundChatRun,
} from '@/lib/background-chat-run'

interface FallbackEntry {
  modelDbId: number
  priority: number
  enabled: boolean
  platform: string
  modelId: string
  canonicalId?: string
  displayName: string
  sizeLabel: string
  intelligenceRank: number
  supportsVision: boolean
  reasoning?: ReasoningControl
  keyCount: number
}

function fusionRouteLabel(p: { platform: string; model: string }): string {
  return p.model.startsWith(`${p.platform}/`) ? p.model : `${p.platform}/${p.model}`
}

function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div
      data-open={open}
      className="grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none data-[open=false]:opacity-0"
      style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
      inert={!open}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}

function FusionTrace({ panel, judge, streaming, answerStarted }: {
  panel: FusionPanelEntry[]
  judge?: { platform: string; model: string } | null
  streaming?: boolean
  answerStarted?: boolean
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(true)
  const [showSkipped, setShowSkipped] = useState(false)
  const touched = useRef(false)
  useEffect(() => {
    if (answerStarted && !touched.current) setOpen(false)
  }, [answerStarted])
  const { visible, collapsedTransient } = partitionFusionTracePanel(panel, { answerStarted, streaming })
  if (visible.length === 0 && !judge && !streaming && answerStarted) {
    return null
  }
  return (
    <div className="w-full text-[11px] leading-snug text-muted-foreground/80">
      <button
        type="button"
        onClick={() => { touched.current = true; setOpen(o => !o) }}
        className="inline-flex items-center gap-1 font-mono hover:text-foreground transition-colors"
      >
        <ChevronRight className={`size-3 transition-transform ${open ? 'rotate-90' : ''}`} />
        {visible.length > 0 ? t('playground.fusionTrace', { count: visible.length }) : t('playground.fusionPanel')}
        {streaming ? ' …' : ''}
      </button>
      <Collapse open={open}>
        <div className="mt-1.5 space-y-2.5 rounded-lg border border-border/60 bg-muted/25 px-3 py-2">
          {visible.map((p, i) => (
            <div key={i} className="space-y-1">
              <span className="font-mono text-[10px] font-medium text-foreground/80">{fusionRouteLabel(p)}</span>
              {p.status === 'failed'
                ? <span className="ml-1.5 text-amber-600 dark:text-amber-400">{t('playground.fusionFailed')}{p.error ? `: ${p.error}` : ''}</span>
                : p.content
                  ? <Markdown className="text-xs leading-relaxed text-muted-foreground">{p.content}</Markdown>
                  : <span className="ml-1.5 opacity-60">…</span>}
            </div>
          ))}
          {judge && (
            <div className="pt-1.5 border-t border-border/60">
              <span className="font-mono text-[10px] font-medium">{fusionRouteLabel(judge)}</span>
              <span className="ml-1.5 opacity-70">{t('playground.fusionJudgeSynth')}</span>
            </div>
          )}
          {collapsedTransient.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowSkipped(s => !s)}
                className="inline-flex items-center gap-1 font-mono text-[10px] opacity-60 hover:opacity-100 transition-opacity"
              >
                <ChevronRight className={`size-2.5 transition-transform ${showSkipped ? 'rotate-90' : ''}`} />
                {t('playground.fusionSkipped', { count: collapsedTransient.length })}
              </button>
              <Collapse open={showSkipped}>
                <div className="mt-1 space-y-1 opacity-70">
                  {collapsedTransient.map((p, i) => (
                    <div key={i} className="space-y-0.5">
                      <span className="font-mono text-[10px] font-medium">{fusionRouteLabel(p)}</span>
                      <span className="ml-1.5 text-amber-600 dark:text-amber-400">{t('playground.fusionFailed')}{p.error ? `: ${p.error}` : ''}</span>
                    </div>
                  ))}
                </div>
              </Collapse>
            </div>
          )}
        </div>
      </Collapse>
    </div>
  )
}

function ReplyTrace({ reasoning, search, promptProcessing, answerStarted, streaming }: {
  reasoning?: string
  search?: WebSearchMeta
  promptProcessing?: NonNullable<ChatMessage['meta']>['promptProcessing']
  answerStarted?: boolean
  streaming?: boolean
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(() => !!reasoning && !answerStarted)
  const touched = useRef(false)
  useEffect(() => {
    if (answerStarted && !touched.current) setOpen(false)
  }, [answerStarted])
  useEffect(() => {
    if (reasoning && !answerStarted && !touched.current) setOpen(true)
  }, [reasoning, answerStarted])
  const sourceCount = search?.sources.length ?? 0
  const thinkingLive = Boolean(streaming && reasoning && !answerStarted)
  const intentLabel = promptProcessing?.intent ? t(`playground.intentClass.${promptProcessing.intent}`) : null
  return (
    <div className="mb-2.5 text-muted-foreground/85">
      <button
        type="button"
        onClick={() => { touched.current = true; setOpen(o => !o) }}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 font-mono text-[11px] leading-snug hover:text-foreground transition-colors"
      >
        <ChevronRight className={`size-3 transition-transform duration-300 ${open ? 'rotate-90' : ''}`} />
        {reasoning && <Brain className="size-3 text-sky-600 dark:text-sky-400" />}
        <span>
          {thinkingLive
            ? t('school.reasoningThinking')
            : reasoning
              ? t('school.reasoningTrace')
              : open
                ? t('common.hide')
                : t('common.show')}
        </span>
        {sourceCount > 0 && (
          <span className="inline-flex items-center gap-1 opacity-80">
            · <Globe className="size-2.5" /> {t('search.traceSources', { count: sourceCount })}
          </span>
        )}
        {intentLabel && promptProcessing?.intent !== 'general_qa' && (
          <span className="opacity-80">· {intentLabel}</span>
        )}
        {promptProcessing?.enhanced && (
          <span className="opacity-80">· {t('playground.structuredPromptBadge')}</span>
        )}
        {promptProcessing?.intentFramed && (
          <span className="opacity-80">· {t('playground.intentFramedBadge')}</span>
        )}
        {promptProcessing?.verifiedByFusion && (
          <span className="opacity-80">· {t('playground.verifiedFusionBadge')}</span>
        )}
        {promptProcessing?.contextTrimmed && (
          <span className="opacity-80">· {t('playground.contextTrimmedBadge')}</span>
        )}
        {promptProcessing?.visionTwoStage && (
          <span className="opacity-80">· {t('playground.visionTwoStageBadge')}</span>
        )}
        {!promptProcessing?.visionTwoStage && promptProcessing?.visionHighDetail && (
          <span className="opacity-80">· {t('playground.visionHighDetailBadge')}</span>
        )}
        {promptProcessing?.visionScanMode && (
          <span className="opacity-80">· {t('playground.scanModeBadge')}</span>
        )}
        {promptProcessing?.sinhalaAutoReply && (
          <span className="opacity-80">· {t('playground.sinhalaAutoReplyBadge')}</span>
        )}
        {promptProcessing?.translationMode && (
          <span className="opacity-80">
            · {promptProcessing.translationMethod === 'specialist'
              ? t('playground.translateSpecialistBadge')
              : t('playground.translateLlmBadge')}
          </span>
        )}
        {promptProcessing?.translationPreservedStructure && (
          <span className="opacity-80">· {t('playground.translateStructureBadge')}</span>
        )}
        {promptProcessing?.backTranslation && (
          <span className="opacity-80">· {t('playground.translateBackBadge')}</span>
        )}
      </button>
      <Collapse open={open}>
        {search && sourceCount > 0 && <SearchSources search={search} />}
        {promptProcessing?.backTranslation && (
          <div className="mt-1.5 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap">
            <div className="mb-1 font-mono text-[10px] font-medium text-foreground/80">
              {t('playground.translateBackHeading')}
              {promptProcessing.backTranslationModel ? ` · ${promptProcessing.backTranslationModel}` : ''}
            </div>
            {promptProcessing.backTranslation}
          </div>
        )}
        {promptProcessing?.visionTranscription && (
          <div className="mt-1.5 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap">
            <div className="mb-1 font-mono text-[10px] font-medium text-foreground/80">
              {t('playground.visionTranscriptionHeading')}
              {promptProcessing.visionModel ? ` · ${promptProcessing.visionModel}` : ''}
            </div>
            {promptProcessing.visionTranscription}
          </div>
        )}
        {promptProcessing?.enhancedPrompt && (
          <div className="mt-1.5 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap">
            {promptProcessing.enhancedPrompt}
          </div>
        )}
        {(promptProcessing?.intentFramed || promptProcessing?.verifiedByFusion) && !promptProcessing?.enhancedPrompt && (
          <div className="mt-1.5 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            {[
              intentLabel,
              promptProcessing.intentFramed ? t('playground.intentFramedBadge') : null,
              promptProcessing.verifiedByFusion ? t('playground.verifiedFusionBadge') : null,
              ...(promptProcessing.hardReasons ?? []),
            ].filter(Boolean).join(' · ')}
          </div>
        )}
        {reasoning && (
          <div className="mt-1.5 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-muted-foreground">
            <Markdown className="text-xs leading-relaxed text-muted-foreground">{reasoning}</Markdown>
          </div>
        )}
      </Collapse>
    </div>
  )
}

const SCROLL_FOLLOW_SLACK = 40

function initialRailOpen(key: string): boolean {
  if (typeof window === 'undefined') return true
  if (!window.matchMedia('(min-width: 1024px)').matches) return false
  return localStorage.getItem(key) !== 'false'
}

function systemDictationHintKey(models: TranscriptionModelRow[] | undefined) {
  const desktop = window as Window & { __FREEAPI_DESKTOP__?: boolean; __FREEAPI_PLATFORM__?: string }
  if (!desktop.__FREEAPI_DESKTOP__ || !models || models.some(m => m.modality === 'transcription' && m.keyCount > 0)) return
  if (desktop.__FREEAPI_PLATFORM__ === 'darwin') return 'playground.dictationMacShortcut'
  if (desktop.__FREEAPI_PLATFORM__ === 'win32') return 'playground.dictationWindowsShortcut'
}

const MODE_LABEL_KEYS: Record<SchoolTutorMode, string> = {
  step_by_step: 'school.modeStepByStep',
  socratic: 'school.modeSocratic',
  proof_rigor: 'school.modeProofRigor',
  exam_prep: 'school.modeExamPrep',
}

const LEVEL_LABEL_KEYS: Record<SchoolAcademicLevel, string> = {
  high_school: 'school.levelHighSchool',
  ap_ib: 'school.levelApIb',
  university: 'school.levelUniversity',
  olympiad: 'school.levelOlympiad',
}

const DEPTH_LABEL_KEYS: Record<SchoolReasoningDepth, string> = {
  standard: 'school.depthStandard',
  deep: 'school.depthDeep',
  exhaustive: 'school.depthExhaustive',
}

export default function SchoolPage() {
  const { t } = useI18n()
  const [initialRun] = useState<BackgroundChatRun | null>(() => peekRestorableBackgroundRun('school'))
  const [activeTutor, setActiveTutor] = useState<SchoolTutorId>(
    () => (initialRun?.tutor as SchoolTutorId | null) ?? readSchoolTutor(),
  )
  const [tutorMode, setTutorMode] = useState<SchoolTutorMode>(() => readSchoolMode())
  const [academicLevel, setAcademicLevel] = useState<SchoolAcademicLevel>(() => readSchoolLevel())
  const [reasoningDepth, setReasoningDepth] = useState<SchoolReasoningDepth>(() => readSchoolReasoningDepth())
  const [conversationTutors, setConversationTutors] = useState<Record<number, SchoolTutorId>>(
    () => readSchoolConversationTutors(),
  )
  const [messages, setMessages] = useState<ChatMessage[]>(() => initialRun?.messages ?? [])
  const [systemPrompt, setSystemPrompt] = useState<string>(
    () => localStorage.getItem(SCHOOL_STORAGE_KEYS.systemPrompt) ?? '',
  )
  const updateSystemPrompt = (v: string) => {
    setSystemPrompt(v)
    localStorage.setItem(SCHOOL_STORAGE_KEYS.systemPrompt, v)
  }
  const [sampling, setSampling] = useState<SamplingSettings>(() => readSampling())
  const updateSampling = (next: SamplingSettings) => {
    setSampling(next)
    writeSampling(next)
  }
  const [reasoningPrefs, setReasoningPrefs] = useState<ReasoningPrefs>(() => readReasoningPrefs())
  const [webSearch, setWebSearch] = useState<boolean>(
    () => localStorage.getItem(SCHOOL_STORAGE_KEYS.webSearch) === '1',
  )
  const updateWebSearch = (enabled: boolean) => {
    setWebSearch(enabled)
    localStorage.setItem(SCHOOL_STORAGE_KEYS.webSearch, enabled ? '1' : '0')
  }
  const [interactiveGraphs, setInteractiveGraphs] = useState<boolean>(
    () => localStorage.getItem(SCHOOL_STORAGE_KEYS.graphs) !== '0',
  )
  const updateInteractiveGraphs = (enabled: boolean) => {
    setInteractiveGraphs(enabled)
    localStorage.setItem(SCHOOL_STORAGE_KEYS.graphs, enabled ? '1' : '0')
  }
  const [mathInputOpen, setMathInputOpen] = useState<boolean>(
    () => localStorage.getItem(SCHOOL_STORAGE_KEYS.mathInputOpen) !== 'false',
  )
  const toggleMathInput = () => {
    setMathInputOpen(prev => {
      const next = !prev
      localStorage.setItem(SCHOOL_STORAGE_KEYS.mathInputOpen, String(next))
      return next
    })
  }
  const [promptPrefs, setPromptPrefs] = useState<PromptProcessingPrefs>(() => readPromptProcessingPrefs())
  const updatePromptPrefs = (next: PromptProcessingPrefs) => {
    setPromptPrefs(next)
    writePromptProcessingPrefs(next)
  }
  const [scanMode, setScanMode] = useState<boolean>(() => readScanModePref())
  const [sinhalaOverride, setSinhalaOverride] = useState<SinhalaAutoReplyOverride>(() =>
    readSinhalaAutoReplyOverride('school'),
  )
  const updateSinhalaOverride = (next: SinhalaAutoReplyOverride) => {
    setSinhalaOverride(next)
    writeSinhalaAutoReplyOverride('school', next)
  }
  const [translateMode, setTranslateMode] = useState(false)
  const [translateTone, setTranslateTone] = useState<SinhalaTranslationTone>('natural')
  const [translateGlossaryText, setTranslateGlossaryText] = useState('')
  const [backTranslate, setBackTranslate] = useState(false)
  const [preferSpecialist, setPreferSpecialist] = useState(true)
  const [calculatorOpen, setCalculatorOpen] = useState(false)
  const [segments, setSegments] = useState<ComposerSegment[]>(() => [createTextSegment('')])
  const [enhancingPrompt, setEnhancingPrompt] = useState(false)
  const [preEnhanceDraft, setPreEnhanceDraft] = useState<ComposerSegment[] | null>(null)
  const enhancedDraftTextRef = useRef<string | null>(null)
  const contextSummaryRef = useRef<ContextSummaryState | null>(initialRun?.contextSummary ?? null)
  const [loading, setLoading] = useState<boolean>(() => initialRun?.loading ?? false)
  const [selectedModel, setSelectedModel] = useState<string>(
    () => localStorage.getItem(SCHOOL_STORAGE_KEYS.model) ?? 'auto',
  )
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [dragging, setDragging] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const transcriptRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<SchoolComposerHandle | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const followRef = useRef(true)
  const lastScrollTopRef = useRef(0)
  const isMountedRef = useRef(true)

  const queryClient = useQueryClient()
  const [conversationId, setConversationId] = useState<number | null>(() => initialRun?.conversationId ?? null)
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => initialRailOpen(SCHOOL_STORAGE_KEYS.sidebarOpen))
  // Right settings rail starts collapsed by default on School so the math workspace stays spacious,
  // unless the user explicitly opened it and saved the preference.
  const [settingsOpen, setSettingsOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    if (!window.matchMedia('(min-width: 1024px)').matches) return false
    return localStorage.getItem(SCHOOL_STORAGE_KEYS.settingsOpen) === 'true'
  })
  const conversationIdRef = useRef<number | null>(initialRun?.conversationId ?? null)
  const titleRef = useRef(initialRun?.title ?? '')
  const createRef = useRef<Promise<number | null> | null>(initialRun?.createPromise ?? null)

  const { data: schoolConversations = [] } = useQuery<ConversationSummary[]>({
    queryKey: conversationsQueryKey('school'),
    queryFn: () => listConversations('school'),
  })
  const refreshConversations = () => {
    queryClient.invalidateQueries({ queryKey: conversationsQueryKey('school') })
  }

  const { data: keyData } = useQuery<{ apiKey: string }>({
    queryKey: ['unified-key'],
    queryFn: () => apiFetch('/api/settings/api-key'),
  })

  const { data: mediaData } = useQuery<{ models: TranscriptionModelRow[] }>({
    queryKey: ['media'],
    queryFn: () => apiFetch('/api/media'),
  })
  const mediaModels = mediaData?.models ?? []

  const { data: sinhalaAutoReplyGlobal = false } = useQuery<boolean>({
    queryKey: ['sinhala-auto-reply-setting'],
    queryFn: fetchSinhalaAutoReplySetting,
    staleTime: 30_000,
  })

  const searchReadiness = useSearchReadiness()
  const usableEngines = searchReadiness.readyEngines
  const webSearchAvailable = searchReadiness.available
  const webSearchUnavailableHint = searchReadinessHint(searchReadiness.data, searchReadiness.failed, searchReadiness.loading, t)
  const webSearchOn = webSearch && webSearchAvailable
  const transcriptionAvailable = hasTranscription(mediaModels)
  const shortcutHintKey = systemDictationHintKey(mediaData?.models)
  const dictationUnavailableHint = transcriptionAvailable ? undefined : t(shortcutHintKey ?? 'playground.dictationUnavailable')
  const [dictationChoice, setDictationChoice] = useState<string>(
    () => localStorage.getItem(DICTATION_MODEL_STORAGE_KEY) ?? DICTATION_AUTO,
  )
  const pickDictationModel = (v: string) => {
    setDictationChoice(v)
    localStorage.setItem(DICTATION_MODEL_STORAGE_KEY, v)
  }
  const dictationOptions = transcriptionOptions(mediaModels, t('playground.autoModel'))
  const dictationModel = resolveDictationModel(dictationChoice, mediaModels)

  const [artifact, setArtifact] = useState<Artifact | null>(null)
  const [artifactOpen, setArtifactOpen] = useState(false)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [artifactWidth, setArtifactWidth] = useState<number>(
    () => readArtifactWidth(localStorage.getItem(ARTIFACT_WIDTH_STORAGE_KEY), window.innerWidth),
  )
  const commitArtifactWidth = (w: number) => {
    const next = clampArtifactWidth(w, window.innerWidth)
    setArtifactWidth(next)
    localStorage.setItem(ARTIFACT_WIDTH_STORAGE_KEY, String(next))
  }
  const showArtifact = (a: Artifact) => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null }
    setArtifact(a)
    setArtifactOpen(true)
  }
  const closeArtifact = () => {
    setArtifactOpen(false)
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => { setArtifact(null); closeTimer.current = null }, ARTIFACT_PANEL_TRANSITION_MS)
  }
  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current) }, [])
  const openArtifact = useCallback((kind: ArtifactKind, language: string, code: string) => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null }
    setArtifact({
      id: `manual:${code.length}:${code.slice(0, 40)}`,
      kind,
      language,
      code,
      title: /<title[^>]*>([^<]{1,120})<\/title>/i.exec(code)?.[1]?.trim() ?? null,
      filename: kind === 'svg' ? 'artifact.svg' : 'artifact.html',
    })
    setArtifactOpen(true)
  }, [])
  const artifactHost = useMemo(() => ({ open: openArtifact, activeCode: artifact?.code ?? null }), [openArtifact, artifact?.code])

  const wasLoadingRef = useRef(false)
  useEffect(() => {
    if (loading) { wasLoadingRef.current = true; return }
    if (!wasLoadingRef.current) return
    wasLoadingRef.current = false
    const idx = messages.length - 1
    const last = messages[idx]
    if (!last || last.role !== 'assistant' || last.isError) return
    const found = extractArtifacts(last.content, idx)
    if (found.length === 0) return
    const timer = setTimeout(() => showArtifact(found[0]), 0)
    return () => clearTimeout(timer)
  }, [loading, messages])

  const { data: fallbackEntries = [] } = useQuery<FallbackEntry[]>({
    queryKey: ['fallback'],
    queryFn: () => apiFetch('/api/fallback'),
  })

  const { data: chains = [] } = useQuery<Chain[]>({
    queryKey: ['profiles'],
    queryFn: () => apiFetch('/api/profiles'),
  })
  const chainOptions = chains
    .filter(c => c.type === 'custom')
    .map(c => ({
      value: `auto:${c.name.toLowerCase()}`,
      label: c.emoji ? `${c.emoji} ${c.name}` : c.name,
      sub: `auto:${c.name.toLowerCase()}`,
      isNew: false,
      platforms: [] as string[],
    }))

  const unifyOn = true
  const availableModels = fallbackEntries.filter(e => e.keyCount > 0 && e.enabled)
  const modelOptions = buildModelOptions(availableModels, unifyOn)

  const reasoningControl = reasoningControlFor(selectedModel, availableModels)
  const reasoningChoice = resolveReasoning(reasoningPrefs, selectedModel, reasoningControl)
  const updateReasoning = (next: ReasoningChoice) => {
    const prefs = setReasoningChoice(reasoningPrefs, selectedModel, next)
    setReasoningPrefs(prefs)
    writeReasoningPrefs(prefs)
  }

  const selectMode = (mode: SchoolTutorMode) => {
    setTutorMode(mode)
    writeSchoolMode(mode)
  }

  const selectLevel = (level: SchoolAcademicLevel) => {
    setAcademicLevel(level)
    writeSchoolLevel(level)
  }

  const selectReasoningDepth = (depth: SchoolReasoningDepth) => {
    setReasoningDepth(depth)
    writeSchoolReasoningDepth(depth)
    if (reasoningControl && reasoningChoice) {
      const targetEffort = depth === 'standard'
        ? (reasoningControl.efforts.includes('medium') ? 'medium' : reasoningChoice.effort)
        : (reasoningControl.efforts.includes('high') ? 'high' : reasoningChoice.effort)
      const budgetOn = depth === 'exhaustive' && Boolean(reasoningControl.thinkingBudget)
        ? true
        : reasoningChoice.budgetOn
      updateReasoning({ ...reasoningChoice, effort: targetEffort, budgetOn })
    }
  }

  const visionValues = new Set(
    availableModels.filter(e => e.supportsVision).map(e => e.canonicalId ?? e.modelId),
  )
  const pendingImages = attachmentImages(attachments)
  const hasAnyVisionModel = visionValues.size > 0
  const pinnedTextOnlyWithImages = pendingImages.length > 0
    && selectedModel !== 'auto' && selectedModel !== 'fusion'
    && !selectedModel.startsWith('auto:')
    && !visionValues.has(selectedModel)
  const twoStageCoversTextModel = promptPrefs.twoStageVision && hasAnyVisionModel
  const modelBlindToImages = pinnedTextOnlyWithImages && !twoStageCoversTextModel
  const showTwoStageVisionHint = pinnedTextOnlyWithImages && twoStageCoversTextModel

  useEffect(() => {
    const el = transcriptRef.current
    if (!el) return
    lastScrollTopRef.current = el.scrollTop
    const onScroll = () => {
      const top = el.scrollTop
      const movedUp = top < lastScrollTopRef.current - 1
      lastScrollTopRef.current = top
      if (el.scrollHeight - top - el.clientHeight <= SCROLL_FOLLOW_SLACK) followRef.current = true
      else if (movedUp) followRef.current = false
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (followRef.current) messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const selectTutor = (tutor: SchoolTutorId) => {
    setActiveTutor(tutor)
    writeSchoolTutor(tutor)
    if (conversationIdRef.current !== null) {
      const activeId = conversationIdRef.current
      setConversationTutors(tagSchoolConversation(activeId, tutor))
      void updateConversation(activeId, { tutor })
        .then(() => refreshConversations())
        .catch(() => {})
    }
    requestAnimationFrame(() => composerRef.current?.focus())
  }

  const adoptConversation = (id: number, title: string, tutorForRow?: SchoolTutorId) => {
    conversationIdRef.current = id
    titleRef.current = title
    setConversationId(id)
    writeSchoolActiveConversationId(id)
    if (tutorForRow) {
      setConversationTutors(tagSchoolConversation(id, tutorForRow))
    }
  }

  const syncFromBackgroundRun = useCallback((run: BackgroundChatRun | null) => {
    if (!run) return
    setMessages(run.messages)
    setLoading(run.loading)
    setConversationId(run.conversationId)
    conversationIdRef.current = run.conversationId
    titleRef.current = run.title
    createRef.current = run.createPromise
    contextSummaryRef.current = run.contextSummary
    if (run.tutor) {
      setActiveTutor(run.tutor)
    }
    setConversationTutors(readSchoolConversationTutors())
  }, [])

  const ensureConversationIdForRun = (
    runId: number,
    msgs: ChatMessage[],
    modelAtSend: string,
    sysPromptAtSend: string,
    tutorAtCreate: SchoolTutorId,
  ): Promise<number | null> => {
    const activeRun = getBackgroundRun('school')
    if (activeRun && activeRun.runId === runId) {
      if (activeRun.conversationId !== null) return Promise.resolve(activeRun.conversationId)
      if (activeRun.createPromise) return activeRun.createPromise
    } else if (conversationIdRef.current !== null) {
      return Promise.resolve(conversationIdRef.current)
    }

    const promise = createConversation({
      surface: 'school',
      tutor: tutorAtCreate,
      title: autoTitle(msgs),
      messages: toStoredMessages(msgs),
      model: modelAtSend,
      systemPrompt: sysPromptAtSend.trim() || null,
    })
      .then(created => {
        const current = getBackgroundRun('school')
        if (current && current.runId === runId && !current.abortController.signal.aborted) {
          const updatedTutors = tagSchoolConversation(created.id, tutorAtCreate)
          writeSchoolActiveConversationId(created.id)
          updateBackgroundRunConversation('school', runId, {
            conversationId: created.id,
            title: created.title,
          })
          if (isMountedRef.current) {
            conversationIdRef.current = created.id
            titleRef.current = created.title
            setConversationId(created.id)
            setConversationTutors(updatedTutors)
          }
        }
        refreshConversations()
        return created.id
      })
      .catch(err => {
        const current = getBackgroundRun('school')
        if (current && current.runId === runId) {
          updateBackgroundRunConversation('school', runId, { createPromise: null })
        }
        if (isMountedRef.current && createRef.current === promise) {
          createRef.current = null
        }
        console.error('[school] could not create the conversation', err)
        return null
      })

    updateBackgroundRunConversation('school', runId, { createPromise: promise })
    createRef.current = promise
    return promise
  }

  const persistRunConversation = async (
    runId: number,
    msgs: ChatMessage[],
    modelAtSend: string,
    sysPromptAtSend: string,
    tutorAtSend: SchoolTutorId,
  ) => {
    const run = getBackgroundRun('school')
    if (!run || run.runId !== runId || run.abortController.signal.aborted) return
    const activeIdBefore = run.conversationId
    if (activeIdBefore !== null && isConversationDeleting('school', activeIdBefore)) return
    const id = await ensureConversationIdForRun(runId, msgs, modelAtSend, sysPromptAtSend, tutorAtSend)
    if (id === null || isConversationDeleting('school', id)) return
    const latestRun = getBackgroundRun('school')
    if (!latestRun || latestRun.runId !== runId || latestRun.abortController.signal.aborted) return
    try {
      const saved = await updateConversation(id, {
        title: latestRun.title || autoTitle(msgs),
        messages: toStoredMessages(msgs),
        model: modelAtSend,
        systemPrompt: sysPromptAtSend.trim() || null,
        tutor: tutorAtSend,
      })
      const afterSave = getBackgroundRun('school')
      if (afterSave && afterSave.runId === runId && afterSave.conversationId === id) {
        updateBackgroundRunConversation('school', runId, { title: saved.title })
        if (isMountedRef.current && conversationIdRef.current === id) {
          titleRef.current = saved.title
        }
      }
      refreshConversations()
    } catch (err) {
      const status = err && typeof err === 'object' ? (err as ApiError).status : undefined
      const current = getBackgroundRun('school')
      if (
        status === 404 &&
        !isConversationDeleting('school', id) &&
        current &&
        current.runId === runId &&
        current.conversationId === id
      ) {
        updateBackgroundRunConversation('school', runId, {
          conversationId: null,
          createPromise: null,
        })
        await ensureConversationIdForRun(runId, msgs, modelAtSend, sysPromptAtSend, tutorAtSend)
        refreshConversations()
        return
      }
      console.error('[school] could not save the conversation', err)
    }
  }

  const persistConversationSnapshot = async (
    msgs: ChatMessage[],
    snapshot: {
      id: number | null
      title: string
      createPromise: Promise<number | null> | null
      model: string
      systemPrompt: string
      tutor: SchoolTutorId
    },
  ) => {
    if (snapshot.id !== null && isConversationDeleting('school', snapshot.id)) return
    let id = snapshot.id
    if (id === null) {
      if (snapshot.createPromise) {
        id = await snapshot.createPromise
      } else {
        try {
          const created = await createConversation({
            surface: 'school',
            tutor: snapshot.tutor,
            title: autoTitle(msgs),
            messages: toStoredMessages(msgs),
            model: snapshot.model,
            systemPrompt: snapshot.systemPrompt.trim() || null,
          })
          tagSchoolConversation(created.id, snapshot.tutor)
          refreshConversations()
          id = created.id
        } catch (err) {
          console.error('[school] could not create the conversation', err)
          return
        }
      }
    }
    if (id === null || isConversationDeleting('school', id)) return
    try {
      await updateConversation(id, {
        title: snapshot.title || autoTitle(msgs),
        messages: toStoredMessages(msgs),
        model: snapshot.model,
        systemPrompt: snapshot.systemPrompt.trim() || null,
        tutor: snapshot.tutor,
      })
      refreshConversations()
    } catch (err) {
      console.error('[school] could not save the conversation', err)
    }
  }

  const resetConversationState = () => {
    abortBackgroundRun('school')
    conversationIdRef.current = null
    titleRef.current = ''
    createRef.current = null
    contextSummaryRef.current = null
    setLoading(false)
    setConversationId(null)
    writeSchoolActiveConversationId(null)
    setMessages([])
    setAttachments([])
    followRef.current = true
  }

  const flushCurrentConversation = () => {
    if (messages.length > 0) {
      void persistConversationSnapshot(messages, {
        id: conversationIdRef.current,
        title: titleRef.current,
        createPromise: createRef.current,
        model: selectedModel,
        systemPrompt,
        tutor: activeTutor,
      })
    }
  }

  function pickModel(v: string) {
    setSelectedModel(v)
    localStorage.setItem(SCHOOL_STORAGE_KEYS.model, v)
  }

  const openConversation = async (id: number) => {
    abortBackgroundRun('school')
    setLoading(false)
    const conversation = await getConversation(id, 'school')
    if (conversation.surface !== 'school') {
      throw new Error('Conversation belongs to another workspace')
    }
    createRef.current = null
    contextSummaryRef.current = null
    setMessages(conversation.messages)
    setAttachments([])
    pickModel(conversation.model ?? 'auto')
    updateSystemPrompt(conversation.systemPrompt ?? '')
    const savedTutor = conversation.tutor ?? readSchoolConversationTutors()[id]
    if (savedTutor) {
      setActiveTutor(savedTutor)
      writeSchoolTutor(savedTutor)
    }
    adoptConversation(conversation.id, conversation.title, savedTutor)
    followRef.current = true
    composerRef.current?.focus()
  }

  const handleSelectConversation = (id: number) => {
    if (id === conversationIdRef.current) return
    flushCurrentConversation()
    openConversation(id).catch(err => {
      console.error('[school] could not open the conversation', err)
      toast.error(t('playgroundSessions.loadFailed'))
      refreshConversations()
    })
  }

  const handleNewConversation = () => {
    flushCurrentConversation()
    resetConversationState()
    composerRef.current?.focus()
  }

  const handleRenameConversation = (id: number, title: string) => {
    updateConversation(id, { title })
      .then(saved => {
        if (conversationIdRef.current === id) titleRef.current = saved.title
        updateActiveRunTitle('school', id, saved.title)
        refreshConversations()
      })
      .catch(err => {
        console.error('[school] could not rename the conversation', err)
        toast.error(t('playgroundSessions.renameFailed'))
      })
  }

  const handleDeleteConversation = (id: number) => {
    if (isConversationDeleting('school', id)) return
    markConversationDeleting('school', id)
    const cloudId = schoolConversations.find(c => c.id === id)?.cloudId ?? null
    if (conversationIdRef.current === id) resetConversationState()
    deleteConversation(id, cloudId)
      .then(() => {
        setConversationTutors(untagSchoolConversation(id))
        if (conversationIdRef.current === id) resetConversationState()
        refreshConversations()
      })
      .catch(err => {
        const status = err && typeof err === 'object' ? (err as ApiError).status : undefined
        if (status === 404) {
          setConversationTutors(untagSchoolConversation(id))
          if (conversationIdRef.current === id) resetConversationState()
          refreshConversations()
          return
        }
        console.error('[school] could not delete the conversation', err)
        toast.error(t('playgroundSessions.deleteFailed'))
      })
      .finally(() => {
        unmarkConversationDeleting('school', id)
      })
  }

  const toggleSidebar = () => {
    setSidebarOpen(open => {
      localStorage.setItem(SCHOOL_STORAGE_KEYS.sidebarOpen, String(!open))
      return !open
    })
  }

  const toggleSettings = () => {
    setSettingsOpen(open => {
      localStorage.setItem(SCHOOL_STORAGE_KEYS.settingsOpen, String(!open))
      return !open
    })
  }

  useEffect(() => {
    isMountedRef.current = true
    const { run, detach } = attachBackgroundRun('school', snapshot => {
      if (!isMountedRef.current) return
      syncFromBackgroundRun(snapshot)
    })
    if (run) {
      queueMicrotask(() => {
        if (!isMountedRef.current) return
        const latest = getBackgroundRun('school')
        if (latest && latest.runId === run.runId) {
          syncFromBackgroundRun(latest)
        }
      })
    } else {
      const stored = readSchoolActiveConversationId()
      if (stored !== null) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        openConversation(stored).catch(() => writeSchoolActiveConversationId(null))
      }
    }
    return () => {
      isMountedRef.current = false
      detach()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const refreshContextSummaryInBackground = (
    runId: number,
    finalMessages: ChatMessage[],
    existingSummary: ContextSummaryState | null,
    smartTrimEnabled: boolean,
    signal: AbortSignal,
  ) => {
    if (!smartTrimEnabled) return
    void summarizeOlderTurnsInBackground({
      historyMessages: finalMessages,
      existing: existingSummary,
      signal,
    }).then(summary => {
      if (!summary || signal.aborted || !isBackgroundRunCurrent('school', runId)) return
      updateBackgroundRunContextSummary('school', runId, summary)
      if (isMountedRef.current) {
        contextSummaryRef.current = summary
      }
    })
  }

  const streamFusion = async (
    runId: number,
    signal: AbortSignal,
    stream: ReadableStream<Uint8Array>,
    baseMessages: ChatMessage[],
    start: number,
    modelAtSend: string,
    sysPromptAtSend: string,
    tutorAtSend: SchoolTutorId,
    smartTrimEnabled: boolean,
    promptProcessingMeta?: NonNullable<ChatMessage['meta']>['promptProcessing'],
  ) => {
    const reader = stream.getReader()
    const dec = new TextDecoder()
    let buf = ''
    let finalContent = ''
    const panel: FusionPanelEntry[] = []
    let judge: { platform: string; model: string } | null = null

    const flush = (streaming: boolean): ChatMessage[] => {
      const next: ChatMessage[] = [...baseMessages, {
        role: 'assistant',
        content: finalContent,
        meta: {
          latency: Date.now() - start,
          fusionPanel: [...panel],
          fusionJudge: judge,
          fusionStreaming: streaming,
          ...(promptProcessingMeta ? { promptProcessing: promptProcessingMeta } : {}),
        },
      }]
      if (isBackgroundRunCurrent('school', runId)) {
        updateBackgroundRunMessages('school', runId, next)
      }
      return next
    }
    flush(true)

    for (;;) {
      const { done, value } = await reader.read()
      if (signal.aborted || !isBackgroundRunCurrent('school', runId)) {
        try { await reader.cancel() } catch { /* ignore */ }
        return
      }
      if (done) break
      buf += dec.decode(value, { stream: true })
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const line of lines) {
        const tl = line.trim()
        if (!tl.startsWith('data:')) continue
        const d = tl.slice(5).trim()
        if (d === '[DONE]') continue
        let obj: { _fusion?: { event: string; platform: string; model: string; status?: 'ok' | 'failed'; content?: string; error?: string }; error?: { message: string }; choices?: Array<{ delta?: { content?: string } }> }
        try { obj = JSON.parse(d) } catch { continue }
        if (obj._fusion) {
          if (obj._fusion.event === 'panel') {
            panel.push({ platform: obj._fusion.platform, model: obj._fusion.model, status: obj._fusion.status, content: obj._fusion.content, error: obj._fusion.error })
          } else if (obj._fusion.event === 'judge') {
            judge = { platform: obj._fusion.platform, model: obj._fusion.model }
          }
          flush(true)
        } else if (obj.error) {
          finalContent = `${t('playground.errorPrefix')} ${obj.error.message}`
          flush(true)
        } else if (obj.choices) {
          const delta = obj.choices[0]?.delta?.content
          if (delta) { finalContent += delta; flush(true) }
        }
      }
    }
    if (signal.aborted || !isBackgroundRunCurrent('school', runId)) return
    const finished = flush(false)
    await persistRunConversation(runId, finished, modelAtSend, sysPromptAtSend, tutorAtSend)
    refreshContextSummaryInBackground(
      runId,
      finished,
      getBackgroundRun('school')?.contextSummary ?? null,
      smartTrimEnabled,
      signal,
    )
  }

  const streamChat = async (
    runId: number,
    signal: AbortSignal,
    stream: ReadableStream<Uint8Array>,
    baseMessages: ChatMessage[],
    start: number,
    routedVia: string | null,
    fallbackAttempts: string | null,
    modelAtSend: string,
    sysPromptAtSend: string,
    tutorAtSend: SchoolTutorId,
    smartTrimEnabled: boolean,
    webSearchMeta?: WebSearchMeta,
    promptProcessingMeta?: NonNullable<ChatMessage['meta']>['promptProcessing'],
  ) => {
    const via = routedVia
      ? { platform: routedVia.split('/')[0], model: routedVia.split('/').slice(1).join('/') }
      : undefined
    let content = ''
    let reasoning = ''
    let failure: string | null = null

    const flush = (streaming: boolean): ChatMessage[] => {
      const next: ChatMessage[] = [...baseMessages]
      const parsed = splitThinkContent(content, reasoning)
      if (parsed.content || parsed.reasoning || failure === null) {
        next.push({
          role: 'assistant',
          content: parsed.content,
          ...(parsed.reasoning ? { reasoning: parsed.reasoning } : {}),
          ...(streaming ? { streaming: true } : {}),
          meta: {
            platform: via?.platform,
            model: via?.model,
            latency: Date.now() - start,
            fallbackAttempts: fallbackAttempts ? parseInt(fallbackAttempts) : undefined,
            ...(webSearchMeta ? { webSearch: webSearchMeta } : {}),
            ...(promptProcessingMeta ? { promptProcessing: promptProcessingMeta } : {}),
          },
        })
      }
      if (failure !== null) next.push({ role: 'assistant', isError: true, content: failure })
      if (isBackgroundRunCurrent('school', runId)) {
        updateBackgroundRunMessages('school', runId, next)
      }
      return next
    }

    await readChatStream(stream, {
      onDelta: text => { content += text; flush(true) },
      onReasoning: text => { reasoning += text; flush(true) },
      onError: message => { failure = message; flush(true) },
    })
    if (signal.aborted || !isBackgroundRunCurrent('school', runId)) return
    const finished = flush(false)
    await persistRunConversation(runId, finished, modelAtSend, sysPromptAtSend, tutorAtSend)
    refreshContextSummaryInBackground(
      runId,
      finished,
      getBackgroundRun('school')?.contextSummary ?? null,
      smartTrimEnabled,
      signal,
    )
  }

  const addFiles = async (files: File[]) => {
    if (files.length === 0) return
    const accepted: Attachment[] = []
    let imageBytes = pendingImages.reduce((sum, url) => sum + dataUrlBytes(url), 0)
    let textBytes = attachedTextBytes(attachments)

    for (const file of files) {
      if (attachments.length + accepted.length >= MAX_ATTACHMENTS) {
        toast.error(t('playground.attachTooMany', { count: MAX_ATTACHMENTS }))
        break
      }
      const kind = classifyFile(file)
      if (!kind) {
        toast.error(t('playground.attachUnsupported', { name: file.name }))
        continue
      }
      try {
        if (kind === 'image') {
          const perImageBudget = remainingImageBudget(imageBytes)
          if (perImageBudget === null) {
            toast.error(t('playground.attachTooLarge', { name: file.name, max: formatBytes(MAX_TOTAL_IMAGE_BYTES) }))
            continue
          }
          const originalDataUrl = await readImageAttachment(file, { scanMode: false, maxBytes: perImageBudget })
          const dataUrl = scanMode
            ? await readImageAttachment(file, { scanMode: true, maxBytes: perImageBudget })
            : originalDataUrl
          imageBytes += dataUrlBytes(dataUrl)
          accepted.push({
            id: `${Date.now()}-${accepted.length}-${file.name}`,
            kind,
            name: file.name,
            dataUrl,
            originalDataUrl,
            scanMode,
          })
        } else {
          const text = await readTextAttachment(file, textBytes)
          textBytes += file.size
          accepted.push({ id: `${Date.now()}-${accepted.length}-${file.name}`, kind, name: file.name, text })
        }
      } catch (err) {
        const reason = err instanceof AttachmentError ? err.reason : 'unreadable'
        toast.error(reason !== 'too-large'
          ? t('playground.attachFailed', { name: file.name })
          : kind === 'text'
            ? t('playground.attachTextTooLarge', {
                name: file.name,
                size: formatBytes(file.size),
                max: formatBytes(MAX_TEXT_BYTES),
              })
            : t('playground.attachTooLarge', { name: file.name, max: formatBytes(MAX_IMAGE_BYTES) }))
      }
    }
    if (accepted.length > 0) setAttachments(prev => [...prev, ...accepted])
  }

  const applyScanModeToAttachments = async (nextScan: boolean, targetId?: string) => {
    const targets = attachments.filter(a => a.kind === 'image' && (targetId ? a.id === targetId : true))
    if (targets.length === 0) return
    const updatedMap = new Map<string, { dataUrl: string; originalDataUrl: string; scanMode: boolean }>()
    for (const item of targets) {
      const source = item.originalDataUrl ?? item.dataUrl
      if (!source) continue
      const desired = targetId ? !item.scanMode : nextScan
      const otherImageBytes = attachments.reduce((sum, a) => {
        if (a.kind !== 'image' || a.id === item.id) return sum
        const activeUrl = updatedMap.get(a.id)?.dataUrl ?? a.dataUrl
        return sum + (activeUrl ? dataUrlBytes(activeUrl) : 0)
      }, 0)
      const budget = remainingImageBudget(otherImageBytes) ?? MAX_IMAGE_BYTES
      try {
        const processed = desired
          ? await reprocessImageDataUrl(source, { scanMode: true, maxBytes: budget })
          : source
        updatedMap.set(item.id, { dataUrl: processed, originalDataUrl: source, scanMode: desired })
      } catch {
        // Keep existing image if reprocessing fails
      }
    }
    if (updatedMap.size > 0) {
      setAttachments(prev => prev.map(a => {
        const patch = updatedMap.get(a.id)
        return patch ? { ...a, ...patch } : a
      }))
    }
  }

  const toggleScanMode = (next: boolean) => {
    setScanMode(next)
    writeScanModePref(next)
    void applyScanModeToAttachments(next)
  }

  const removeAttachment = (id: string) => setAttachments(prev => prev.filter(a => a.id !== id))

  const handleInsertSymbol = (symbol: MathSymbolKey) => {
    composerRef.current?.insertSymbol(symbol)
  }

  const handleInsertCalculatorText = (text: string) => {
    const looksLikeEquation = text.includes('=')
    composerRef.current?.insertText(text, looksLikeEquation)
  }

  const handleEnhancePrompt = async () => {
    const raw = serializeSegments(segments).trim()
    if (!raw || loading || enhancingPrompt) return
    setEnhancingPrompt(true)
    try {
      const res = await enhancePromptRequest({
        prompt: raw,
        surface: 'school',
        tutor: activeTutor,
        hasImages: pendingImages.length > 0,
      })
      if (preEnhanceDraft === null) setPreEnhanceDraft(segments)
      enhancedDraftTextRef.current = res.enhancedPrompt
      setSegments(parseTextToSegments(res.enhancedPrompt))
      composerRef.current?.focus()
    } finally {
      setEnhancingPrompt(false)
    }
  }

  const handleUndoEnhance = () => {
    if (preEnhanceDraft === null) return
    setSegments(preEnhanceDraft)
    setPreEnhanceDraft(null)
    enhancedDraftTextRef.current = null
    composerRef.current?.focus()
  }

  const sendPrompt = async (overrideText?: string, options?: { skipAutoStructure?: boolean }) => {
    const text = (overrideText ?? serializeSegments(segments)).trim()
    if ((!text && attachments.length === 0) || loading) return

    const alreadyEnhanced =
      overrideText === undefined &&
      enhancedDraftTextRef.current !== null &&
      text === enhancedDraftTextRef.current.trim()
    if (overrideText === undefined) {
      setPreEnhanceDraft(null)
      enhancedDraftTextRef.current = null
    }

    const stagedAttachments = overrideText === undefined ? attachments : []
    const stagedImages = overrideText === undefined ? pendingImages : []
    const usedScanMode = stagedAttachments.some(a => a.kind === 'image' && a.scanMode)
    const modelAtSend = selectedModel
    const sysPromptAtSend = systemPrompt
    const tutorAtSend = activeTutor
    const tutorModeAtSend = tutorMode
    const levelAtSend = academicLevel
    const depthAtSend = reasoningDepth
    const smartTrimEnabled = promptPrefs.smartContextTrimming
    const prevContextSummary = contextSummaryRef.current
    const priorHistoryCount = messages.length

    const userMsg: ChatMessage = {
      role: 'user',
      content: composeText(text, stagedAttachments),
      ...(stagedImages.length > 0 ? { images: stagedImages } : {}),
    }
    const newMessages = [...messages, userMsg]
    followRef.current = true
    setMessages(newMessages)
    if (overrideText === undefined) {
      setSegments([createTextSegment('')])
      setAttachments([])
    }
    setLoading(true)
    composerRef.current?.focus()

    const { runId, signal } = startBackgroundRun({
      surface: 'school',
      conversationId: conversationIdRef.current,
      title: titleRef.current,
      createPromise: createRef.current,
      messages: newMessages,
      model: modelAtSend,
      systemPrompt: sysPromptAtSend,
      tutor: tutorAtSend,
      contextSummary: prevContextSummary,
    })

    void ensureConversationIdForRun(runId, newMessages, modelAtSend, sysPromptAtSend, tutorAtSend)

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (keyData?.apiKey) headers['Authorization'] = `Bearer ${keyData.apiKey}`
      const base = import.meta.env.BASE_URL.replace(/\/$/, '')

      // Sinhala-to-English dedicated Translate Mode or explicit "translate ... to English" Sinhala request.
      const shouldTranslateSiEn =
        !options?.skipAutoStructure &&
        stagedImages.length === 0 &&
        Boolean(text) &&
        (translateMode || isSinhalaToEnglishTranslationPrompt(text))
      if (shouldTranslateSiEn) {
        const trStart = Date.now()
        const glossary = parseGlossaryText(translateGlossaryText)
        const trRes = await translateSinhalaToEnglishRequest({
          text: composeText(text, stagedAttachments),
          tone: translateTone,
          glossary,
          backTranslate,
          preferSpecialist,
          signal,
        })
        if (signal.aborted || !isBackgroundRunCurrent('school', runId)) return
        const parts = trRes.modelUsed.split('/')
        const trPlatform = parts.length > 1 ? parts[0] : undefined
        const trModel = parts.length > 1 ? parts.slice(1).join('/') : trRes.modelUsed
        const answered: ChatMessage[] = [...newMessages, {
          role: 'assistant',
          content: trRes.translation,
          meta: {
            platform: trPlatform,
            model: trModel,
            latency: Date.now() - trStart,
            promptProcessing: {
              taskProfile: 'code_math_precision',
              subType: 'translation',
              intent: 'translation',
              translationMode: true,
              translationTone: trRes.tone,
              translationMethod: trRes.method,
              ...(trRes.specialistModel ? { translationSpecialist: trRes.specialistModel } : {}),
              ...(trRes.preservedStructure ? { translationPreservedStructure: true } : {}),
              ...(trRes.glossaryApplied > 0 ? { translationGlossaryCount: trRes.glossaryApplied } : {}),
              ...(trRes.backTranslation ? {
                backTranslation: trRes.backTranslation,
                backTranslationModel: trRes.backTranslationModel,
              } : {}),
            },
          },
        }]
        updateBackgroundRunMessages('school', runId, answered)
        await persistRunConversation(runId, answered, modelAtSend, sysPromptAtSend, tutorAtSend)
        refreshContextSummaryInBackground(runId, answered, prevContextSummary, smartTrimEnabled, signal)
        return
      }

      // Stage 1: Two-stage Vision -> Reasoning verbatim OCR when images are attached.
      let visionTranscription: string | undefined
      let visionModelUsed: string | undefined
      let visionHasUnclear = false
      let twoStageVisionUsed = false
      if (stagedImages.length > 0 && promptPrefs.twoStageVision && hasAnyVisionModel) {
        const visionRes = await transcribeImagesForReasoningRequest({
          images: stagedImages,
          userPrompt: text,
          surface: 'school',
          tutor: tutorAtSend,
          scanMode: usedScanMode,
          signal,
        })
        if (signal.aborted || !isBackgroundRunCurrent('school', runId)) return
        if (visionRes.transcription && !visionRes.fallbackToDirectVision) {
          visionTranscription = visionRes.transcription
          visionModelUsed = visionRes.modelUsed
          visionHasUnclear = visionRes.hasUnclearSpans
          twoStageVisionUsed = true
        }
      }

      const stageMessages: ChatMessage[] = twoStageVisionUsed && visionTranscription
        ? newMessages.map((m, idx) =>
            idx === newMessages.length - 1 ? { ...m, visionTranscription } : m,
          )
        : newMessages
      if (twoStageVisionUsed) {
        updateBackgroundRunMessages('school', runId, stageMessages)
      }

      let searchContext: string | null = null
      let webSearchMeta: WebSearchMeta | undefined
      if (webSearchOn && text) {
        const searchStart = Date.now()
        try {
          const res = await fetch(`${base}/v1/search`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ query: text, max_results: 5 }),
            signal,
          })
          if (!res.ok) {
            const err = await readErrorBody(res, '/v1/search')
            throw new Error(err.error?.message ?? err.message ?? `HTTP ${res.status}`)
          }
          const found = await readJsonResponse<SearchResult>(res, '/v1/search')
          if (found.results.length > 0) {
            searchContext = searchContextMessage(found)
            webSearchMeta = {
              engine: searchProviderName(found.provider),
              latency: Date.now() - searchStart,
              sources: found.results.map(r => ({ title: r.title, url: r.url })),
            }
          }
        } catch (err) {
          if (signal.aborted || (err instanceof Error && err.name === 'AbortError')) throw err
          toast.error(t('search.playgroundFailed', { reason: err instanceof Error ? err.message : String(err) }))
        }
      }
      if (signal.aborted || !isBackgroundRunCurrent('school', runId)) return

      let outboundUserContent: string | undefined
      let enhancedByAuto = false
      let enhancedPromptForTrace: string | undefined
      if (
        shouldAutoStructurePrompt(text, {
          enabled: promptPrefs.autoStructurePrompt,
          alreadyEnhanced,
          skipAutoStructure: options?.skipAutoStructure,
        })
      ) {
        const enhanced = await enhancePromptRequest({
          prompt: text,
          surface: 'school',
          tutor: tutorAtSend,
          hasImages: stagedImages.length > 0,
          signal,
        })
        if (signal.aborted || !isBackgroundRunCurrent('school', runId)) return
        if (enhanced.enhancedPrompt && enhanced.enhancedPrompt.trim() !== text) {
          outboundUserContent = composeText(enhanced.enhancedPrompt, stagedAttachments)
          enhancedByAuto = true
          enhancedPromptForTrace = enhanced.enhancedPrompt
        }
      }

      if (twoStageVisionUsed && visionTranscription) {
        outboundUserContent = composeUserContentWithVisionTranscript(
          outboundUserContent ?? userMsg.content,
          visionTranscription,
          visionModelUsed,
        )
      }

      const analysisPrompt = [text || userMsg.content, visionTranscription].filter(Boolean).join('\n\n')
      const promptIntent = classifyPromptIntentClient(analysisPrompt, {
        surface: 'school',
        hasImages: !twoStageVisionUsed && stagedImages.length > 0,
        hasContextHistory: priorHistoryCount > 0,
      })

      const taskAware = resolveTaskAwareRequestParams({
        prompt: analysisPrompt,
        surface: 'school',
        sampling,
        reasoningChoice,
        reasoningControl,
        hasExplicitReasoningPref: Object.prototype.hasOwnProperty.call(reasoningPrefs, modelAtSend),
        hasImages: stagedImages.length > 0,
        prefs: promptPrefs,
      })

      const isFusion = modelAtSend === 'fusion'
      const escalateToFusion = shouldEscalateAutoToFusion({
        selectedModel: modelAtSend,
        intent: promptIntent,
        prefs: promptPrefs,
        availableModelCount: availableModels.length,
        skipVerification: Boolean(options?.skipAutoStructure),
      })
      const useFusion = isFusion || escalateToFusion
      const intentFrame = promptPrefs.intentFraming
        ? buildIntentClarifyingFrame(promptIntent, { surface: 'school' })
        : null
      const visionScaffold = stagedImages.length > 0 && promptPrefs.visionScaffolding
        ? buildVisionScaffoldingPrompt({
            twoStageUsed: twoStageVisionUsed,
            hasUnclearSpans: visionHasUnclear,
            surface: 'school',
          })
        : null

      const sinhalaMatchEnabled = resolveSinhalaAutoReplyEnabled(sinhalaAutoReplyGlobal, sinhalaOverride)
      const sinhalaDetection =
        sinhalaMatchEnabled && text
          ? await detectSinhalaWithServerFallback(text, signal)
          : null
      if (signal.aborted || !isBackgroundRunCurrent('school', runId)) return
      const sinhalaAutoReplyActive = Boolean(sinhalaDetection?.isSinhala)

      const combinedSystemPrompt = buildSchoolSystemPrompt(tutorAtSend, {
        mode: tutorModeAtSend,
        level: levelAtSend,
        reasoningDepth: depthAtSend,
        customPrompt: sysPromptAtSend,
      })
      const graphHint = interactiveGraphs && shouldIncludeGraphHint(stageMessages) ? GRAPH_SYSTEM_HINT : null
      const systemMessages: Array<{ role: 'system'; content: string }> = [
        { role: 'system', content: combinedSystemPrompt },
        ...(sinhalaAutoReplyActive ? [{ role: 'system' as const, content: SINHALA_AUTO_REPLY_DIRECTIVE }] : []),
        ...(intentFrame ? [{ role: 'system' as const, content: intentFrame }] : []),
        ...(visionScaffold ? [{ role: 'system' as const, content: visionScaffold }] : []),
        ...(graphHint ? [{ role: 'system' as const, content: graphHint }] : []),
        ...(searchContext ? [{ role: 'system' as const, content: searchContext }] : []),
      ]
      const smartContext = buildSmartContextMessages({
        systemMessages,
        historyMessages: stageMessages,
        overrideLastUserContent: outboundUserContent,
        summaryState: prevContextSummary,
        enabled: smartTrimEnabled,
        imageDetail: promptPrefs.visionScaffolding ? 'high' : undefined,
        stripCurrentTurnImages: twoStageVisionUsed,
      })
      const promptProcessingMeta: NonNullable<ChatMessage['meta']>['promptProcessing'] | undefined =
        enhancedByAuto ||
        smartContext.trimmed ||
        taskAware.classification.profile !== 'general' ||
        Boolean(intentFrame) ||
        escalateToFusion ||
        promptIntent.intent !== 'general_qa' ||
        twoStageVisionUsed ||
        (stagedImages.length > 0 && promptPrefs.visionScaffolding) ||
        usedScanMode ||
        sinhalaAutoReplyActive
          ? {
              taskProfile: taskAware.classification.profile,
              subType: taskAware.classification.subType,
              intent: promptIntent.intent,
              ...(intentFrame ? { intentFramed: true } : {}),
              ...(escalateToFusion ? { verifiedByFusion: true } : {}),
              ...(promptIntent.hardReasons.length > 0 ? { hardReasons: promptIntent.hardReasons } : {}),
              ...(enhancedByAuto ? { enhanced: true, enhancedPrompt: enhancedPromptForTrace } : {}),
              ...(smartContext.trimmed ? { contextTrimmed: true } : {}),
              ...(twoStageVisionUsed ? {
                visionTwoStage: true,
                visionModel: visionModelUsed,
                visionTranscription,
              } : {}),
              ...(stagedImages.length > 0 && promptPrefs.visionScaffolding ? { visionHighDetail: true } : {}),
              ...(usedScanMode ? { visionScanMode: true } : {}),
              ...(sinhalaAutoReplyActive && sinhalaDetection ? {
                sinhalaDetected: true,
                sinhalaScript: sinhalaDetection.script,
                sinhalaConfidence: sinhalaDetection.confidence,
                sinhalaDetectionMethod: sinhalaDetection.method,
                sinhalaAutoReply: true,
              } : {}),
            }
          : undefined

      const body: Record<string, unknown> = {
        messages: smartContext.messages,
        ...taskAware.samplingParams,
        ...taskAware.reasoningParams,
      }
      if (escalateToFusion) {
        body.model = 'fusion'
        body.fusion = {
          k: Math.min(3, availableModels.length),
          strategy: 'synthesize',
          expose_panel: true,
        }
      } else if (modelAtSend !== 'auto') {
        body.model = modelAtSend
      }
      body.stream = true

      const start = Date.now()
      const res = await fetch(`${base}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          ...headers,
          'X-FreeLLM-Stream-Errors': 'sse',
          'X-FreeLLM-Intent': promptIntent.intent,
        },
        body: JSON.stringify(body),
        signal,
      })
      if (signal.aborted || !isBackgroundRunCurrent('school', runId)) return

      const latency = Date.now() - start
      const routedVia = res.headers.get('X-Routed-Via')
      const fallbackAttempts = res.headers.get('X-Fallback-Attempts')

      if (!res.ok) {
        const err = await readErrorBody(res, '/v1/chat/completions')
        const isPausedRateLimit =
          res.status === 429 &&
          (err.error?.code === 'rate_limit_exceeded' ||
            typeof err.error?.pausedKeyCount === 'number' ||
            typeof err.error?.retryAtMs === 'number')
        const failed: ChatMessage[] = [...stageMessages, {
          role: 'assistant',
          isError: true,
          content: err.error?.message ?? t('common.unknownError'),
          ...(isPausedRateLimit ? {
            pauseInfo: {
              pausedKeyCount: typeof err.error?.pausedKeyCount === 'number' ? err.error.pausedKeyCount : undefined,
              retryAtMs: typeof err.error?.retryAtMs === 'number' ? err.error.retryAtMs : null,
              allReturnSameMinute: typeof err.error?.allReturnSameMinute === 'boolean' ? err.error.allReturnSameMinute : undefined,
            },
          } : {}),
        }]
        updateBackgroundRunMessages('school', runId, failed)
        await persistRunConversation(runId, failed, modelAtSend, sysPromptAtSend, tutorAtSend)
        return
      }

      const contentType = (res.headers.get('Content-Type') ?? '').toLowerCase()
      if (useFusion && res.body && contentType.includes('text/event-stream')) {
        await streamFusion(
          runId,
          signal,
          res.body,
          stageMessages,
          start,
          modelAtSend,
          sysPromptAtSend,
          tutorAtSend,
          smartTrimEnabled,
          promptProcessingMeta,
        )
        return
      }

      if (!useFusion && res.body && contentType.includes('text/event-stream')) {
        await streamChat(
          runId,
          signal,
          res.body,
          stageMessages,
          start,
          routedVia,
          fallbackAttempts,
          modelAtSend,
          sysPromptAtSend,
          tutorAtSend,
          smartTrimEnabled,
          webSearchMeta,
          promptProcessingMeta,
        )
        return
      }

      const data = await readJsonResponse<{
        choices?: Array<{
          message?: {
            content?: string
            reasoning_content?: string
            reasoning?: string
          }
        }>
        _routed_via?: { platform?: string; model?: string }
        _fusion?: { panel: { platform: string; model: string }[]; judge: { platform: string; model: string } | null }
      }>(res, '/v1/chat/completions')
      if (signal.aborted || !isBackgroundRunCurrent('school', runId)) return
      const msg = data.choices?.[0]?.message
      const rawContent = msg?.content ?? JSON.stringify(data, null, 2)
      const rawMsgReasoning = typeof msg?.reasoning_content === 'string'
        ? msg.reasoning_content
        : typeof msg?.reasoning === 'string'
          ? msg.reasoning
          : ''
      const parsedReply = splitThinkContent(rawContent, rawMsgReasoning)
      const via = data._routed_via ?? (routedVia ? {
        platform: routedVia.split('/')[0],
        model: routedVia.split('/').slice(1).join('/'),
      } : undefined)
      const fusion = data._fusion as
        | { panel: { platform: string; model: string }[]; judge: { platform: string; model: string } | null }
        | undefined

      const answered: ChatMessage[] = [...stageMessages, {
        role: 'assistant',
        content: parsedReply.content,
        ...(parsedReply.reasoning ? { reasoning: parsedReply.reasoning } : {}),
        meta: {
          platform: via?.platform,
          model: via?.model,
          latency,
          fallbackAttempts: fallbackAttempts ? parseInt(fallbackAttempts) : undefined,
          fusionPanel: fusion?.panel,
          fusionJudge: fusion?.judge,
          ...(webSearchMeta ? { webSearch: webSearchMeta } : {}),
          ...(promptProcessingMeta ? { promptProcessing: promptProcessingMeta } : {}),
        },
      }]
      updateBackgroundRunMessages('school', runId, answered)
      await persistRunConversation(runId, answered, modelAtSend, sysPromptAtSend, tutorAtSend)
      refreshContextSummaryInBackground(runId, answered, prevContextSummary, smartTrimEnabled, signal)
    } catch (err: unknown) {
      if (signal.aborted || (err instanceof Error && err.name === 'AbortError')) return
      const message = err instanceof Error ? err.message : String(err)
      const failed: ChatMessage[] = [...newMessages, {
        role: 'assistant',
        isError: true,
        content: message,
      }]
      if (isBackgroundRunCurrent('school', runId)) {
        updateBackgroundRunMessages('school', runId, failed)
        await persistRunConversation(runId, failed, modelAtSend, sysPromptAtSend, tutorAtSend)
      }
    } finally {
      finishBackgroundRun('school', runId)
      if (isMountedRef.current) {
        setTimeout(() => {
          if (isMountedRef.current) composerRef.current?.focus()
        }, 0)
      }
    }
  }

  const handleSend = () => {
    void sendPrompt()
  }

  const pickerOptions = [
    { value: 'auto', label: t('playground.autoModel'), sub: '', isNew: false, platforms: [] as string[] },
    { value: 'fusion', label: t('playground.fusionModel'), sub: '', isNew: false, platforms: [] as string[] },
    ...chainOptions,
    ...modelOptions
      .slice()
      .sort((a, b) =>
        a.sizeTier - b.sizeTier ||
        a.intelligenceRank - b.intelligenceRank ||
        a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }))
      .map(o => ({
        value: o.value,
        label: o.label,
        sub: o.providerCount > 1 ? t('models.providerCount', { count: o.providerCount }) : o.platform,
        isNew: false,
        platforms: o.providerCount > 1 ? o.platforms : [],
        note: pendingImages.length > 0 && !visionValues.has(o.value) && !twoStageCoversTextModel
          ? t('playground.noVisionBadge')
          : undefined,
      })),
  ]

  const activeModelLabel = selectedModel === 'auto'
    ? t('playground.autoModel')
    : selectedModel === 'fusion'
    ? t('playground.fusionModel')
    : selectedModel.startsWith('auto:')
    ? chainOptions.find(o => o.value === selectedModel)?.label ?? selectedModel
    : modelOptions.find(o => o.value === selectedModel)?.label ?? selectedModel

  const tutorConfig = SCHOOL_TUTORS[activeTutor]

  const composerSection = (
    <div
      className={`mx-auto w-full max-w-3xl transition-colors ${
        messages.length > 0 ? 'px-6 pb-4 pt-1' : ''
      } ${dragging ? 'rounded-2xl bg-sky-500/5 ring-1 ring-inset ring-sky-500/40' : ''}`}
      onDragOver={e => { e.preventDefault(); setDragging(true) }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false) }}
      onDrop={e => {
        e.preventDefault()
        setDragging(false)
        addFiles([...e.dataTransfer.files])
      }}
    >
      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {attachments.map(a => (
            <div key={a.id} className="relative flex items-center gap-1.5 rounded-lg border bg-background py-1 pl-1.5 pr-6 text-xs">
              {a.kind === 'image' && a.dataUrl
                ? <img src={a.dataUrl} alt="" className="size-8 rounded object-cover" />
                : <FileText className="size-4 shrink-0 text-muted-foreground" />}
              <span className="max-w-[140px] truncate">{a.name}</span>
              {a.kind === 'image' && (
                <button
                  type="button"
                  onClick={() => { void applyScanModeToAttachments(!a.scanMode, a.id) }}
                  title={t('playground.scanModeToggle')}
                  aria-pressed={Boolean(a.scanMode)}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                    a.scanMode
                      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <ScanSearch className="size-3" />
                  <span>{t('playground.scanChipLabel')}</span>
                </button>
              )}
              <button
                type="button"
                aria-label={t('common.remove')}
                title={t('common.remove')}
                onClick={() => removeAttachment(a.id)}
                className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      {modelBlindToImages && (
        <div className="mb-2 flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span>{t('playground.visionWarning', { model: activeModelLabel })}</span>
        </div>
      )}
      {showTwoStageVisionHint && (
        <div className="mb-2 flex items-start gap-1.5 text-xs text-sky-600 dark:text-sky-400">
          <ScanSearch className="mt-0.5 size-3.5 shrink-0" />
          <span>{t('playground.visionTwoStageInfo', { model: activeModelLabel })}</span>
        </div>
      )}
      {calculatorOpen && (
        <ScientificCalculator
          onInsert={handleInsertCalculatorText}
          onClose={() => setCalculatorOpen(false)}
        />
      )}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTRIBUTE}
        className="hidden"
        onChange={e => {
          addFiles([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      <SinhalaTranslateBar
        open={translateMode}
        onClose={() => setTranslateMode(false)}
        tone={translateTone}
        onToneChange={setTranslateTone}
        glossaryText={translateGlossaryText}
        onGlossaryTextChange={setTranslateGlossaryText}
        backTranslate={backTranslate}
        onBackTranslateChange={setBackTranslate}
        preferSpecialist={preferSpecialist}
        onPreferSpecialistChange={setPreferSpecialist}
      />
      <SchoolComposer
        composerRef={composerRef}
        segments={segments}
        onSegmentsChange={next => {
          setSegments(next)
          if (preEnhanceDraft !== null && !segmentsHasContent(next, 0)) setPreEnhanceDraft(null)
        }}
        onPasteFiles={addFiles}
        placeholder={translateMode ? t('playground.translateInputPlaceholder') : t('school.inputPlaceholder')}
        hasContent={segmentsHasContent(segments, attachments.length)}
        loading={loading}
        onSend={handleSend}
        onAttach={() => fileInputRef.current?.click()}
        mathInputOpen={mathInputOpen}
        onToggleMathInput={toggleMathInput}
        calculatorOpen={calculatorOpen}
        onToggleCalculator={() => setCalculatorOpen(prev => !prev)}
        labels={{
          add: t('playground.addMenu'),
          attach: t('playground.attach'),
          send: t('playground.send'),
          sending: t('playground.sending'),
        }}
        dictation={{
          onUnavailable: dictationUnavailableHint ? () => {
            if (shortcutHintKey) composerRef.current?.focus()
            toast.info(dictationUnavailableHint)
          } : undefined,
          model: dictationModel,
          apiKey: keyData?.apiKey,
        }}
        webSearch={{
          enabled: webSearchOn,
          available: webSearchAvailable,
          label: t('search.playgroundToggle'),
          unavailableHint: webSearchUnavailableHint,
          onToggle: updateWebSearch,
        }}
        scanMode={{
          enabled: scanMode,
          label: t('playground.scanModeToggle'),
          hint: t('playground.scanModeHint'),
          onToggle: toggleScanMode,
        }}
        translateMode={{
          enabled: translateMode,
          label: t('playground.translateModeToggle'),
          hint: t('playground.translateModeHint'),
          onToggle: setTranslateMode,
        }}
        enhance={{
          enhancing: enhancingPrompt,
          canUndo: preEnhanceDraft !== null,
          label: t('playground.enhancePrompt'),
          enhancingLabel: t('playground.enhancingPrompt'),
          undoLabel: t('playground.undoEnhancePrompt'),
          onEnhance: () => { void handleEnhancePrompt() },
          onUndo: handleUndoEnhance,
        }}
      />
      {mathInputOpen && (
        <MathInputKeyboard
          onInsert={handleInsertSymbol}
          onClose={toggleMathInput}
        />
      )}
    </div>
  )

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden [&_svg]:stroke-[1.5]">
      <SchoolSidebar
        conversations={schoolConversations}
        conversationTutors={conversationTutors}
        activeId={conversationId}
        activeTutor={activeTutor}
        open={sidebarOpen}
        onToggle={toggleSidebar}
        onSelectTutor={selectTutor}
        onNew={handleNewConversation}
        onSelect={handleSelectConversation}
        onRename={handleRenameConversation}
        onDelete={handleDeleteConversation}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {messages.length > 0 && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-background/70 px-6 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-sky-600 text-white">
                <SchoolTutorIcon tutor={activeTutor} className="size-4" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold leading-tight">
                  <span className="truncate">{tutorConfig.name}</span>
                  <span aria-hidden="true" className="text-muted-foreground">·</span>
                  <span className="truncate text-xs font-normal text-muted-foreground">
                    {activeModelLabel}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Select value={tutorMode} onValueChange={v => { if (v) selectMode(v as SchoolTutorMode) }}>
                <SelectTrigger className="h-7 w-auto gap-1.5 px-2.5 text-xs" aria-label={t('school.modeLabel')}>
                  <SelectValue>{(v: string) => t(MODE_LABEL_KEYS[v as SchoolTutorMode])}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end" alignItemWithTrigger={false}>
                  {SCHOOL_TUTOR_MODES.map(m => (
                    <SelectItem key={m} value={m} label={t(MODE_LABEL_KEYS[m])}>
                      {t(MODE_LABEL_KEYS[m])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={academicLevel} onValueChange={v => { if (v) selectLevel(v as SchoolAcademicLevel) }}>
                <SelectTrigger className="h-7 w-auto gap-1.5 px-2.5 text-xs" aria-label={t('school.levelLabel')}>
                  <SelectValue>{(v: string) => t(LEVEL_LABEL_KEYS[v as SchoolAcademicLevel])}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end" alignItemWithTrigger={false}>
                  {SCHOOL_ACADEMIC_LEVELS.map(lv => (
                    <SelectItem key={lv} value={lv} label={t(LEVEL_LABEL_KEYS[lv])}>
                      {t(LEVEL_LABEL_KEYS[lv])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={reasoningDepth} onValueChange={v => { if (v) selectReasoningDepth(v as SchoolReasoningDepth) }}>
                <SelectTrigger className="h-7 w-auto gap-1.5 px-2.5 text-xs" aria-label={t('school.depthLabel')}>
                  <Brain className="size-3 text-sky-600 dark:text-sky-400" />
                  <SelectValue>{(v: string) => t(DEPTH_LABEL_KEYS[v as SchoolReasoningDepth])}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end" alignItemWithTrigger={false}>
                  {SCHOOL_REASONING_DEPTHS.map(d => (
                    <SelectItem key={d} value={d} label={t(DEPTH_LABEL_KEYS[d])}>
                      {t(DEPTH_LABEL_KEYS[d])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="hidden items-center gap-1 rounded-lg border bg-muted/40 p-0.5 lg:inline-flex" role="tablist" aria-label={t('school.tutorsHeading')}>
                {SCHOOL_TUTOR_ORDER.map(id => {
                  const active = activeTutor === id
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => selectTutor(id)}
                      className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-sky-600 text-white shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {SCHOOL_TUTORS[id].name}
                    </button>
                  )
                })}
              </div>
              <Button variant="outline" size="sm" onClick={handleNewConversation} className="h-7 gap-1.5 px-2.5 text-xs">
                <SquarePen className="size-3.5" />
                <span className="hidden sm:inline">{t('school.newProblem')}</span>
              </Button>
            </div>
          </div>
        )}

        <div ref={transcriptRef} className="min-h-0 flex-1 overflow-y-auto p-6">
          <div className={`mx-auto flex min-h-full w-full flex-col ${messages.length > 0 ? 'max-w-[67rem]' : 'max-w-3xl'}`}>
            {messages.length === 0 ? (
              <div className="my-auto flex flex-col items-center py-6">
                <div className="mb-5 flex flex-col items-center text-center">
                  <div className="mb-3 flex items-center gap-3">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sky-600 text-white shadow-sm">
                      <SchoolTutorIcon tutor={activeTutor} className="size-6" />
                    </span>
                    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                      {t(tutorConfig.headlineKey)}
                    </h1>
                  </div>
                  <p className="max-w-xl text-sm text-muted-foreground">
                    {t(tutorConfig.subtitleKey)}
                  </p>

                  <div
                    className="mt-5 inline-flex items-center gap-1 rounded-full border bg-card p-1 shadow-xs"
                    role="tablist"
                    aria-label={t('school.tutorsHeading')}
                  >
                    {SCHOOL_TUTOR_ORDER.map(id => {
                      const active = activeTutor === id
                      return (
                        <button
                          key={id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => selectTutor(id)}
                          className={`whitespace-nowrap shrink-0 rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
                            active
                              ? 'bg-sky-600 text-white shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {SCHOOL_TUTORS[id].name}
                        </button>
                      )
                    })}
                  </div>

                  <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                    <div className="inline-flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground">{t('school.modeLabel')}</span>
                      <Select value={tutorMode} onValueChange={v => { if (v) selectMode(v as SchoolTutorMode) }}>
                        <SelectTrigger className="h-7 w-auto gap-1.5 px-2.5 text-xs" aria-label={t('school.modeLabel')}>
                          <SelectValue>{(v: string) => t(MODE_LABEL_KEYS[v as SchoolTutorMode])}</SelectValue>
                        </SelectTrigger>
                        <SelectContent align="center" alignItemWithTrigger={false}>
                          {SCHOOL_TUTOR_MODES.map(m => (
                            <SelectItem key={m} value={m} label={t(MODE_LABEL_KEYS[m])}>
                              {t(MODE_LABEL_KEYS[m])}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <span aria-hidden="true" className="text-muted-foreground/40">·</span>
                    <div className="inline-flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground">{t('school.levelLabel')}</span>
                      <Select value={academicLevel} onValueChange={v => { if (v) selectLevel(v as SchoolAcademicLevel) }}>
                        <SelectTrigger className="h-7 w-auto gap-1.5 px-2.5 text-xs" aria-label={t('school.levelLabel')}>
                          <SelectValue>{(v: string) => t(LEVEL_LABEL_KEYS[v as SchoolAcademicLevel])}</SelectValue>
                        </SelectTrigger>
                        <SelectContent align="center" alignItemWithTrigger={false}>
                          {SCHOOL_ACADEMIC_LEVELS.map(lv => (
                            <SelectItem key={lv} value={lv} label={t(LEVEL_LABEL_KEYS[lv])}>
                              {t(LEVEL_LABEL_KEYS[lv])}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <span aria-hidden="true" className="text-muted-foreground/40">·</span>
                    <div className="inline-flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground">{t('school.depthLabel')}</span>
                      <div className="inline-flex items-center rounded-lg border bg-card p-0.5" role="radiogroup" aria-label={t('school.depthLabel')}>
                        {SCHOOL_REASONING_DEPTHS.map(d => {
                          const active = reasoningDepth === d
                          return (
                            <button
                              key={d}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => selectReasoningDepth(d)}
                              className={`whitespace-nowrap shrink-0 rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                                active
                                  ? 'bg-foreground text-background'
                                  : 'text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              {t(DEPTH_LABEL_KEYS[d])}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {composerSection}

                <div className="mt-6 w-full">
                  <p className="mb-2.5 text-xs font-medium text-muted-foreground">
                    {t('school.examplesHeading')}
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {tutorConfig.examples.map(example => (
                      <button
                        key={example.label}
                        type="button"
                        onClick={() => void sendPrompt(example.prompt)}
                        className="group flex flex-col justify-between rounded-xl border bg-card p-3 text-left transition-colors hover:border-sky-500/40 hover:bg-muted/40"
                      >
                        <span className="mb-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400">
                          {example.label}
                        </span>
                        <div className="line-clamp-3 text-xs text-muted-foreground group-hover:text-foreground">
                          <Markdown className="text-xs leading-snug">{example.prompt}</Markdown>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {messages.map((msg, i) => {
                  const fusionPanel = msg.meta?.fusionPanel
                  const okPanel = fusionPanel?.filter(p => p.status !== 'failed') ?? []
                  const resolved = msg.role === 'assistant'
                    ? splitThinkContent(msg.content, msg.reasoning ?? '')
                    : { content: msg.content, reasoning: '', insideThink: false }
                  const showBubble = msg.role === 'user' || resolved.content.length > 0 || !!resolved.reasoning
                  const isLatestAssistant =
                    i === messages.length - 1
                    && msg.role === 'assistant'
                    && !msg.isError
                    && !msg.streaming
                    && !loading
                    && resolved.content.length > 0
                  const quickActions: Array<{ id: SchoolFollowUpAction; label: string; icon: ReactNode }> = [
                    { id: 'verify', label: t('school.actionVerify'), icon: <CheckCheck className="size-3.5" /> },
                    { id: 'hint', label: t('school.actionExplainStep'), icon: <Lightbulb className="size-3.5" /> },
                    ...(interactiveGraphs
                      ? [{ id: 'graph' as const, label: t('school.actionPlotGraph'), icon: <LineChart className="size-3.5" /> }]
                      : []),
                    { id: 'practice', label: t('school.actionPractice'), icon: <BookOpen className="size-3.5" /> },
                  ]
                  return (
                    <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`flex flex-col gap-1 ${msg.role === 'user' ? 'max-w-[80%] items-end' : 'w-full items-start'}`}>
                        {showBubble && (
                          <div
                            className={`group relative text-sm leading-relaxed ${
                              msg.role === 'user'
                                ? 'rounded-2xl bg-sky-600 px-4 py-2.5 text-white'
                                : msg.isError && msg.pauseInfo
                                  ? 'w-full'
                                  : msg.isError
                                    ? 'rounded-2xl border border-destructive/25 bg-destructive/10 px-4 py-2.5 text-destructive'
                                    : 'w-full'
                            }`}
                          >
                            {msg.images && msg.images.length > 0 && (
                              <div className="mb-2 flex flex-wrap gap-1.5">
                                {msg.images.map((src, n) => (
                                  <img key={n} src={src} alt="" className="size-20 rounded-lg object-cover" />
                                ))}
                              </div>
                            )}
                            {msg.isError && msg.pauseInfo ? (
                              <PausedKeysBanner
                                compact
                                override={{
                                  pausedCount: msg.pauseInfo.pausedKeyCount,
                                  soonestResumeAtMs: msg.pauseInfo.retryAtMs ?? null,
                                  allReturnSameMinute: msg.pauseInfo.allReturnSameMinute,
                                }}
                              />
                            ) : msg.isError ? (
                              <div className="flex items-start gap-2">
                                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                                <div className="min-w-0">
                                  <p className="font-medium">{t('playground.errorTitle')}</p>
                                  <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                                </div>
                              </div>
                            ) : msg.role === 'assistant' ? (
                              <>
                                {(resolved.reasoning || (msg.meta?.webSearch && msg.meta.webSearch.sources.length > 0) || msg.meta?.promptProcessing?.enhancedPrompt || msg.meta?.promptProcessing?.contextTrimmed || msg.meta?.promptProcessing?.intentFramed || msg.meta?.promptProcessing?.verifiedByFusion || msg.meta?.promptProcessing?.visionTwoStage || msg.meta?.promptProcessing?.visionHighDetail || msg.meta?.promptProcessing?.visionTranscription || msg.meta?.promptProcessing?.sinhalaAutoReply || msg.meta?.promptProcessing?.translationMode || msg.meta?.promptProcessing?.backTranslation) && (
                                  <ReplyTrace
                                    reasoning={resolved.reasoning}
                                    search={msg.meta?.webSearch}
                                    promptProcessing={msg.meta?.promptProcessing}
                                    answerStarted={resolved.content.length > 0}
                                    streaming={msg.streaming}
                                  />
                                )}
                                <ArtifactHostContext.Provider value={artifactHost}>
                                  <Markdown>{resolved.content}</Markdown>
                                </ArtifactHostContext.Provider>
                              </>
                            ) : (
                              <Markdown className="text-sm text-white [&_code]:bg-white/15">{msg.content}</Markdown>
                            )}
                            {msg.meta && (
                              <div className="flex items-center gap-2 mt-2 flex-wrap text-[11px] opacity-70 tabular-nums">
                                {(fusionPanel || msg.meta.fusionStreaming) ? (
                                  <>
                                    {okPanel.length > 0 && (
                                      <span>
                                        {t('playground.fusionPanel')}:{' '}
                                        <span className="font-mono">{okPanel.map(fusionRouteLabel).join(', ')}</span>
                                      </span>
                                    )}
                                    {msg.meta.fusionJudge && (
                                      <span>
                                        · {t('playground.fusionJudge')}:{' '}
                                        <span className="font-mono">{fusionRouteLabel(msg.meta.fusionJudge)}</span>
                                      </span>
                                    )}
                                    {msg.meta.latency != null && <span>· {msg.meta.latency} ms</span>}
                                  </>
                                ) : (
                                  <>
                                    {(msg.meta.model || msg.meta.platform) && (
                                      <ModelMakerIcon modelId={msg.meta.model} platform={msg.meta.platform} className="size-3" />
                                    )}
                                    {msg.meta.model && <span className="font-mono">{msg.meta.model}</span>}
                                    {msg.meta.latency != null && !msg.streaming && <span>· {msg.meta.latency} ms</span>}
                                    {msg.meta.fallbackAttempts != null && msg.meta.fallbackAttempts > 0 && (
                                      <span>· {msg.meta.fallbackAttempts} {msg.meta.fallbackAttempts > 1 ? t('playground.fallbacks') : t('playground.fallback')}</span>
                                    )}
                                  </>
                                )}
                                {msg.role === 'assistant' && !msg.isError && resolved.content && (
                                  <CopyButton
                                    text={resolved.content}
                                    label={t('playground.copyReply')}
                                    className="size-5 border-0 bg-transparent opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-60 hover:!opacity-100"
                                  />
                                )}
                              </div>
                            )}
                            {!msg.meta && msg.role === 'assistant' && !msg.isError && resolved.content && (
                              <CopyButton
                                text={resolved.content}
                                label={t('playground.copyReply')}
                                className="mt-1 size-5 border-0 bg-transparent opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-60 hover:!opacity-100"
                              />
                            )}
                          </div>
                        )}
                        {isLatestAssistant && (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {quickActions.map(action => (
                              <button
                                key={action.id}
                                type="button"
                                onClick={() => void sendPrompt(buildSchoolFollowUpPrompt(action.id, activeTutor), { skipAutoStructure: true })}
                                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-border/70 bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-sky-500/40 hover:bg-muted/60 hover:text-foreground"
                              >
                                {action.icon}
                                <span>{action.label}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {msg.role === 'assistant' && fusionPanel && fusionPanel.length > 0 && (
                          <FusionTrace
                            panel={fusionPanel}
                            judge={msg.meta?.fusionJudge}
                            streaming={msg.meta?.fusionStreaming}
                            answerStarted={resolved.content.length > 0}
                          />
                        )}
                      </div>
                    </div>
                  )
                })}
                {loading && messages[messages.length - 1]?.role === 'user' && (
                  <div className="flex justify-start">
                    <div className="py-2">
                      <div className="flex gap-1">
                        <span className="size-1.5 rounded-full bg-muted-foreground/50 animate-bounce" style={{ animationDelay: '0ms' }} />
                        <span className="size-1.5 rounded-full bg-muted-foreground/50 animate-bounce" style={{ animationDelay: '150ms' }} />
                        <span className="size-1.5 rounded-full bg-muted-foreground/50 animate-bounce" style={{ animationDelay: '300ms' }} />
                      </div>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>
        </div>

        {messages.length > 0 && composerSection}
      </div>

      {artifact ? (
        <ArtifactPanel
          artifact={artifact}
          open={artifactOpen}
          width={artifactWidth}
          onWidthChange={setArtifactWidth}
          onWidthCommit={commitArtifactWidth}
          onClose={closeArtifact}
        />
      ) : (
        <SettingsRail
          open={settingsOpen}
          onToggle={toggleSettings}
          modelValue={selectedModel}
          modelOptions={pickerOptions}
          onSelectModel={pickModel}
          noModels={availableModels.length === 0}
          dictationValue={dictationModel}
          dictationOptions={dictationOptions}
          onSelectDictation={pickDictationModel}
          dictationUnavailableHint={dictationUnavailableHint}
          systemPrompt={systemPrompt}
          onSystemPromptChange={updateSystemPrompt}
          sampling={sampling}
          onSamplingChange={updateSampling}
          reasoning={reasoningControl && reasoningChoice ? { control: reasoningControl, choice: reasoningChoice } : null}
          onReasoningChange={updateReasoning}
          webSearch={webSearch}
          onWebSearchChange={updateWebSearch}
          webSearchAvailable={webSearchAvailable}
          webSearchUnavailableHint={webSearchUnavailableHint}
          webSearchChain={usableEngines.map(e => e.displayName).join(' → ')}
          interactiveGraphs={interactiveGraphs}
          onInteractiveGraphsChange={updateInteractiveGraphs}
          promptProcessing={{
            prefs: promptPrefs,
            onChange: updatePromptPrefs,
          }}
          sinhalaAutoReply={{
            globalEnabled: sinhalaAutoReplyGlobal,
            override: sinhalaOverride,
            onOverrideChange: updateSinhalaOverride,
          }}
          sinhalaTranslate={{
            enabled: translateMode,
            onToggle: setTranslateMode,
          }}
        />
      )}
    </div>
  )
}
