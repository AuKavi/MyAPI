import { apiFetch } from './api'

export const SINHALA_AUTO_REPLY_DIRECTIVE =
  "Respond in the user's detected language (Sinhala) while keeping code, formulas, mathematical expressions, LaTeX, URLs, and technical identifiers intact."

export type SinhalaScript = 'Sinhala' | 'Latin' | 'Mixed' | 'Unknown'
export type SinhalaTranslationTone = 'literal' | 'formal' | 'natural'
export type SinhalaAutoReplyOverride = 'inherit' | 'on' | 'off'

export interface GlossaryEntry {
  term: string
  translation: string
}

export interface SinhalaDetectionResult {
  language: 'si' | 'other'
  script: SinhalaScript
  confidence: number
  isSinhala: boolean
  method: 'local' | 'model'
  needsModelAssist: boolean
  sinhalaChars: number
  latinChars: number
  singlishHits: number
  modelUsed?: string
}

export interface SinhalaTranslateResult {
  translation: string
  sourceText: string
  sourceLanguage: 'si'
  targetLanguage: 'en'
  tone: SinhalaTranslationTone
  method: 'specialist' | 'llm'
  modelUsed: string
  specialistModel?: string
  preservedStructure: boolean
  glossaryApplied: number
  backTranslation?: string
  backTranslationModel?: string
}

const OVERRIDE_KEYS: Record<'playground' | 'school', string> = {
  playground: 'playground.sinhalaAutoReplyOverride',
  school: 'school.sinhalaAutoReplyOverride',
}

export function readSinhalaAutoReplyOverride(surface: 'playground' | 'school'): SinhalaAutoReplyOverride {
  try {
    const val = localStorage.getItem(OVERRIDE_KEYS[surface])
    if (val === 'on' || val === 'off' || val === 'inherit') return val
    return 'inherit'
  } catch {
    return 'inherit'
  }
}

export function writeSinhalaAutoReplyOverride(
  surface: 'playground' | 'school',
  value: SinhalaAutoReplyOverride,
): void {
  try {
    localStorage.setItem(OVERRIDE_KEYS[surface], value)
  } catch {
    // Private-mode / quota safe
  }
}

export function resolveSinhalaAutoReplyEnabled(
  globalEnabled: boolean,
  override: SinhalaAutoReplyOverride,
): boolean {
  if (override === 'on') return true
  if (override === 'off') return false
  return Boolean(globalEnabled)
}

const SINHALA_CHAR_RE = /[\u0D80-\u0DFF]/g
const LATIN_CHAR_RE = /[A-Za-z]/g
const UNICODE_LETTER_RE = /\p{L}/gu

// High-signal Singlish (romanized Sinhala) lexical markers excluding ambiguous English tokens.
const SINGLISH_MARKERS = new Set([
  'oya', 'oyaa', 'oyata', 'oyage', 'oyala',
  'mama', 'mata', 'mage', 'apita', 'apee',
  'eya', 'eyaa', 'eyaata', 'eyage',
  'mokakda', 'mokadda', 'mokada', 'mokuth', 'monawada', 'monavada',
  'kohomada', 'kohomadha', 'koheda', 'kawda', 'kavda',
  'karanna', 'karana', 'karala', 'karamu', 'karannada',
  'kiyanna', 'kiyanne', 'kiwwa', 'kiyala',
  'denna', 'ganna', 'balanna', 'yanna', 'enna', 'inna', 'inne', 'innawa', 'yamu',
  'puluwanda', 'puluvanda', 'puluvan', 'puluwan', 'berida', 'baerida', 'baeha',
  'nadda', 'naedda', 'newei', 'neweyi', 'nemeyi', 'nemei', 'naeha', 'naha',
  'hari', 'eka', 'ekak', 'ekata', 'tikak', 'godak', 'hodai', 'hondai', 'honda',
  'thiyenawa', 'tiyenawa', 'thiyanawa', 'thibuna', 'tibuna',
  'wenawa', 'wena', 'wela', 'giya', 'aawa',
  'danna', 'danne', 'dannawa', 'dannaawa', 'therenawa', 'therenne', 'therunaa',
  'ayubowan', 'aayubowan', 'sthuthi', 'istuti', 'epaa',
  'machan', 'malli', 'akka', 'aiye', 'nangi', 'gedara',
  'prashna', 'prashnayak', 'udaw', 'udav', 'udau', 'karunakara',
  'podi', 'loku', 'aluth', 'parana', 'kanna', 'bonna', 'nidaganna',
])

function stripNonProseForDetection(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\\\[[\s\S]*?\\\]/g, ' ')
    .replace(/\\\([\s\S]*?\\\)/g, ' ')
    .replace(/\\ce\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, ' ')
    .replace(/\$[^$\n]+\$/g, ' ')
    .replace(/`[^`\n]+`/g, ' ')
    .replace(/https?:\/\/[^\s)>\]]+/gi, ' ')
    .trim()
}

export function detectSinhalaLocal(text: string): SinhalaDetectionResult {
  const sample = stripNonProseForDetection(text.slice(0, 8000))
  if (!sample) {
    return {
      language: 'other',
      script: 'Unknown',
      confidence: 0,
      isSinhala: false,
      method: 'local',
      needsModelAssist: false,
      sinhalaChars: 0,
      latinChars: 0,
      singlishHits: 0,
    }
  }

  const sinhalaChars = (sample.match(SINHALA_CHAR_RE) ?? []).length
  const latinChars = (sample.match(LATIN_CHAR_RE) ?? []).length
  const totalLetters = (sample.match(UNICODE_LETTER_RE) ?? []).length
  const sinhalaRatio = totalLetters > 0 ? sinhalaChars / totalLetters : 0

  const words = sample
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)
  let singlishHits = 0
  for (const w of words) {
    if (SINGLISH_MARKERS.has(w)) singlishHits += 1
  }

  if (sinhalaChars >= 2 && sinhalaRatio >= 0.45) {
    const script: SinhalaScript = latinChars > 3 ? 'Mixed' : 'Sinhala'
    const confidence = Number(Math.min(0.99, 0.82 + sinhalaRatio * 0.17).toFixed(2))
    return {
      language: 'si',
      script,
      confidence,
      isSinhala: true,
      method: 'local',
      needsModelAssist: false,
      sinhalaChars,
      latinChars,
      singlishHits,
    }
  }

  if (sinhalaChars >= 1) {
    const script: SinhalaScript = latinChars > 0 ? 'Mixed' : 'Sinhala'
    const strongMixed = sinhalaChars >= 4 || sinhalaRatio >= 0.2
    const confidence = strongMixed ? 0.84 : 0.56
    return {
      language: strongMixed ? 'si' : 'other',
      script,
      confidence,
      isSinhala: strongMixed,
      method: 'local',
      needsModelAssist: !strongMixed || latinChars > sinhalaChars * 2,
      sinhalaChars,
      latinChars,
      singlishHits,
    }
  }

  if (singlishHits >= 3 || (singlishHits >= 2 && words.length <= 12)) {
    return {
      language: 'si',
      script: 'Latin',
      confidence: 0.74,
      isSinhala: true,
      method: 'local',
      needsModelAssist: true,
      sinhalaChars,
      latinChars,
      singlishHits,
    }
  }

  if (singlishHits >= 1) {
    return {
      language: 'other',
      script: 'Latin',
      confidence: 0.42,
      isSinhala: false,
      method: 'local',
      needsModelAssist: true,
      sinhalaChars,
      latinChars,
      singlishHits,
    }
  }

  return {
    language: 'other',
    script: latinChars > 0 ? 'Latin' : 'Unknown',
    confidence: 0.96,
    isSinhala: false,
    method: 'local',
    needsModelAssist: false,
    sinhalaChars,
    latinChars,
    singlishHits,
  }
}

export function extractSiToEnPromptPayload(text: string): string {
  const trimmed = text.trim()
  const colonMatch =
    /^(?:please\s+)?translate(?:\s+(?:this|the\s+following|from\s+sinhala(?:\s+text)?))?(?:\s+(?:to|into)\s+english)?\s*[:\-\n]+\s*([\s\S]+)$/i.exec(
      trimmed,
    )
  if (colonMatch && colonMatch[1]?.trim()) {
    return colonMatch[1].trim()
  }

  const quotedMatch =
    /^(?:please\s+)?translate\s+["“]([\s\S]+)["”](?:\s+from\s+sinhala)?\s+(?:to|into)\s+english[.!?]*$/i.exec(
      trimmed,
    )
  if (quotedMatch && quotedMatch[1]?.trim()) {
    return quotedMatch[1].trim()
  }

  const trailingTargetMatch =
    /^(?:please\s+)?translate\s+([\s\S]+?)\s+(?:from\s+sinhala\s+)?(?:to|into)\s+english[.!?]*$/i.exec(
      trimmed,
    )
  if (trailingTargetMatch && trailingTargetMatch[1]?.trim()) {
    return trailingTargetMatch[1].trim()
  }

  return trimmed
}

const OTHER_SOURCE_LANGUAGE_RE =
  /\bfrom\s+(?:spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|arabic|russian|hindi|tamil|polish|dutch|turkish|vietnamese|indonesian)\b/i

export function isSinhalaToEnglishTranslationPrompt(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (OTHER_SOURCE_LANGUAGE_RE.test(trimmed)) return false

  const explicitSiToEn =
    /\b(?:translate|translation)\b[\s\S]*\b(?:sinhala|singlish)\b[\s\S]*\b(?:to|into)\s+english\b/i.test(trimmed) ||
    /\bsinhala\s*(?:->|→|to)\s*english\b/i.test(trimmed)
  if (explicitSiToEn) return true

  const asksTranslateToEnglish =
    /^(?:please\s+)?translate(?:\s+(?:this|the\s+following))?[\s\S]*\b(?:to|into)\s+english\b/i.test(trimmed) ||
    /^(?:please\s+)?translate(?:\s+(?:this|the\s+following))?(?:\s+to\s+english)?\s*[:\-\n]+/i.test(trimmed)
  if (!asksTranslateToEnglish) return false

  const payload = extractSiToEnPromptPayload(trimmed)
  if (!payload || payload === trimmed && !/\b(?:to|into)\s+english\b/i.test(trimmed)) {
    return false
  }
  const det = detectSinhalaLocal(payload)
  return det.sinhalaChars > 0 || det.isSinhala || det.singlishHits >= 2
}

export function parseGlossaryText(raw: string): GlossaryEntry[] {
  const entries: GlossaryEntry[] = []
  const seen = new Set<string>()
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const match = /^(.+?)\s*(?:=>|->|=|:)\s*(.+)$/.exec(trimmed)
    if (!match) continue
    const term = match[1]!.trim()
    const translation = match[2]!.trim()
    if (!term || !translation) continue
    const key = term.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    entries.push({ term, translation })
    if (entries.length >= 50) break
  }
  return entries
}

export async function fetchSinhalaAutoReplySetting(): Promise<boolean> {
  try {
    const res = await apiFetch<{ enabled?: unknown }>('/api/settings/sinhala-auto-reply')
    return typeof res?.enabled === 'boolean' ? res.enabled : false
  } catch {
    return false
  }
}

export async function updateSinhalaAutoReplySetting(enabled: boolean): Promise<boolean> {
  const res = await apiFetch<{ enabled?: unknown }>('/api/settings/sinhala-auto-reply', {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  })
  return typeof res?.enabled === 'boolean' ? res.enabled : enabled
}

export async function detectSinhalaWithServerFallback(
  text: string,
  signal?: AbortSignal,
): Promise<SinhalaDetectionResult> {
  const local = detectSinhalaLocal(text)
  if (!local.needsModelAssist) return local
  try {
    const res = await apiFetch<SinhalaDetectionResult>('/api/prompts/detect-sinhala', {
      method: 'POST',
      body: JSON.stringify({
        text: text.slice(0, 8000),
        allowModelFallback: true,
      }),
      ...(signal ? { signal } : {}),
    })
    if (res && (res.language === 'si' || res.language === 'other')) {
      return res
    }
    return local
  } catch (err) {
    if (signal?.aborted || (signal && err instanceof Error && err.name === 'AbortError')) {
      throw err
    }
    return local
  }
}

export async function translateSinhalaToEnglishRequest(opts: {
  text: string
  tone?: SinhalaTranslationTone
  glossary?: GlossaryEntry[]
  backTranslate?: boolean
  preferSpecialist?: boolean
  signal?: AbortSignal
}): Promise<SinhalaTranslateResult> {
  return apiFetch<SinhalaTranslateResult>('/api/prompts/translate-si-en', {
    method: 'POST',
    body: JSON.stringify({
      text: opts.text.slice(0, 32_000),
      ...(opts.tone ? { tone: opts.tone } : {}),
      ...(opts.glossary && opts.glossary.length > 0 ? { glossary: opts.glossary } : {}),
      ...(opts.backTranslate ? { backTranslate: true } : {}),
      ...(opts.preferSpecialist !== undefined ? { preferSpecialist: opts.preferSpecialist } : {}),
    }),
    ...(opts.signal ? { signal: opts.signal } : {}),
  })
}
