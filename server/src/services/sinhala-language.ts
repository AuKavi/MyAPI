import { z } from 'zod';
import { getSetting, setSetting } from '../db/index.js';
import { runFastInternalCompletion } from './prompt-processor.js';
import { executeTranslationSpecialist, listSpecialists } from './specialist-text.js';

export const SINHALA_AUTO_REPLY_SETTING = 'sinhala_auto_reply';

export const SINHALA_AUTO_REPLY_DIRECTIVE =
  "Respond in the user's detected language (Sinhala) while keeping code, formulas, mathematical expressions, LaTeX, URLs, and technical identifiers intact.";

export type SinhalaScript = 'Sinhala' | 'Latin' | 'Mixed' | 'Unknown';
export type SinhalaTranslationTone = 'literal' | 'formal' | 'natural';

export interface GlossaryEntry {
  term: string;
  translation: string;
}

export interface SinhalaDetectionResult {
  language: 'si' | 'other';
  script: SinhalaScript;
  confidence: number;
  isSinhala: boolean;
  method: 'local' | 'model';
  needsModelAssist: boolean;
  sinhalaChars: number;
  latinChars: number;
  singlishHits: number;
  modelUsed?: string;
}

export interface SinhalaTranslateOptions {
  text: string;
  tone?: SinhalaTranslationTone;
  glossary?: GlossaryEntry[];
  backTranslate?: boolean;
  preferSpecialist?: boolean;
}

export interface SinhalaTranslateResult {
  translation: string;
  sourceText: string;
  sourceLanguage: 'si';
  targetLanguage: 'en';
  tone: SinhalaTranslationTone;
  method: 'specialist' | 'llm';
  modelUsed: string;
  specialistModel?: string;
  preservedStructure: boolean;
  glossaryApplied: number;
  backTranslation?: string;
  backTranslationModel?: string;
}

export function isSinhalaAutoReplyEnabled(): boolean {
  try {
    return getSetting(SINHALA_AUTO_REPLY_SETTING) === '1';
  } catch {
    return false;
  }
}

export function setSinhalaAutoReplyEnabled(enabled: boolean): boolean {
  setSetting(SINHALA_AUTO_REPLY_SETTING, enabled ? '1' : '0');
  return enabled;
}

const SINHALA_CHAR_RE = /[\u0D80-\u0DFF]/g;
const LATIN_CHAR_RE = /[A-Za-z]/g;
const UNICODE_LETTER_RE = /\p{L}/gu;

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
]);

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
    .trim();
}

export function detectSinhalaLocal(text: string): SinhalaDetectionResult {
  const sample = stripNonProseForDetection(text.slice(0, 8000));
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
    };
  }

  const sinhalaChars = (sample.match(SINHALA_CHAR_RE) ?? []).length;
  const latinChars = (sample.match(LATIN_CHAR_RE) ?? []).length;
  const totalLetters = (sample.match(UNICODE_LETTER_RE) ?? []).length;
  const sinhalaRatio = totalLetters > 0 ? sinhalaChars / totalLetters : 0;

  const words = sample
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  let singlishHits = 0;
  for (const w of words) {
    if (SINGLISH_MARKERS.has(w)) singlishHits += 1;
  }

  if (sinhalaChars >= 2 && sinhalaRatio >= 0.45) {
    const script: SinhalaScript = latinChars > 3 ? 'Mixed' : 'Sinhala';
    const confidence = Number(Math.min(0.99, 0.82 + sinhalaRatio * 0.17).toFixed(2));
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
    };
  }

  if (sinhalaChars >= 1) {
    const script: SinhalaScript = latinChars > 0 ? 'Mixed' : 'Sinhala';
    const strongMixed = sinhalaChars >= 4 || sinhalaRatio >= 0.2;
    const confidence = strongMixed ? 0.84 : 0.56;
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
    };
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
    };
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
    };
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
  };
}

const modelAssistSchema = z.object({
  language: z.enum(['si', 'other']),
  script: z.enum(['Sinhala', 'Latin', 'Mixed', 'Unknown']),
  confidence: z.number().min(0).max(1),
});

export async function detectSinhala(
  text: string,
  opts?: { allowModelFallback?: boolean },
): Promise<SinhalaDetectionResult> {
  const local = detectSinhalaLocal(text);
  if (opts?.allowModelFallback === false || !local.needsModelAssist) {
    return local;
  }

  const snippet = stripNonProseForDetection(text).slice(0, 1200);
  if (!snippet) return local;

  const completion = await runFastInternalCompletion(
    [
      {
        role: 'system',
        content:
          'You are a strict Sinhala-only language detector.\n' +
          'Determine whether the user text is written in Sinhala (including Sinhala Unicode script or romanized Singlish / Sinhala-English code-switching) or another language.\n' +
          'Return ONLY valid JSON matching: {"language":"si"|"other","script":"Sinhala"|"Latin"|"Mixed"|"Unknown","confidence":0.0}\n' +
          'Do not output markdown fences or any extra text.',
      },
      {
        role: 'user',
        content: snippet,
      },
    ],
    { maxTokens: 90, temperature: 0, timeoutMs: 3500 },
  );

  if (!completion) return local;

  try {
    const cleaned = completion.content
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();
    const jsonMatch = /\{[\s\S]*\}/.exec(cleaned);
    if (!jsonMatch) return local;
    const parsed = modelAssistSchema.safeParse(JSON.parse(jsonMatch[0]));
    if (!parsed.success) return local;

    const isSinhala = parsed.data.language === 'si' && parsed.data.confidence >= 0.5;
    return {
      language: parsed.data.language,
      script: parsed.data.script,
      confidence: Number(parsed.data.confidence.toFixed(2)),
      isSinhala,
      method: 'model',
      needsModelAssist: false,
      sinhalaChars: local.sinhalaChars,
      latinChars: local.latinChars,
      singlishHits: local.singlishHits,
      modelUsed: completion.modelUsed,
    };
  } catch {
    return local;
  }
}

export function extractSinhalaToEnglishPayload(text: string): string {
  const trimmed = text.trim();
  const colonMatch =
    /^(?:please\s+)?translate(?:\s+(?:this|the\s+following|from\s+sinhala(?:\s+text)?))?(?:\s+(?:to|into)\s+english)?\s*[:\-\n]+\s*([\s\S]+)$/i.exec(
      trimmed,
    );
  if (colonMatch && colonMatch[1]?.trim()) {
    return colonMatch[1].trim();
  }

  const quotedMatch =
    /^(?:please\s+)?translate\s+["“]([\s\S]+)["”](?:\s+from\s+sinhala)?\s+(?:to|into)\s+english[.!?]*$/i.exec(
      trimmed,
    );
  if (quotedMatch && quotedMatch[1]?.trim()) {
    return quotedMatch[1].trim();
  }

  const trailingTargetMatch =
    /^(?:please\s+)?translate\s+([\s\S]+?)\s+(?:from\s+sinhala\s+)?(?:to|into)\s+english[.!?]*$/i.exec(
      trimmed,
    );
  if (trailingTargetMatch && trailingTargetMatch[1]?.trim()) {
    return trailingTargetMatch[1].trim();
  }

  return trimmed;
}

const STRUCTURE_TEST_RE =
  /```|`[^`\n]+`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\\ce\{|(?:^|\n)\s{0,3}(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s+|\|.+\|)|https?:\/\/[^\s)>\]]+/m;

export function hasStructuredFormatting(text: string): boolean {
  return STRUCTURE_TEST_RE.test(text);
}

interface MaskedPayload {
  maskedText: string;
  placeholders: string[];
}

export function maskPreservedSpans(text: string): MaskedPayload {
  const placeholders: string[] = [];
  const mask = (match: string): string => {
    const idx = placeholders.length;
    placeholders.push(match);
    return `[[KEEP_${idx}]]`;
  };

  // Order matters: fenced code blocks and display math before inline spans and URLs.
  const maskedText = text
    .replace(/```[\s\S]*?```/g, mask)
    .replace(/\$\$[\s\S]*?\$\$/g, mask)
    .replace(/\\\[[\s\S]*?\\\]/g, mask)
    .replace(/\\\([\s\S]*?\\\)/g, mask)
    .replace(/\\ce\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, mask)
    .replace(/\$[^$\n]+\$/g, mask)
    .replace(/`[^`\n]+`/g, mask)
    .replace(/https?:\/\/[^\s)>\]]+/gi, mask);

  return { maskedText, placeholders };
}

export function restorePreservedSpans(text: string, placeholders: string[]): string {
  if (placeholders.length === 0) return text;
  return text.replace(/\[\[\s*KEEP_(\d+)\s*\]\]/g, (full, idxStr) => {
    const idx = Number(idxStr);
    return Number.isInteger(idx) && idx >= 0 && idx < placeholders.length
      ? placeholders[idx]!
      : full;
  });
}

const SPECIALIST_PRIORITY = ['cohere', 'ovh', 'blaze', 'xkiro', 'cloudflare', 'tanod'] as const;

async function trySpecialistTranslation(opts: {
  input: string;
  sourceLanguage: 'si' | 'en';
  targetLanguage: 'en' | 'si';
}): Promise<{ output: string; modelUsed: string } | null> {
  const available = listSpecialists().filter(s => {
    if (s.task !== 'translation') return false;
    if (s.id.includes('indictrans2') && opts.sourceLanguage !== 'en') return false;
    return true;
  });

  if (available.length === 0) return null;

  const sorted = available.slice().sort((a, b) => {
    const ai = SPECIALIST_PRIORITY.indexOf(a.platform as (typeof SPECIALIST_PRIORITY)[number]);
    const bi = SPECIALIST_PRIORITY.indexOf(b.platform as (typeof SPECIALIST_PRIORITY)[number]);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  for (const spec of sorted) {
    try {
      const output = await executeTranslationSpecialist({
        platform: spec.platform,
        model: spec.id,
        input: opts.input,
        sourceLanguage: opts.sourceLanguage,
        targetLanguage: opts.targetLanguage,
      });
      if (output.trim()) {
        return {
          output: output.trim(),
          modelUsed: `${spec.platform}/${spec.id}`,
        };
      }
    } catch {
      // Try next enabled specialist or fall back to structure-preserving LLM
    }
  }

  return null;
}

function toneInstruction(tone: SinhalaTranslationTone): string {
  switch (tone) {
    case 'literal':
      return 'Register/Tone: LITERAL — translate closely and faithfully to the original Sinhala phrasing and structure while keeping English grammatical.';
    case 'formal':
      return 'Register/Tone: FORMAL — use polished academic/professional English phrasing without contractions or slang.';
    case 'natural':
    default:
      return 'Register/Tone: NATURAL — use clear, fluent, natural conversational English while staying faithful to the original meaning.';
  }
}

export function buildSiToEnSystemPrompt(opts: {
  tone: SinhalaTranslationTone;
  glossary: GlossaryEntry[];
  hasPlaceholders: boolean;
}): string {
  const lines = [
    'You are an expert Sinhala (including Sinhala Unicode script and romanized Singlish) to English translator.',
    'Translate the user-supplied Sinhala text into English accurately.',
    toneInstruction(opts.tone),
    'Structure-preservation rules (CRITICAL):',
    '- Translate ONLY natural-language prose.',
    '- NEVER alter, translate, simplify, or reformat LaTeX commands, math/chemistry formulas (`$...$`, `$$...$$`, `\\ce{...}`, `\\(...\\)`, `\\[...\\]`), variable names, code blocks, inline code, or URLs.',
    '- Preserve Markdown structure (headings, bullet/numbered lists, tables, blockquotes, emphasis markers, and line breaks) intact.',
  ];

  if (opts.hasPlaceholders) {
    lines.push(
      '- Keep every `[[KEEP_N]]` placeholder token completely verbatim and in its exact grammatical position without translating, editing, or dropping it.',
    );
  }

  if (opts.glossary.length > 0) {
    lines.push(
      'Custom Term Glossary (MUST enforce these exact English translations consistently):',
      ...opts.glossary.map(g => `- "${g.term}" => "${g.translation}"`),
    );
  }

  lines.push('Return ONLY the translated English text with no preamble, explanation, or surrounding quotes.');
  return lines.join('\n');
}

export async function translateSinhalaToEnglish(
  options: SinhalaTranslateOptions,
): Promise<SinhalaTranslateResult> {
  const tone: SinhalaTranslationTone = options.tone ?? 'natural';
  const glossary = (options.glossary ?? [])
    .map(g => ({ term: g.term.trim(), translation: g.translation.trim() }))
    .filter(g => g.term.length > 0 && g.translation.length > 0)
    .slice(0, 50);

  const sourceText = extractSinhalaToEnglishPayload(options.text);
  const preservedStructure = hasStructuredFormatting(sourceText);
  const canTrySpecialist =
    options.preferSpecialist !== false &&
    !preservedStructure &&
    tone === 'natural' &&
    glossary.length === 0;

  let translation = '';
  let method: 'specialist' | 'llm' = 'llm';
  let modelUsed = '';
  let specialistModel: string | undefined;

  if (canTrySpecialist) {
    const specResult = await trySpecialistTranslation({
      input: sourceText,
      sourceLanguage: 'si',
      targetLanguage: 'en',
    });
    if (specResult) {
      translation = specResult.output;
      method = 'specialist';
      modelUsed = specResult.modelUsed;
      specialistModel = specResult.modelUsed;
    }
  }

  if (!translation) {
    const { maskedText, placeholders } = maskPreservedSpans(sourceText);
    const systemPrompt = buildSiToEnSystemPrompt({
      tone,
      glossary,
      hasPlaceholders: placeholders.length > 0,
    });

    const maxTokens = Math.min(4096, Math.max(800, Math.ceil(maskedText.length * 1.1)));
    const completion = await runFastInternalCompletion(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: maskedText },
      ],
      { maxTokens, temperature: 0.15, timeoutMs: 18_000 },
    );

    if (!completion || !completion.content.trim()) {
      throw Object.assign(
        new Error('No enabled translation specialist or chat model could complete the Sinhala-to-English translation.'),
        { status: 503 },
      );
    }

    translation = restorePreservedSpans(completion.content.trim(), placeholders);
    method = 'llm';
    modelUsed = completion.modelUsed;
  }

  let backTranslation: string | undefined;
  let backTranslationModel: string | undefined;

  if (options.backTranslate) {
    if (!preservedStructure && options.preferSpecialist !== false) {
      const specBack = await trySpecialistTranslation({
        input: translation,
        sourceLanguage: 'en',
        targetLanguage: 'si',
      });
      if (specBack) {
        backTranslation = specBack.output;
        backTranslationModel = specBack.modelUsed;
      }
    }

    if (!backTranslation) {
      const { maskedText, placeholders } = maskPreservedSpans(translation);
      const backSystem = [
        'Translate the English text back into natural Sinhala (using Sinhala Unicode script) for a translation sanity check.',
        'Preserve any `[[KEEP_N]]` placeholder tokens, code syntax, URLs, LaTeX/chemistry formulas, and Markdown formatting verbatim.',
        'Return ONLY the Sinhala back-translation with no commentary.',
      ].join('\n');
      const backCompletion = await runFastInternalCompletion(
        [
          { role: 'system', content: backSystem },
          { role: 'user', content: maskedText },
        ],
        { maxTokens: Math.min(4096, Math.max(600, Math.ceil(maskedText.length * 1.2))), temperature: 0.15, timeoutMs: 15_000 },
      );
      if (backCompletion?.content.trim()) {
        backTranslation = restorePreservedSpans(backCompletion.content.trim(), placeholders);
        backTranslationModel = backCompletion.modelUsed;
      }
    }
  }

  return {
    translation,
    sourceText,
    sourceLanguage: 'si',
    targetLanguage: 'en',
    tone,
    method,
    modelUsed,
    ...(specialistModel ? { specialistModel } : {}),
    preservedStructure,
    glossaryApplied: glossary.length,
    ...(backTranslation ? { backTranslation, backTranslationModel } : {}),
  };
}
