import { useState, useRef, useEffect, useMemo, useCallback, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, CircleAlert, FileText, Globe, ScanSearch, X } from 'lucide-react'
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
import { ConversationSidebar } from '@/components/playground/conversation-sidebar'
import { SettingsRail } from '@/components/playground/settings-rail'
import { LiquidComposer } from '@/components/playground/liquid-composer'
import { SearchSources } from '@/components/playground/search-sources'
import { searchContextMessage, searchProviderName, searchReadinessHint, type SearchResult } from '@/lib/search'
import { GRAPH_SYSTEM_HINT, shouldIncludeGraphHint } from '@/lib/graph'
import { useSearchReadiness } from '@/hooks/use-search-readiness'
import { ModelMakerIcon } from '@/components/model-maker-icon'
import { composerHasContent } from '@/lib/composer-geometry'
import {
  DICTATION_AUTO,
  DICTATION_MODEL_STORAGE_KEY,
  appendDictation,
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
  SIDEBAR_OPEN_KEY,
  autoTitle,
  conversationsQueryKey,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  readActiveConversationId,
  toStoredMessages,
  updateConversation,
  writeActiveConversationId,
  type ChatMessage,
  type WebSearchMeta,
  type ConversationSummary,
  type FusionPanelEntry,
} from '@/lib/playground-conversations'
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
import { partitionFusionTracePanel } from '@/lib/fusion-filter'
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
  /** Reasoning knobs this row is known to honor; absent when none (#2028). */
  reasoning?: ReasoningControl
  keyCount: number
}

// ChatMessage / FusionPanelEntry now live in lib/playground-conversations.ts:
// the transcript is persisted, so its shape is shared with the storage layer
// rather than owned by this component.

// Render a fusion panel/judge entry as "platform/model", but avoid doubling
// the provider when the model id already carries it (e.g. openrouter/owl-alpha,
// groq/compound) — those would otherwise read "openrouter/openrouter/owl-alpha".
function fusionRouteLabel(p: { platform: string; model: string }): string {
  return p.model.startsWith(`${p.platform}/`) ? p.model : `${p.platform}/${p.model}`
}

// Smooth show/hide for the Playground's tucked-away detail (thinking, web
// sources, the fusion panel). The content stays mounted and the row animates
// from 0fr to 1fr, so it opens to its natural height without measuring;
// `inert` keeps a closed panel's links out of the tab order.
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

// Collapsible, minimal-font trace shown OUTSIDE the main answer bubble: each
// panel model's raw answer as it streamed in, plus the judge that synthesized
// the final answer. Default-open so you can watch it work; collapse to tuck away.
function FusionTrace({ panel, judge, streaming, answerStarted }: {
  panel: FusionPanelEntry[]
  judge?: { platform: string; model: string } | null
  streaming?: boolean
  answerStarted?: boolean
}) {
  const { t } = useI18n()
  // Open while the panel streams in so you can watch it work; auto-collapse the
  // moment the final answer STARTS streaming (first token in the bubble), so it
  // tucks away as the answer takes over — unless the user manually toggled it.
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
    <div className="w-full text-[10px] leading-snug text-muted-foreground/80">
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
        <div className="mt-1 space-y-2 border-l border-border/60 pl-2.5">
          {visible.map((p, i) => (
            <div key={i} className="space-y-0.5">
              <span className="font-mono font-medium">{fusionRouteLabel(p)}</span>
              {p.status === 'failed'
                ? <span className="ml-1.5 text-amber-600 dark:text-amber-400">{t('playground.fusionFailed')}{p.error ? `: ${p.error}` : ''}</span>
                : p.content
                  ? <div className="whitespace-pre-wrap opacity-80">{p.content}</div>
                  : <span className="ml-1.5 opacity-60">…</span>}
            </div>
          ))}
          {judge && (
            <div className="pt-1.5 border-t border-border/60">
              <span className="font-mono font-medium">{fusionRouteLabel(judge)}</span>
              <span className="ml-1.5 opacity-70">{t('playground.fusionJudgeSynth')}</span>
            </div>
          )}
          {collapsedTransient.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowSkipped(s => !s)}
                className="inline-flex items-center gap-1 font-mono opacity-60 hover:opacity-100 transition-opacity"
              >
                <ChevronRight className={`size-2.5 transition-transform ${showSkipped ? 'rotate-90' : ''}`} />
                {t('playground.fusionSkipped', { count: collapsedTransient.length })}
              </button>
              <Collapse open={showSkipped}>
                <div className="mt-1 space-y-1 opacity-70">
                  {collapsedTransient.map((p, i) => (
                    <div key={i} className="space-y-0.5">
                      <span className="font-mono font-medium">{fusionRouteLabel(p)}</span>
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

// Thinking tokens, shown INSIDE the assistant bubble above the answer. Same
// visual language as FusionTrace (minimal font, muted, hanging rule, chevron
// toggle) and the same behaviour: open while it streams so you can watch the
// model work, auto-collapsing once the answer itself starts.
function ReplyTrace({ reasoning, search, promptProcessing, answerStarted }: {
  reasoning?: string
  search?: WebSearchMeta
  promptProcessing?: NonNullable<ChatMessage['meta']>['promptProcessing']
  answerStarted?: boolean
}) {
  const { t } = useI18n()
  // Thinking opens while it streams and tucks away once the answer starts.
  // Web sources / prompt-processing details never open on their own.
  const [open, setOpen] = useState(() => !!reasoning && !answerStarted)
  const touched = useRef(false)
  useEffect(() => {
    if (answerStarted && !touched.current) setOpen(false)
  }, [answerStarted])
  useEffect(() => {
    if (reasoning && !answerStarted && !touched.current) setOpen(true)
  }, [reasoning, answerStarted])
  const sourceCount = search?.sources.length ?? 0
  const intentLabel = promptProcessing?.intent ? t(`playground.intentClass.${promptProcessing.intent}`) : null
  return (
    <div className="mb-2 text-muted-foreground/80">
      <button
        type="button"
        onClick={() => { touched.current = true; setOpen(o => !o) }}
        aria-expanded={open}
        className="inline-flex items-center gap-1 font-mono text-[10px] leading-snug hover:text-foreground transition-colors"
      >
        <ChevronRight className={`size-3 transition-transform duration-300 ${open ? 'rotate-90' : ''}`} />
        {open ? t('common.hide') : t('common.show')}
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
          <div className="mt-1 whitespace-pre-wrap border-l border-border/60 pl-2.5 text-xs leading-relaxed text-muted-foreground">
            <div className="mb-0.5 font-mono text-[10px] font-medium text-foreground/75">
              {t('playground.translateBackHeading')}
              {promptProcessing.backTranslationModel ? ` · ${promptProcessing.backTranslationModel}` : ''}
            </div>
            {promptProcessing.backTranslation}
          </div>
        )}
        {promptProcessing?.visionTranscription && (
          <div className="mt-1 whitespace-pre-wrap border-l border-border/60 pl-2.5 text-xs leading-relaxed text-muted-foreground">
            <div className="mb-0.5 font-mono text-[10px] font-medium text-foreground/75">
              {t('playground.visionTranscriptionHeading')}
              {promptProcessing.visionModel ? ` · ${promptProcessing.visionModel}` : ''}
            </div>
            {promptProcessing.visionTranscription}
          </div>
        )}
        {promptProcessing?.enhancedPrompt && (
          <div className="mt-1 whitespace-pre-wrap border-l border-border/60 pl-2.5 text-xs leading-relaxed text-muted-foreground">
            {promptProcessing.enhancedPrompt}
          </div>
        )}
        {(promptProcessing?.intentFramed || promptProcessing?.verifiedByFusion) && !promptProcessing?.enhancedPrompt && (
          <div className="mt-1 border-l border-border/60 pl-2.5 text-xs leading-relaxed text-muted-foreground">
            {[
              intentLabel,
              promptProcessing.intentFramed ? t('playground.intentFramedBadge') : null,
              promptProcessing.verifiedByFusion ? t('playground.verifiedFusionBadge') : null,
              ...(promptProcessing.hardReasons ?? []),
            ].filter(Boolean).join(' · ')}
          </div>
        )}
        {reasoning && (
          // Same type as the answer beneath it, size and leading, only quieter.
          <div className="mt-1 whitespace-pre-wrap border-l border-border/60 pl-2.5 text-sm leading-relaxed text-muted-foreground">
            {reasoning}
          </div>
        )}
      </Collapse>
    </div>
  )
}

// How close to the bottom of the transcript still counts as "reading the live
// answer", in pixels. Slack is needed either way — sub-pixel scroll positions
// mean an exact comparison never matches — and a couple of lines' worth of it
// keeps the follow from dropping out on a stray trackpad nudge.
const SCROLL_FOLLOW_SLACK = 40

/** localStorage key holding whether the right-hand settings rail is expanded. */
const SETTINGS_OPEN_KEY = 'playground.settingsOpen'

// Both rails plus the chat need room the small breakpoints do not have: three
// columns on a phone leave the transcript a sliver. So below lg a visit starts
// with the rails collapsed to their strips whatever a desktop session
// remembered — the toggles still work, the remembered choice just isn't
// restored until there is width for it.
function initialRailOpen(key: string): boolean {
  if (typeof window === 'undefined') return true
  if (!window.matchMedia('(min-width: 1024px)').matches) return false
  return localStorage.getItem(key) !== 'false'
}

function systemDictationHintKey(models: TranscriptionModelRow[] | undefined) {
  const desktop = window as Window & { __FREEAPI_DESKTOP__?: boolean; __FREEAPI_PLATFORM__?: string }
  // Wait for the catalog. A keyed provider with disabled models still uses the model setup flow.
  if (!desktop.__FREEAPI_DESKTOP__ || !models || models.some(m => m.modality === 'transcription' && m.keyCount > 0)) return
  if (desktop.__FREEAPI_PLATFORM__ === 'darwin') return 'playground.dictationMacShortcut'
  if (desktop.__FREEAPI_PLATFORM__ === 'win32') return 'playground.dictationWindowsShortcut'
}

export default function PlaygroundPage() {
  const { t } = useI18n()
  const [initialRun] = useState<BackgroundChatRun | null>(() => peekRestorableBackgroundRun('playground'))
  const [messages, setMessages] = useState<ChatMessage[]>(() => initialRun?.messages ?? [])
  // Optional system prompt for this Playground session. Client-side only:
  // when set, it's prepended as a `system` message to the request. Persisted
  // to localStorage so it survives reloads.
  const [systemPrompt, setSystemPrompt] = useState<string>(
    () => localStorage.getItem('playground.systemPrompt') ?? '',
  )
  const updateSystemPrompt = (v: string) => {
    setSystemPrompt(v)
    localStorage.setItem('playground.systemPrompt', v)
  }
  // Sampling knobs (temperature / top_p / max_tokens), edited in the settings
  // rail. Every one is opt-in, so an untouched rail composes exactly the
  // request the Playground sent before they existed. Remembered in
  // localStorage, NOT on the conversation row — these are how YOU like to
  // drive the Playground, not part of a saved transcript.
  const [sampling, setSampling] = useState<SamplingSettings>(() => readSampling())
  const updateSampling = (next: SamplingSettings) => {
    setSampling(next)
    writeSampling(next)
  }
  // Reasoning effort and thinking budget, remembered per model (#2028) in
  // localStorage like the sampling knobs, keyed by the picker value.
  const [reasoningPrefs, setReasoningPrefs] = useState<ReasoningPrefs>(() => readReasoningPrefs())
  // "Search the web" (#1174): look the question up with POST /v1/search first
  // and hand the model numbered sources to cite. A preference like the
  // sampling knobs, so it is remembered here rather than per conversation.
  const [webSearch, setWebSearch] = useState<boolean>(
    () => localStorage.getItem('playground.webSearch') === '1',
  )
  const updateWebSearch = (enabled: boolean) => {
    setWebSearch(enabled)
    localStorage.setItem('playground.webSearch', enabled ? '1' : '0')
  }
  const [interactiveGraphs, setInteractiveGraphs] = useState<boolean>(
    () => localStorage.getItem('playground.graphs') !== '0',
  )
  const updateInteractiveGraphs = (enabled: boolean) => {
    setInteractiveGraphs(enabled)
    localStorage.setItem('playground.graphs', enabled ? '1' : '0')
  }
  const [promptPrefs, setPromptPrefs] = useState<PromptProcessingPrefs>(() => readPromptProcessingPrefs())
  const updatePromptPrefs = (next: PromptProcessingPrefs) => {
    setPromptPrefs(next)
    writePromptProcessingPrefs(next)
  }
  const [scanMode, setScanMode] = useState<boolean>(() => readScanModePref())
  const [sinhalaOverride, setSinhalaOverride] = useState<SinhalaAutoReplyOverride>(() =>
    readSinhalaAutoReplyOverride('playground'),
  )
  const updateSinhalaOverride = (next: SinhalaAutoReplyOverride) => {
    setSinhalaOverride(next)
    writeSinhalaAutoReplyOverride('playground', next)
  }
  const [translateMode, setTranslateMode] = useState(false)
  const [translateTone, setTranslateTone] = useState<SinhalaTranslationTone>('natural')
  const [translateGlossaryText, setTranslateGlossaryText] = useState('')
  const [backTranslate, setBackTranslate] = useState(false)
  const [preferSpecialist, setPreferSpecialist] = useState(true)
  const [input, setInput] = useState('')
  const [enhancingPrompt, setEnhancingPrompt] = useState(false)
  const [preEnhanceDraft, setPreEnhanceDraft] = useState<string | null>(null)
  const enhancedDraftTextRef = useRef<string | null>(null)
  const contextSummaryRef = useRef<ContextSummaryState | null>(initialRun?.contextSummary ?? null)
  const [loading, setLoading] = useState<boolean>(() => initialRun?.loading ?? false)
  const [selectedModel, setSelectedModel] = useState<string>(
    () => localStorage.getItem('playground.model') ?? 'auto',
  )
  // Files staged for the NEXT message: images already downscaled to a data URI,
  // text-like files already decoded. Cleared on send. (#325)
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [dragging, setDragging] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const transcriptRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  // Whether the transcript should keep itself pinned to the bottom. Every model
  // streams now, so a message can grow for a minute straight — scrolling up to
  // re-read something must not be undone by the next token.
  const followRef = useRef(true)
  const lastScrollTopRef = useRef(0)
  const isMountedRef = useRef(true)

  // ---- Saved conversations -------------------------------------------------
  // The transcript lives on the server now. `conversationId` is the row this
  // page is writing to; null means "nothing sent yet", and no row exists until
  // the first message — a fresh visit still opens on an empty transcript.
  const queryClient = useQueryClient()
  const [conversationId, setConversationId] = useState<number | null>(() => initialRun?.conversationId ?? null)
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => initialRailOpen(SIDEBAR_OPEN_KEY))
  const [settingsOpen, setSettingsOpen] = useState<boolean>(() => initialRailOpen(SETTINGS_OPEN_KEY))
  // Mirrors of state the async save paths read AFTER their closure was made:
  // a stream that started before the row existed still has to save into it.
  const conversationIdRef = useRef<number | null>(initialRun?.conversationId ?? null)
  const titleRef = useRef(initialRun?.title ?? '')
  // Memoised create, so two saves racing at the start of a conversation (a
  // fast first answer and a quick second question) cannot mint two rows.
  const createRef = useRef<Promise<number | null> | null>(initialRun?.createPromise ?? null)

  const { data: conversations = [] } = useQuery<ConversationSummary[]>({
    queryKey: conversationsQueryKey('playground'),
    queryFn: () => listConversations('playground'),
  })
  const refreshConversations = () => {
    queryClient.invalidateQueries({ queryKey: conversationsQueryKey('playground') })
  }

  const { data: keyData } = useQuery<{ apiKey: string }>({
    queryKey: ['unified-key'],
    queryFn: () => apiFetch('/api/settings/api-key'),
  })

  // Speech-to-text for the composer's mic: which transcription models can
  // route right now, and which one the user asked for (Auto by default,
  // remembered in localStorage like the chat model).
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

  // Artifacts (#playground): runnable code in a reply (HTML, SVG) opens in a
  // side panel with a sandboxed preview next to the source. A card in the
  // reply opens it by hand; a reply that finishes with an artifact opens its
  // first one on its own, once, like the Artifacts pattern users know.
  const [artifact, setArtifact] = useState<Artifact | null>(null)
  // `artifactOpen` drives the slide; the artifact itself stays mounted through
  // the exit animation and is dropped once it has finished.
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
  // Auto-open only for a reply that just finished HERE — not for every old
  // conversation that happens to contain one, which would pop the panel on
  // each visit. `loading` going true→false marks the reply's completion.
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
    // Deferred a tick: the open is a consequence of the reply landing, not
    // part of rendering it, and it must not cascade into this commit.
    const timer = setTimeout(() => showArtifact(found[0]), 0)
    return () => clearTimeout(timer)
  }, [loading, messages])

  const { data: fallbackEntries = [] } = useQuery<FallbackEntry[]>({
    queryKey: ['fallback'],
    queryFn: () => apiFetch('/api/fallback'),
  })

  // Named fallback chains (#1021). Every custom chain is served as an
  // `auto:<name>` model — /v1/models lists them and the send path already
  // routes them — but the picker only ever offered 'auto', so the one place
  // you could try a chain you had just built was a curl command. The id is
  // derived exactly as the server derives it (routes/proxy.ts).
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

  // Unification is always on now (the on/off toggle was removed), so the picker
  // always collapses a model's providers into one option.
  const unifyOn = true

  const availableModels = fallbackEntries.filter(e => e.keyCount > 0 && e.enabled)
  // Collapse the same model from multiple providers into one option (value =
  // canonical id, which the proxy resolves to the whole group).
  const modelOptions = buildModelOptions(availableModels, unifyOn)

  // What the picked option is known to honor (null for Auto, Fusion, chains
  // and every model the server lists without `reasoning`), and the choice the
  // rail shows and the next request sends.
  const reasoningControl = reasoningControlFor(selectedModel, availableModels)
  const reasoningChoice = resolveReasoning(reasoningPrefs, selectedModel, reasoningControl)
  const updateReasoning = (next: ReasoningChoice) => {
    const prefs = setReasoningChoice(reasoningPrefs, selectedModel, next)
    setReasoningPrefs(prefs)
    writeReasoningPrefs(prefs)
  }

  // Picker values that can accept images. A unified option counts as vision-
  // capable when ANY of its providers is, because routing picks a vision member
  // for image requests. Auto/Fusion are never flagged: the server picks the
  // model there (and hard-fails with a clear error if none can see).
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

  // Follow the stream only while the reader is parked at the bottom. Judging
  // by direction (rather than position alone) keeps our own smooth-scroll
  // animation — which always travels downwards — from being mistaken for the
  // user taking over, whatever they used to scroll: wheel, keys, or the bar.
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

  // Adopt a conversation the server just handed back as the one this page is
  // writing to, and remember it for the next reload.
  const adoptConversation = (id: number, title: string) => {
    conversationIdRef.current = id
    titleRef.current = title
    setConversationId(id)
    writeActiveConversationId(id)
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
  }, [])

  // Best-effort conversation creation + save for a background run so navigating
  // away mid-stream finishes persisting the answer without touching unmounted UI.
  const ensureConversationIdForRun = (
    runId: number,
    msgs: ChatMessage[],
    modelAtSend: string,
    sysPromptAtSend: string,
  ): Promise<number | null> => {
    const activeRun = getBackgroundRun('playground')
    if (activeRun && activeRun.runId === runId) {
      if (activeRun.conversationId !== null) return Promise.resolve(activeRun.conversationId)
      if (activeRun.createPromise) return activeRun.createPromise
    } else if (conversationIdRef.current !== null) {
      return Promise.resolve(conversationIdRef.current)
    }

    const promise = createConversation({
      surface: 'playground',
      tutor: null,
      title: autoTitle(msgs),
      messages: toStoredMessages(msgs),
      model: modelAtSend,
      systemPrompt: sysPromptAtSend.trim() || null,
    })
      .then(created => {
        const current = getBackgroundRun('playground')
        if (current && current.runId === runId && !current.abortController.signal.aborted) {
          writeActiveConversationId(created.id)
          updateBackgroundRunConversation('playground', runId, {
            conversationId: created.id,
            title: created.title,
          })
          if (isMountedRef.current) {
            conversationIdRef.current = created.id
            titleRef.current = created.title
            setConversationId(created.id)
          }
        }
        refreshConversations()
        return created.id
      })
      .catch(err => {
        const current = getBackgroundRun('playground')
        if (current && current.runId === runId) {
          updateBackgroundRunConversation('playground', runId, { createPromise: null })
        }
        if (isMountedRef.current && createRef.current === promise) {
          createRef.current = null
        }
        console.error('[playground] could not create the conversation', err)
        return null
      })

    updateBackgroundRunConversation('playground', runId, { createPromise: promise })
    createRef.current = promise
    return promise
  }

  const persistRunConversation = async (
    runId: number,
    msgs: ChatMessage[],
    modelAtSend: string,
    sysPromptAtSend: string,
  ) => {
    const run = getBackgroundRun('playground')
    if (!run || run.runId !== runId || run.abortController.signal.aborted) return
    const activeIdBefore = run.conversationId
    if (activeIdBefore !== null && isConversationDeleting('playground', activeIdBefore)) return
    const id = await ensureConversationIdForRun(runId, msgs, modelAtSend, sysPromptAtSend)
    if (id === null || isConversationDeleting('playground', id)) return
    const latestRun = getBackgroundRun('playground')
    if (!latestRun || latestRun.runId !== runId || latestRun.abortController.signal.aborted) return
    try {
      const saved = await updateConversation(id, {
        title: latestRun.title || autoTitle(msgs),
        messages: toStoredMessages(msgs),
        model: modelAtSend,
        systemPrompt: sysPromptAtSend.trim() || null,
      })
      const afterSave = getBackgroundRun('playground')
      if (afterSave && afterSave.runId === runId && afterSave.conversationId === id) {
        updateBackgroundRunConversation('playground', runId, { title: saved.title })
        if (isMountedRef.current && conversationIdRef.current === id) {
          titleRef.current = saved.title
        }
      }
      refreshConversations()
    } catch (err) {
      const status = err && typeof err === 'object' ? (err as ApiError).status : undefined
      const current = getBackgroundRun('playground')
      if (
        status === 404 &&
        !isConversationDeleting('playground', id) &&
        current &&
        current.runId === runId &&
        current.conversationId === id
      ) {
        updateBackgroundRunConversation('playground', runId, {
          conversationId: null,
          createPromise: null,
        })
        await ensureConversationIdForRun(runId, msgs, modelAtSend, sysPromptAtSend)
        refreshConversations()
        return
      }
      console.error('[playground] could not save the conversation', err)
    }
  }

  // Snapshot save used when flushing an outgoing conversation on sidebar switch / New.
  const persistConversationSnapshot = async (
    msgs: ChatMessage[],
    snapshot: {
      id: number | null
      title: string
      createPromise: Promise<number | null> | null
      model: string
      systemPrompt: string
    },
  ) => {
    if (snapshot.id !== null && isConversationDeleting('playground', snapshot.id)) return
    let id = snapshot.id
    if (id === null) {
      if (snapshot.createPromise) {
        id = await snapshot.createPromise
      } else {
        try {
          const created = await createConversation({
            surface: 'playground',
            tutor: null,
            title: autoTitle(msgs),
            messages: toStoredMessages(msgs),
            model: snapshot.model,
            systemPrompt: snapshot.systemPrompt.trim() || null,
          })
          refreshConversations()
          id = created.id
        } catch (err) {
          console.error('[playground] could not create the conversation', err)
          return
        }
      }
    }
    if (id === null || isConversationDeleting('playground', id)) return
    try {
      await updateConversation(id, {
        title: snapshot.title || autoTitle(msgs),
        messages: toStoredMessages(msgs),
        model: snapshot.model,
        systemPrompt: snapshot.systemPrompt.trim() || null,
      })
      refreshConversations()
    } catch (err) {
      console.error('[playground] could not save the conversation', err)
    }
  }

  // Drop everything tied to the current conversation. Shared by "new
  // conversation", "clear", and a stored id that no longer exists.
  const resetConversationState = () => {
    abortBackgroundRun('playground')
    conversationIdRef.current = null
    titleRef.current = ''
    createRef.current = null
    contextSummaryRef.current = null
    setLoading(false)
    setConversationId(null)
    writeActiveConversationId(null)
    setMessages([])
    setAttachments([])
    followRef.current = true
  }

  // Save whatever is on screen before it goes away — leaving a conversation
  // mid-stream should keep the part that had already arrived. The last
  // completed exchange saved itself; this only ever adds to that.
  const flushCurrentConversation = () => {
    if (messages.length > 0) {
      void persistConversationSnapshot(messages, {
        id: conversationIdRef.current,
        title: titleRef.current,
        createPromise: createRef.current,
        model: selectedModel,
        systemPrompt,
      })
    }
  }

  // Switch to a saved conversation: transcript, model and system prompt all
  // come back, so you land exactly where you left it.
  const openConversation = async (id: number) => {
    abortBackgroundRun('playground')
    setLoading(false)
    const conversation = await getConversation(id, 'playground')
    if (conversation.surface !== 'playground') {
      throw new Error('Conversation belongs to another workspace')
    }
    createRef.current = null
    contextSummaryRef.current = null
    setMessages(conversation.messages)
    setAttachments([])
    pickModel(conversation.model ?? 'auto')
    updateSystemPrompt(conversation.systemPrompt ?? '')
    adoptConversation(conversation.id, conversation.title)
    followRef.current = true
    inputRef.current?.focus()
  }

  const handleSelectConversation = (id: number) => {
    if (id === conversationIdRef.current) return
    flushCurrentConversation()
    openConversation(id).catch(err => {
      console.error('[playground] could not open the conversation', err)
      toast.error(t('playgroundSessions.loadFailed'))
      refreshConversations()
    })
  }

  // "New conversation" and "Clear" are the same move now: bank the current
  // transcript, then start with a blank one. The old chat stays in the sidebar.
  const handleNewConversation = () => {
    flushCurrentConversation()
    resetConversationState()
    inputRef.current?.focus()
  }

  const handleRenameConversation = (id: number, title: string) => {
    // Title only: a rename must not race the transcript of an in-flight answer
    // away, which is exactly what re-sending messages here would risk.
    updateConversation(id, { title })
      .then(saved => {
        if (conversationIdRef.current === id) titleRef.current = saved.title
        updateActiveRunTitle('playground', id, saved.title)
        refreshConversations()
      })
      .catch(err => {
        console.error('[playground] could not rename the conversation', err)
        toast.error(t('playgroundSessions.renameFailed'))
      })
  }

  const handleDeleteConversation = (id: number) => {
    if (isConversationDeleting('playground', id)) return
    markConversationDeleting('playground', id)
    const cloudId = conversations.find(c => c.id === id)?.cloudId ?? null
    if (conversationIdRef.current === id) resetConversationState()
    deleteConversation(id, cloudId)
      .then(() => {
        // Deleting the open one leaves the Playground on a blank slate, the
        // same state a first-ever visit gets.
        if (conversationIdRef.current === id) resetConversationState()
        refreshConversations()
      })
      .catch(err => {
        const status = err && typeof err === 'object' ? (err as ApiError).status : undefined
        if (status === 404) {
          if (conversationIdRef.current === id) resetConversationState()
          refreshConversations()
          return
        }
        console.error('[playground] could not delete the conversation', err)
        toast.error(t('playgroundSessions.deleteFailed'))
      })
      .finally(() => {
        unmarkConversationDeleting('playground', id)
      })
  }

  const toggleSidebar = () => {
    setSidebarOpen(open => {
      localStorage.setItem(SIDEBAR_OPEN_KEY, String(!open))
      return !open
    })
  }

  const toggleSettings = () => {
    setSettingsOpen(open => {
      localStorage.setItem(SETTINGS_OPEN_KEY, String(!open))
      return !open
    })
  }

  // Subscribe to any background chat run on mount and keep it running if the
  // user switches to another tab/route mid-stream. Only restore the stored
  // conversation when there isn't an active or newly-finished background run.
  useEffect(() => {
    isMountedRef.current = true
    const { run, detach } = attachBackgroundRun('playground', snapshot => {
      if (!isMountedRef.current) return
      syncFromBackgroundRun(snapshot)
    })
    if (run) {
      queueMicrotask(() => {
        if (!isMountedRef.current) return
        const latest = getBackgroundRun('playground')
        if (latest && latest.runId === run.runId) {
          syncFromBackgroundRun(latest)
        }
      })
    } else {
      const stored = readActiveConversationId()
      if (stored !== null) {
        // The state it sets lands after the fetch resolves, not during this body —
        // restoring the session IS synchronising React with an external system.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        openConversation(stored).catch(() => writeActiveConversationId(null))
      }
    }
    return () => {
      isMountedRef.current = false
      detach()
    }
    // Mount only: restores an active background run or the last opened session.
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
      if (!summary || signal.aborted || !isBackgroundRunCurrent('playground', runId)) return
      updateBackgroundRunContextSummary('playground', runId, summary)
      if (isMountedRef.current) {
        contextSummaryRef.current = summary
      }
    })
  }

  // Read a fusion SSE stream, updating the assistant message in place as panel
  // answers + the judge arrive (additive `_fusion` frames) and the final answer
  // streams as content deltas.
  const streamFusion = async (
    runId: number,
    signal: AbortSignal,
    stream: ReadableStream<Uint8Array>,
    baseMessages: ChatMessage[],
    start: number,
    modelAtSend: string,
    sysPromptAtSend: string,
    smartTrimEnabled: boolean,
    promptProcessingMeta?: NonNullable<ChatMessage['meta']>['promptProcessing'],
  ) => {
    const reader = stream.getReader()
    const dec = new TextDecoder()
    let buf = ''
    let finalContent = ''
    const panel: FusionPanelEntry[] = []
    let judge: { platform: string; model: string } | null = null

    // Returns the transcript it rendered, so the final flush can hand the
    // finished exchange straight to the save without rebuilding it.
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
      if (isBackgroundRunCurrent('playground', runId)) {
        updateBackgroundRunMessages('playground', runId, next)
      }
      return next
    }
    flush(true)

    for (;;) {
      const { done, value } = await reader.read()
      if (signal.aborted || !isBackgroundRunCurrent('playground', runId)) {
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
        let obj: {
          _fusion?: { event: string; platform: string; model: string; status?: 'ok' | 'failed'; content?: string; error?: string }
          error?: { message?: string }
          choices?: Array<{ delta?: { content?: string } }>
        }
        try { obj = JSON.parse(d) as typeof obj } catch { continue }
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
    if (signal.aborted || !isBackgroundRunCurrent('playground', runId)) return
    // The exchange is complete: one save, here, never per delta.
    const finished = flush(false)
    await persistRunConversation(runId, finished, modelAtSend, sysPromptAtSend)
    refreshContextSummaryInBackground(
      runId,
      finished,
      getBackgroundRun('playground')?.contextSummary ?? null,
      smartTrimEnabled,
      signal,
    )
  }

  // Read a plain (non-fusion) OpenAI chat stream, filling the assistant bubble
  // in place as content and reasoning deltas land. The routing metadata is
  // already known — it rides on the response headers, which arrive before the
  // first frame — so the only thing the stream adds is the latency, measured
  // to the last frame rather than to the first.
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

    // Returns the transcript it rendered, so the final flush can hand the
    // finished exchange straight to the save without rebuilding it.
    const flush = (streaming: boolean): ChatMessage[] => {
      const next: ChatMessage[] = [...baseMessages]
      // A stream that broke before the first token has nothing to show but the
      // error; one that broke halfway keeps what it managed to say.
      if (content || reasoning || failure === null) {
        next.push({
          role: 'assistant',
          content,
          ...(reasoning ? { reasoning } : {}),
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
      if (isBackgroundRunCurrent('playground', runId)) {
        updateBackgroundRunMessages('playground', runId, next)
      }
      return next
    }

    await readChatStream(stream, {
      onDelta: text => { content += text; flush(true) },
      onReasoning: text => { reasoning += text; flush(true) },
      onError: message => { failure = message; flush(true) },
    })
    if (signal.aborted || !isBackgroundRunCurrent('playground', runId)) return
    // The exchange is complete: one save, here, never per delta.
    const finished = flush(false)
    await persistRunConversation(runId, finished, modelAtSend, sysPromptAtSend)
    refreshContextSummaryInBackground(
      runId,
      finished,
      getBackgroundRun('playground')?.contextSummary ?? null,
      smartTrimEnabled,
      signal,
    )
  }

  // Stage dropped/pasted/picked files. Every rejection is reported by name so a
  // silently missing attachment is impossible; accepted files are added in one
  // batch after the async reads settle.
  const addFiles = async (files: File[]) => {
    if (files.length === 0) return
    const accepted: Attachment[] = []
    let imageBytes = pendingImages.reduce((sum, url) => sum + dataUrlBytes(url), 0)
    // Text files share one per-message budget, because they all land in the prompt.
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

  const handleEnhancePrompt = async () => {
    const raw = input.trim()
    if (!raw || loading || enhancingPrompt) return
    setEnhancingPrompt(true)
    try {
      const res = await enhancePromptRequest({
        prompt: raw,
        surface: 'playground',
        hasImages: pendingImages.length > 0,
      })
      if (preEnhanceDraft === null) setPreEnhanceDraft(input)
      enhancedDraftTextRef.current = res.enhancedPrompt
      setInput(res.enhancedPrompt)
      inputRef.current?.focus()
    } finally {
      setEnhancingPrompt(false)
    }
  }

  const handleUndoEnhance = () => {
    if (preEnhanceDraft === null) return
    setInput(preEnhanceDraft)
    setPreEnhanceDraft(null)
    enhancedDraftTextRef.current = null
    inputRef.current?.focus()
  }

  const handleSend = async () => {
    const text = input.trim()
    if ((!text && attachments.length === 0) || loading) return

    const alreadyEnhanced =
      enhancedDraftTextRef.current !== null && text === enhancedDraftTextRef.current.trim()
    setPreEnhanceDraft(null)
    enhancedDraftTextRef.current = null

    const stagedAttachments = attachments
    const stagedImages = pendingImages
    const usedScanMode = stagedAttachments.some(a => a.kind === 'image' && a.scanMode)
    const modelAtSend = selectedModel
    const sysPromptAtSend = systemPrompt
    const smartTrimEnabled = promptPrefs.smartContextTrimming
    const prevContextSummary = contextSummaryRef.current
    const priorHistoryCount = messages.length

    // Text-like files are inlined into the prompt; images ride along as data
    // URIs and become `image_url` parts in the request envelope below.
    const userMsg: ChatMessage = {
      role: 'user',
      content: composeText(text, stagedAttachments),
      ...(stagedImages.length > 0 ? { images: stagedImages } : {}),
    }
    const newMessages = [...messages, userMsg]
    // Your own message always brings the transcript back down, however far up
    // you had scrolled to read.
    followRef.current = true
    setMessages(newMessages)
    setInput('')
    setAttachments([])
    setLoading(true)
    inputRef.current?.focus()

    const { runId, signal } = startBackgroundRun({
      surface: 'playground',
      conversationId: conversationIdRef.current,
      title: titleRef.current,
      createPromise: createRef.current,
      messages: newMessages,
      model: modelAtSend,
      systemPrompt: sysPromptAtSend,
      tutor: null,
      contextSummary: prevContextSummary,
    })

    // The server row is born HERE — with the first message, not on arrival at
    // the page — so a visit that sends nothing leaves no trace in the sidebar.
    // Not awaited: the create runs alongside the completion, and every save
    // below waits on the same memoised promise.
    void ensureConversationIdForRun(runId, newMessages, modelAtSend, sysPromptAtSend)

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (keyData?.apiKey) headers['Authorization'] = `Bearer ${keyData.apiKey}`
      const base = import.meta.env.BASE_URL.replace(/\/$/, '')

      // Sinhala-to-English dedicated Translate Mode or explicit "translate ... to English" Sinhala request.
      const shouldTranslateSiEn =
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
        if (signal.aborted || !isBackgroundRunCurrent('playground', runId)) return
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
        updateBackgroundRunMessages('playground', runId, answered)
        await persistRunConversation(runId, answered, modelAtSend, sysPromptAtSend)
        refreshContextSummaryInBackground(runId, answered, prevContextSummary, smartTrimEnabled, signal)
        return
      }

      // Stage 0 (optional): Two-stage Vision -> Reasoning transcription when images are attached.
      let visionTranscription: string | undefined
      let visionModelUsed: string | undefined
      let visionHasUnclear = false
      let twoStageVisionUsed = false
      if (stagedImages.length > 0 && promptPrefs.twoStageVision && hasAnyVisionModel) {
        const visionRes = await transcribeImagesForReasoningRequest({
          images: stagedImages,
          userPrompt: text,
          surface: 'playground',
          scanMode: usedScanMode,
          signal,
        })
        if (signal.aborted || !isBackgroundRunCurrent('playground', runId)) return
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
        updateBackgroundRunMessages('playground', runId, stageMessages)
      }

      // Web search first, when it is on and there is a question to look up. A
      // failed search is reported and the question is answered without it.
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
      if (signal.aborted || !isBackgroundRunCurrent('playground', runId)) return

      // 1. Prompt processing: optional auto-structuring + task-aware sampling/reasoning + smart context trimming.
      let outboundUserContent: string | undefined
      let enhancedByAuto = false
      let enhancedPromptForTrace: string | undefined
      if (shouldAutoStructurePrompt(text, { enabled: promptPrefs.autoStructurePrompt, alreadyEnhanced })) {
        const enhanced = await enhancePromptRequest({
          prompt: text,
          surface: 'playground',
          hasImages: stagedImages.length > 0,
          signal,
        })
        if (signal.aborted || !isBackgroundRunCurrent('playground', runId)) return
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
        surface: 'playground',
        hasImages: !twoStageVisionUsed && stagedImages.length > 0,
        hasContextHistory: priorHistoryCount > 0,
      })

      const taskAware = resolveTaskAwareRequestParams({
        prompt: analysisPrompt,
        surface: 'playground',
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
      })
      const useFusion = isFusion || escalateToFusion
      const intentFrame = promptPrefs.intentFraming
        ? buildIntentClarifyingFrame(promptIntent, { surface: 'playground' })
        : null
      const visionScaffold = stagedImages.length > 0 && promptPrefs.visionScaffolding
        ? buildVisionScaffoldingPrompt({
            twoStageUsed: twoStageVisionUsed,
            hasUnclearSpans: visionHasUnclear,
            surface: 'playground',
          })
        : null

      // Optional Sinhala-only detection + auto-reply language matching (disabled by default in Settings).
      const sinhalaMatchEnabled = resolveSinhalaAutoReplyEnabled(sinhalaAutoReplyGlobal, sinhalaOverride)
      const sinhalaDetection =
        sinhalaMatchEnabled && text
          ? await detectSinhalaWithServerFallback(text, signal)
          : null
      if (signal.aborted || !isBackgroundRunCurrent('playground', runId)) return
      const sinhalaAutoReplyActive = Boolean(sinhalaDetection?.isSinhala)

      const sysPrompt = sysPromptAtSend.trim()
      const graphHint = interactiveGraphs && shouldIncludeGraphHint(stageMessages) ? GRAPH_SYSTEM_HINT : null
      const systemMessages: Array<{ role: 'system'; content: string }> = [
        ...(sysPrompt ? [{ role: 'system' as const, content: sysPrompt }] : []),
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
      // Everything streams: fusion so you can watch the panel and the judge
      // arrive, every other model so the answer appears token by token instead
      // of after a silent minute.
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
      if (signal.aborted || !isBackgroundRunCurrent('playground', runId)) return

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
        // A refused request still ends an exchange, and the question that
        // provoked it is worth keeping — save the error bubble along with it.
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
        updateBackgroundRunMessages('playground', runId, failed)
        await persistRunConversation(runId, failed, modelAtSend, sysPromptAtSend)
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
          smartTrimEnabled,
          promptProcessingMeta,
        )
        return
      }

      // The proxy answers a streamed request with SSE or not at all (every
      // pre-commit failure is a non-2xx JSON body, already handled above), but
      // fall back to the buffered path rather than trusting that: a proxy in
      // front of us, or a future non-streaming route, can still hand back JSON.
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
          }
        }>
        _routed_via?: { platform?: string; model?: string }
        _fusion?: { panel: { platform: string; model: string }[]; judge: { platform: string; model: string } | null }
      }>(res, '/v1/chat/completions')
      if (signal.aborted || !isBackgroundRunCurrent('playground', runId)) return
      const content = data.choices?.[0]?.message?.content ?? JSON.stringify(data, null, 2)
      const via = data._routed_via ?? (routedVia ? {
        platform: routedVia.split('/')[0],
        model: routedVia.split('/').slice(1).join('/'),
      } : undefined)

      // Fusion responses carry a structured routing summary so we can show the
      // panel models that replied + the judge, rather than parsing the compact
      // X-Routed-Via string.
      const fusion = data._fusion as
        | { panel: { platform: string; model: string }[]; judge: { platform: string; model: string } | null }
        | undefined

      const answered: ChatMessage[] = [...stageMessages, {
        role: 'assistant',
        content,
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
      updateBackgroundRunMessages('playground', runId, answered)
      await persistRunConversation(runId, answered, modelAtSend, sysPromptAtSend)
      refreshContextSummaryInBackground(runId, answered, prevContextSummary, smartTrimEnabled, signal)
    } catch (err: unknown) {
      // Clearing the chat or switching conversations aborts the run on purpose —
      // that is not a failure to report, and the transcript it belonged to is
      // already gone.
      if (signal.aborted || (err instanceof Error && err.name === 'AbortError')) return
      const message = err instanceof Error ? err.message : t('common.unknownError')
      const failed: ChatMessage[] = [...newMessages, {
        role: 'assistant',
        isError: true,
        content: message,
      }]
      if (isBackgroundRunCurrent('playground', runId)) {
        updateBackgroundRunMessages('playground', runId, failed)
        await persistRunConversation(runId, failed, modelAtSend, sysPromptAtSend)
      }
    } finally {
      finishBackgroundRun('playground', runId)
      if (isMountedRef.current) {
        setTimeout(() => {
          if (isMountedRef.current) inputRef.current?.focus()
        }, 0)
      }
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  // "Clear" no longer throws the chat away: it starts a NEW conversation and
  // leaves the old one in the sidebar. (resetConversationState stops an open
  // stream too, or its next frame would paste the half-finished answer back
  // into the empty transcript.)

  // Searchable picker options: auto + fusion pinned at the top, then every model
  // ordered BY INTELLIGENCE — size tier first (Frontier→Small), then the catalog
  // rank within the tier, name as the final tiebreaker. (Raw intelligence_rank is
  // per-provider, not global, so tier-first matches the server's preset; #135.)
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
        // Provider names for the multi-provider hover + search; empty when solo.
        platforms: o.providerCount > 1 ? o.platforms : [],
        // With images staged, flag (and dim) the models that can't read them.
        // Only a hint — sending anyway is allowed and the server decides.
        note: pendingImages.length > 0 && !visionValues.has(o.value) && !twoStageCoversTextModel
          ? t('playground.noVisionBadge')
          : undefined,
      })),
  ]
  function pickModel(v: string) {
    setSelectedModel(v)
    localStorage.setItem('playground.model', v)
  }

  const activeModelLabel = selectedModel === 'auto'
    ? t('playground.autoModel')
    : selectedModel === 'fusion'
    ? t('playground.fusionModel')
    : selectedModel.startsWith('auto:')
    // A remembered chain whose name has since changed (or been deleted) has no
    // option left to read a label from; the raw id is still the truth.
    ? chainOptions.find(o => o.value === selectedModel)?.label ?? selectedModel
    : modelOptions.find(o => o.value === selectedModel)?.label ?? selectedModel

  return (
    // Three columns, edge to edge: conversations, the chat, the settings rail.
    // The page is a flex child of the shell's full-bleed container, so it is
    // exactly as tall as what the navbar leaves and nothing here scrolls except
    // the three panes that mean to. The transcript keeps its OWN scroll
    // container in the middle column — transcriptRef and the follow-the-stream
    // behaviour are untouched by the reshuffle.
    // Every lucide icon in the three panes draws at 1.5 instead of the default
    // 2: the page is dense with small glyphs and the bold stroke read heavy.
    <div className="flex min-h-0 flex-1 overflow-hidden [&_svg]:stroke-[1.5]">
      <ConversationSidebar
        conversations={conversations}
        activeId={conversationId}
        open={sidebarOpen}
        onToggle={toggleSidebar}
        onNew={handleNewConversation}
        onSelect={handleSelectConversation}
        onRename={handleRenameConversation}
        onDelete={handleDeleteConversation}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <div ref={transcriptRef} className="min-h-0 flex-1 overflow-y-auto p-6">
          {/* The chat sits in a centred column (~4cm wider each side than the composer); the composer below keeps max-w-3xl. */}
          <div className="mx-auto h-full w-full max-w-[67rem] space-y-4">
          {messages.length === 0 ? (
            <div className="flex items-center justify-center h-full text-center">
              <div className="space-y-2 max-w-sm">
                <p className="text-base font-medium">{t('playground.emptyTitle')}</p>
                <p className="text-sm text-muted-foreground">
                  {t('playground.emptyDescription', { model: activeModelLabel })}
                </p>
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg, i) => {
                const fusionPanel = msg.meta?.fusionPanel
                const okPanel = fusionPanel?.filter(p => p.status !== 'failed') ?? []
                // Skip an empty assistant bubble while the fusion trace is still
                // streaming in (no final answer yet) — the trace shows below.
                // Reasoning that arrives before the first answer token counts:
                // that IS the bubble's content for the moment.
                const showBubble = msg.role === 'user' || msg.content.length > 0 || !!msg.reasoning
                return (
                  <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    {/* The user speaks in a bubble; the assistant answers as plain
                        text across the whole column — no box, no padding, no fill.
                        Errors keep their tinted box so they read as errors. */}
                    <div className={`flex flex-col gap-1 ${msg.role === 'user' ? 'max-w-[80%] items-end' : 'w-full items-start'}`}>
                      {showBubble && (
                        <div
                          className={`group relative text-sm leading-relaxed ${
                            msg.role === 'user'
                              ? 'rounded-2xl bg-primary px-4 py-2.5 text-primary-foreground'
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
                              {(msg.reasoning || (msg.meta?.webSearch && msg.meta.webSearch.sources.length > 0) || msg.meta?.promptProcessing?.enhancedPrompt || msg.meta?.promptProcessing?.contextTrimmed || msg.meta?.promptProcessing?.intentFramed || msg.meta?.promptProcessing?.verifiedByFusion || msg.meta?.promptProcessing?.visionTwoStage || msg.meta?.promptProcessing?.visionHighDetail || msg.meta?.promptProcessing?.visionTranscription || msg.meta?.promptProcessing?.sinhalaAutoReply || msg.meta?.promptProcessing?.translationMode || msg.meta?.promptProcessing?.backTranslation) && (
                                <ReplyTrace
                                  reasoning={msg.reasoning}
                                  search={msg.meta?.webSearch}
                                  promptProcessing={msg.meta?.promptProcessing}
                                  answerStarted={msg.content.length > 0}
                                />
                              )}
                              <ArtifactHostContext.Provider value={artifactHost}>
                                <Markdown>{msg.content}</Markdown>
                              </ArtifactHostContext.Provider>
                            </>
                          ) : (
                            <div className="whitespace-pre-wrap">{msg.content}</div>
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
                                  {/* The maker's mark stands in for the host's name; the
                                      host is in the tooltip. Unknown makers get a neutral glyph. */}
                                  {(msg.meta.model || msg.meta.platform) && (
                                    <ModelMakerIcon modelId={msg.meta.model} platform={msg.meta.platform} className="size-3" />
                                  )}
                                  {msg.meta.model && <span className="font-mono">{msg.meta.model}</span>}
                                  {/* Which provider served it is known from the
                                      response headers straight away; the timing
                                      only means something once the last frame
                                      has landed. */}
                                  {msg.meta.latency != null && !msg.streaming && <span>· {msg.meta.latency} ms</span>}
                                  {msg.meta.fallbackAttempts != null && msg.meta.fallbackAttempts > 0 && (
                                    <span>· {msg.meta.fallbackAttempts} {msg.meta.fallbackAttempts > 1 ? t('playground.fallbacks') : t('playground.fallback')}</span>
                                  )}
                                </>
                              )}
                              {msg.role === 'assistant' && !msg.isError && msg.content && (
                                <CopyButton
                                  text={msg.content}
                                  label={t('playground.copyReply')}
                                  className="size-5 border-0 bg-transparent opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-60 hover:!opacity-100"
                                />
                              )}
                            </div>
                          )}
                          {!msg.meta && msg.role === 'assistant' && !msg.isError && msg.content && (
                            <CopyButton
                              text={msg.content}
                              label={t('playground.copyReply')}
                              className="mt-1 size-5 border-0 bg-transparent opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-60 hover:!opacity-100"
                            />
                          )}
                        </div>
                      )}
                      {msg.role === 'assistant' && fusionPanel && fusionPanel.length > 0 && (
                        <FusionTrace
                          panel={fusionPanel}
                          judge={msg.meta?.fusionJudge}
                          streaming={msg.meta?.fusionStreaming}
                          answerStarted={msg.content.length > 0}
                        />
                      )}
                    </div>
                  </div>
                )
              })}
              {/* Typing dots until the reply starts materialising — which is
                  the first fusion frame, the first token of a stream, or the
                  whole message on the buffered path. */}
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
            </>
          )}
          </div>
        </div>

        <div
          className={`mx-auto w-full max-w-3xl px-6 pb-4 pt-1 transition-colors ${dragging ? 'rounded-2xl bg-primary/5 ring-1 ring-inset ring-primary/40' : ''}`}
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
          <LiquidComposer
            inputRef={inputRef}
            value={input}
            onChange={v => {
              setInput(v)
              if (preEnhanceDraft !== null && v.trim() === '') setPreEnhanceDraft(null)
            }}
            onKeyDown={handleKeyDown}
            onPaste={e => {
              // Screenshot straight from the clipboard; a normal text paste
              // carries no files and falls through untouched.
              const files = [...e.clipboardData.files]
              if (files.length === 0) return
              e.preventDefault()
              addFiles(files)
            }}
            placeholder={translateMode ? t('playground.translateInputPlaceholder') : t('playground.inputPlaceholder')}
            hasContent={composerHasContent(input, attachments.length)}
            loading={loading}
            onSend={handleSend}
            onAttach={() => fileInputRef.current?.click()}
            labels={{ add: t('playground.addMenu'), attach: t('playground.attach'), send: t('playground.send'), sending: t('playground.sending') }}
            dictation={{
              onUnavailable: dictationUnavailableHint ? () => {
                if (shortcutHintKey) inputRef.current?.focus()
                toast.info(dictationUnavailableHint)
              } : undefined,
              model: dictationModel,
              apiKey: keyData?.apiKey,
              onText: text => {
                setInput(prev => appendDictation(prev, text))
                inputRef.current?.focus()
              },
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
        </div>
      </div>

      {/* Last column, and last in the DOM on purpose: the system prompt textarea
          it carries must never come before the composer's, which is what a
          plain `textarea` selector reaches for. */}
      {/* The artifact panel takes the rail's column while something is open;
          closing it brings the settings rail back as it was. */}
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
