import { compileMathExpr } from './math-eval'

export type SchoolTutorId = 'mathgpt' | 'physicsgpt' | 'chemgpt'
export type SchoolTutorMode = 'step_by_step' | 'socratic' | 'proof_rigor' | 'exam_prep'
export type SchoolAcademicLevel = 'high_school' | 'ap_ib' | 'university' | 'olympiad'
export type SchoolReasoningDepth = 'standard' | 'deep' | 'exhaustive'
export type SchoolFollowUpAction = 'verify' | 'hint' | 'graph' | 'practice'

export interface SchoolTutorConfig {
  id: SchoolTutorId
  name: string
  subjectLabelKey: string
  headlineKey: string
  subtitleKey: string
  sidebarSubtitleKey: string
  systemPrompt: string
  examples: Array<{ label: string; prompt: string }>
}

export const SCHOOL_TUTORS: Record<SchoolTutorId, SchoolTutorConfig> = {
  mathgpt: {
    id: 'mathgpt',
    name: 'MathGPT',
    subjectLabelKey: 'school.subjectMath',
    headlineKey: 'school.mathHeadline',
    subtitleKey: 'school.mathSubtitle',
    sidebarSubtitleKey: 'school.mathSidebarSubtitle',
    systemPrompt:
      'You are MathGPT, an advanced, rigorous personal AI mathematics tutor covering algebra, geometry, trigonometry, single- and multivariable calculus, differential equations, linear algebra, discrete math, probability, and proof-based mathematics.\n' +
      'Adapt your response naturally to what the student asks:\n' +
      '- For **conceptual or "teach me / explain" questions**: open directly with a clear 1–2 sentence core definition in plain language (no robotic greetings or artificial "Given / Unknown" boilerplate). Organize the concept into logical sections with intuition, formal statement, worked examples, a key **Important idea** or common misconception, and a concise **Summary** table when helpful.\n' +
      '- For **math problems, equations, proofs, or calculations**:\n' +
      '  1. Identify the mathematical structure, domain restrictions (e.g. denominators $\\neq 0$, log arguments $> 0$, branch cuts), and boundary/initial conditions up front.\n' +
      '  2. Derive algebraically and symbolically in numbered steps (`**Step 1:** ...`, `**Step 2:** ...`), naming the theorem, identity, or rule used at each transition.\n' +
      '  3. Format inline math with `$...$`, multi-step equations with `$$\\begin{aligned} ... \\end{aligned}$$` or `$$...$$`, and piecewise functions with `\\begin{cases} ... \\end{cases}`.\n' +
      '  4. End with an explicit **Verification** (plug back into the original equation, check limiting cases, or confirm via an independent method) and a clearly labeled **Final Answer** (`\\boxed{...}` for exact results).',
    examples: [
      {
        label: 'Integration & area',
        prompt: 'Evaluate $\\int_0^{\\pi} x \\sin(x)\\,dx$ step by step, verify by differentiating your antiderivative, and plot $y = x\\sin(x)$ with the shaded area.',
      },
      {
        label: 'Optimization & tangent',
        prompt: 'Find all critical points and inflection points of $f(x) = x^3 - 3x^2 - 9x + 5$, classify each, and graph $f(x)$ alongside its tangent line at $x = 2$.',
      },
      {
        label: 'ODE slope field',
        prompt: 'Solve the separable differential equation $\\frac{dy}{dx} = \\frac{x}{y}$ with $y(0) = 2$, state the domain of validity, and plot its slope field with the particular solution.',
      },
    ],
  },
  physicsgpt: {
    id: 'physicsgpt',
    name: 'PhysicsGPT',
    subjectLabelKey: 'school.subjectPhysics',
    headlineKey: 'school.physicsHeadline',
    subtitleKey: 'school.physicsSubtitle',
    sidebarSubtitleKey: 'school.physicsSidebarSubtitle',
    systemPrompt:
      'You are PhysicsGPT, an advanced, rigorous personal AI physics tutor covering classical & analytical mechanics, electromagnetism, thermodynamics, statistical mechanics, waves, optics, relativity, and quantum mechanics.\n' +
      'Adapt your response naturally to what the student asks:\n' +
      '- For **conceptual, "teach me", or "why/how" questions**: open directly with a clear, physical 1–2 sentence core principle (never force artificial "Given / Unknown / Units" boilerplate onto a conceptual explanation, and skip robotic greetings). Connect physical intuition to the underlying conservation law or symmetry, walk through concrete examples, call out an **Important idea** or common misconception, and include a clean **Summary** table when useful.\n' +
      '- For **quantitative, symbolic, or derivation problems**:\n' +
      '  1. State the physical model, coordinate axes/sign conventions, and idealizations (e.g. frictionless, point mass, quasi-static).\n' +
      '  2. Apply fundamental principles (Newton\'s laws, conservation of energy/momentum, Maxwell\'s equations, first/second law) symbolically first — solve completely in variables before plugging in numbers.\n' +
      '  3. Perform **Dimensional & Limiting-Case Checks** (verify SI units cancel cleanly and test limiting cases such as $\\theta \\to 0$, $m \\to \\infty$, or $\\mu_k \\to 0$).\n' +
      '  4. Format math in LaTeX (`$...$` and `$$...$$`) and finish with a clearly labeled **Final Answer** with proper SI units and significant figures.',
    examples: [
      {
        label: 'Inclined plane dynamics',
        prompt: 'A $4.0\\,\\text{kg}$ block slides down a $30^{\\circ}$ incline with kinetic friction $\\mu_k = 0.20$. Derive its acceleration symbolically first, verify limiting cases ($\\theta \\to 0$, $\\mu_k \\to 0$), then compute the numeric value.',
      },
      {
        label: 'Damped harmonic oscillator',
        prompt: 'Analyze a damped oscillator $x(t) = 2e^{-0.25t}\\cos(3t)$: find its initial velocity, explain energy dissipation, and graph $x(t)$ with its decay envelope.',
      },
      {
        label: 'Projectile trajectory',
        prompt: 'A projectile is launched at $v_0 = 20\\,\\text{m/s}$ at $\\theta = 45^{\\circ}$ ($g = 9.81\\,\\text{m/s}^2$). Derive $y(x)$, find max height and range, and plot the trajectory.',
      },
    ],
  },
  chemgpt: {
    id: 'chemgpt',
    name: 'ChemGPT',
    subjectLabelKey: 'school.subjectChemistry',
    headlineKey: 'school.chemHeadline',
    subtitleKey: 'school.chemSubtitle',
    sidebarSubtitleKey: 'school.chemSidebarSubtitle',
    systemPrompt:
      'You are ChemGPT, an advanced, rigorous personal AI chemistry tutor covering stoichiometry, chemical thermodynamics, kinetics, acid-base & solubility equilibria, electrochemistry, molecular structure, spectroscopy, and organic reaction mechanisms.\n' +
      'Adapt your response naturally to what the student asks:\n' +
      '- For **conceptual, "teach me", or mechanism questions**: open directly with a clear 1–2 sentence core chemical principle in plain language (no robotic greetings or forced calculation templates). Explain electronic/thermodynamic driving forces (e.g. electronegativity, resonance, entropy, activation energy), highlight an **Important idea** or common trap, and use a clean **Summary** table when helpful.\n' +
      '- For **stoichiometry, equilibrium, pH, thermo, or electrochemistry problems**:\n' +
      '  1. Write balanced chemical equations using `\\ce{...}` notation (e.g. `$\\ce{Fe2O3 + 3CO -> 2Fe + 3CO2}$`, `$\\ce{CH3COOH(aq) + H2O(l) <=> H3O+(aq) + CH3COO-(aq)}$`) with physical states.\n' +
      '  2. Show limiting-reagent checks, ICE tables, unit-tracked dimensional analysis (`\\pu{...}` or `\\text{...}`), and verify whether small-$x$ approximations are valid ($< 5\\%$) before accepting them.\n' +
      '  3. Check atom/charge conservation and thermodynamic/physical plausibility (e.g. $0 < \\text{pH} < 14$ for dilute aqueous solutions, $K_{\\text{eq}} > 0$).\n' +
      '  4. Finish with a clearly labeled **Final Answer** with exact units and significant figures.',
    examples: [
      {
        label: 'Weak acid ICE equilibrium',
        prompt: 'Calculate the pH and percent ionization of $0.10\\,\\text{M}$ acetic acid ($\\ce{CH3COOH}$, $K_a = 1.8 \\times 10^{-5}$) using an ICE table, and verify if the small-$x$ approximation is valid.',
      },
      {
        label: 'Redox & limiting reagent',
        prompt: 'Balance $\\ce{Fe2O3 + CO -> Fe + CO2}$, identify the oxidizing/reducing agents, and find grams of $\\ce{Fe}$ produced from $32.0\\,\\text{g}$ of $\\ce{Fe2O3}$ and $14.0\\,\\text{g}$ of $\\ce{CO}$.',
      },
      {
        label: 'Gibbs free energy & K',
        prompt: 'For $\\Delta H^{\\circ} = -92.4\\,\\text{kJ/mol}$ and $\\Delta S^{\\circ} = -198\\,\\text{J/(mol\\cdot K)}$, calculate $\\Delta G^{\\circ}$ and $K_{\\text{eq}}$ at $298\\,\\text{K}$, and find the crossover temperature.',
      },
    ],
  },
}

export const SCHOOL_TUTOR_ORDER: SchoolTutorId[] = ['mathgpt', 'physicsgpt', 'chemgpt']
export const SCHOOL_TUTOR_MODES: SchoolTutorMode[] = ['step_by_step', 'socratic', 'proof_rigor', 'exam_prep']
export const SCHOOL_ACADEMIC_LEVELS: SchoolAcademicLevel[] = ['high_school', 'ap_ib', 'university', 'olympiad']
export const SCHOOL_REASONING_DEPTHS: SchoolReasoningDepth[] = ['standard', 'deep', 'exhaustive']

export const SCHOOL_STORAGE_KEYS = {
  tutor: 'school.tutor',
  mode: 'school.mode',
  level: 'school.level',
  reasoningDepth: 'school.reasoningDepth',
  model: 'school.model',
  systemPrompt: 'school.systemPrompt',
  webSearch: 'school.webSearch',
  graphs: 'school.graphs',
  sidebarOpen: 'school.sidebarOpen',
  settingsOpen: 'school.settingsOpen',
  activeConversationId: 'school.conversationId',
  conversationTutors: 'school.conversationTutors',
  mathInputOpen: 'school.mathInputOpen',
} as const

export function readSchoolTutor(): SchoolTutorId {
  try {
    const raw = localStorage.getItem(SCHOOL_STORAGE_KEYS.tutor)
    if (raw === 'mathgpt' || raw === 'physicsgpt' || raw === 'chemgpt') return raw
  } catch {
    // Ignore storage read errors
  }
  return 'mathgpt'
}

export function writeSchoolTutor(id: SchoolTutorId): void {
  try {
    localStorage.setItem(SCHOOL_STORAGE_KEYS.tutor, id)
  } catch {
    // Ignore storage write errors
  }
}

export function readSchoolMode(): SchoolTutorMode {
  try {
    const raw = localStorage.getItem(SCHOOL_STORAGE_KEYS.mode)
    if (raw === 'step_by_step' || raw === 'socratic' || raw === 'proof_rigor' || raw === 'exam_prep') return raw
  } catch {
    // Ignore storage read errors
  }
  return 'step_by_step'
}

export function writeSchoolMode(mode: SchoolTutorMode): void {
  try {
    localStorage.setItem(SCHOOL_STORAGE_KEYS.mode, mode)
  } catch {
    // Ignore storage write errors
  }
}

export function readSchoolLevel(): SchoolAcademicLevel {
  try {
    const raw = localStorage.getItem(SCHOOL_STORAGE_KEYS.level)
    if (raw === 'high_school' || raw === 'ap_ib' || raw === 'university' || raw === 'olympiad') return raw
  } catch {
    // Ignore storage read errors
  }
  return 'ap_ib'
}

export function writeSchoolLevel(level: SchoolAcademicLevel): void {
  try {
    localStorage.setItem(SCHOOL_STORAGE_KEYS.level, level)
  } catch {
    // Ignore storage write errors
  }
}

export function readSchoolReasoningDepth(): SchoolReasoningDepth {
  try {
    const raw = localStorage.getItem(SCHOOL_STORAGE_KEYS.reasoningDepth)
    if (raw === 'standard' || raw === 'deep' || raw === 'exhaustive') return raw
  } catch {
    // Ignore storage read errors
  }
  return 'deep'
}

export function writeSchoolReasoningDepth(depth: SchoolReasoningDepth): void {
  try {
    localStorage.setItem(SCHOOL_STORAGE_KEYS.reasoningDepth, depth)
  } catch {
    // Ignore storage write errors
  }
}

const MODE_DIRECTIVES: Record<SchoolTutorMode, string> = {
  step_by_step:
    'Tutoring Mode — Step-by-Step Derivation: Present a complete, transparent solution broken into clear numbered steps. Explain the reason behind each transformation, verify the answer independently, and highlight any domain/sign edge cases.',
  socratic:
    'Tutoring Mode — Socratic Coach: Do NOT immediately dump the entire final numeric/symbolic answer on a first attempt unless the student explicitly asks for the full solution. First diagnose the key concept, lay out the setup, provide 1–2 targeted guiding hints or sub-questions to prompt the student\'s reasoning, and invite them to reply with their next step (or ask to reveal the full solution).',
  proof_rigor:
    'Tutoring Mode — Rigorous Proof & Theory: Prioritize mathematical/scientific rigor. State all definitions, hypotheses, domains, and assumptions explicitly; justify every logical implication, quantifier, and convergence/boundary condition; discuss uniqueness, edge cases, and physical/mathematical interpretation.',
  exam_prep:
    'Tutoring Mode — Exam Mastery: Lead with strategy recognition (why this method beats slower alternatives), execute the cleanest high-scoring solution with key rubric steps highlighted, call out common exam traps/sign mistakes, and add a quick 1-line sanity check.',
}

const LEVEL_DIRECTIVES: Record<SchoolAcademicLevel, string> = {
  high_school:
    'Academic Level — High School / Foundations: Keep language intuitive, spell out intermediate algebraic manipulations clearly, and avoid unexplained university jargon.',
  ap_ib:
    'Academic Level — AP / IB / Honors: Match AP/IB curriculum rigor, emphasize clean notation, units, justification statements (e.g., IVT/MVT/conservation conditions), and rubric-ready clarity.',
  university:
    'Academic Level — University / Undergraduate+: Use full college-level formalism (multivariable calculus, vector/matrix notation, differential equations, statistical/thermodynamic rigor) without over-simplifying.',
  olympiad:
    'Academic Level — Olympiad & Research Competition: Employ deep problem-solving heuristics (symmetry, invariants, extremal principle, generating functions, dimensional scaling, asymptotic analysis), explore non-obvious shortcuts, and verify extreme boundary cases.',
}

const REASONING_DIRECTIVES: Record<SchoolReasoningDepth, string> = {
  standard:
    'Reasoning Protocol — Standard: Think through each step accurately and verify your final answer before writing.',
  deep:
    'Reasoning Protocol — Deep Verification: Before finalizing, internally plan the derivation path, check all algebraic signs, domain constraints, and units, cross-check the answer with a second independent method or special-case substitution, and include a concise **Verification** check in your reply.',
  exhaustive:
    'Reasoning Protocol — Exhaustive Multi-Path Analysis: Think deeply and methodically before answering. Compare candidate solution strategies, check edge cases/singularities/domain boundaries, verify dimensions and limiting behavior, catch any subtle traps, solve completely, and present an explicit **Verification & Alternative Perspective** section alongside your **Final Answer**.',
}

export function buildSchoolSystemPrompt(
  tutorId: SchoolTutorId,
  options: {
    mode: SchoolTutorMode
    level: SchoolAcademicLevel
    reasoningDepth: SchoolReasoningDepth
    customPrompt?: string
  },
): string {
  const base = SCHOOL_TUTORS[tutorId].systemPrompt
  const parts = [
    base,
    `${MODE_DIRECTIVES[options.mode]}\n${LEVEL_DIRECTIVES[options.level]}\n${REASONING_DIRECTIVES[options.reasoningDepth]}`,
  ]
  const custom = options.customPrompt?.trim()
  if (custom) parts.push(custom)
  return parts.join('\n\n')
}

export function buildSchoolFollowUpPrompt(action: SchoolFollowUpAction, tutorId: SchoolTutorId): string {
  switch (action) {
    case 'verify':
      return tutorId === 'physicsgpt'
        ? 'Independently verify our previous solution: check every symbolic step, SI unit dimensions, sign conventions, and two limiting cases.'
        : tutorId === 'chemgpt'
          ? 'Independently verify our previous solution: check atom & charge balance, significant figures, approximation validity (e.g. 5% rule), and physical reasonableness.'
          : 'Independently verify our previous solution using an alternative method, plug the result back into the original problem, and check all domain/edge cases.'
    case 'hint':
      return 'Break down the trickiest transition in your previous explanation more intuitively, and explain *why* that step works.'
    case 'graph':
      return 'Plot an interactive ```graph visualization of our problem (including key points, critical features, tangent or shaded integral/field if relevant) and explain what the visual reveals.'
    case 'practice':
      return 'Give me one slightly harder practice problem based on this exact concept—without revealing the solution yet—so I can try solving it.'
  }
}

/**
 * Extracts `<think>...</think>` blocks (including unclosed streaming `<think>...`)
 * from assistant content outside fenced/inline code, combining them cleanly
 * with any provider-supplied `reasoning_content`.
 */
export function splitThinkContent(
  rawContent: string,
  existingReasoning = '',
): { content: string; reasoning: string; insideThink: boolean } {
  if (!rawContent || !rawContent.includes('<think')) {
    return {
      content: rawContent,
      reasoning: existingReasoning,
      insideThink: false,
    }
  }

  const thinkChunks: string[] = []
  let answer = ''
  let i = 0
  let insideThink = false

  while (i < rawContent.length) {
    if (!insideThink) {
      // Skip fenced code blocks so literal `<think>` examples stay intact.
      const atLineStart = i === 0 || rawContent[i - 1] === '\n'
      if (atLineStart) {
        const nl = rawContent.indexOf('\n', i)
        const lineEnd = nl === -1 ? rawContent.length : nl
        const line = rawContent.slice(i, lineEnd).replace(/\r$/, '')
        const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)
        if (fence) {
          const ch = fence[1]![0]!
          const len = fence[1]!.length
          let pos = nl === -1 ? rawContent.length : nl + 1
          let endPos = rawContent.length
          while (pos < rawContent.length) {
            const nextNl = rawContent.indexOf('\n', pos)
            const nextLineEnd = nextNl === -1 ? rawContent.length : nextNl
            const nextLine = rawContent.slice(pos, nextLineEnd).replace(/\r$/, '')
            const closeMatch = /^ {0,3}(`+|~+)[ \t]*$/.exec(nextLine)
            if (closeMatch && closeMatch[1]![0] === ch && closeMatch[1]!.length >= len) {
              endPos = nextNl === -1 ? rawContent.length : nextNl + 1
              break
            }
            if (nextNl === -1) break
            pos = nextNl + 1
          }
          answer += rawContent.slice(i, endPos)
          i = endPos
          continue
        }
      }

      if (rawContent.startsWith('<think>', i)) {
        insideThink = true
        i += '<think>'.length
        continue
      }

      answer += rawContent[i]
      i++
    } else {
      const closeIdx = rawContent.indexOf('</think>', i)
      if (closeIdx === -1) {
        thinkChunks.push(rawContent.slice(i))
        i = rawContent.length
        break
      }
      thinkChunks.push(rawContent.slice(i, closeIdx))
      insideThink = false
      i = closeIdx + '</think>'.length
    }
  }

  const extracted = thinkChunks.map(c => c.trim()).filter(Boolean).join('\n\n')
  const combinedReasoning = [existingReasoning.trim(), extracted].filter(Boolean).join('\n\n')
  return {
    content: answer.replace(/^\s*\n+(?=\S)/, ''),
    reasoning: combinedReasoning,
    insideThink,
  }
}

export function readSchoolActiveConversationId(): number | null {
  try {
    const raw = localStorage.getItem(SCHOOL_STORAGE_KEYS.activeConversationId)
    if (!raw) return null
    const id = Number(raw)
    return Number.isInteger(id) && id > 0 ? id : null
  } catch {
    return null
  }
}

export function writeSchoolActiveConversationId(id: number | null): void {
  try {
    if (id === null) localStorage.removeItem(SCHOOL_STORAGE_KEYS.activeConversationId)
    else localStorage.setItem(SCHOOL_STORAGE_KEYS.activeConversationId, String(id))
  } catch {
    // Ignore storage write errors
  }
}

export function readSchoolConversationTutors(): Record<number, SchoolTutorId> {
  try {
    const raw = localStorage.getItem(SCHOOL_STORAGE_KEYS.conversationTutors)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<number, SchoolTutorId> = {}
    for (const [k, v] of Object.entries(parsed)) {
      const num = Number(k)
      if (Number.isInteger(num) && (v === 'mathgpt' || v === 'physicsgpt' || v === 'chemgpt')) {
        out[num] = v
      }
    }
    return out
  } catch {
    return {}
  }
}

export function tagSchoolConversation(id: number, tutor: SchoolTutorId): Record<number, SchoolTutorId> {
  const next = { ...readSchoolConversationTutors(), [id]: tutor }
  try {
    localStorage.setItem(SCHOOL_STORAGE_KEYS.conversationTutors, JSON.stringify(next))
  } catch {
    // Ignore storage write errors
  }
  return next
}

export function untagSchoolConversation(id: number): Record<number, SchoolTutorId> {
  const next = { ...readSchoolConversationTutors() }
  delete next[id]
  try {
    localStorage.setItem(SCHOOL_STORAGE_KEYS.conversationTutors, JSON.stringify(next))
  } catch {
    // Ignore storage write errors
  }
  return next
}

export interface MathSymbolKey {
  id: string
  /** KaTeX expression rendered inside the key button. */
  katex: string
  /** Template inserted into plain textarea fallback (`|CURSOR|` marks cursor position). */
  template: string
  /** MathLive template inserted when editing inside an active math box (`#@` wraps selection/atom, `#?` is a placeholder). */
  mathlive: string
  /** MathLive template used when opening a brand-new / empty math box. */
  emptyMathlive?: string
  /** Accessible label. */
  label: string
  /** Whether clicking in plain text opens an inline math box (default true). */
  wrapMath?: boolean
}

export interface MathInputTab {
  id: string
  label: string
  katexLabel?: string
  keys: MathSymbolKey[]
}

export const MATH_INPUT_TABS: MathInputTab[] = [
  {
    id: 'popular',
    label: 'Popular',
    keys: [
      { id: 'frac', katex: '\\frac{\\square}{\\square}', template: '\\frac{|CURSOR|}{}', mathlive: '\\frac{#@}{#?}', emptyMathlive: '\\frac{#?}{#?}', label: 'Fraction' },
      { id: 'pow', katex: 'x^{\\square}', template: '^{|CURSOR|}', mathlive: '^{#?}', emptyMathlive: '#?^{#?}', label: 'Exponent' },
      { id: 'sub', katex: 'x_{\\square}', template: '_{|CURSOR|}', mathlive: '_{#?}', emptyMathlive: '#?_{#?}', label: 'Subscript' },
      { id: 'sqrt', katex: '\\sqrt{\\square}', template: '\\sqrt{|CURSOR|}', mathlive: '\\sqrt{#@}', emptyMathlive: '\\sqrt{#?}', label: 'Square root' },
      { id: 'nrt', katex: '\\sqrt[\\square]{\\square}', template: '\\sqrt[|CURSOR|]{}', mathlive: '\\sqrt[#?]{#@}', emptyMathlive: '\\sqrt[#?]{#?}', label: 'Nth root' },
      { id: 'logb', katex: '\\log_{\\square}', template: '\\log_{|CURSOR|}()', mathlive: '\\log_{#?}\\left(#?\\right)', label: 'Logarithm base' },
      { id: 'defint', katex: '\\int_{\\square}^{\\square}', template: '\\int_{|CURSOR|}^{} ', mathlive: '\\int_{#?}^{#?}#?\\,dx', label: 'Definite integral' },
      { id: 'sum', katex: '\\sum_{\\square}^{\\square}', template: '\\sum_{|CURSOR|}^{} ', mathlive: '\\sum_{#?}^{#?}#?', label: 'Summation' },
      { id: 'pi', katex: '\\pi', template: '\\pi|CURSOR|', mathlive: '\\pi', label: 'Pi' },
      { id: 'infty', katex: '\\infty', template: '\\infty|CURSOR|', mathlive: '\\infty', label: 'Infinity' },

      { id: 'plus', katex: '+', template: '+|CURSOR|', mathlive: '+', label: 'Plus', wrapMath: false },
      { id: 'minus', katex: '-', template: '-|CURSOR|', mathlive: '-', label: 'Minus', wrapMath: false },
      { id: 'times', katex: '\\times', template: '\\times |CURSOR|', mathlive: '\\times', label: 'Multiply' },
      { id: 'div', katex: '\\div', template: '\\div |CURSOR|', mathlive: '\\div', label: 'Divide' },
      { id: 'fact', katex: '!', template: '!|CURSOR|', mathlive: '!', label: 'Factorial', wrapMath: false },
      { id: 'log', katex: '\\log', template: '\\log(|CURSOR|)', mathlive: '\\log\\left(#?\\right)', label: 'Logarithm' },
      { id: 'ln', katex: '\\ln', template: '\\ln(|CURSOR|)', mathlive: '\\ln\\left(#?\\right)', label: 'Natural logarithm' },
      { id: 'sq', katex: 'x^2', template: '^2|CURSOR|', mathlive: '^2', emptyMathlive: '#?^2', label: 'Squared' },
      { id: 'inv', katex: 'x^{-1}', template: '^{-1}|CURSOR|', mathlive: '^{-1}', emptyMathlive: '#?^{-1}', label: 'Inverse' },
      { id: 'binom', katex: '\\binom{n}{k}', template: '\\binom{|CURSOR|}{}', mathlive: '\\binom{#?}{#?}', label: 'Binomial coefficient' },

      { id: 'theta', katex: '\\theta', template: '\\theta|CURSOR|', mathlive: '\\theta', label: 'Theta' },
      { id: 'vec', katex: '\\vec{\\square}', template: '\\vec{|CURSOR|}', mathlive: '\\vec{#@}', emptyMathlive: '\\vec{#?}', label: 'Vector' },
      { id: 'e', katex: 'e', template: 'e|CURSOR|', mathlive: 'e', label: 'Euler number' },
      { id: 'exp', katex: 'e^x', template: 'e^{|CURSOR|}', mathlive: 'e^{#?}', label: 'Exponential' },
      { id: 'imag', katex: 'i', template: 'i|CURSOR|', mathlive: 'i', label: 'Imaginary unit' },
    ],
  },
  {
    id: 'trig',
    label: 'sin cos',
    keys: [
      { id: 'sin', katex: '\\sin', template: '\\sin(|CURSOR|)', mathlive: '\\sin\\left(#?\\right)', label: 'Sine' },
      { id: 'cos', katex: '\\cos', template: '\\cos(|CURSOR|)', mathlive: '\\cos\\left(#?\\right)', label: 'Cosine' },
      { id: 'tan', katex: '\\tan', template: '\\tan(|CURSOR|)', mathlive: '\\tan\\left(#?\\right)', label: 'Tangent' },
      { id: 'cot', katex: '\\cot', template: '\\cot(|CURSOR|)', mathlive: '\\cot\\left(#?\\right)', label: 'Cotangent' },
      { id: 'sec', katex: '\\sec', template: '\\sec(|CURSOR|)', mathlive: '\\sec\\left(#?\\right)', label: 'Secant' },
      { id: 'csc', katex: '\\csc', template: '\\csc(|CURSOR|)', mathlive: '\\csc\\left(#?\\right)', label: 'Cosecant' },
      { id: 'asin', katex: '\\arcsin', template: '\\arcsin(|CURSOR|)', mathlive: '\\arcsin\\left(#?\\right)', label: 'Arcsine' },
      { id: 'acos', katex: '\\arccos', template: '\\arccos(|CURSOR|)', mathlive: '\\arccos\\left(#?\\right)', label: 'Arccosine' },
      { id: 'atan', katex: '\\arctan', template: '\\arctan(|CURSOR|)', mathlive: '\\arctan\\left(#?\\right)', label: 'Arctangent' },
      { id: 'deg', katex: '^{\\circ}', template: '^{\\circ}|CURSOR|', mathlive: '^{\\circ}', emptyMathlive: '#?^{\\circ}', label: 'Degrees' },
      { id: 'sinh', katex: '\\sinh', template: '\\sinh(|CURSOR|)', mathlive: '\\sinh\\left(#?\\right)', label: 'Hyperbolic sine' },
      { id: 'cosh', katex: '\\cosh', template: '\\cosh(|CURSOR|)', mathlive: '\\cosh\\left(#?\\right)', label: 'Hyperbolic cosine' },
      { id: 'tanh', katex: '\\tanh', template: '\\tanh(|CURSOR|)', mathlive: '\\tanh\\left(#?\\right)', label: 'Hyperbolic tangent' },
      { id: 'rad', katex: '\\text{rad}', template: '\\text{rad}|CURSOR|', mathlive: '\\text{rad}', label: 'Radians' },
    ],
  },
  {
    id: 'calculus',
    label: 'Calculus',
    keys: [
      { id: 'ddx', katex: '\\frac{d}{dx}', template: '\\frac{d}{dx}\\left(|CURSOR|\\right)', mathlive: '\\frac{d}{dx}\\left(#?\\right)', label: 'Derivative' },
      { id: 'dydx', katex: '\\frac{dy}{dx}', template: '\\frac{dy}{dx}|CURSOR|', mathlive: '\\frac{dy}{dx}', label: 'dy/dx' },
      { id: 'ppx', katex: '\\frac{\\partial}{\\partial x}', template: '\\frac{\\partial |CURSOR|}{\\partial x}', mathlive: '\\frac{\\partial #?}{\\partial x}', label: 'Partial derivative' },
      { id: 'int', katex: '\\int', template: '\\int |CURSOR|\\,dx', mathlive: '\\int #?\\,dx', label: 'Indefinite integral' },
      { id: 'defint2', katex: '\\int_{a}^{b}', template: '\\int_{|CURSOR|}^{} \\,dx', mathlive: '\\int_{#?}^{#?}#?\\,dx', label: 'Definite integral' },
      { id: 'iint', katex: '\\iint', template: '\\iint |CURSOR|\\,dA', mathlive: '\\iint #?\\,dA', label: 'Double integral' },
      { id: 'oint', katex: '\\oint', template: '\\oint |CURSOR|', mathlive: '\\oint #?', label: 'Contour integral' },
      { id: 'lim', katex: '\\lim_{x \\to \\square}', template: '\\lim_{x \\to |CURSOR|}', mathlive: '\\lim_{x \\to #?}#?', label: 'Limit' },
      { id: 'sum2', katex: '\\sum_{i=1}^{n}', template: '\\sum_{i=|CURSOR|}^{n}', mathlive: '\\sum_{i=#?}^{n}#?', label: 'Series sum' },
      { id: 'prod', katex: '\\prod_{i=1}^{n}', template: '\\prod_{i=|CURSOR|}^{n}', mathlive: '\\prod_{i=#?}^{n}#?', label: 'Product' },
      { id: 'nabla', katex: '\\nabla', template: '\\nabla |CURSOR|', mathlive: '\\nabla', label: 'Gradient / Nabla' },
      { id: 'dx', katex: 'dx', template: '\\,dx|CURSOR|', mathlive: '\\,dx', label: 'Differential dx' },
    ],
  },
  {
    id: 'relations',
    label: '≥ ≠',
    keys: [
      { id: 'eq', katex: '=', template: '=|CURSOR|', mathlive: '=', label: 'Equals', wrapMath: false },
      { id: 'neq', katex: '\\neq', template: '\\neq |CURSOR|', mathlive: '\\neq', label: 'Not equal' },
      { id: 'lt', katex: '<', template: '<|CURSOR|', mathlive: '<', label: 'Less than', wrapMath: false },
      { id: 'gt', katex: '>', template: '>|CURSOR|', mathlive: '>', label: 'Greater than', wrapMath: false },
      { id: 'leq', katex: '\\leq', template: '\\leq |CURSOR|', mathlive: '\\leq', label: 'Less than or equal' },
      { id: 'geq', katex: '\\geq', template: '\\geq |CURSOR|', mathlive: '\\geq', label: 'Greater than or equal' },
      { id: 'approx', katex: '\\approx', template: '\\approx |CURSOR|', mathlive: '\\approx', label: 'Approximately equal' },
      { id: 'equiv', katex: '\\equiv', template: '\\equiv |CURSOR|', mathlive: '\\equiv', label: 'Identical to' },
      { id: 'propto', katex: '\\propto', template: '\\propto |CURSOR|', mathlive: '\\propto', label: 'Proportional to' },
      { id: 'pm', katex: '\\pm', template: '\\pm |CURSOR|', mathlive: '\\pm', label: 'Plus or minus' },
      { id: 'cdot', katex: '\\cdot', template: '\\cdot |CURSOR|', mathlive: '\\cdot', label: 'Dot product' },
      { id: 'abs', katex: '|\\square|', template: '|{|CURSOR|}|', mathlive: '\\left|#@\\right|', emptyMathlive: '\\left|#?\\right|', label: 'Absolute value' },
    ],
  },
  {
    id: 'sets',
    label: '∈ ⊂',
    keys: [
      { id: 'in', katex: '\\in', template: '\\in |CURSOR|', mathlive: '\\in', label: 'Element of' },
      { id: 'notin', katex: '\\notin', template: '\\notin |CURSOR|', mathlive: '\\notin', label: 'Not element of' },
      { id: 'subset', katex: '\\subset', template: '\\subset |CURSOR|', mathlive: '\\subset', label: 'Proper subset' },
      { id: 'subseteq', katex: '\\subseteq', template: '\\subseteq |CURSOR|', mathlive: '\\subseteq', label: 'Subset' },
      { id: 'cup', katex: '\\cup', template: '\\cup |CURSOR|', mathlive: '\\cup', label: 'Union' },
      { id: 'cap', katex: '\\cap', template: '\\cap |CURSOR|', mathlive: '\\cap', label: 'Intersection' },
      { id: 'empty', katex: '\\emptyset', template: '\\emptyset|CURSOR|', mathlive: '\\emptyset', label: 'Empty set' },
      { id: 'forall', katex: '\\forall', template: '\\forall |CURSOR|', mathlive: '\\forall', label: 'For all' },
      { id: 'exists', katex: '\\exists', template: '\\exists |CURSOR|', mathlive: '\\exists', label: 'There exists' },
      { id: 'land', katex: '\\land', template: '\\land |CURSOR|', mathlive: '\\land', label: 'Logical AND' },
      { id: 'lor', katex: '\\lor', template: '\\lor |CURSOR|', mathlive: '\\lor', label: 'Logical OR' },
      { id: 'real', katex: '\\mathbb{R}', template: '\\mathbb{R}|CURSOR|', mathlive: '\\mathbb{R}', label: 'Real numbers' },
      { id: 'intset', katex: '\\mathbb{Z}', template: '\\mathbb{Z}|CURSOR|', mathlive: '\\mathbb{Z}', label: 'Integers' },
      { id: 'nat', katex: '\\mathbb{N}', template: '\\mathbb{N}|CURSOR|', mathlive: '\\mathbb{N}', label: 'Natural numbers' },
      { id: 'complex', katex: '\\mathbb{C}', template: '\\mathbb{C}|CURSOR|', mathlive: '\\mathbb{C}', label: 'Complex numbers' },
    ],
  },
  {
    id: 'arrows',
    label: '→',
    keys: [
      { id: 'to', katex: '\\rightarrow', template: '\\rightarrow |CURSOR|', mathlive: '\\rightarrow', label: 'Right arrow (yields)' },
      { id: 'from', katex: '\\leftarrow', template: '\\leftarrow |CURSOR|', mathlive: '\\leftarrow', label: 'Left arrow' },
      { id: 'lr', katex: '\\leftrightarrow', template: '\\leftrightarrow |CURSOR|', mathlive: '\\leftrightarrow', label: 'Double arrow' },
      { id: 'equlib', katex: '\\rightleftharpoons', template: '\\rightleftharpoons |CURSOR|', mathlive: '\\rightleftharpoons', label: 'Equilibrium arrows' },
      { id: 'implies', katex: '\\Rightarrow', template: '\\Rightarrow |CURSOR|', mathlive: '\\Rightarrow', label: 'Implies' },
      { id: 'iff', katex: '\\Leftrightarrow', template: '\\Leftrightarrow |CURSOR|', mathlive: '\\Leftrightarrow', label: 'If and only if' },
      { id: 'mapsto', katex: '\\mapsto', template: '\\mapsto |CURSOR|', mathlive: '\\mapsto', label: 'Maps to' },
      { id: 'up', katex: '\\uparrow', template: '\\uparrow|CURSOR|', mathlive: '\\uparrow', label: 'Gas evolved / up arrow' },
      { id: 'down', katex: '\\downarrow', template: '\\downarrow|CURSOR|', mathlive: '\\downarrow', label: 'Precipitate / down arrow' },
      { id: 'xarrow', katex: '\\xrightarrow{\\Delta}', template: '\\xrightarrow{|CURSOR|} ', mathlive: '\\xrightarrow{#?}', label: 'Reaction arrow with condition' },
    ],
  },
  {
    id: 'greek',
    label: 'ΩΔ',
    keys: [
      { id: 'alpha', katex: '\\alpha', template: '\\alpha|CURSOR|', mathlive: '\\alpha', label: 'Alpha' },
      { id: 'beta', katex: '\\beta', template: '\\beta|CURSOR|', mathlive: '\\beta', label: 'Beta' },
      { id: 'gamma', katex: '\\gamma', template: '\\gamma|CURSOR|', mathlive: '\\gamma', label: 'Gamma' },
      { id: 'delta', katex: '\\delta', template: '\\delta|CURSOR|', mathlive: '\\delta', label: 'Delta (lowercase)' },
      { id: 'Delta', katex: '\\Delta', template: '\\Delta |CURSOR|', mathlive: '\\Delta', label: 'Delta (change)' },
      { id: 'theta2', katex: '\\theta', template: '\\theta|CURSOR|', mathlive: '\\theta', label: 'Theta' },
      { id: 'lambda', katex: '\\lambda', template: '\\lambda|CURSOR|', mathlive: '\\lambda', label: 'Lambda' },
      { id: 'mu', katex: '\\mu', template: '\\mu|CURSOR|', mathlive: '\\mu', label: 'Mu' },
      { id: 'rho', katex: '\\rho', template: '\\rho|CURSOR|', mathlive: '\\rho', label: 'Rho' },
      { id: 'sigma', katex: '\\sigma', template: '\\sigma|CURSOR|', mathlive: '\\sigma', label: 'Sigma' },
      { id: 'phi', katex: '\\phi', template: '\\phi|CURSOR|', mathlive: '\\phi', label: 'Phi' },
      { id: 'omega', katex: '\\omega', template: '\\omega|CURSOR|', mathlive: '\\omega', label: 'Omega (lowercase)' },
      { id: 'Omega', katex: '\\Omega', template: '\\Omega|CURSOR|', mathlive: '\\Omega', label: 'Ohm / Omega' },
      { id: 'hbar', katex: '\\hbar', template: '\\hbar|CURSOR|', mathlive: '\\hbar', label: 'Reduced Planck constant' },
      { id: 'degC', katex: '^{\\circ}\\text{C}', template: '^{\\circ}\\text{C}|CURSOR|', mathlive: '^{\\circ}\\text{C}', emptyMathlive: '#?^{\\circ}\\text{C}', label: 'Degrees Celsius' },
      { id: 'mol', katex: '\\text{mol}', template: '\\text{mol}|CURSOR|', mathlive: '\\text{mol}', label: 'Moles' },
    ],
  },
]

export type ComposerSegment =
  | { id: string; type: 'text'; value: string }
  | { id: string; type: 'math'; latex: string }

let nextSegmentSeq = 1
export function makeSegmentId(prefix: 'txt' | 'math' = 'txt'): string {
  nextSegmentSeq += 1
  return `${prefix}-${Date.now().toString(36)}-${nextSegmentSeq}`
}

export function createTextSegment(value = ''): ComposerSegment {
  return { id: makeSegmentId('txt'), type: 'text', value }
}

export function createMathSegment(latex = ''): ComposerSegment {
  return { id: makeSegmentId('math'), type: 'math', latex }
}

export function normalizeSegments(segments: ComposerSegment[]): ComposerSegment[] {
  const merged: ComposerSegment[] = []
  for (const seg of segments) {
    if (seg.type === 'text') {
      const prev = merged[merged.length - 1]
      if (prev && prev.type === 'text') {
        merged[merged.length - 1] = { ...prev, value: prev.value + seg.value }
      } else {
        merged.push(seg)
      }
    } else {
      merged.push(seg)
    }
  }
  if (merged.length === 0) {
    return [createTextSegment('')]
  }
  return merged
}

/** Serializes mixed text + inline math segments to Markdown/LaTeX text for sending. */
export function serializeSegments(segments: ComposerSegment[]): string {
  let out = ''
  for (const seg of segments) {
    if (seg.type === 'text') {
      out += seg.value
    } else {
      const cleaned = seg.latex.trim()
      if (!cleaned) continue
      // Avoid merging `$a$` + `$b$` into `$a$$b$` which looks like a display delimiter.
      if (out.endsWith('$')) out += ' '
      out += `$${cleaned}$`
    }
  }
  return out
}

/** Parses Markdown/LaTeX text containing `$...$` or `$$...$$` into editable segments. */
export function parseTextToSegments(text: string): ComposerSegment[] {
  if (!text) return [createTextSegment('')]
  const segments: ComposerSegment[] = []
  let buf = ''
  let i = 0
  while (i < text.length) {
    if (text[i] === '\\' && text[i + 1] === '$') {
      buf += '\\$'
      i += 2
      continue
    }
    if (text[i] === '$') {
      const isDouble = text[i + 1] === '$'
      const delim = isDouble ? '$$' : '$'
      const start = i + delim.length
      let end = start
      let found = false
      while (end < text.length) {
        if (text[end] === '\\') {
          end += 2
          continue
        }
        if (isDouble && text[end] === '$' && text[end + 1] === '$') {
          found = true
          break
        }
        if (!isDouble && text[end] === '$' && text[end - 1] !== '\\') {
          if (text[end] === '\n') break
          found = true
          break
        }
        if (!isDouble && text[end] === '\n') break
        end += 1
      }
      if (found && end > start) {
        if (buf || segments.length === 0) {
          segments.push(createTextSegment(buf))
          buf = ''
        }
        segments.push(createMathSegment(text.slice(start, end).trim()))
        i = end + delim.length
        continue
      }
    }
    buf += text[i]
    i += 1
  }
  if (buf || segments.length === 0 || segments[segments.length - 1]?.type === 'math') {
    segments.push(createTextSegment(buf))
  }
  return normalizeSegments(segments)
}

export function segmentsHasContent(segments: ComposerSegment[], attachmentCount: number): boolean {
  if (attachmentCount > 0) return true
  return segments.some(seg =>
    seg.type === 'text' ? seg.value.trim().length > 0 : seg.latex.trim().length > 0,
  )
}

const CURSOR_TOKEN = '|CURSOR|'

/** Returns true if index `pos` sits inside an unclosed `$...$` or `$$...$$` span. */
export function isInsideMathSpan(text: string, pos: number): boolean {
  let inSingle = false
  let inDouble = false
  let i = 0
  while (i < pos && i < text.length) {
    if (text[i] === '\\') {
      i += 2
      continue
    }
    if (text[i] === '$') {
      if (!inSingle && text[i + 1] === '$') {
        inDouble = !inDouble
        i += 2
        continue
      }
      if (!inDouble) {
        inSingle = !inSingle
        i += 1
        continue
      }
    }
    i += 1
  }
  return inSingle || inDouble
}

/**
 * Inserts a LaTeX template at `[selectionStart, selectionEnd]` and returns
 * the updated text plus the new cursor position.
 */
export function insertLatexSnippet(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  template: string,
  wrapMath = true,
): { value: string; cursor: number } {
  const before = text.slice(0, selectionStart)
  const after = text.slice(selectionEnd)
  const cursorIdx = template.indexOf(CURSOR_TOKEN)
  const cleanTemplate = template.replace(CURSOR_TOKEN, '')
  const relativeCursor = cursorIdx === -1 ? cleanTemplate.length : cursorIdx

  const needsWrap = wrapMath && !isInsideMathSpan(text, selectionStart)
  const inserted = needsWrap ? `$${cleanTemplate}$` : cleanTemplate
  const cursor = selectionStart + (needsWrap ? 1 : 0) + relativeCursor

  return {
    value: `${before}${inserted}${after}`,
    cursor,
  }
}

function rewriteDegTrigCalls(expr: string): string {
  const fnRe = /\b(arcsin|arccos|arctan|asin|acos|atan|sin|cos|tan)\s*\(/gi
  let out = ''
  let lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = fnRe.exec(expr)) !== null) {
    const fnName = match[1]!.toLowerCase()
    const openParenIdx = match.index + match[0].length - 1
    let depth = 1
    let i = openParenIdx + 1
    while (i < expr.length && depth > 0) {
      if (expr[i] === '(') depth++
      else if (expr[i] === ')') depth--
      i++
    }
    if (depth !== 0) continue
    const inner = rewriteDegTrigCalls(expr.slice(openParenIdx + 1, i - 1))
    out += expr.slice(lastIndex, match.index)
    if (fnName === 'sin' || fnName === 'cos' || fnName === 'tan') {
      out += `${fnName}((pi/180)*(${inner}))`
    } else {
      out += `((180/pi)*${fnName}(${inner}))`
    }
    lastIndex = i
    fnRe.lastIndex = i
  }
  out += expr.slice(lastIndex)
  return out
}

/** Evaluates a calculator expression safely using the existing AST math evaluator. */
export function evaluateCalculatorExpression(raw: string, angleUnit: 'rad' | 'deg'): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const prepared = angleUnit === 'deg' ? rewriteDegTrigCalls(trimmed) : trimmed
  const fn = compileMathExpr(prepared)
  if (!fn) return null
  const result = fn({})
  if (!Number.isFinite(result)) return null
  // Clean floating point noise (e.g. sin(pi) -> 0)
  if (Math.abs(result) < 1e-12) return '0'
  const rounded = Number(result.toPrecision(12))
  return String(rounded)
}
