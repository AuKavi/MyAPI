import type { Request } from 'express';
import type { ChatMessage } from '@freellmapi/shared/types.js';
import { contentToString } from './content.js';

export type PromptIntentClass =
  | 'math_proof'
  | 'coding'
  | 'vision_ocr'
  | 'translation'
  | 'creative'
  | 'general_qa';

export type PromptDifficulty = 'simple' | 'standard' | 'hard';

export interface PromptIntent {
  intent: PromptIntentClass;
  difficulty: PromptDifficulty;
  isMultiPart: boolean;
  isAmbiguous: boolean;
  hardPrompt: boolean;
  hardReasons: string[];
  constraintCount: number;
}

export const INTENT_HEADER = 'x-freellm-intent';
export const INTENT_FRAME_HEADER = 'x-freellm-intent-frame';

const MAX_SCAN_CHARS = 4500;

const TRIVIAL_RE =
  /^(?:hi|hello|hey|yo|sup|ok|okay|thanks|thank\s+you|thx|yes|no|yep|nope|cool|nice|great|bye|goodbye|good\s+(?:morning|afternoon|evening))[\s!?.]*$/i;

const VISION_OCR_RE =
  /\b(?:ocr|transcribe|extract\s+text|read\s+(?:the\s+)?text|handwriting|scan\s+text|image\s+to\s+text|what\s+does\s+(?:this|the)\s+(?:image|screenshot|photo|document|receipt|page)\s+say)\b/i;

const TRANSLATION_RE =
  /\b(?:translate|translation|localize|localization|in\s+(?:spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|arabic|russian|hindi|polish|dutch|turkish|vietnamese)|to\s+(?:spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|arabic|russian|hindi|polish|dutch|turkish|vietnamese)|into\s+(?:english|spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|arabic|russian|hindi))\b/i;

const CODING_RE =
  /```|\b(?:const|let|var|function|def|class|import|export|async|await|SELECT|INSERT|UPDATE|DELETE|typescript|javascript|python|rust|golang|sql|regex|refactor|debug|stack\s*trace|traceback|compile|endpoint|schema|algorithm|unit\s*test|api|docker|kubernetes|git)\b|[A-Za-z_][\w/.-]*\.(?:[jt]sx?|py|go|rs|java|kt|sql|css|html|json|ya?ml)\b/i;

const MATH_PROOF_RE =
  /\$[^$\n]+\$|\\\(|\\\[|\\frac|\\int|\\sum|\\lim|\\sqrt|\\ce\{|\b(?:proof|prove|disprove|theorem|lemma|corollary|induction|contradiction|solve|derive|derivation|derivative|integral|differentiate|differential|equation|eigenvalue|matrix|determinant|calculus|algebra|geometry|trigonometry|stoichiometry|enthalpy|entropy|equilibrium|molarity|kinematics|thermodynamics|maxwell|schrodinger|domain\s+of\s+validity|slope\s+field|boundary\s+condition|calculate|compute|pH|limit)\b/i;

const CREATIVE_RE =
  /\b(?:brainstorm|creative\s+writing|write\s+a\s+(?:story|poem|novel|song|script|monologue|dialogue|essay|pitch|slogan)|short\s+story|fiction|narrative|improv|improvise|improvisation|roleplay|worldbuild|character\s+concept|plot\s+twist|tagline|ideas\s+for|metaphor|screenplay|comedy|lyrics|fantasy|sci-fi)\b/i;

const HARD_SIGNAL_RE =
  /\b(?:prove|proof|rigorous|formal(?:ly)?|verify|verification|contradiction|induction|edge\s+cases?|trade-?offs?|architect(?:ure)?|concurrency|race\s+condition|deadlock|security\s+audit|vulnerabilit(?:y|ies)|root\s+cause|compare\s+and\s+contrast|step-?by-?step\s+derivation|differential\s+equation|eigen|optimize\s+for|without\s+approximat)\b/i;

const CONSTRAINT_TOKEN_RE =
  /\b(?:must|never|always|only|without|avoid|do\s+not|don't|at\s+least|at\s+most|no\s+more\s+than|under\s+\d+|within\s+\d+|exactly|strictly|exclusively|limit\s+to|return\s+json|valid\s+json)\b/gi;

const AMBIGUITY_PRONOUN_RE =
  /\b(?:this|that|it|these|those|the\s+above|the\s+code|the\s+error|the\s+problem|my\s+app|my\s+script|something|anything)\b/i;

const AMBIGUITY_OPEN_VERB_RE =
  /^(?:fix|improve|optimize|check|review|explain|help(?:\s+me)?(?:\s+with)?|debug|clean\s+up|rewrite|make\s+better|why\s+doesn't|what's\s+wrong)\b/i;

export function detectMultiPart(text: string): boolean {
  const questionMarks = (text.match(/\?/g) ?? []).length;
  if (questionMarks >= 2) return true;
  const numberedLines = text.match(/^\s*(?:\d+[.)]|[-*•])\s+\S/gm);
  if (numberedLines && numberedLines.length >= 2) return true;
  const clauses = text.split(/\b(?:and\s+also|additionally|furthermore|secondly|thirdly|moreover|finally)\b/i);
  if (clauses.length >= 2 && text.length >= 60) return true;
  // Multi-imperative STEM / coding lists like "solve X, state Y, and plot Z"
  if (/\b(?:solve|find|prove|state|explain|compare|list|compute|show|verify|plot|implement|write|analyze)\b[^.?!]{8,},\s+(?:and\s+)?\b(?:state|explain|compare|list|compute|show|verify|plot|derive|give|include|check|write|test)\b/i.test(text)) {
    return true;
  }
  return false;
}

export function detectAmbiguous(text: string, hasContextHistory: boolean, hasImages: boolean): boolean {
  const trimmed = text.trim();
  if (!trimmed || TRIVIAL_RE.test(trimmed)) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length <= 8 && AMBIGUITY_OPEN_VERB_RE.test(trimmed) && !hasImages) {
    return true;
  }
  if (!hasContextHistory && !hasImages && AMBIGUITY_PRONOUN_RE.test(trimmed) && words.length < 18 && !/```/.test(trimmed)) {
    return true;
  }
  if (/\b(?:best|better|fast|good|appropriate|right\s+way|recommended|optimal)\b/i.test(trimmed) && words.length < 18 && !/\b(?:for|given|under|within|constraint)\b/i.test(trimmed)) {
    return true;
  }
  return false;
}

export function classifyPromptIntent(
  text: string,
  opts?: {
    hasImage?: boolean;
    hasTools?: boolean;
    hasContextHistory?: boolean;
    surface?: 'playground' | 'school';
    overrideIntent?: PromptIntentClass | null;
  },
): PromptIntent {
  const sample = text.slice(0, MAX_SCAN_CHARS).trim();
  const hasImage = Boolean(opts?.hasImage);
  const hasTools = Boolean(opts?.hasTools);
  const school = opts?.surface === 'school';

  if (!sample && !hasImage && !hasTools) {
    return {
      intent: 'general_qa',
      difficulty: 'simple',
      isMultiPart: false,
      isAmbiguous: false,
      hardPrompt: false,
      hardReasons: [],
      constraintCount: 0,
    };
  }

  if (TRIVIAL_RE.test(sample) && !hasImage && !hasTools) {
    return {
      intent: opts?.overrideIntent ?? 'general_qa',
      difficulty: 'simple',
      isMultiPart: false,
      isAmbiguous: false,
      hardPrompt: false,
      hardReasons: [],
      constraintCount: 0,
    };
  }

  let intent: PromptIntentClass = opts?.overrideIntent ?? 'general_qa';
  if (!opts?.overrideIntent) {
    if (
      VISION_OCR_RE.test(sample) ||
      (hasImage && (/\b(?:read|text|extract|transcribe|copy|ocr|what\s+does|scan|handwriting)\b/i.test(sample) || sample.length < 120))
    ) {
      intent = 'vision_ocr';
    } else if (TRANSLATION_RE.test(sample)) {
      intent = 'translation';
    } else if (hasTools || CODING_RE.test(sample)) {
      intent = 'coding';
    } else if (MATH_PROOF_RE.test(sample) || (school && sample.length > 0 && !CREATIVE_RE.test(sample))) {
      intent = 'math_proof';
    } else if (CREATIVE_RE.test(sample)) {
      intent = 'creative';
    } else {
      intent = 'general_qa';
    }
  }

  const isMultiPart = detectMultiPart(sample);
  const isAmbiguous = detectAmbiguous(sample, Boolean(opts?.hasContextHistory), hasImage);
  const constraintMatches = sample.match(CONSTRAINT_TOKEN_RE) ?? [];
  const constraintCount = constraintMatches.length;

  const hardReasons: string[] = [];
  if (isMultiPart) hardReasons.push('multi-part question');
  if (constraintCount >= 3) hardReasons.push('dense constraints');
  if (HARD_SIGNAL_RE.test(sample)) hardReasons.push('formal proof / deep verification');
  if (intent === 'math_proof' && (/\b(?:prove|proof|theorem|lemma|induction|contradiction|differential|integral|eigen|maxwell|schrodinger)\b/i.test(sample) || isMultiPart)) {
    if (!hardReasons.includes('formal proof / deep verification')) {
      hardReasons.push('symbolic math / derivation');
    }
  }
  if (intent === 'coding' && sample.length >= 260 && (isMultiPart || constraintCount >= 2 || /\b(?:debug|race|concurrency|security|architecture|refactor)\b/i.test(sample))) {
    hardReasons.push('complex engineering / debugging');
  }
  if (sample.length >= 900 && !CREATIVE_RE.test(sample)) {
    hardReasons.push('long multi-constraint specification');
  }

  const hardPrompt = hardReasons.length >= 2 || (
    hardReasons.length === 1 && (
      hardReasons[0] === 'formal proof / deep verification' ||
      hardReasons[0] === 'complex engineering / debugging' ||
      (isMultiPart && (intent === 'math_proof' || intent === 'coding' || constraintCount >= 1))
    )
  );

  const words = sample.split(/\s+/).filter(Boolean).length;
  const difficulty: PromptDifficulty = hardPrompt
    ? 'hard'
    : (words <= 12 && !isMultiPart && constraintCount === 0 && intent === 'general_qa')
      ? 'simple'
      : 'standard';

  return {
    intent,
    difficulty,
    isMultiPart,
    isAmbiguous,
    hardPrompt,
    hardReasons,
    constraintCount,
  };
}

export function parseIntentHeader(req: Request): PromptIntentClass | null {
  const raw = req.headers[INTENT_HEADER];
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
  if (
    value === 'math_proof' ||
    value === 'coding' ||
    value === 'vision_ocr' ||
    value === 'translation' ||
    value === 'creative' ||
    value === 'general_qa'
  ) {
    return value;
  }
  return null;
}

export function wantsServerIntentFrame(req: Request): boolean {
  const raw = req.headers[INTENT_FRAME_HEADER];
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
  return value === '1' || value === 'true';
}

export function resolveRequestPromptIntent(
  req: Request,
  messages: ChatMessage[] | undefined,
  opts?: { hasImage?: boolean; hasTools?: boolean },
): PromptIntent {
  const overrideIntent = parseIntentHeader(req);
  const all = messages ?? [];
  const userMessages = all.filter(m => m.role === 'user');
  const lastUser = userMessages[userMessages.length - 1];
  const text = lastUser ? contentToString(lastUser.content) : '';
  return classifyPromptIntent(text, {
    hasImage: opts?.hasImage,
    hasTools: opts?.hasTools,
    hasContextHistory: userMessages.length > 1,
    overrideIntent,
  });
}

export function buildIntentClarifyingFrame(
  classification: PromptIntent,
  opts?: { surface?: 'playground' | 'school' },
): string | null {
  if (classification.difficulty === 'simple' && !classification.isAmbiguous && !classification.isMultiPart) {
    return null;
  }

  const rules: string[] = [
    'Follow the user\'s explicit goal and every stated constraint strictly; never invent missing numbers, files, APIs, or results.',
  ];

  if (classification.isAmbiguous) {
    rules.push('If any requirement, scope, or parameter is ambiguous or underspecified, state your assumptions explicitly first before answering.');
  }

  if (classification.isMultiPart) {
    rules.push('Decompose multi-part questions into clearly numbered sections matching every sub-question and deliverable.');
  }

  switch (classification.intent) {
    case 'math_proof':
      rules.push('State given assumptions and domain constraints up front, prove or derive symbolically before numeric evaluation, and verify the final answer against the original problem.');
      break;
    case 'coding':
      rules.push('Provide runnable, self-contained code using only verified identifiers/APIs, and address edge cases and error handling explicitly.');
      break;
    case 'vision_ocr':
      rules.push('Transcribe strictly what is visible in the image; preserve exact spelling, numbers, and symbols, and mark illegible spans as [unclear] instead of guessing.');
      break;
    case 'translation':
      rules.push('Preserve original meaning, tone, numbers, units, and technical terms faithfully without dropping or adding claims.');
      break;
    case 'creative':
      rules.push('Honor all stylistic, structural, and length constraints while keeping ideas original and specific.');
      break;
    case 'general_qa':
      if (opts?.surface === 'school') {
        rules.push('Show clear reasoning steps and verify units and boundary conditions.');
      }
      break;
  }

  return `[Intent Guidance — ${classification.intent}]\n${rules.map(r => `- ${r}`).join('\n')}`;
}
