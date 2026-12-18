import {
  compileMathExpr,
  exprUsesVar,
  extractMathParams,
  type CompiledMathExpr,
} from './math-eval'

export const GRAPH_LANGUAGES = new Set([
  'graph',
  'plot',
  'chart',
  'function-plot',
  'mathplot',
  'desmos',
])

export function isGraphLanguage(language: string | null | undefined): boolean {
  if (!language) return false
  return GRAPH_LANGUAGES.has(language.trim().toLowerCase())
}

export const GRAPH_SYSTEM_HINT =
  'This chat interface renders interactive graphs directly from fenced ```graph code blocks. ' +
  'When the user asks to graph, plot, chart, sketch, or visualize an equation, function, inequality, integral, tangent, ODE slope field, vector field, or dataset, ' +
  'output a ```graph code block directly instead of telling the user to use external graphing websites or tools. ' +
  'Inside ```graph, write either one line per item (e.g. x^2 + y^2 = 4, y = a*sin(x), a = 1 [-5, 5], dy/dx = x - y, integral(x*sin(x), 0, pi), tangent(x^2, 1), r = 2*cos(theta), (2*cos(t), 2*sin(t)), P = (2, 0)) ' +
  'or a JSON object {"title": "...", "xDomain": [-5, 5], "yDomain": [-5, 5], "sliders": [{"name": "a", "value": 1, "min": -5, "max": 5, "step": 0.1}], "expressions": [{"fn": "y = a*sin(x)", "label": "y = a sin(x)"}], "integrals": [{"fn": "a*sin(x)", "from": 0, "to": 3.14159}], "tangents": [{"fn": "x^2", "at": 1}], "slopeField": "x - y", "points": [{"x": 2, "y": 0, "label": "(2, 0)"}]} ' +
  'for math, or {"type": "line"|"bar"|"area"|"scatter", "title": "...", "data": [...]} for data charts.'

const GRAPH_INTENT_RE =
  /\b(graph|plot|chart|visuali[sz]e|sketch|diagram|histogram|scatter|parabola|hyperbola|ellipse|asymptote|trajectory|slope\s+field|vector\s+field|phase\s+portrait|tangent\s+line|shaded\s+area)\b|\b(draw|show)\s+(?:a\s+|the\s+|an\s+)?(?:graph|plot|chart|circle|line|curve|function|equation|parabola|trajectory|field|it)\b/i

const GRAPH_FENCE_RE = /```(?:graph|plot|chart|function-plot|mathplot|desmos)\b/i

export function shouldIncludeGraphHint(messages: Array<{ role: string; content: string }>): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!
    if (msg.role === 'user' && GRAPH_INTENT_RE.test(msg.content)) return true
    if (msg.role === 'assistant' && GRAPH_FENCE_RE.test(msg.content)) return true
  }
  return false
}

export const GRAPH_PALETTE = [
  '#2563eb', // blue
  '#dc2626', // red
  '#16a34a', // green
  '#d97706', // amber
  '#9333ea', // purple
  '#0891b2', // cyan
]

export type MathExpressionKind =
  | { type: 'explicit'; fn: CompiledMathExpr; domain?: [number, number] }
  | { type: 'explicit-x'; fn: CompiledMathExpr }
  | { type: 'implicit'; fn: CompiledMathExpr; inequality?: '<' | '<=' | '>' | '>=' }
  | { type: 'polar'; fn: CompiledMathExpr; tDomain: [number, number] }
  | { type: 'parametric'; xFn: CompiledMathExpr; yFn: CompiledMathExpr; tDomain: [number, number] }

export interface MathExpression {
  id: string
  raw: string
  label: string
  color: string
  dashed?: boolean
  kind: MathExpressionKind
}

export interface GraphPoint {
  x: number
  y: number
  label?: string
  color: string
}

export interface MathSlider {
  name: string
  value: number
  min: number
  max: number
  step: number
  label?: string
}

export interface MathIntegralRegion {
  id: string
  fn: CompiledMathExpr
  fn2?: CompiledMathExpr
  from: number
  to: number
  raw: string
  label: string
  color: string
}

export interface MathTangentSpec {
  id: string
  fn: CompiledMathExpr
  at: number
  raw: string
  label: string
  color: string
}

export interface MathSlopeField {
  fn: CompiledMathExpr
  raw: string
  label: string
  color: string
}

export interface MathVectorField {
  fx: CompiledMathExpr
  fy: CompiledMathExpr
  raw: string
  label: string
  color: string
}

export interface MathGraphSpec {
  kind: 'math'
  title?: string
  xDomain: [number, number]
  yDomain: [number, number]
  hasExplicitDomain: boolean
  equalAspect: boolean
  grid: boolean
  polarGrid: boolean
  expressions: MathExpression[]
  points: GraphPoint[]
  sliders: MathSlider[]
  integrals: MathIntegralRegion[]
  tangents: MathTangentSpec[]
  slopeField?: MathSlopeField
  vectorField?: MathVectorField
}

export interface DataChartSeries {
  key: string
  label: string
  color: string
}

export interface DataChartSpec {
  kind: 'chart'
  chartType: 'line' | 'bar' | 'area' | 'scatter'
  title?: string
  xKey: string
  series: DataChartSeries[]
  data: Array<Record<string, string | number>>
}

export type GraphSpec = MathGraphSpec | DataChartSpec

export interface GraphKeyFeature {
  kind: 'root' | 'min' | 'max' | 'yintercept' | 'intersection'
  x: number
  y: number
  label: string
  color: string
}

function toDomainPair(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length !== 2) return null
  const a = Number(value[0])
  const b = Number(value[1])
  if (!Number.isFinite(a) || !Number.isFinite(b) || a >= b) return null
  return [a, b]
}

function splitTopLevelCommas(inner: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (ch === ',' && depth === 0) {
      parts.push(inner.slice(start, i).trim())
      start = i + 1
    }
  }
  parts.push(inner.slice(start).trim())
  return parts
}

function evalConstExpr(raw: string, extraVars?: ReadonlySet<string>): number | null {
  const fn = compileMathExpr(raw, extraVars)
  if (!fn) return null
  const val = fn({})
  return Number.isFinite(val) ? val : null
}

function parsePointTuple(raw: string): { x: number; y: number; label?: string } | null {
  let label: string | undefined
  let body = raw.trim()
  const named = /^([A-Za-z][A-Za-z0-9_']*)\s*=\s*(\([\s\S]+\))$/.exec(body)
  if (named) {
    label = named[1]
    body = named[2]!
  }
  if (!body.startsWith('(') || !body.endsWith(')')) return null
  const parts = splitTopLevelCommas(body.slice(1, -1))
  if (parts.length !== 2) return null
  const leftStr = parts[0]!
  const rightStr = parts[1]!
  if (
    exprUsesVar(leftStr, 'x') ||
    exprUsesVar(leftStr, 'y') ||
    exprUsesVar(leftStr, 't') ||
    exprUsesVar(rightStr, 'x') ||
    exprUsesVar(rightStr, 'y') ||
    exprUsesVar(rightStr, 't')
  ) {
    return null
  }
  const lx = compileMathExpr(leftStr)
  const ry = compileMathExpr(rightStr)
  if (!lx || !ry) return null
  const x = lx({})
  const y = ry({})
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y, label: label ?? `(${leftStr}, ${rightStr})` }
}

function parseParametricTuple(
  raw: string,
  tDomain: [number, number],
  extraVars?: ReadonlySet<string>,
): MathExpressionKind | null {
  const trimmed = raw.trim()
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) return null
  const parts = splitTopLevelCommas(trimmed.slice(1, -1))
  if (parts.length !== 2) return null
  const xStr = parts[0]!
  const yStr = parts[1]!
  if (!exprUsesVar(xStr, 't', extraVars) && !exprUsesVar(yStr, 't', extraVars)) return null
  const xFn = compileMathExpr(xStr, extraVars)
  const yFn = compileMathExpr(yStr, extraVars)
  if (!xFn || !yFn) return null
  return { type: 'parametric', xFn, yFn, tDomain }
}

function parseSliderLine(raw: string): MathSlider | null {
  // Format 1: a = 1.5 [-5, 5] or a = 1.5 [-5, 5, 0.1]
  const withRange = /^([A-Za-z][A-Za-z0-9_]*)\s*=\s*([^[\]]+?)\s*\[\s*([^,\]]+)\s*,\s*([^,\]]+)(?:\s*,\s*([^\]]+))?\s*\]$/.exec(raw.trim())
  if (withRange) {
    const name = withRange[1]!.toLowerCase()
    if (name === 'x' || name === 'y' || name === 'r' || name === 't' || name === 'theta') return null
    const val = evalConstExpr(withRange[2]!)
    const min = evalConstExpr(withRange[3]!)
    const max = evalConstExpr(withRange[4]!)
    const step = withRange[5] ? evalConstExpr(withRange[5]!) : null
    if (val === null || min === null || max === null || min >= max) return null
    const computedStep = step && step > 0 ? step : Number(((max - min) / 100).toPrecision(2)) || 0.1
    return {
      name,
      value: Math.min(max, Math.max(min, val)),
      min,
      max,
      step: computedStep,
      label: withRange[1]!,
    }
  }
  return null
}

function parseSlopeFieldLine(raw: string, extraVars?: ReadonlySet<string>): MathSlopeField | null {
  const match = /^(?:dy\s*\/\s*dx|y')\s*=\s*(.+)$/i.exec(raw.trim())
  if (!match) return null
  const rhs = match[1]!.trim()
  const fn = compileMathExpr(rhs, extraVars)
  if (!fn) return null
  return {
    fn,
    raw: raw.trim(),
    label: `dy/dx = ${rhs}`,
    color: '#64748b',
  }
}

function parseVectorFieldLine(raw: string, extraVars?: ReadonlySet<string>): MathVectorField | null {
  const fMatch = /^F\s*\(\s*x\s*,\s*y\s*\)\s*=\s*\(([\s\S]+)\)$/i.exec(raw.trim())
    ?? /^vector\s*\(([\s\S]+)\)$/i.exec(raw.trim())
  if (!fMatch) return null
  const parts = splitTopLevelCommas(fMatch[1]!)
  if (parts.length !== 2) return null
  const fx = compileMathExpr(parts[0]!, extraVars)
  const fy = compileMathExpr(parts[1]!, extraVars)
  if (!fx || !fy) return null
  return {
    fx,
    fy,
    raw: raw.trim(),
    label: `F(x,y) = (${parts[0]!}, ${parts[1]!})`,
    color: '#0891b2',
  }
}

function parseIntegralLine(
  raw: string,
  color: string,
  idx: number,
  extraVars?: ReadonlySet<string>,
): MathIntegralRegion | null {
  const match = /^integral\s*\(([\s\S]+)\)$/i.exec(raw.trim())
  if (!match) return null
  const parts = splitTopLevelCommas(match[1]!)
  if (parts.length !== 3 && parts.length !== 4) return null
  const fn = compileMathExpr(parts[0]!, extraVars)
  if (!fn) return null
  let fn2: CompiledMathExpr | undefined
  let fromStr: string
  let toStr: string
  if (parts.length === 4) {
    fn2 = compileMathExpr(parts[1]!, extraVars) ?? undefined
    if (!fn2) return null
    fromStr = parts[2]!
    toStr = parts[3]!
  } else {
    fromStr = parts[1]!
    toStr = parts[2]!
  }
  const from = evalConstExpr(fromStr, extraVars)
  const to = evalConstExpr(toStr, extraVars)
  if (from === null || to === null) return null
  const lo = Math.min(from, to)
  const hi = Math.max(from, to)
  if (lo >= hi) return null
  return {
    id: `int-${idx}`,
    fn,
    fn2,
    from: lo,
    to: hi,
    raw: raw.trim(),
    label: fn2
      ? `∫[${fromStr}, ${toStr}] (${parts[0]!} − ${parts[1]!}) dx`
      : `∫[${fromStr}, ${toStr}] (${parts[0]!}) dx`,
    color,
  }
}

function parseTangentLine(
  raw: string,
  color: string,
  idx: number,
  extraVars?: ReadonlySet<string>,
): MathTangentSpec | null {
  const match = /^tangent\s*\(([\s\S]+)\)$/i.exec(raw.trim())
  if (!match) return null
  const parts = splitTopLevelCommas(match[1]!)
  if (parts.length !== 2) return null
  const exprRaw = parts[0]!.replace(/^y\s*=\s*/i, '').trim()
  const fn = compileMathExpr(exprRaw, extraVars)
  const at = evalConstExpr(parts[1]!, extraVars)
  if (!fn || at === null) return null
  return {
    id: `tan-${idx}`,
    fn,
    at,
    raw: raw.trim(),
    label: `Tangent to ${exprRaw} at x = ${parts[1]!}`,
    color,
  }
}

export function compileExpressionLine(
  raw: string,
  opts?: { domain?: [number, number]; tDomain?: [number, number]; extraVars?: ReadonlySet<string> },
): MathExpressionKind | null {
  const cleaned = raw.trim().replace(/^[$]+|[$]+$/g, '').trim()
  if (!cleaned) return null

  const extraVars = opts?.extraVars
  const tDomain: [number, number] = opts?.tDomain ?? [0, Math.PI * 2]

  // Check inequalities first: <=, >=, <, >
  const ineqMatch = /^(.+?)(<=|>=|<|>)(.+)$/.exec(cleaned)
  if (ineqMatch && !cleaned.includes('?')) {
    const lhsRaw = ineqMatch[1]!.trim()
    const op = ineqMatch[2]! as '<' | '<=' | '>' | '>='
    const rhsRaw = ineqMatch[3]!.trim()
    const lhs = compileMathExpr(lhsRaw, extraVars)
    const rhs = compileMathExpr(rhsRaw, extraVars)
    if (!lhs || !rhs) return null
    return {
      type: 'implicit',
      inequality: op,
      fn: vars => lhs(vars) - rhs(vars),
    }
  }

  // Parametric tuple: (2*cos(t), 2*sin(t))
  const param = parseParametricTuple(cleaned, tDomain, extraVars)
  if (param) return param

  const eqIdx = cleaned.indexOf('=')
  if (eqIdx !== -1 && cleaned[eqIdx + 1] !== '=' && cleaned[eqIdx - 1] !== '!' && cleaned[eqIdx - 1] !== '<' && cleaned[eqIdx - 1] !== '>') {
    if (cleaned.indexOf('=', eqIdx + 1) !== -1) return null
    const lhsRaw = cleaned.slice(0, eqIdx).trim()
    const rhsRaw = cleaned.slice(eqIdx + 1).trim()
    if (!lhsRaw || !rhsRaw) return null

    // y = f(x) or f(x) = ...
    if (/^(?:y|[a-zA-Z]\s*\(\s*x\s*\))$/.test(lhsRaw) && !exprUsesVar(rhsRaw, 'y', extraVars)) {
      const fn = compileMathExpr(rhsRaw, extraVars)
      if (!fn) return null
      return { type: 'explicit', fn, domain: opts?.domain }
    }

    // r = f(theta)
    if (/^(?:r|r\s*\(\s*(?:theta|θ|t)\s*\))$/.test(lhsRaw)) {
      const fn = compileMathExpr(rhsRaw, extraVars)
      if (!fn) return null
      return {
        type: 'polar',
        fn: vars => fn({ ...vars, t: vars.theta ?? vars.t ?? 0, theta: vars.theta ?? vars.t ?? 0 }),
        tDomain,
      }
    }

    // x = g(y) or x = constant
    if (/^x$/.test(lhsRaw) && !exprUsesVar(rhsRaw, 'x', extraVars)) {
      const fn = compileMathExpr(rhsRaw, extraVars)
      if (!fn) return null
      return { type: 'explicit-x', fn }
    }

    // General implicit equation lhs = rhs -> lhs - rhs = 0
    const lhs = compileMathExpr(lhsRaw, extraVars)
    const rhs = compileMathExpr(rhsRaw, extraVars)
    if (!lhs || !rhs) return null
    return {
      type: 'implicit',
      fn: vars => lhs(vars) - rhs(vars),
    }
  }

  // Bare expression without '=': if it uses y, treat as expr = 0; otherwise y = expr.
  const fn = compileMathExpr(cleaned, extraVars)
  if (!fn) return null
  if (exprUsesVar(cleaned, 'y', extraVars)) {
    return { type: 'implicit', fn }
  }
  return { type: 'explicit', fn, domain: opts?.domain }
}

function estimateImplicitDomain(expressions: MathExpression[], vars: Record<string, number>): [number, number] | null {
  const implicitExprs = expressions.filter(e => e.kind.type === 'implicit')
  if (implicitExprs.length === 0) return null

  const windows = [4, 6, 10, 20, 50]
  for (const half of windows) {
    const step = (half * 2) / 28
    for (const expr of implicitExprs) {
      if (expr.kind.type !== 'implicit') continue
      let minVal = Infinity
      let maxVal = -Infinity
      for (let i = 0; i <= 28; i++) {
        const x = -half + i * step
        for (let j = 0; j <= 28; j++) {
          const y = -half + j * step
          const v = expr.kind.fn({ ...vars, x, y })
          if (Number.isFinite(v)) {
            if (v < minVal) minVal = v
            if (v > maxVal) maxVal = v
          }
        }
      }
      if (minVal <= 0 && maxVal >= 0) {
        return [-half, half]
      }
    }
  }
  return null
}

function parseDataChartJson(obj: Record<string, unknown>): DataChartSpec | null {
  const rawType = typeof obj.type === 'string' ? obj.type.toLowerCase() : ''
  const chartType =
    rawType === 'bar' || rawType === 'line' || rawType === 'area' || rawType === 'scatter'
      ? rawType
      : null

  // Chart.js style: { labels: [...], datasets: [{ label, data: [...], color? }] }
  if (Array.isArray(obj.labels) && Array.isArray(obj.datasets)) {
    const labels = obj.labels.map(String)
    const series: DataChartSeries[] = []
    const rows: Array<Record<string, string | number>> = labels.map(label => ({ name: label }))
    obj.datasets.forEach((ds, idx) => {
      if (!ds || typeof ds !== 'object') return
      const d = ds as Record<string, unknown>
      const key = `series_${idx}`
      const label = typeof d.label === 'string' && d.label.trim() ? d.label.trim() : `Series ${idx + 1}`
      const color =
        typeof d.color === 'string'
          ? d.color
          : typeof d.borderColor === 'string'
            ? d.borderColor
            : GRAPH_PALETTE[idx % GRAPH_PALETTE.length]!
      const values = Array.isArray(d.data) ? d.data : []
      series.push({ key, label, color })
      values.forEach((v, rIdx) => {
        if (rIdx < rows.length && typeof v === 'number' && Number.isFinite(v)) {
          rows[rIdx]![key] = v
        }
      })
    })
    if (rows.length > 0 && series.length > 0) {
      return {
        kind: 'chart',
        chartType: chartType ?? 'line',
        title: typeof obj.title === 'string' ? obj.title : undefined,
        xKey: 'name',
        series,
        data: rows,
      }
    }
  }

  // Recharts / tabular style: { data: [{ x: ..., y: ... }, ...] }
  if (Array.isArray(obj.data) && obj.data.length > 0 && obj.data.every(r => r && typeof r === 'object')) {
    const data = obj.data as Array<Record<string, unknown>>
    const first = data[0]!
    const keys = Object.keys(first)
    if (keys.length < 2) return null
    const xKey =
      typeof obj.xKey === 'string' && keys.includes(obj.xKey)
        ? obj.xKey
        : keys.find(k => typeof first[k] === 'string') ?? keys[0]!

    const explicitYKeys = Array.isArray(obj.yKeys)
      ? obj.yKeys.filter((k): k is string => typeof k === 'string' && keys.includes(k))
      : typeof obj.yKey === 'string' && keys.includes(obj.yKey)
        ? [obj.yKey]
        : keys.filter(k => k !== xKey && typeof first[k] === 'number')

    if (explicitYKeys.length === 0) return null

    const cleanRows = data.map(row => {
      const next: Record<string, string | number> = {}
      const xVal = row[xKey]
      next[xKey] = typeof xVal === 'number' || typeof xVal === 'string' ? xVal : String(xVal ?? '')
      for (const yk of explicitYKeys) {
        const yVal = Number(row[yk])
        if (Number.isFinite(yVal)) next[yk] = yVal
      }
      return next
    })

    const series: DataChartSeries[] = explicitYKeys.map((key, idx) => ({
      key,
      label: key,
      color: GRAPH_PALETTE[idx % GRAPH_PALETTE.length]!,
    }))

    return {
      kind: 'chart',
      chartType: chartType ?? 'line',
      title: typeof obj.title === 'string' ? obj.title : undefined,
      xKey,
      series,
      data: cleanRows,
    }
  }

  return null
}

function appendMissingParamSliders(
  sliders: MathSlider[],
  rawTexts: string[],
  extraVars: ReadonlySet<string>,
): void {
  const have = new Set(sliders.map(s => s.name))
  for (const raw of rawTexts) {
    for (const param of extractMathParams(raw, extraVars)) {
      if (have.has(param)) continue
      have.add(param)
      sliders.push({
        name: param,
        value: 1,
        min: -5,
        max: 5,
        step: 0.1,
        label: param,
      })
    }
  }
}

function parseMathJson(obj: Record<string, unknown>): MathGraphSpec | null {
  const expressions: MathExpression[] = []
  const points: GraphPoint[] = []
  const sliders: MathSlider[] = []
  const integrals: MathIntegralRegion[] = []
  const tangents: MathTangentSpec[] = []
  const collectedRaws: string[] = []

  if (Array.isArray(obj.sliders)) {
    for (const s of obj.sliders) {
      if (!s || typeof s !== 'object') continue
      const row = s as Record<string, unknown>
      const rawName = typeof row.name === 'string' ? row.name.trim() : ''
      const name = rawName.toLowerCase()
      if (!name || !/^[a-z][a-z0-9_]*$/.test(name)) continue
      const min = Number.isFinite(Number(row.min)) ? Number(row.min) : -5
      const max = Number.isFinite(Number(row.max)) && Number(row.max) > min ? Number(row.max) : min + 10
      const valueRaw = Number.isFinite(Number(row.value)) ? Number(row.value) : (min + max) / 2
      const stepRaw = Number.isFinite(Number(row.step)) && Number(row.step) > 0 ? Number(row.step) : (max - min) / 100
      sliders.push({
        name,
        min,
        max,
        value: Math.min(max, Math.max(min, valueRaw)),
        step: stepRaw,
        label: typeof row.label === 'string' && row.label.trim() ? row.label.trim() : rawName,
      })
    }
  }

  const extraVars = new Set(sliders.map(s => s.name))

  const rawExprs: unknown[] = []
  if (Array.isArray(obj.expressions)) rawExprs.push(...obj.expressions)
  if (Array.isArray(obj.equations)) rawExprs.push(...obj.equations)
  if (Array.isArray(obj.functions)) rawExprs.push(...obj.functions)
  if (typeof obj.fn === 'string') rawExprs.push(obj.fn)
  if (typeof obj.equation === 'string') rawExprs.push(obj.equation)
  if (typeof obj.expr === 'string') rawExprs.push(obj.expr)

  rawExprs.forEach((entry, idx) => {
    const color = GRAPH_PALETTE[expressions.length % GRAPH_PALETTE.length]!
    if (typeof entry === 'string') {
      const pt = parsePointTuple(entry)
      if (pt) {
        points.push({ ...pt, color })
        return
      }
      const compiled = compileExpressionLine(entry, { extraVars })
      if (compiled) {
        collectedRaws.push(entry)
        expressions.push({
          id: `expr-${idx}`,
          raw: entry,
          label: entry.trim(),
          color,
          kind: compiled,
        })
      }
      return
    }

    if (entry && typeof entry === 'object') {
      const e = entry as Record<string, unknown>
      const entryColor = typeof e.color === 'string' && e.color.trim() ? e.color.trim() : color
      const domain = toDomainPair(e.domain ?? e.range ?? e.xDomain) ?? undefined
      const tDomain = toDomainPair(e.tDomain ?? e.thetaDomain) ?? undefined
      const dashed = Boolean(e.dashed)

      if (Array.isArray(e.parametric) && e.parametric.length === 2) {
        const xStr = String(e.parametric[0] ?? '')
        const yStr = String(e.parametric[1] ?? '')
        const xFn = compileMathExpr(xStr, extraVars)
        const yFn = compileMathExpr(yStr, extraVars)
        if (xFn && yFn) {
          const raw = `(${xStr}, ${yStr})`
          collectedRaws.push(xStr, yStr)
          expressions.push({
            id: `expr-${idx}`,
            raw,
            label: typeof e.label === 'string' && e.label.trim() ? e.label.trim() : raw,
            color: entryColor,
            dashed,
            kind: { type: 'parametric', xFn, yFn, tDomain: tDomain ?? [0, Math.PI * 2] },
          })
        }
        return
      }

      const raw =
        typeof e.fn === 'string'
          ? e.fn
          : typeof e.equation === 'string'
            ? e.equation
            : typeof e.expr === 'string'
              ? e.expr
              : typeof e.y === 'string'
                ? `y = ${e.y}`
                : typeof e.x === 'string'
                  ? `x = ${e.x}`
                  : typeof e.r === 'string'
                    ? `r = ${e.r}`
                    : ''
      if (!raw.trim()) return
      const compiled = compileExpressionLine(raw, { domain, tDomain, extraVars })
      if (compiled) {
        collectedRaws.push(raw)
        expressions.push({
          id: `expr-${idx}`,
          raw,
          label: typeof e.label === 'string' && e.label.trim() ? e.label.trim() : raw.trim(),
          color: entryColor,
          dashed,
          kind: compiled,
        })
      }
    }
  })

  if (Array.isArray(obj.points)) {
    obj.points.forEach((p, idx) => {
      if (Array.isArray(p) && p.length >= 2) {
        const x = Number(p[0])
        const y = Number(p[1])
        if (Number.isFinite(x) && Number.isFinite(y)) {
          points.push({
            x,
            y,
            label: `(${x}, ${y})`,
            color: GRAPH_PALETTE[(expressions.length + idx) % GRAPH_PALETTE.length]!,
          })
        }
      } else if (p && typeof p === 'object') {
        const pt = p as Record<string, unknown>
        const x = Number(pt.x)
        const y = Number(pt.y)
        if (Number.isFinite(x) && Number.isFinite(y)) {
          points.push({
            x,
            y,
            label: typeof pt.label === 'string' && pt.label.trim() ? pt.label.trim() : `(${x}, ${y})`,
            color:
              typeof pt.color === 'string' && pt.color.trim()
                ? pt.color.trim()
                : GRAPH_PALETTE[(expressions.length + idx) % GRAPH_PALETTE.length]!,
          })
        }
      }
    })
  }

  const rawIntegrals = Array.isArray(obj.integrals)
    ? obj.integrals
    : obj.integral
      ? [obj.integral]
      : []
  rawIntegrals.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return
    const item = entry as Record<string, unknown>
    const fnStr = typeof item.fn === 'string' ? item.fn.replace(/^y\s*=\s*/i, '').trim() : ''
    const fn2Str = typeof item.fn2 === 'string' ? item.fn2.replace(/^y\s*=\s*/i, '').trim() : ''
    const from = typeof item.from === 'string' ? evalConstExpr(item.from, extraVars) : Number(item.from)
    const to = typeof item.to === 'string' ? evalConstExpr(item.to, extraVars) : Number(item.to)
    if (!fnStr || !Number.isFinite(from) || !Number.isFinite(to)) return
    const lo = Math.min(from!, to!)
    const hi = Math.max(from!, to!)
    if (lo >= hi) return
    const fn = compileMathExpr(fnStr, extraVars)
    if (!fn) return
    const fn2 = fn2Str ? compileMathExpr(fn2Str, extraVars) ?? undefined : undefined
    collectedRaws.push(fnStr)
    if (fn2Str) collectedRaws.push(fn2Str)
    integrals.push({
      id: `int-${idx}`,
      fn,
      fn2,
      from: lo,
      to: hi,
      raw: fnStr,
      label: typeof item.label === 'string' && item.label.trim()
        ? item.label.trim()
        : fn2
          ? `∫[${lo}, ${hi}] (${fnStr} − ${fn2Str}) dx`
          : `∫[${lo}, ${hi}] (${fnStr}) dx`,
      color: typeof item.color === 'string' && item.color.trim()
        ? item.color.trim()
        : GRAPH_PALETTE[idx % GRAPH_PALETTE.length]!,
    })
  })

  const rawTangents = Array.isArray(obj.tangents)
    ? obj.tangents
    : obj.tangent
      ? [obj.tangent]
      : []
  rawTangents.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return
    const item = entry as Record<string, unknown>
    const fnStr = typeof item.fn === 'string' ? item.fn.replace(/^y\s*=\s*/i, '').trim() : ''
    const at = typeof item.at === 'string' ? evalConstExpr(item.at, extraVars) : Number(item.at)
    if (!fnStr || !Number.isFinite(at)) return
    const fn = compileMathExpr(fnStr, extraVars)
    if (!fn) return
    collectedRaws.push(fnStr)
    tangents.push({
      id: `tan-${idx}`,
      fn,
      at: at!,
      raw: fnStr,
      label: typeof item.label === 'string' && item.label.trim()
        ? item.label.trim()
        : `Tangent to ${fnStr} at x = ${at}`,
      color: typeof item.color === 'string' && item.color.trim()
        ? item.color.trim()
        : GRAPH_PALETTE[(expressions.length + idx) % GRAPH_PALETTE.length]!,
    })
  })

  let slopeField: MathSlopeField | undefined
  if (typeof obj.slopeField === 'string') {
    const cleaned = obj.slopeField.replace(/^(?:dy\s*\/\s*dx|y')\s*=\s*/i, '').trim()
    const fn = compileMathExpr(cleaned, extraVars)
    if (fn) {
      collectedRaws.push(cleaned)
      slopeField = { fn, raw: cleaned, label: `dy/dx = ${cleaned}`, color: '#64748b' }
    }
  } else if (obj.slopeField && typeof obj.slopeField === 'object') {
    const sf = obj.slopeField as Record<string, unknown>
    const cleaned = typeof sf.fn === 'string' ? sf.fn.replace(/^(?:dy\s*\/\s*dx|y')\s*=\s*/i, '').trim() : ''
    const fn = cleaned ? compileMathExpr(cleaned, extraVars) : null
    if (fn) {
      collectedRaws.push(cleaned)
      slopeField = {
        fn,
        raw: cleaned,
        label: typeof sf.label === 'string' && sf.label.trim() ? sf.label.trim() : `dy/dx = ${cleaned}`,
        color: typeof sf.color === 'string' && sf.color.trim() ? sf.color.trim() : '#64748b',
      }
    }
  }

  let vectorField: MathVectorField | undefined
  if (Array.isArray(obj.vectorField) && obj.vectorField.length === 2) {
    const fxStr = String(obj.vectorField[0] ?? '')
    const fyStr = String(obj.vectorField[1] ?? '')
    const fx = compileMathExpr(fxStr, extraVars)
    const fy = compileMathExpr(fyStr, extraVars)
    if (fx && fy) {
      collectedRaws.push(fxStr, fyStr)
      vectorField = { fx, fy, raw: `(${fxStr}, ${fyStr})`, label: `F = (${fxStr}, ${fyStr})`, color: '#0891b2' }
    }
  } else if (obj.vectorField && typeof obj.vectorField === 'object') {
    const vf = obj.vectorField as Record<string, unknown>
    const fxStr = typeof vf.fx === 'string' ? vf.fx : ''
    const fyStr = typeof vf.fy === 'string' ? vf.fy : ''
    const fx = fxStr ? compileMathExpr(fxStr, extraVars) : null
    const fy = fyStr ? compileMathExpr(fyStr, extraVars) : null
    if (fx && fy) {
      collectedRaws.push(fxStr, fyStr)
      vectorField = {
        fx,
        fy,
        raw: `(${fxStr}, ${fyStr})`,
        label: typeof vf.label === 'string' && vf.label.trim() ? vf.label.trim() : `F = (${fxStr}, ${fyStr})`,
        color: typeof vf.color === 'string' && vf.color.trim() ? vf.color.trim() : '#0891b2',
      }
    }
  }

  if (
    expressions.length === 0 &&
    points.length === 0 &&
    integrals.length === 0 &&
    tangents.length === 0 &&
    !slopeField &&
    !vectorField
  ) {
    return null
  }

  appendMissingParamSliders(sliders, collectedRaws, extraVars)
  const sliderVars = Object.fromEntries(sliders.map(s => [s.name, s.value]))

  const explicitX = toDomainPair(obj.xDomain ?? obj.xlim ?? obj.domain)
  const explicitY = toDomainPair(obj.yDomain ?? obj.ylim ?? obj.range)
  const autoWindow = !explicitX && !explicitY ? estimateImplicitDomain(expressions, sliderVars) : null
  const xDomain: [number, number] = explicitX ?? autoWindow ?? [-5, 5]
  const yDomain: [number, number] = explicitY ?? autoWindow ?? [-5, 5]
  const hasPolar = expressions.some(e => e.kind.type === 'polar')

  return {
    kind: 'math',
    title: typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : undefined,
    xDomain,
    yDomain,
    hasExplicitDomain: Boolean(explicitX || explicitY),
    equalAspect: obj.equalAspect !== false,
    grid: obj.grid !== false,
    polarGrid: typeof obj.polarGrid === 'boolean' ? obj.polarGrid : hasPolar,
    expressions,
    points,
    sliders,
    integrals,
    tangents,
    slopeField,
    vectorField,
  }
}

export function parseGraphSpec(code: string): GraphSpec | null {
  const trimmed = code.trim()
  if (!trimmed) return null

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
      const obj = parsed as Record<string, unknown>
      return parseMathJson(obj) ?? parseDataChartJson(obj)
    } catch {
      return null
    }
  }

  // Plain text equations / sliders / fields / points, one per line.
  const lines = trimmed
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0 && !l.startsWith('#') && !l.startsWith('//'))

  if (lines.length === 0) return null

  let title: string | undefined
  let polarOverride: boolean | undefined
  const sliders: MathSlider[] = []
  const remainingLines: string[] = []

  // Pass 1: extract metadata and slider declarations so all slider vars are registered before compiling expressions.
  for (const line of lines) {
    const titleMatch = /^title\s*:\s*(.+)$/i.exec(line)
    if (titleMatch) {
      title = titleMatch[1]!.trim()
      continue
    }
    const polarMatch = /^(?:polar|polarGrid)\s*:\s*(true|false)$/i.exec(line)
    if (polarMatch) {
      polarOverride = polarMatch[1]!.toLowerCase() === 'true'
      continue
    }
    const slider = parseSliderLine(line)
    if (slider) {
      sliders.push(slider)
      continue
    }
    remainingLines.push(line)
  }

  const extraVars = new Set(sliders.map(s => s.name))
  const expressions: MathExpression[] = []
  const points: GraphPoint[] = []
  const integrals: MathIntegralRegion[] = []
  const tangents: MathTangentSpec[] = []
  let slopeField: MathSlopeField | undefined
  let vectorField: MathVectorField | undefined
  const collectedRaws: string[] = []

  remainingLines.forEach((line, idx) => {
    const sf = parseSlopeFieldLine(line, extraVars)
    if (sf) {
      slopeField = sf
      collectedRaws.push(sf.raw)
      return
    }
    const vf = parseVectorFieldLine(line, extraVars)
    if (vf) {
      vectorField = vf
      collectedRaws.push(vf.raw)
      return
    }
    const intRegion = parseIntegralLine(line, GRAPH_PALETTE[expressions.length % GRAPH_PALETTE.length]!, idx, extraVars)
    if (intRegion) {
      integrals.push(intRegion)
      collectedRaws.push(intRegion.raw)
      return
    }
    const tanSpec = parseTangentLine(line, GRAPH_PALETTE[(expressions.length + tangents.length) % GRAPH_PALETTE.length]!, idx, extraVars)
    if (tanSpec) {
      tangents.push(tanSpec)
      collectedRaws.push(tanSpec.raw)
      return
    }
    const pt = parsePointTuple(line)
    if (pt) {
      points.push({
        ...pt,
        color: GRAPH_PALETTE[(expressions.length + points.length) % GRAPH_PALETTE.length]!,
      })
      return
    }
    const compiled = compileExpressionLine(line, { extraVars })
    if (compiled) {
      collectedRaws.push(line)
      expressions.push({
        id: `line-${idx}`,
        raw: line,
        label: line,
        color: GRAPH_PALETTE[expressions.length % GRAPH_PALETTE.length]!,
        kind: compiled,
      })
    }
  })

  if (
    expressions.length === 0 &&
    points.length === 0 &&
    integrals.length === 0 &&
    tangents.length === 0 &&
    !slopeField &&
    !vectorField
  ) {
    return null
  }

  appendMissingParamSliders(sliders, collectedRaws, extraVars)
  const sliderVars = Object.fromEntries(sliders.map(s => [s.name, s.value]))

  const autoWindow = estimateImplicitDomain(expressions, sliderVars)
  const domain: [number, number] = autoWindow ?? [-5, 5]
  const hasPolar = expressions.some(e => e.kind.type === 'polar')

  return {
    kind: 'math',
    title,
    xDomain: domain,
    yDomain: domain,
    hasExplicitDomain: false,
    equalAspect: true,
    grid: true,
    polarGrid: polarOverride ?? hasPolar,
    expressions,
    points,
    sliders,
    integrals,
    tangents,
    slopeField,
    vectorField,
  }
}

/** Central-difference numerical derivative df/dx at `x`. */
export function numericalDerivative(fn: (x: number) => number, x: number, h = 1e-5): number {
  const yp = fn(x + h)
  const ym = fn(x - h)
  if (!Number.isFinite(yp) || !Number.isFinite(ym)) return NaN
  return (yp - ym) / (2 * h)
}

/** Composite Simpson's rule numerical definite integral on `[a, b]`. */
export function simpsonIntegral(fn: (x: number) => number, a: number, b: number, n = 120): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return 0
  const steps = n % 2 === 0 ? n : n + 1
  const h = (b - a) / steps
  let sum = fn(a) + fn(b)
  if (!Number.isFinite(sum)) return NaN
  for (let i = 1; i < steps; i++) {
    const val = fn(a + i * h)
    if (!Number.isFinite(val)) return NaN
    sum += (i % 2 === 0 ? 2 : 4) * val
  }
  return (sum * h) / 3
}

function refineRoot(fn: (x: number) => number, x0: number, x1: number): number | null {
  let lo = x0
  let hi = x1
  let vlo = fn(lo)
  let vhi = fn(hi)
  if (!Number.isFinite(vlo) || !Number.isFinite(vhi)) return null
  if (Math.abs(vlo) < 1e-12) return lo
  if (Math.abs(vhi) < 1e-12) return hi
  if (vlo * vhi > 0) return null
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    const vmid = fn(mid)
    if (!Number.isFinite(vmid)) return null
    if (Math.abs(vmid) < 1e-12) return mid
    if (vlo * vmid <= 0) {
      hi = mid
      vhi = vmid
    } else {
      lo = mid
      vlo = vmid
    }
  }
  return (lo + hi) / 2
}

/**
 * Automatically finds roots, local extrema, y-intercepts, and 2-curve intersections
 * for visible explicit functions inside the active viewport.
 */
export function detectKeyFeatures(
  expressions: MathExpression[],
  vp: { xMin: number; xMax: number; yMin: number; yMax: number },
  vars: Record<string, number>,
  hiddenIds: Set<string>,
): GraphKeyFeature[] {
  const features: GraphKeyFeature[] = []
  const explicitExprs = expressions.filter(
    (e): e is MathExpression & { kind: { type: 'explicit'; fn: CompiledMathExpr; domain?: [number, number] } } =>
      !hiddenIds.has(e.id) && e.kind.type === 'explicit',
  )
  if (explicitExprs.length === 0) return features

  const spanX = vp.xMax - vp.xMin
  const spanY = vp.yMax - vp.yMin
  const samples = 180
  const eps = Math.max(1e-6, spanX * 1e-4)

  const addFeature = (candidate: GraphKeyFeature) => {
    if (!Number.isFinite(candidate.x) || !Number.isFinite(candidate.y)) return
    if (candidate.y < vp.yMin - spanY * 0.05 || candidate.y > vp.yMax + spanY * 0.05) return
    const dup = features.some(
      f => f.kind === candidate.kind && Math.abs(f.x - candidate.x) < spanX * 0.015 && Math.abs(f.y - candidate.y) < spanY * 0.015,
    )
    if (!dup && features.length < 40) features.push(candidate)
  }

  for (const expr of explicitExprs) {
    const dom = expr.kind.domain
    const xStart = dom ? Math.max(vp.xMin, dom[0]) : vp.xMin
    const xEnd = dom ? Math.min(vp.xMax, dom[1]) : vp.xMax
    if (xStart >= xEnd) continue

    const evalAt = (x: number) => expr.kind.fn({ ...vars, x })
    const dx = (xEnd - xStart) / samples

    // y-intercept
    if (xStart <= 0 && xEnd >= 0) {
      const y0 = evalAt(0)
      if (Number.isFinite(y0)) {
        addFeature({ kind: 'yintercept', x: 0, y: y0, label: 'y-intercept', color: expr.color })
      }
    }

    let prevX = xStart
    let prevY = evalAt(prevX)
    let prevSlope = numericalDerivative(evalAt, prevX, eps)

    for (let i = 1; i <= samples; i++) {
      const x = xStart + i * dx
      const y = evalAt(x)
      const slope = numericalDerivative(evalAt, x, eps)

      if (Number.isFinite(prevY) && Number.isFinite(y) && Math.abs(y - prevY) < spanY * 0.8) {
        // Root crossing
        if (prevY === 0 || y === 0 || (prevY < 0 && y > 0) || (prevY > 0 && y < 0)) {
          const rx = refineRoot(evalAt, prevX, x)
          if (rx !== null) {
            const ry = evalAt(rx)
            if (Math.abs(ry) < spanY * 0.05) {
              addFeature({ kind: 'root', x: rx, y: 0, label: 'Root', color: expr.color })
            }
          }
        }
        // Local extremum via derivative sign change or exact stationary sample
        if (Number.isFinite(slope) && Math.abs(slope) <= 1e-6) {
          const leftSlope = numericalDerivative(evalAt, x - dx * 0.4, eps)
          const rightSlope = numericalDerivative(evalAt, x + dx * 0.4, eps)
          if (Number.isFinite(leftSlope) && Number.isFinite(rightSlope) && leftSlope * rightSlope < 0) {
            const kind = leftSlope > 0 ? 'max' : 'min'
            addFeature({
              kind,
              x,
              y,
              label: kind === 'max' ? 'Local max' : 'Local min',
              color: expr.color,
            })
          }
        } else if (Number.isFinite(prevSlope) && Number.isFinite(slope) && prevSlope * slope < 0) {
          const ex = refineRoot(vx => numericalDerivative(evalAt, vx, eps), prevX, x)
          if (ex !== null) {
            const ey = evalAt(ex)
            const kind = prevSlope > 0 && slope < 0 ? 'max' : 'min'
            addFeature({
              kind,
              x: ex,
              y: ey,
              label: kind === 'max' ? 'Local max' : 'Local min',
              color: expr.color,
            })
          }
        }
      }

      prevX = x
      prevY = y
      prevSlope = slope
    }
  }

  // Pairwise curve intersections
  for (let a = 0; a < explicitExprs.length; a++) {
    for (let b = a + 1; b < explicitExprs.length; b++) {
      const ea = explicitExprs[a]!
      const eb = explicitExprs[b]!
      const xStart = Math.max(vp.xMin, ea.kind.domain?.[0] ?? vp.xMin, eb.kind.domain?.[0] ?? vp.xMin)
      const xEnd = Math.min(vp.xMax, ea.kind.domain?.[1] ?? vp.xMax, eb.kind.domain?.[1] ?? vp.xMax)
      if (xStart >= xEnd) continue

      const diffAt = (x: number) => ea.kind.fn({ ...vars, x }) - eb.kind.fn({ ...vars, x })
      const dx = (xEnd - xStart) / samples
      let prevX = xStart
      let prevD = diffAt(prevX)

      for (let i = 1; i <= samples; i++) {
        const x = xStart + i * dx
        const d = diffAt(x)
        if (Number.isFinite(prevD) && Number.isFinite(d) && Math.abs(d - prevD) < spanY * 0.8) {
          if (prevD === 0 || d === 0 || (prevD < 0 && d > 0) || (prevD > 0 && d < 0)) {
            const ix = refineRoot(diffAt, prevX, x)
            if (ix !== null) {
              const iy = ea.kind.fn({ ...vars, x: ix })
              const checkY = eb.kind.fn({ ...vars, x: ix })
              if (Number.isFinite(iy) && Number.isFinite(checkY) && Math.abs(iy - checkY) < spanY * 0.05) {
                addFeature({
                  kind: 'intersection',
                  x: ix,
                  y: iy,
                  label: 'Intersection',
                  color: '#f59e0b',
                })
              }
            }
          }
        }
        prevX = x
        prevD = d
      }
    }
  }

  return features
}
