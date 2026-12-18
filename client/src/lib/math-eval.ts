// Safe recursive-descent math expression parser and evaluator (no eval / new Function).
// Supports standard arithmetic, exponentiation, implicit multiplication (2x, 2(x+1),
// (x-1)(x+1)), factorial (!), comparisons & ternary/piecewise conditionals,
// common LaTeX/Unicode operators, constants (pi, e, tau, phi), scalar parameters,
// and math functions.

export type CompiledMathExpr = (vars: Record<string, number>) => number

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'cmp'; value: '<' | '<=' | '>' | '>=' | '==' | '!=' }
  | { type: 'bang' }
  | { type: 'qmark' }
  | { type: 'colon' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' }

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  tau: Math.PI * 2,
  e: Math.E,
  phi: (1 + Math.sqrt(5)) / 2,
  infinity: Infinity,
  inf: Infinity,
}

function factorial(n: number): number {
  if (!Number.isFinite(n) || n < 0 || n > 170) return NaN
  const int = Math.round(n)
  if (Math.abs(n - int) > 1e-9) return NaN
  let res = 1
  for (let i = 2; i <= int; i++) res *= i
  return res
}

function ncr(n: number, r: number): number {
  const ni = Math.round(n)
  const ri = Math.round(r)
  if (Math.abs(n - ni) > 1e-9 || Math.abs(r - ri) > 1e-9 || ni < 0 || ri < 0 || ri > ni) return NaN
  const k = Math.min(ri, ni - ri)
  let res = 1
  for (let i = 1; i <= k; i++) {
    res = (res * (ni - k + i)) / i
  }
  return res
}

function npr(n: number, r: number): number {
  const ni = Math.round(n)
  const ri = Math.round(r)
  if (Math.abs(n - ni) > 1e-9 || Math.abs(r - ri) > 1e-9 || ni < 0 || ri < 0 || ri > ni) return NaN
  let res = 1
  for (let i = 0; i < ri; i++) res *= ni - i
  return res
}

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  csc: x => 1 / Math.sin(x),
  sec: x => 1 / Math.cos(x),
  cot: x => 1 / Math.tan(x),
  asin: Math.asin,
  arcsin: Math.asin,
  acos: Math.acos,
  arccos: Math.acos,
  atan: Math.atan,
  arctan: Math.atan,
  atan2: Math.atan2,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  asinh: Math.asinh,
  arcsinh: Math.asinh,
  acosh: Math.acosh,
  arccosh: Math.acosh,
  atanh: Math.atanh,
  arctanh: Math.atanh,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  sign: Math.sign,
  sgn: Math.sign,
  ln: Math.log,
  log: (x, base) => (base !== undefined ? Math.log(x) / Math.log(base) : Math.log10(x)),
  log10: Math.log10,
  log2: Math.log2,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  mod: (a, b) => a % b,
  hypot: Math.hypot,
  clamp: (x, lo, hi) => Math.min(hi, Math.max(lo, x)),
  step: x => (x >= 0 ? 1 : 0),
  heaviside: x => (x >= 0 ? 1 : 0),
  rect: x => (Math.abs(x) <= 0.5 ? 1 : 0),
  sinc: x => (Math.abs(x) < 1e-12 ? 1 : Math.sin(x) / x),
  fact: factorial,
  ncr,
  npr,
  ifelse: (cond, a, b) => (cond ? a : b),
  piecewise: (...args: number[]) => {
    for (let i = 0; i + 1 < args.length; i += 2) {
      if (args[i]) return args[i + 1]!
    }
    return args.length % 2 === 1 ? args[args.length - 1]! : NaN
  },
}

const CORE_VARS = new Set(['x', 'y', 't', 'r', 'theta'])
const SINGLE_CHAR_PARAM_VARS = new Set(['a', 'b', 'c', 'd', 'k', 'm', 'n', 'p', 'q', 's', 'u', 'v', 'w', 'z'])
const SINGLE_CHAR_SPLIT_VARS = new Set(['x', 'y', 't', 'r'])

function replaceBracedMacro(input: string, macro: string, onArgs: (args: string[]) => string, argCount: number): string {
  let out = ''
  let i = 0
  const needle = `\\${macro}`
  while (i < input.length) {
    if (input.startsWith(needle, i) && !/[a-zA-Z]/.test(input[i + needle.length] ?? '')) {
      let pos = i + needle.length
      const args: string[] = []
      let ok = true
      for (let a = 0; a < argCount; a++) {
        while (pos < input.length && /\s/.test(input[pos]!)) pos++
        if (input[pos] !== '{') {
          ok = false
          break
        }
        let depth = 0
        const start = pos + 1
        while (pos < input.length) {
          if (input[pos] === '{') depth++
          else if (input[pos] === '}') {
            depth--
            if (depth === 0) break
          }
          pos++
        }
        if (depth !== 0) {
          ok = false
          break
        }
        args.push(input.slice(start, pos))
        pos++
      }
      if (ok) {
        out += onArgs(args)
        i = pos
        continue
      }
    }
    out += input[i]
    i++
  }
  return out
}

export function normalizeMathExpressionText(raw: string): string {
  let s = raw.trim()
  // Normalize Unicode math characters.
  s = s
    .replace(/\u2212/g, '-')
    .replace(/[×·⋅]/g, '*')
    .replace(/÷/g, '/')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/π/g, ' pi ')
    .replace(/θ/g, ' theta ')
    .replace(/τ/g, ' tau ')
    .replace(/φ/g, ' phi ')
    .replace(/√\s*\(/g, 'sqrt(')
    .replace(/√\s*([A-Za-z0-9_.]+)/g, 'sqrt($1)')
    .replace(/\*\*/g, '^')

  // Basic LaTeX cleanup if a model puts LaTeX inside a ```graph block.
  s = s
    .replace(/\\left\s*([([{|])/g, '$1')
    .replace(/\\right\s*([)\]}|])/g, '$1')
    .replace(/\\cdot\b|\\times\b/g, '*')
    .replace(/\\div\b/g, '/')
    .replace(/\\leq\b|\\le\b/g, '<=')
    .replace(/\\geq\b|\\ge\b/g, '>=')
    .replace(/\\neq\b|\\ne\b/g, '!=')
    .replace(/\\pi\b/g, ' pi ')
    .replace(/\\theta\b/g, ' theta ')
    .replace(/\\tau\b/g, ' tau ')
    .replace(/\\phi\b|\\varphi\b/g, ' phi ')

  // Expand \frac{a}{b} and \sqrt{a} iteratively to handle nesting.
  for (let pass = 0; pass < 4; pass++) {
    const next = replaceBracedMacro(
      replaceBracedMacro(s, 'frac', ([a, b]) => `((${a})/(${b}))`, 2),
      'sqrt',
      ([a]) => `sqrt(${a})`,
      1,
    )
    if (next === s) break
    s = next
  }

  s = s
    .replace(/\\(arcsinh|arccosh|arctanh|asinh|acosh|atanh|arcsin|arccos|arctan|sinh|cosh|tanh|asin|acos|atan|sin|cos|tan|csc|sec|cot|ln|log10|log2|log|exp|abs|sqrt|cbrt|floor|ceil|round|sinc|hypot)\b/g, '$1')
    .replace(/\^\{([^}]*)\}/g, '^($1)')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')

  return s
}

function tokenize(expr: string, extraVars?: ReadonlySet<string>): Token[] | null {
  const rawTokens: Token[] = []
  let i = 0
  while (i < expr.length) {
    const ch = expr[i]!
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (/[0-9.]/.test(ch)) {
      const m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(expr.slice(i))
      if (!m) return null
      const val = Number(m[0])
      if (!Number.isFinite(val)) return null
      rawTokens.push({ type: 'number', value: val })
      i += m[0].length
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(expr.slice(i))!
      const ident = m[0].toLowerCase()
      const isDeclaredExtra = extraVars?.has(ident) ?? false
      if (
        !isDeclaredExtra &&
        !(ident in FUNCTIONS) &&
        !(ident in CONSTANTS) &&
        ident !== 'theta' &&
        ident.length > 1 &&
        [...ident].every(c => SINGLE_CHAR_SPLIT_VARS.has(c) || (extraVars?.has(c) ?? false))
      ) {
        // Split implicit products like "xy" or "ax" (when 'a' is declared) into individual tokens
        for (const c of ident) {
          rawTokens.push({ type: 'ident', value: c })
        }
      } else {
        rawTokens.push({ type: 'ident', value: ident })
      }
      i += m[0].length
      continue
    }
    if (expr.startsWith('<=', i) || expr.startsWith('>=', i) || expr.startsWith('==', i) || expr.startsWith('!=', i)) {
      rawTokens.push({ type: 'cmp', value: expr.slice(i, i + 2) as '<=' | '>=' | '==' | '!=' })
      i += 2
      continue
    }
    if (ch === '<' || ch === '>') {
      rawTokens.push({ type: 'cmp', value: ch })
      i++
      continue
    }
    if (ch === '!') {
      rawTokens.push({ type: 'bang' })
      i++
      continue
    }
    if (ch === '?') {
      rawTokens.push({ type: 'qmark' })
      i++
      continue
    }
    if (ch === ':') {
      rawTokens.push({ type: 'colon' })
      i++
      continue
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      rawTokens.push({ type: 'op', value: ch })
      i++
      continue
    }
    if (ch === '(') {
      rawTokens.push({ type: 'lparen' })
      i++
      continue
    }
    if (ch === ')') {
      rawTokens.push({ type: 'rparen' })
      i++
      continue
    }
    if (ch === ',') {
      rawTokens.push({ type: 'comma' })
      i++
      continue
    }
    return null
  }

  // Insert implicit multiplication tokens where mathematically implied.
  const out: Token[] = []
  for (let idx = 0; idx < rawTokens.length; idx++) {
    const prev = out[out.length - 1]
    const curr = rawTokens[idx]!
    if (prev) {
      const prevIsValue =
        prev.type === 'number' ||
        prev.type === 'rparen' ||
        prev.type === 'bang' ||
        (prev.type === 'ident' && !(prev.value in FUNCTIONS && curr.type === 'lparen'))
      const currStartsFactor =
        curr.type === 'number' || curr.type === 'ident' || curr.type === 'lparen'
      if (prevIsValue && currStartsFactor) {
        out.push({ type: 'op', value: '*' })
      }
    }
    out.push(curr)
  }
  return out
}

type Node =
  | { kind: 'num'; value: number }
  | { kind: 'var'; name: string }
  | { kind: 'unary'; op: '-'; arg: Node }
  | { kind: 'fact'; arg: Node }
  | { kind: 'bin'; op: '+' | '-' | '*' | '/' | '^'; left: Node; right: Node }
  | { kind: 'cmp'; op: '<' | '<=' | '>' | '>=' | '==' | '!='; left: Node; right: Node }
  | { kind: 'ternary'; cond: Node; thenNode: Node; elseNode: Node }
  | { kind: 'call'; fn: (...args: number[]) => number; args: Node[] }

function parseTokens(tokens: Token[], extraVars?: ReadonlySet<string>): Node | null {
  let pos = 0

  const peek = () => tokens[pos]
  const consume = () => tokens[pos++]

  function isAllowedVar(name: string): boolean {
    return CORE_VARS.has(name) || SINGLE_CHAR_PARAM_VARS.has(name) || (extraVars?.has(name) ?? false)
  }

  function parseTernary(): Node | null {
    const cond = parseComparison()
    if (!cond) return null
    if (peek()?.type === 'qmark') {
      consume()
      const thenNode = parseTernary()
      if (!thenNode || peek()?.type !== 'colon') return null
      consume()
      const elseNode = parseTernary()
      if (!elseNode) return null
      return { kind: 'ternary', cond, thenNode, elseNode }
    }
    return cond
  }

  function parseComparison(): Node | null {
    let left = parseAdditive()
    if (!left) return null
    while (true) {
      const t = peek()
      if (t?.type === 'cmp') {
        consume()
        const right = parseAdditive()
        if (!right) return null
        left = { kind: 'cmp', op: t.value, left, right }
      } else {
        break
      }
    }
    return left
  }

  function parseAdditive(): Node | null {
    let left = parseTerm()
    if (!left) return null
    while (true) {
      const t = peek()
      if (t?.type === 'op' && (t.value === '+' || t.value === '-')) {
        consume()
        const right = parseTerm()
        if (!right) return null
        left = { kind: 'bin', op: t.value, left, right }
      } else {
        break
      }
    }
    return left
  }

  function parseTerm(): Node | null {
    let left = parseUnary()
    if (!left) return null
    while (true) {
      const t = peek()
      if (t?.type === 'op' && (t.value === '*' || t.value === '/')) {
        consume()
        const right = parseUnary()
        if (!right) return null
        left = { kind: 'bin', op: t.value, left, right }
      } else {
        break
      }
    }
    return left
  }

  function parseUnary(): Node | null {
    const t = peek()
    if (t?.type === 'op' && (t.value === '+' || t.value === '-')) {
      consume()
      const arg = parseUnary()
      if (!arg) return null
      return t.value === '+' ? arg : { kind: 'unary', op: '-', arg }
    }
    return parsePower()
  }

  function parsePower(): Node | null {
    const left = parsePostfix()
    if (!left) return null
    const t = peek()
    if (t?.type === 'op' && t.value === '^') {
      consume()
      const right = parseUnary()
      if (!right) return null
      return { kind: 'bin', op: '^', left, right }
    }
    return left
  }

  function parsePostfix(): Node | null {
    let node = parsePrimary()
    if (!node) return null
    while (peek()?.type === 'bang') {
      consume()
      node = { kind: 'fact', arg: node }
    }
    return node
  }

  function parsePrimary(): Node | null {
    const t = peek()
    if (!t) return null
    if (t.type === 'number') {
      consume()
      return { kind: 'num', value: t.value }
    }
    if (t.type === 'ident') {
      consume()
      if (peek()?.type === 'lparen') {
        const fn = FUNCTIONS[t.value]
        if (!fn) return null
        consume() // '('
        const args: Node[] = []
        if (peek()?.type !== 'rparen') {
          while (true) {
            const arg = parseTernary()
            if (!arg) return null
            args.push(arg)
            if (peek()?.type === 'comma') {
              consume()
              continue
            }
            break
          }
        }
        if (peek()?.type !== 'rparen') return null
        consume() // ')'
        return { kind: 'call', fn, args }
      }
      if (t.value in CONSTANTS) {
        return { kind: 'num', value: CONSTANTS[t.value]! }
      }
      if (!isAllowedVar(t.value)) return null
      return { kind: 'var', name: t.value }
    }
    if (t.type === 'lparen') {
      consume()
      const inner = parseTernary()
      if (!inner || peek()?.type !== 'rparen') return null
      consume()
      return inner
    }
    return null
  }

  const root = parseTernary()
  if (!root || pos !== tokens.length) return null
  return root
}

function evalNode(node: Node, vars: Record<string, number>): number {
  switch (node.kind) {
    case 'num':
      return node.value
    case 'var':
      return vars[node.name] ?? NaN
    case 'unary':
      return -evalNode(node.arg, vars)
    case 'fact':
      return factorial(evalNode(node.arg, vars))
    case 'bin': {
      const a = evalNode(node.left, vars)
      const b = evalNode(node.right, vars)
      switch (node.op) {
        case '+':
          return a + b
        case '-':
          return a - b
        case '*':
          return a * b
        case '/':
          return a / b
        case '^':
          return Math.pow(a, b)
        default:
          return NaN
      }
    }
    case 'cmp': {
      const a = evalNode(node.left, vars)
      const b = evalNode(node.right, vars)
      if (Number.isNaN(a) || Number.isNaN(b)) return 0
      switch (node.op) {
        case '<':
          return a < b ? 1 : 0
        case '<=':
          return a <= b ? 1 : 0
        case '>':
          return a > b ? 1 : 0
        case '>=':
          return a >= b ? 1 : 0
        case '==':
          return Math.abs(a - b) < 1e-12 ? 1 : 0
        case '!=':
          return Math.abs(a - b) >= 1e-12 ? 1 : 0
      }
      return NaN
    }
    case 'ternary': {
      const c = evalNode(node.cond, vars)
      return c ? evalNode(node.thenNode, vars) : evalNode(node.elseNode, vars)
    }
    case 'call': {
      const args = node.args.map(a => evalNode(a, vars))
      return node.fn(...args)
    }
  }
}

function toVarSet(extraVars?: ReadonlySet<string> | ReadonlyArray<string>): ReadonlySet<string> | undefined {
  if (!extraVars) return undefined
  if (extraVars instanceof Set) return extraVars
  return new Set(Array.from(extraVars, v => v.toLowerCase()))
}

export function compileMathExpr(
  raw: string,
  extraVars?: ReadonlySet<string> | ReadonlyArray<string>,
): CompiledMathExpr | null {
  const normalized = normalizeMathExpressionText(raw)
  if (!normalized) return null
  const extraSet = toVarSet(extraVars)
  const tokens = tokenize(normalized, extraSet)
  if (!tokens || tokens.length === 0) return null
  const ast = parseTokens(tokens, extraSet)
  if (!ast) return null
  return vars => evalNode(ast, vars)
}

export function exprUsesVar(
  raw: string,
  varName: string,
  extraVars?: ReadonlySet<string> | ReadonlyArray<string>,
): boolean {
  const normalized = normalizeMathExpressionText(raw)
  const extraSet = toVarSet(extraVars)
  const tokens = tokenize(normalized, extraSet)
  if (!tokens) return false
  const target = varName.toLowerCase()
  return tokens.some(t => t.type === 'ident' && t.value === target && !(t.value in FUNCTIONS) && !(t.value in CONSTANTS))
}

/** Extracts any non-coordinate parameter names referenced in an expression (e.g. a, b, k). */
export function extractMathParams(
  raw: string,
  extraVars?: ReadonlySet<string> | ReadonlyArray<string>,
): string[] {
  const normalized = normalizeMathExpressionText(raw)
  const extraSet = toVarSet(extraVars)
  const tokens = tokenize(normalized, extraSet)
  if (!tokens) return []
  const found: string[] = []
  const seen = new Set<string>()
  for (const t of tokens) {
    if (t.type !== 'ident') continue
    if (t.value in FUNCTIONS || t.value in CONSTANTS || CORE_VARS.has(t.value)) continue
    if (!SINGLE_CHAR_PARAM_VARS.has(t.value) && !(extraSet?.has(t.value) ?? false)) continue
    if (!seen.has(t.value)) {
      seen.add(t.value)
      found.push(t.value)
    }
  }
  return found
}
