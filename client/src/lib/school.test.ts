import { describe, expect, it } from 'vitest'
import {
  MATH_INPUT_TABS,
  SCHOOL_TUTORS,
  SCHOOL_TUTOR_ORDER,
  buildSchoolFollowUpPrompt,
  buildSchoolSystemPrompt,
  createMathSegment,
  createTextSegment,
  evaluateCalculatorExpression,
  insertLatexSnippet,
  isInsideMathSpan,
  normalizeSegments,
  parseTextToSegments,
  segmentsHasContent,
  serializeSegments,
  splitThinkContent,
} from './school'

describe('school tutors config', () => {
  it('exposes mathgpt, physicsgpt, and chemgpt in sidebar order with adaptive MathGPT-style prompts', () => {
    expect(SCHOOL_TUTOR_ORDER).toEqual(['mathgpt', 'physicsgpt', 'chemgpt'])
    for (const id of SCHOOL_TUTOR_ORDER) {
      expect(SCHOOL_TUTORS[id].name.length).toBeGreaterThan(0)
      expect(SCHOOL_TUTORS[id].systemPrompt.toLowerCase()).toContain('conceptual')
      expect(SCHOOL_TUTORS[id].examples.length).toBe(3)
    }
  })

  it('provides all seven math input tabs with valid MathLive templates', () => {
    expect(MATH_INPUT_TABS.map(tab => tab.id)).toEqual([
      'popular',
      'trig',
      'calculus',
      'relations',
      'sets',
      'arrows',
      'greek',
    ])
    for (const tab of MATH_INPUT_TABS) {
      expect(tab.keys.length).toBeGreaterThan(0)
      for (const key of tab.keys) {
        expect(key.mathlive.length).toBeGreaterThan(0)
      }
    }
  })
})

describe('composer segments', () => {
  it('serializes mixed text and inline math segments cleanly', () => {
    const segs = [
      createTextSegment('t=a '),
      createMathSegment('\\sqrt{b^2+c^2}'),
      createTextSegment(' for '),
      createMathSegment('b>0'),
    ]
    expect(serializeSegments(segs)).toBe('t=a $\\sqrt{b^2+c^2}$ for $b>0$')
  })

  it('avoids merging adjacent math segments into a $$ delimiter', () => {
    const segs = [createMathSegment('x^2'), createMathSegment('y^2')]
    expect(serializeSegments(segs)).toBe('$x^2$ $y^2$')
  })

  it('parses pasted Markdown/LaTeX into editable text and math segments', () => {
    const parsed = parseTextToSegments('Solve $\\frac{1}{2}x = 5$ for $x$')
    expect(parsed.map(s => (s.type === 'text' ? `T:${s.value}` : `M:${s.latex}`))).toEqual([
      'T:Solve ',
      'M:\\frac{1}{2}x = 5',
      'T: for ',
      'M:x',
      'T:',
    ])
  })

  it('normalizes adjacent text segments and detects content accurately', () => {
    const merged = normalizeSegments([
      createTextSegment('hello '),
      createTextSegment('world'),
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({ type: 'text', value: 'hello world' })
    expect(segmentsHasContent([createTextSegment('   '), createMathSegment('  ')], 0)).toBe(false)
    expect(segmentsHasContent([createTextSegment(''), createMathSegment('x^2')], 0)).toBe(true)
    expect(segmentsHasContent([createTextSegment('')], 1)).toBe(true)
  })
})

describe('isInsideMathSpan', () => {
  it('detects inline and display math spans accurately', () => {
    expect(isInsideMathSpan('Solve $x^2 + 1$', 9)).toBe(true)
    expect(isInsideMathSpan('Solve $x^2 + 1$', 15)).toBe(false)
    expect(isInsideMathSpan('Display $$\\frac{1}{2}$$ done', 14)).toBe(true)
    expect(isInsideMathSpan('Escaped \\$50 total', 12)).toBe(false)
  })
})

describe('insertLatexSnippet', () => {
  it('wraps LaTeX templates in $...$ when inserted in plain text and positions cursor', () => {
    const res = insertLatexSnippet('Solve ', 6, 6, '\\frac{|CURSOR|}{}', true)
    expect(res.value).toBe('Solve $\\frac{}{}$')
    expect(res.cursor).toBe('Solve $\\frac{'.length)
  })

  it('does not double-wrap when inserting inside an existing math span', () => {
    const res = insertLatexSnippet('Solve $x + $', 11, 11, '\\sqrt{|CURSOR|}', true)
    expect(res.value).toBe('Solve $x + \\sqrt{}$')
    expect(res.cursor).toBe('Solve $x + \\sqrt{'.length)
  })

  it('leaves wrapMath=false operators unwrapped', () => {
    const res = insertLatexSnippet('2', 1, 1, '+|CURSOR|', false)
    expect(res.value).toBe('2+')
    expect(res.cursor).toBe(2)
  })
})

describe('evaluateCalculatorExpression', () => {
  it('evaluates arithmetic and constants accurately', () => {
    expect(evaluateCalculatorExpression('2 + 3 * 4', 'rad')).toBe('14')
    expect(evaluateCalculatorExpression('sqrt(16) + 2^3', 'rad')).toBe('12')
    expect(evaluateCalculatorExpression('sin(pi)', 'rad')).toBe('0')
  })

  it('supports multiple trig calls in degree mode without regex corruption', () => {
    expect(evaluateCalculatorExpression('sin(30) + cos(60)', 'deg')).toBe('1')
    expect(evaluateCalculatorExpression('tan(45)', 'deg')).toBe('1')
    expect(evaluateCalculatorExpression('arcsin(0.5)', 'deg')).toBe('30')
  })

  it('returns null on empty or invalid expressions', () => {
    expect(evaluateCalculatorExpression('   ', 'rad')).toBeNull()
    expect(evaluateCalculatorExpression('1 / 0', 'rad')).toBeNull()
    expect(evaluateCalculatorExpression('2 + * 3', 'rad')).toBeNull()
  })
})

describe('reasoning modes, prompts, and think tag parsing', () => {
  it('builds differentiated prompts across pedagogical modes, academic levels, and reasoning depths', () => {
    const socratic = buildSchoolSystemPrompt('physicsgpt', {
      mode: 'socratic',
      level: 'ap_ib',
      reasoningDepth: 'deep',
    })
    expect(socratic).toContain('Socratic')
    expect(socratic).toContain('AP / IB')
    expect(socratic).toContain('Deep Verification')

    const proof = buildSchoolSystemPrompt('mathgpt', {
      mode: 'proof_rigor',
      level: 'olympiad',
      reasoningDepth: 'exhaustive',
      customPrompt: 'Always check boundary cases.',
    })
    expect(proof).toContain('Olympiad')
    expect(proof).toContain('Exhaustive Multi-Path Analysis')
    expect(proof).toContain('Always check boundary cases.')
  })

  it('builds targeted follow-up prompts for quick actions', () => {
    expect(buildSchoolFollowUpPrompt('verify', 'mathgpt')).toContain('verify')
    expect(buildSchoolFollowUpPrompt('graph', 'physicsgpt')).toContain('```graph')
    expect(buildSchoolFollowUpPrompt('practice', 'chemgpt').length).toBeGreaterThan(20)
  })

  it('extracts closed and streaming <think> blocks while ignoring fenced code examples', () => {
    const closed = splitThinkContent('<think>Check domain $x > 0$.</think>\n\nThe answer is $x = 2$.')
    expect(closed.reasoning).toBe('Check domain $x > 0$.')
    expect(closed.content).toBe('The answer is $x = 2$.')
    expect(closed.insideThink).toBe(false)

    const streaming = splitThinkContent('<think>Testing boundary values')
    expect(streaming.reasoning).toBe('Testing boundary values')
    expect(streaming.content).toBe('')
    expect(streaming.insideThink).toBe(true)

    const inCode = splitThinkContent('```xml\n<think>literal</think>\n```\nDone.')
    expect(inCode.reasoning).toBe('')
    expect(inCode.content).toContain('<think>literal</think>')
    expect(inCode.insideThink).toBe(false)
  })
})
