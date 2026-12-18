import type { ChatMessage } from '@freellmapi/shared/types.js';
import type { PromptIntent } from '../lib/prompt-intent.js';
import { contentToString } from '../lib/content.js';
import { withKeyProxy } from '../lib/proxy.js';
import { routeRequest } from './router.js';
import { logRequest } from '../lib/request-log.js';

export type TaskProfileId = 'code_math_precision' | 'creative_brainstorm' | 'general';
export type TaskSubType = 'code' | 'math' | 'ocr' | 'translation' | 'creative' | 'general';

export interface TaskClassification {
  profile: TaskProfileId;
  subType: TaskSubType;
  recommendedTemperature?: number;
  recommendedTopP?: number;
  recommendedReasoningEffort?: 'low' | 'medium' | 'high';
  reason: string;
}

export interface EnhancePromptOptions {
  prompt: string;
  surface?: 'playground' | 'school';
  tutor?: 'mathgpt' | 'physicsgpt' | 'chemgpt' | null;
  mode?: 'llm' | 'template';
  hasImages?: boolean;
}

export interface EnhancePromptResult {
  enhancedPrompt: string;
  goal: string;
  constraints: string[];
  expectedFormat: string;
  edgeCases: string[];
  method: 'llm' | 'template';
  modelUsed?: string;
  task: TaskClassification;
}

export interface SummarizeContextTurn {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface SummarizeContextResult {
  summary: string;
  keyFacts: string[];
  method: 'llm' | 'deterministic';
  modelUsed?: string;
}

export interface VisionTranscribeOptions {
  images: string[];
  userPrompt?: string;
  surface?: 'playground' | 'school';
  tutor?: 'mathgpt' | 'physicsgpt' | 'chemgpt' | null;
  scanMode?: boolean;
}

export interface VisionTranscribeResult {
  transcription: string | null;
  modelUsed?: string;
  platform?: string;
  imageCount: number;
  hasUnclearSpans: boolean;
  fallbackToDirectVision: boolean;
  reason?: string;
}

const INTERNAL_TIMEOUT_MS = 5500;
const INTERNAL_MAX_ATTEMPTS = 3;
const VISION_TRANSCRIBE_TIMEOUT_MS = 18_000;
const VISION_TRANSCRIBE_DEADLINE_MS = 28_000;
const VISION_TRANSCRIBE_MAX_ATTEMPTS = 4;

const CODE_HINT_RE =
  /```|\b(?:const|let|var|function|def|class|import|export|async|await|SELECT|INSERT|UPDATE|DELETE|typescript|javascript|python|rust|golang|sql|regex|refactor|debug|stack\s*trace|traceback|compile|endpoint|schema|algorithm|unit\s*test)\b|[A-Za-z_][\w/.-]*\.(?:[jt]sx?|py|go|rs|java|kt|sql|css|html|json|ya?ml)\b/i;

const MATH_HINT_RE =
  /\$[^$\n]+\$|\\\(|\\\[|\\frac|\\int|\\sum|\\lim|\\sqrt|\\ce\{|\b(?:solve|derive|derivative|integral|differentiate|equation|differential|matrix|eigenvalue|eigen|proof|prove|theorem|algebra|calculus|geometry|trigonometry|stoichiometry|enthalpy|entropy|equilibrium|molarity|kinematics|thermodynamics|maxwell|schrodinger|calculate|compute|pH|limit)\b/i;

const OCR_HINT_RE =
  /\b(?:ocr|transcribe|extract\s+text|read\s+(?:the\s+)?text|handwriting|scan\s+text|image\s+to\s+text)\b/i;

const TRANSLATION_HINT_RE =
  /\b(?:translate|translation|localize|localization|in\s+(?:sinhala|singlish|spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|arabic|russian|hindi|polish|dutch|turkish)|to\s+(?:sinhala|singlish|spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|arabic|russian|hindi|polish|dutch|turkish)|into\s+(?:english|sinhala|singlish|spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|arabic|russian|hindi))\b/i;

const CREATIVE_HINT_RE =
  /\b(?:brainstorm|creative\s+writing|write\s+a\s+(?:story|poem|novel|song|script|monologue|dialogue|essay|pitch|slogan)|short\s+story|fiction|narrative|improv|improvise|improvisation|roleplay|worldbuild|character\s+concept|plot\s+twist|tagline|ideas\s+for|metaphor|screenplay|comedy|lyrics|fantasy|sci-fi)\b/i;

export function classifyPromptTask(
  text: string,
  opts?: { surface?: 'playground' | 'school'; hasImages?: boolean },
): TaskClassification {
  const sample = text.slice(0, 4000).trim();
  const school = opts?.surface === 'school';

  if (OCR_HINT_RE.test(sample) || (opts?.hasImages && /\b(?:read|text|extract|transcribe|copy|what does it say)\b/i.test(sample))) {
    return {
      profile: 'code_math_precision',
      subType: 'ocr',
      recommendedTemperature: 0.1,
      recommendedReasoningEffort: 'high',
      reason: 'OCR / text extraction benefits from low temperature and careful verification.',
    };
  }

  if (TRANSLATION_HINT_RE.test(sample)) {
    return {
      profile: 'code_math_precision',
      subType: 'translation',
      recommendedTemperature: 0.2,
      recommendedReasoningEffort: 'high',
      reason: 'Translation benefits from faithful phrasing and low temperature.',
    };
  }

  if (CODE_HINT_RE.test(sample)) {
    return {
      profile: 'code_math_precision',
      subType: 'code',
      recommendedTemperature: 0.1,
      recommendedReasoningEffort: 'high',
      reason: 'Coding tasks benefit from deterministic sampling and deeper reasoning.',
    };
  }

  if (MATH_HINT_RE.test(sample) || (school && sample.length > 0 && !CREATIVE_HINT_RE.test(sample))) {
    return {
      profile: 'code_math_precision',
      subType: 'math',
      recommendedTemperature: 0.1,
      recommendedReasoningEffort: 'high',
      reason: 'Math and STEM reasoning benefit from low temperature and high reasoning effort.',
    };
  }

  if (CREATIVE_HINT_RE.test(sample)) {
    return {
      profile: 'creative_brainstorm',
      subType: 'creative',
      recommendedTemperature: 0.7,
      recommendedTopP: 0.9,
      reason: 'Brainstorming and creative writing benefit from moderate temperature for idea diversity.',
    };
  }

  return {
    profile: 'general',
    subType: 'general',
    reason: 'General conversational turn uses model defaults.',
  };
}

function cleanGoalLine(prompt: string): string {
  const singleLine = prompt.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= 220) return singleLine;
  return `${singleLine.slice(0, 217).trimEnd()}...`;
}

function extractExplicitConstraints(prompt: string, task: TaskClassification): string[] {
  const found = new Set<string>();
  const sentences = prompt
    .split(/(?<=[.!?\n])\s+/)
    .map(s => s.trim())
    .filter(Boolean);

  for (const s of sentences) {
    if (/\b(?:must|only|without|avoid|never|do not|don't|limit|max|at most|at least|using|with|within|under|in\s+(?:typescript|python|json|markdown|latex|english|spanish|french))\b/i.test(s)) {
      found.add(s.slice(0, 180));
      if (found.size >= 3) break;
    }
  }

  if (found.size === 0) {
    if (task.subType === 'code') {
      found.add('Produce working, self-contained code without placeholders or omitted error handling.');
    } else if (task.subType === 'math') {
      found.add('Keep symbolic derivations exact before substituting numeric values and track units/domains.');
    } else if (task.subType === 'ocr') {
      found.add('Preserve exact wording, line breaks, numbers, and symbols without inventing missing characters.');
    } else if (task.subType === 'translation') {
      found.add('Preserve original meaning, tone, technical terms, and formatting faithfully.');
    } else if (task.subType === 'creative') {
      found.add('Keep ideas original, vivid, and varied without generic filler.');
    } else {
      found.add('Be accurate, concise, and grounded in what is explicitly asked; state assumptions if anything is ambiguous.');
    }
  }

  return [...found];
}

function inferExpectedFormat(prompt: string, task: TaskClassification, opts?: { surface?: 'playground' | 'school'; tutor?: string | null }): string {
  if (/\bjson\b/i.test(prompt)) return 'Valid JSON matching the requested fields, with no extra commentary if machine-parsed.';
  if (/\btable\b|\bcompare\b|\bcomparison\b/i.test(prompt)) return 'Concise comparison table followed by a direct recommendation.';
  if (/\bstep[- ]by[- ]step\b|\bbullet/i.test(prompt)) return 'Numbered step-by-step breakdown with a brief summary.';
  if (opts?.surface === 'school' || task.subType === 'math') {
    return 'Clear numbered derivation steps using LaTeX (`$...$` / `$$...$$`), an independent verification check, and a clearly labeled Final Answer.';
  }
  if (task.subType === 'code') return 'Clean, runnable code block(s) with brief inline notes on key decisions and usage.';
  if (task.subType === 'ocr') return 'Verbatim extracted text organized by section/line, noting any illegible spans explicitly.';
  if (task.subType === 'translation') return 'Natural, accurate translation followed by brief notes only if idioms or ambiguities require clarification.';
  if (task.subType === 'creative') return 'Well-structured, engaging options or narrative formatted cleanly for easy reading.';
  return 'Direct answer organized with clear headings or concise bullet points.';
}

function inferEdgeCases(prompt: string, task: TaskClassification): string[] {
  if (task.subType === 'code') {
    return [
      'Handle empty, null/undefined, or invalid inputs gracefully.',
      'Check boundary conditions, concurrency/async errors, and type mismatches.',
    ];
  }
  if (task.subType === 'math') {
    return [
      'Check domain restrictions (zero denominators, negative square-root/log arguments, sign changes).',
      'Verify boundary or limiting cases and confirm the final result satisfies the original conditions.',
    ];
  }
  if (task.subType === 'ocr') {
    return ['Mark blurry, cropped, or ambiguous characters as `[unclear]` instead of guessing.'];
  }
  if (task.subType === 'translation') {
    return ['Handle idioms, units, and proper nouns without literal mistranslation.'];
  }
  if (/\bvs\b|\bcompare\b|\bchoose\b|\bshould\b/i.test(prompt)) {
    return ['Call out trade-offs, failure modes, and when an alternative option would be better.'];
  }
  return ['Identify missing assumptions or ambiguous requirements up front before concluding.'];
}

export function buildStructuredPromptFallback(
  prompt: string,
  opts?: { surface?: 'playground' | 'school'; tutor?: 'mathgpt' | 'physicsgpt' | 'chemgpt' | null; hasImages?: boolean },
): EnhancePromptResult {
  const trimmed = prompt.trim();
  const task = classifyPromptTask(trimmed, { surface: opts?.surface, hasImages: opts?.hasImages });
  const goal = cleanGoalLine(trimmed);
  const constraints = extractExplicitConstraints(trimmed, task);
  const expectedFormat = inferExpectedFormat(trimmed, task, opts);
  const edgeCases = inferEdgeCases(trimmed, task);

  const enhancedPrompt = [
    `## Goal`,
    goal,
    '',
    `## Constraints`,
    ...constraints.map(c => `- ${c}`),
    '',
    `## Expected Format`,
    expectedFormat,
    '',
    `## Edge Cases & Checks`,
    ...edgeCases.map(e => `- ${e}`),
    '',
    `## Original Request`,
    trimmed,
  ].join('\n');

  return {
    enhancedPrompt,
    goal,
    constraints,
    expectedFormat,
    edgeCases,
    method: 'template',
    task,
  };
}

function parseSectionedEnhancement(
  raw: string,
  originalPrompt: string,
  task: TaskClassification,
  modelUsed: string,
): EnhancePromptResult | null {
  const cleaned = raw.trim().replace(/^```(?:markdown|md)?\s*/i, '').replace(/```\s*$/i, '').trim();
  if (!cleaned) return null;

  const extractSection = (heading: string): string => {
    const re = new RegExp(`(?:^|\\n)#{1,3}\\s*${heading}[^\\n]*\\n([\\s\\S]*?)(?=\\n#{1,3}\\s+[A-Z]|$)`, 'i');
    const m = re.exec(cleaned);
    return m ? m[1]!.trim() : '';
  };

  const goal = extractSection('Goal');
  const constraintsBlock = extractSection('Constraints');
  const expectedFormat = extractSection('Expected Format');
  const edgeCasesBlock = extractSection('Edge Cases(?:\\s*&\\s*Checks)?');

  if (!goal && !expectedFormat) {
    return null;
  }

  const toBullets = (block: string): string[] =>
    block
      .split('\n')
      .map(line => line.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter(Boolean)
      .slice(0, 5);

  const constraints = toBullets(constraintsBlock);
  const edgeCases = toBullets(edgeCasesBlock);

  const finalText = cleaned.includes('## Original Request')
    ? cleaned
    : `${cleaned}\n\n## Original Request\n${originalPrompt.trim()}`;

  return {
    enhancedPrompt: finalText,
    goal: goal || cleanGoalLine(originalPrompt),
    constraints: constraints.length > 0 ? constraints : extractExplicitConstraints(originalPrompt, task),
    expectedFormat: expectedFormat || inferExpectedFormat(originalPrompt, task),
    edgeCases: edgeCases.length > 0 ? edgeCases : inferEdgeCases(originalPrompt, task),
    method: 'llm',
    modelUsed,
    task,
  };
}

export function extractKeyFactsAndEquations(turns: SummarizeContextTurn[]): string[] {
  const items = new Set<string>();
  const add = (value: string) => {
    const clean = value.replace(/\s+/g, ' ').trim();
    if (clean.length >= 3 && clean.length <= 240) items.add(clean);
  };

  for (const turn of turns) {
    const text = turn.content;
    if (!text) continue;

    // 1. LaTeX block & inline formulas
    for (const m of text.matchAll(/\$\$[\s\S]{1,220}?\$\$|\$[^$\n]{1,160}\$/g)) {
      add(m[0]);
    }
    // 2. Plain equations / assignments like y(0) = 2, dy/dx = x/y, K_a = 1.8e-5
    for (const m of text.matchAll(/\b[A-Za-z_][A-Za-z0-9_().[\]]*\s*=\s*[^\s,;]+(?:\s*[+\-*/^]\s*[^\s,;]+)*/g)) {
      add(m[0]);
    }
    // 3. Explicit constraints / decisions / numbers with units
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/\b(?:must|never|always|constraint|decided|decision|assume|assumption|given|domain|final answer|boxed|target|limit)\b/i.test(trimmed)) {
        add(trimmed.slice(0, 200));
      }
      if (items.size >= 16) break;
    }
    // 4. Inline code identifiers / file paths
    for (const m of text.matchAll(/`([^`\n]{2,80})`/g)) {
      add(`\`${m[1]}\``);
      if (items.size >= 18) break;
    }
    if (items.size >= 18) break;
  }

  return [...items].slice(0, 18);
}

export function buildDeterministicSummary(turns: SummarizeContextTurn[]): SummarizeContextResult {
  const keyFacts = extractKeyFactsAndEquations(turns);
  const digestLines: string[] = [];

  for (const turn of turns) {
    if (turn.role === 'system') continue;
    const label = turn.role === 'user' ? 'User asked' : 'Assistant established';
    const firstMeaningful = turn.content
      .split('\n')
      .map(s => s.trim())
      .find(s => s.length > 0 && !s.startsWith('```')) ?? '';
    if (!firstMeaningful) continue;
    const clipped = firstMeaningful.length > 160
      ? `${firstMeaningful.slice(0, 157).trimEnd()}...`
      : firstMeaningful;
    digestLines.push(`- ${label}: ${clipped}`);
    if (digestLines.length >= 8) break;
  }

  const summary = digestLines.length > 0
    ? digestLines.join('\n')
    : 'Earlier conversation turns summarized.';

  return {
    summary,
    keyFacts,
    method: 'deterministic',
  };
}

export async function runFastInternalCompletion(
  messages: ChatMessage[],
  opts?: { maxTokens?: number; temperature?: number; timeoutMs?: number },
): Promise<{ content: string; modelUsed: string } | null> {
  const skipKeys = new Set<string>();
  const skipModels = new Set<number>();
  const timeoutPerAttempt = opts?.timeoutMs ?? INTERNAL_TIMEOUT_MS;
  const deadline = Date.now() + timeoutPerAttempt;

  for (let attempt = 0; attempt < INTERNAL_MAX_ATTEMPTS; attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 250) break;

    let route;
    try {
      route = routeRequest(
        1800,
        skipKeys.size > 0 ? skipKeys : undefined,
        undefined,
        false,
        false,
        skipModels.size > 0 ? skipModels : undefined,
        undefined,
        false,
        undefined,
        opts?.maxTokens ?? 500,
        undefined,
        'fastest',
      );
    } catch {
      return null;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(remaining, timeoutPerAttempt));
    const startedAt = Date.now();
    try {
      const response = await withKeyProxy(route.proxyUrl, () =>
        route.provider.chatCompletion(
          route.apiKey,
          messages,
          route.modelId,
          {
            temperature: opts?.temperature ?? 0.2,
            max_tokens: opts?.maxTokens ?? 500,
            signal: controller.signal,
          },
        ),
      );
      const text = contentToString(response.choices?.[0]?.message?.content ?? '').trim();
      if (!text) {
        skipKeys.add(`${route.platform}:${route.modelId}:${route.keyId}`);
        skipModels.add(route.modelDbId);
        continue;
      }
      const usage = response.usage;
      logRequest(
        route.platform,
        route.modelId,
        route.keyId,
        'success',
        usage?.prompt_tokens ?? 0,
        usage?.completion_tokens ?? 0,
        Date.now() - startedAt,
        null,
        null,
        null,
        null,
        'http',
      );
      return {
        content: text,
        modelUsed: `${route.platform}/${route.modelId}`,
      };
    } catch {
      skipKeys.add(`${route.platform}:${route.modelId}:${route.keyId}`);
      skipModels.add(route.modelDbId);
    } finally {
      clearTimeout(timer);
      route.release?.();
    }
  }

  return null;
}

export async function enhanceUserPrompt(options: EnhancePromptOptions): Promise<EnhancePromptResult> {
  const trimmed = options.prompt.trim();
  const fallback = buildStructuredPromptFallback(trimmed, options);
  if (options.mode === 'template' || trimmed.length === 0) {
    return fallback;
  }

  const surfaceHint = options.surface === 'school'
    ? `Academic tutoring workspace (${options.tutor ?? 'mathgpt'}). Preserve all LaTeX formulas ($...$ / $$...$$) verbatim.`
    : 'General AI workspace.';

  const completion = await runFastInternalCompletion(
    [
      {
        role: 'system',
        content:
          'You rewrite rough or messy user prompts into crisp, structured instructions without changing the user\'s intent or inventing fake data.\n' +
          `${surfaceHint}\n` +
          'Output strictly in Markdown with these exact four headings:\n' +
          '## Goal\n' +
          'One concise sentence stating what must be achieved.\n' +
          '## Constraints\n' +
          '- 1 to 4 concise bullet points covering explicit requirements, scope, and accuracy constraints.\n' +
          '## Expected Format\n' +
          'Short specification of the ideal answer format.\n' +
          '## Edge Cases\n' +
          '- 1 to 3 concise bullet points covering boundary conditions, assumptions, or checks.\n' +
          'Keep the total output under 180 words and preserve every equation, number, code identifier, and constraint from the user input.',
      },
      {
        role: 'user',
        content: trimmed.slice(0, 6000),
      },
    ],
    { maxTokens: 450, temperature: 0.2, timeoutMs: 4500 },
  );

  if (!completion) return fallback;
  return parseSectionedEnhancement(completion.content, trimmed, fallback.task, completion.modelUsed) ?? fallback;
}

export async function summarizeConversationContext(
  turns: SummarizeContextTurn[],
  previousSummary?: string,
): Promise<SummarizeContextResult> {
  const deterministic = buildDeterministicSummary(turns);
  if (turns.length === 0) return deterministic;

  const transcript = turns
    .filter(t => t.role !== 'system')
    .map(t => `${t.role.toUpperCase()}: ${t.content.slice(0, 1400)}`)
    .join('\n\n')
    .slice(0, 12_000);

  const completion = await runFastInternalCompletion(
    [
      {
        role: 'system',
        content:
          'Summarize older conversation turns compactly for the next LLM turn.\n' +
          'Rules:\n' +
          '- Keep a concise narrative summary (max 5 bullets) of decisions made, problems solved, and user preferences.\n' +
          '- Preserve ALL equations ($...$), numbers, units, code symbols/file paths, constraints, and unresolved questions verbatim under a "Key Facts & Equations:" bullet list.\n' +
          '- Output plain Markdown with two sections: "Summary:" and "Key Facts & Equations:".',
      },
      {
        role: 'user',
        content: previousSummary
          ? `Previous summary:\n${previousSummary.slice(0, 2000)}\n\nAdditional turns:\n${transcript}`
          : transcript,
      },
    ],
    { maxTokens: 450, temperature: 0.1, timeoutMs: 5000 },
  );

  if (!completion) return deterministic;

  const raw = completion.content.trim();
  const factsMatch = /Key Facts(?:\s*&\s*Equations)?:\s*([\s\S]*)$/i.exec(raw);
  const summaryPart = (factsMatch ? raw.slice(0, factsMatch.index) : raw)
    .replace(/^#*\s*Summary:?\s*/i, '')
    .trim();

  const llmFacts = factsMatch
    ? factsMatch[1]!
        .split('\n')
        .map(l => l.replace(/^[-*•\d.)\s]+/, '').trim())
        .filter(Boolean)
    : [];

  const mergedFacts = [...new Set([...deterministic.keyFacts, ...llmFacts])].slice(0, 20);

  return {
    summary: summaryPart || deterministic.summary,
    keyFacts: mergedFacts,
    method: 'llm',
    modelUsed: completion.modelUsed,
  };
}

const VISION_TRANSCRIBE_INTENT: PromptIntent = {
  intent: 'vision_ocr',
  difficulty: 'standard',
  isMultiPart: false,
  isAmbiguous: false,
  hardPrompt: false,
  hardReasons: [],
  constraintCount: 0,
};

export function buildVisionTranscriptionPrompt(opts?: {
  surface?: 'playground' | 'school';
  tutor?: 'mathgpt' | 'physicsgpt' | 'chemgpt' | null;
  scanMode?: boolean;
  imageCount?: number;
}): string {
  const stemLine = opts?.surface === 'school'
    ? `This is an academic STEM problem (${opts.tutor ?? 'mathgpt'}). Capture every exponent, subscript, fraction bar, limit/integral bound, sign, chemical formula/arrow/charge, vector, axis tick label, coordinate, and plotted curve equation precisely in LaTeX ($...$ / $$...$$).`
    : 'Capture equations in LaTeX ($...$ / $$...$$), code in fenced blocks preserving indentation, and tables in Markdown.';
  const scanLine = opts?.scanMode
    ? 'The image(s) were preprocessed with high-contrast Scan Mode for handwriting/whiteboard clarity.'
    : '';
  const multiLine = (opts?.imageCount ?? 1) > 1
    ? 'Multiple images are attached; organize the output clearly under `### Image 1`, `### Image 2`, etc.'
    : '';

  return [
    'You are Stage 1 of a two-stage Vision -> Reasoning pipeline: a strict, high-precision OCR and visual transcription engine.',
    'Your ONLY task is to transcribe all visible content from the attached image(s) verbatim for a downstream reasoning model.',
    'Rules:',
    '1. Transcribe ALL visible printed text, handwritten work, numbers, units, formulas, code snippets, tables, multiple-choice options, diagram labels/values, graph axes/bounds/points, and any crossed-out or partial student steps.',
    '2. NEVER solve, simplify, evaluate, correct, or answer the question — report only what is physically visible.',
    '3. Mark any blurry, cropped, shadowed, or illegible character, digit, symbol, or word explicitly as `[unclear]` — NEVER hallucinate or guess missing values.',
    stemLine,
    scanLine,
    multiLine,
  ].filter(Boolean).join('\n');
}

export async function transcribeImagesForReasoning(
  options: VisionTranscribeOptions,
): Promise<VisionTranscribeResult> {
  const images = options.images.filter(Boolean).slice(0, 5);
  if (images.length === 0) {
    return {
      transcription: null,
      imageCount: 0,
      hasUnclearSpans: false,
      fallbackToDirectVision: true,
      reason: 'No images supplied',
    };
  }

  const systemPrompt = buildVisionTranscriptionPrompt({
    surface: options.surface,
    tutor: options.tutor,
    scanMode: options.scanMode,
    imageCount: images.length,
  });

  const userHint = options.userPrompt?.trim();
  const textInstruction = userHint
    ? `User question for context (DO NOT answer it — transcribe only what is in the image(s)):\n"${userHint.slice(0, 600)}"\n\nTranscribe all visible text, equations, tables, code, and diagram details verbatim. Mark anything unreadable as [unclear].`
    : 'Transcribe all visible text, handwritten work, equations, tables, code, and diagram labels verbatim without solving. Mark anything unreadable as [unclear].';

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: [
        { type: 'text', text: textInstruction },
        ...images.map(url => ({
          type: 'image_url' as const,
          image_url: { url, detail: 'high' as const },
        })),
      ],
    },
  ];

  const skipKeys = new Set<string>();
  const skipModels = new Set<number>();
  const deadline = Date.now() + VISION_TRANSCRIBE_DEADLINE_MS;
  const estimatedInputTokens = 1800 + images.length * 1000 + Math.ceil(textInstruction.length / 4);

  for (let attempt = 0; attempt < VISION_TRANSCRIBE_MAX_ATTEMPTS; attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 500) break;

    let route;
    try {
      route = routeRequest(
        estimatedInputTokens + 900,
        skipKeys.size > 0 ? skipKeys : undefined,
        undefined,
        true,
        false,
        skipModels.size > 0 ? skipModels : undefined,
        undefined,
        false,
        undefined,
        900,
        undefined,
        undefined,
        undefined,
        VISION_TRANSCRIBE_INTENT,
      );
    } catch {
      return {
        transcription: null,
        imageCount: images.length,
        hasUnclearSpans: false,
        fallbackToDirectVision: true,
        reason: attempt === 0 ? 'No vision-capable model available' : 'Vision models exhausted',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(remaining, VISION_TRANSCRIBE_TIMEOUT_MS));
    const startedAt = Date.now();
    try {
      const response = await withKeyProxy(route.proxyUrl, () =>
        route.provider.chatCompletion(
          route.apiKey,
          messages,
          route.modelId,
          {
            temperature: 0,
            max_tokens: 1400,
            signal: controller.signal,
          },
        ),
      );
      const text = contentToString(response.choices?.[0]?.message?.content ?? '').trim();
      if (!text) {
        skipKeys.add(`${route.platform}:${route.modelId}:${route.keyId}`);
        skipModels.add(route.modelDbId);
        continue;
      }
      const usage = response.usage;
      logRequest(
        route.platform,
        route.modelId,
        route.keyId,
        'success',
        usage?.prompt_tokens ?? 0,
        usage?.completion_tokens ?? 0,
        Date.now() - startedAt,
        null,
        null,
        null,
        null,
        'http',
      );
      return {
        transcription: text,
        modelUsed: `${route.platform}/${route.modelId}`,
        platform: route.platform,
        imageCount: images.length,
        hasUnclearSpans: /\[unclear\]/i.test(text),
        fallbackToDirectVision: false,
      };
    } catch {
      skipKeys.add(`${route.platform}:${route.modelId}:${route.keyId}`);
      skipModels.add(route.modelDbId);
    } finally {
      clearTimeout(timer);
      route.release?.();
    }
  }

  return {
    transcription: null,
    imageCount: images.length,
    hasUnclearSpans: false,
    fallbackToDirectVision: true,
    reason: 'Vision transcription did not succeed; falling back to direct image mode.',
  };
}
