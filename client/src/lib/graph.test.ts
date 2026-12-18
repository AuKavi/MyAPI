import { describe, expect, it } from 'vitest'
import { compileMathExpr, extractMathParams } from './math-eval'
import {
  detectKeyFeatures,
  isGraphLanguage,
  numericalDerivative,
  parseGraphSpec,
  shouldIncludeGraphHint,
  simpsonIntegral,
} from './graph'

describe('compileMathExpr', () => {
  it('evaluates polynomials, implicit multiplication, and LaTeX syntax safely', () => {
    const circle = compileMathExpr('x^2 + y^2 - 4')!
    expect(circle({ x: 2, y: 0 })).toBe(0)
    expect(circle({ x: 0, y: 0 })).toBe(-4)

    const implicit = compileMathExpr('2(x + 1)(x - 1)')!
    expect(implicit({ x: 3 })).toBe(16)

    const latex = compileMathExpr('\\frac{x^{2}}{4} + \\sqrt{9 - x^2}')!
    expect(latex({ x: 0 })).toBeCloseTo(3, 8)
    expect(latex({ x: 2 })).toBeCloseTo(1 + Math.sqrt(5), 8)
  })

  it('respects standard precedence for unary minus and exponentiation', () => {
    const fn = compileMathExpr('-x^2 + 3x')!
    expect(fn({ x: 2 })).toBe(2)
  })

  it('supports piecewise ternary comparisons, factorials, combinatorics, and advanced functions', () => {
    const pw = compileMathExpr('x >= 0 ? x^2 : -x')!
    expect(pw({ x: 3 })).toBe(9)
    expect(pw({ x: -3 })).toBe(3)

    const pwFn = compileMathExpr('piecewise(x < 0, -1, x > 0, 1, 0)')!
    expect(pwFn({ x: -2 })).toBe(-1)
    expect(pwFn({ x: 2 })).toBe(1)
    expect(pwFn({ x: 0 })).toBe(0)

    const fact = compileMathExpr('5! + ncr(5, 2)')!
    expect(fact({})).toBe(130)

    const sinc = compileMathExpr('sinc(0)')!
    expect(sinc({})).toBe(1)

    const hyp = compileMathExpr('asinh(0) + hypot(3, 4)')!
    expect(hyp({})).toBe(5)
  })

  it('supports parameter variables and extracts undeclared parameters', () => {
    const fn = compileMathExpr('a * sin(k * x)', new Set(['a', 'k']))!
    expect(fn({ a: 2, k: 1, x: Math.PI / 2 })).toBeCloseTo(2, 8)
    expect(extractMathParams('a * sin(k * x) + x^2')).toEqual(['a', 'k'])
  })

  it('returns null for invalid expressions', () => {
    expect(compileMathExpr('')).toBeNull()
    expect(compileMathExpr('2 + * 3')).toBeNull()
    expect(compileMathExpr('alert(1)')).toBeNull()
  })
})

describe('parseGraphSpec', () => {
  it('parses implicit equations like x^2 + y^2 = 4 and frames them cleanly', () => {
    const spec = parseGraphSpec('x^2 + y^2 = 4')
    expect(spec?.kind).toBe('math')
    if (spec?.kind !== 'math') return
    expect(spec.expressions).toHaveLength(1)
    expect(spec.expressions[0]!.kind.type).toBe('implicit')
    if (spec.expressions[0]!.kind.type === 'implicit') {
      expect(spec.expressions[0]!.kind.fn({ x: 2, y: 0 })).toBe(0)
      expect(spec.expressions[0]!.kind.fn({ x: 0, y: -2 })).toBe(0)
      expect(spec.expressions[0]!.kind.fn({ x: 0, y: 0 })).toBe(-4)
    }
    expect(spec.equalAspect).toBe(true)
  })

  it('parses explicit, polar, parametric, inequalities, and points', () => {
    const spec = parseGraphSpec([
      'title: Circle and helpers',
      'y = sqrt(4 - x^2)',
      'r = 2 * cos(theta)',
      '(2*cos(t), 2*sin(t))',
      'x^2 + y^2 <= 4',
      'P = (2, 0)',
    ].join('\n'))
    expect(spec?.kind).toBe('math')
    if (spec?.kind !== 'math') return
    expect(spec.title).toBe('Circle and helpers')
    expect(spec.expressions.map(e => e.kind.type)).toEqual([
      'explicit',
      'polar',
      'parametric',
      'implicit',
    ])
    expect(spec.points).toHaveLength(1)
    expect(spec.points[0]).toMatchObject({ x: 2, y: 0, label: 'P' })
    expect(spec.polarGrid).toBe(true)
  })

  it('parses parameter sliders, definite integrals, tangent lines, ODE slope fields, and vector fields', () => {
    const spec = parseGraphSpec([
      'a = 2 [-5, 5, 0.5]',
      'y = a * x - x^2',
      'integral(x^2, 0, 3)',
      'tangent(x^2, 1)',
      'dy/dx = x - y',
    ].join('\n'))
    expect(spec?.kind).toBe('math')
    if (spec?.kind !== 'math') return
    expect(spec.sliders).toEqual([{ name: 'a', value: 2, min: -5, max: 5, step: 0.5, label: 'a' }])
    expect(spec.expressions).toHaveLength(1)
    expect(spec.integrals).toHaveLength(1)
    expect(spec.tangents).toHaveLength(1)
    expect(spec.slopeField?.raw).toContain('x - y')

    const vfSpec = parseGraphSpec('F(x, y) = (-y, x)')
    expect(vfSpec?.kind).toBe('math')
    if (vfSpec?.kind === 'math') {
      expect(vfSpec.vectorField?.fx({ x: 1, y: 2 })).toBe(-2)
      expect(vfSpec.vectorField?.fy({ x: 1, y: 2 })).toBe(1)
    }
  })

  it('parses JSON math specs and JSON data chart specs', () => {
    const math = parseGraphSpec(JSON.stringify({
      title: 'Unit Circle',
      xDomain: [-3, 3],
      yDomain: [-3, 3],
      expressions: [{ fn: 'x^2 + y^2 = 1', label: 'Unit Circle' }],
      points: [{ x: 1, y: 0, label: '(1, 0)' }],
    }))
    expect(math?.kind).toBe('math')
    if (math?.kind === 'math') {
      expect(math.xDomain).toEqual([-3, 3])
      expect(math.expressions).toHaveLength(1)
      expect(math.points).toHaveLength(1)
    }

    const chart = parseGraphSpec(JSON.stringify({
      type: 'bar',
      title: 'Quarterly Revenue',
      data: [
        { quarter: 'Q1', revenue: 120 },
        { quarter: 'Q2', revenue: 185 },
      ],
    }))
    expect(chart?.kind).toBe('chart')
    if (chart?.kind === 'chart') {
      expect(chart.chartType).toBe('bar')
      expect(chart.xKey).toBe('quarter')
      expect(chart.series.map(s => s.key)).toEqual(['revenue'])
    }
  })
})

describe('calculus and feature detection helpers', () => {
  it('computes accurate Simpson integrals and numerical derivatives', () => {
    expect(simpsonIntegral(x => x * x, 0, 3)).toBeCloseTo(9, 6)
    expect(numericalDerivative(x => x * x * x, 2)).toBeCloseTo(12, 5)
  })

  it('detects roots, local extrema, y-intercepts, and pairwise curve intersections', () => {
    const spec = parseGraphSpec(['y = x^2 - 4', 'y = x + 2'].join('\n'))
    expect(spec?.kind).toBe('math')
    if (spec?.kind !== 'math') return
    const features = detectKeyFeatures(
      spec.expressions,
      { xMin: -5, xMax: 5, yMin: -6, yMax: 10 },
      {},
      new Set(),
    )
    const roots = features.filter(f => f.kind === 'root').map(f => f.x)
    expect(roots.some(x => Math.abs(x - 2) < 0.01)).toBe(true)
    expect(roots.some(x => Math.abs(x + 2) < 0.01)).toBe(true)

    const mins = features.filter(f => f.kind === 'min')
    expect(mins.some(m => Math.abs(m.x) < 0.01 && Math.abs(m.y + 4) < 0.01)).toBe(true)

    const intersections = features.filter(f => f.kind === 'intersection').map(f => f.x)
    expect(intersections.some(x => Math.abs(x - 3) < 0.02)).toBe(true)
    expect(intersections.some(x => Math.abs(x + 2) < 0.02)).toBe(true)
  })
})

describe('graph language and intent helpers', () => {
  it('recognizes graph fence languages and user graphing intent', () => {
    expect(isGraphLanguage('graph')).toBe(true)
    expect(isGraphLanguage('PLOT')).toBe(true)
    expect(isGraphLanguage('chart')).toBe(true)
    expect(isGraphLanguage('python')).toBe(false)

    expect(shouldIncludeGraphHint([{ role: 'user', content: 'x^2 + y^2 = 4' }])).toBe(false)
    expect(shouldIncludeGraphHint([
      { role: 'user', content: 'x^2 + y^2 = 4' },
      { role: 'assistant', content: 'A circle of radius 2.' },
      { role: 'user', content: 'Graph it pls' },
    ])).toBe(true)
    expect(shouldIncludeGraphHint([
      { role: 'assistant', content: '```graph\ny = x^2\n```' },
      { role: 'user', content: 'Now add y = 2x' },
    ])).toBe(true)
    expect(shouldIncludeGraphHint([{ role: 'user', content: 'Show the slope field for dy/dx = x - y' }])).toBe(true)
  })
})
