function countPrecedingBackslashes(text: string, index: number): number {
  let count = 0
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) {
    count++
  }
  return count
}

function findClosingFence(
  text: string,
  start: number,
  fenceChar: '`' | '~',
  fenceLen: number,
): number {
  let pos = start
  while (pos < text.length) {
    const nl = text.indexOf('\n', pos)
    const lineEnd = nl === -1 ? text.length : nl
    const line = text.slice(pos, lineEnd)

    // CommonMark closing fence: up to 3 leading spaces, >= fenceLen of the
    // same fence char, followed only by optional spaces/tabs (and optional \r).
    const trimmedRight = line.replace(/\r$/, '')
    const match = /^ {0,3}(`+|~+)[ \t]*$/.exec(trimmedRight)
    if (match && match[1]![0] === fenceChar && match[1]!.length >= fenceLen) {
      return nl === -1 ? text.length : nl + 1
    }

    if (nl === -1) return text.length
    pos = nl + 1
  }
  return text.length
}

function findUnescapedDelimiter(
  text: string,
  from: number,
  delimiter: string,
  stopAtBlankLine: boolean,
): number {
  for (let i = from; i <= text.length - delimiter.length; i++) {
    if (stopAtBlankLine && text[i] === '\n') {
      const next = text[i + 1]
      if (next === '\n' || (next === '\r' && text[i + 2] === '\n')) {
        return -1
      }
    }
    if (text.startsWith(delimiter, i) && countPrecedingBackslashes(text, i) % 2 === 0) {
      return i
    }
  }
  return -1
}

function trimInlineMath(inner: string): string {
  // Trim plain surrounding spaces/tabs while preserving intentional `\ ` at the end.
  let result = inner.replace(/^[ \t]+/, '')
  while (result.length > 0 && (result.endsWith(' ') || result.endsWith('\t'))) {
    if (countPrecedingBackslashes(result, result.length - 1) % 2 === 1) break
    result = result.slice(0, -1)
  }
  return result
}

function continuationIndent(beforeOnLine: string): string {
  // Preserve blockquote prefixes (`> `) and list-item continuation indentation
  // (`1. `, `- `) so promoting `\[...\]` to `$$...$$` never terminates a list.
  const match = /^((?:[ \t]*>[ \t]*)*)([ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+|[ \t]+)/.exec(beforeOnLine)
  if (!match) return ''
  const quotePrefix = match[1] ?? ''
  const markerOrSpaces = match[2] ?? ''
  const isListMarker = /[*\-+\d]/.test(markerOrSpaces)
  if (isListMarker) {
    return `${quotePrefix}${' '.repeat(markerOrSpaces.length)}`
  }
  // Only carry pure leading spaces/tabs or blockquote prefix when nothing else precedes `\[`.
  if (beforeOnLine.trim().length === 0 || quotePrefix.length === beforeOnLine.length) {
    return `${quotePrefix}${markerOrSpaces}`
  }
  return quotePrefix
}

const MATH_ENV_NAMES = new Set([
  'align',
  'align*',
  'aligned',
  'alignedat',
  'equation',
  'equation*',
  'gather',
  'gather*',
  'gathered',
  'multline',
  'multline*',
  'split',
  'cases',
  'dcases',
  'rcases',
  'matrix',
  'pmatrix',
  'bmatrix',
  'Bmatrix',
  'vmatrix',
  'Vmatrix',
  'smallmatrix',
  'array',
  'subequations',
])

function isInsideInlineDollarOnLine(out: string): boolean {
  const lastNl = out.lastIndexOf('\n')
  const line = lastNl === -1 ? out : out.slice(lastNl + 1)
  let count = 0
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '$' && countPrecedingBackslashes(line, i) % 2 === 0) {
      if (line[i + 1] === '$') {
        i++
        continue
      }
      count++
    }
  }
  return count % 2 === 1
}

function findMatchingEndEnv(text: string, from: number, envName: string): number {
  const escaped = envName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const tokenRe = new RegExp(`\\\\(begin|end)\\{${escaped}\\}`, 'g')
  tokenRe.lastIndex = from
  let depth = 1
  let match: RegExpExecArray | null
  while ((match = tokenRe.exec(text)) !== null) {
    if (countPrecedingBackslashes(text, match.index) % 2 !== 0) continue
    if (match[1] === 'begin') depth++
    else depth--
    if (depth === 0) {
      return match.index + match[0].length
    }
  }
  return -1
}

function findBalancedBraceEnd(text: string, openBraceIdx: number): number {
  if (text[openBraceIdx] !== '{') return -1
  let depth = 0
  for (let i = openBraceIdx; i < text.length; i++) {
    if (text[i] === '\\') {
      i++
      continue
    }
    if (text[i] === '{') depth++
    else if (text[i] === '}') {
      depth--
      if (depth === 0) return i + 1
    }
  }
  return -1
}

function wrapDisplayBlock(out: string, markdown: string, inner: string, afterCloseIdx: number, trimSingleLine: boolean): string {
  const lastNl = out.lastIndexOf('\n')
  const beforeOnLine = lastNl === -1 ? out : out.slice(lastNl + 1)
  const nextNl = markdown.indexOf('\n', afterCloseIdx)
  const afterOnLine = markdown.slice(afterCloseIdx, nextNl === -1 ? markdown.length : nextNl)

  const needsLeadingNewline = beforeOnLine.trim().length > 0
  const needsTrailingNewline = afterOnLine.trim().length > 0
  const indent = continuationIndent(beforeOnLine)

  const normalizedInner = (trimSingleLine && !inner.includes('\n')
    ? inner.trim()
    : inner.replace(/^\r?\n/, '').replace(/\r?\n$/, '')
  )
    .split('\n')
    .map(line => (indent && line.length > 0 ? `${indent}${line}` : indent ? indent : line))
    .join('\n')

  const openPrefix = needsLeadingNewline ? `\n${indent}` : ''
  const closeSuffix = needsTrailingNewline ? `\n${indent}` : ''
  return `${openPrefix}$$\n${normalizedInner}\n${indent}$$${closeSuffix}`
}

/**
 * Normalizes LaTeX math delimiters (`\(...\)`, `\[...\]`), standalone math
 * environments (`\begin{align}...\end{align}`, `cases`, `matrix`, etc.), and
 * standalone mhchem commands (`\ce{...}`, `\pu{...}`) into `$...$` and
 * `$$...$$` so `remark-math` renders them, while leaving fenced code blocks,
 * inline code spans, existing math blocks, and escaped sequences untouched.
 */
export function normalizeMathDelimiters(markdown: string): string {
  if (
    !markdown.includes('\\(') &&
    !markdown.includes('\\[') &&
    !markdown.includes('\\begin{') &&
    !markdown.includes('\\ce{') &&
    !markdown.includes('\\pu{')
  ) {
    return markdown
  }

  let out = ''
  let i = 0

  while (i < markdown.length) {
    const atLineStart = i === 0 || markdown[i - 1] === '\n'

    // 1. Fenced code block (``` or ~~~ with 0–3 leading spaces).
    if (atLineStart) {
      const nl = markdown.indexOf('\n', i)
      const lineEnd = nl === -1 ? markdown.length : nl
      const line = markdown.slice(i, lineEnd).replace(/\r$/, '')
      const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
      if (fenceMatch) {
        const fence = fenceMatch[1]!
        const info = fenceMatch[2]!
        const fenceChar = fence[0] as '`' | '~'
        if (fenceChar === '~' || !info.includes('`')) {
          const blockStart = nl === -1 ? markdown.length : nl + 1
          const blockEnd = findClosingFence(markdown, blockStart, fenceChar, fence.length)
          out += markdown.slice(i, blockEnd)
          i = blockEnd
          continue
        }
      }
    }

    // 2. Inline code span (`...`, ``...``, etc.).
    if (markdown[i] === '`' && countPrecedingBackslashes(markdown, i) % 2 === 0) {
      let tickLen = 0
      while (markdown[i + tickLen] === '`') tickLen++

      let closeStart = -1
      let scan = i + tickLen
      while (scan < markdown.length) {
        if (markdown[scan] === '`') {
          let run = 0
          while (markdown[scan + run] === '`') run++
          if (run === tickLen) {
            closeStart = scan
            break
          }
          scan += run
        } else {
          scan++
        }
      }

      if (closeStart !== -1) {
        const closeEnd = closeStart + tickLen
        out += markdown.slice(i, closeEnd)
        i = closeEnd
        continue
      }
      out += markdown.slice(i, i + tickLen)
      i += tickLen
      continue
    }

    // 2b. Existing $$ ... $$ block — preserve verbatim so nested \begin{...} isn't double-wrapped.
    if (markdown.startsWith('$$', i) && countPrecedingBackslashes(markdown, i) % 2 === 0) {
      const closeIdx = findUnescapedDelimiter(markdown, i + 2, '$$', false)
      if (closeIdx !== -1) {
        out += markdown.slice(i, closeIdx + 2)
        i = closeIdx + 2
        continue
      }
    }

    // 3. Display math: \[ ... \] -> $$ ... $$ (flow math block).
    if (markdown.startsWith('\\[', i) && countPrecedingBackslashes(markdown, i) % 2 === 0) {
      const closeIdx = findUnescapedDelimiter(markdown, i + 2, '\\]', false)
      if (closeIdx !== -1) {
        const inner = markdown.slice(i + 2, closeIdx)
        if (inner.trim().length > 0) {
          out += wrapDisplayBlock(out, markdown, inner, closeIdx + 2, true)
          i = closeIdx + 2
          continue
        }
      }
    }

    // 4. Inline math: \( ... \) -> $ ... $
    if (markdown.startsWith('\\(', i) && countPrecedingBackslashes(markdown, i) % 2 === 0) {
      const closeIdx = findUnescapedDelimiter(markdown, i + 2, '\\)', true)
      if (closeIdx !== -1) {
        const inner = trimInlineMath(markdown.slice(i + 2, closeIdx))
        if (inner.length > 0) {
          out += `$${inner}$`
          i = closeIdx + 2
          continue
        }
      }
    }

    // 5. Bare LaTeX math environment: \begin{align}...\end{align}, \begin{cases}...\end{cases}, etc.
    if (
      markdown.startsWith('\\begin{', i) &&
      countPrecedingBackslashes(markdown, i) % 2 === 0 &&
      !isInsideInlineDollarOnLine(out)
    ) {
      const envMatch = /^\\begin\{([A-Za-z*]+)\}/.exec(markdown.slice(i))
      const envName = envMatch?.[1]
      if (envName && MATH_ENV_NAMES.has(envName)) {
        const blockEnd = findMatchingEndEnv(markdown, i + envMatch[0].length, envName)
        if (blockEnd !== -1) {
          const inner = markdown.slice(i, blockEnd)
          out += wrapDisplayBlock(out, markdown, inner, blockEnd, false)
          i = blockEnd
          continue
        }
      }
    }

    // 6. Bare mhchem \ce{...} / \pu{...} outside math mode -> $\ce{...}$ / $\pu{...}$
    if (
      (markdown.startsWith('\\ce{', i) || markdown.startsWith('\\pu{', i)) &&
      countPrecedingBackslashes(markdown, i) % 2 === 0 &&
      !isInsideInlineDollarOnLine(out)
    ) {
      const braceStart = i + 3
      const braceEnd = findBalancedBraceEnd(markdown, braceStart)
      if (braceEnd !== -1) {
        out += `$${markdown.slice(i, braceEnd)}$`
        i = braceEnd
        continue
      }
    }

    out += markdown[i]
    i++
  }

  return out
}
