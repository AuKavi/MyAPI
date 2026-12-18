import { describe, it, expect } from 'vitest'
import { normalizeMathDelimiters } from './math-markdown'

describe('normalizeMathDelimiters', () => {
  it('converts multi-line \\[...\\] and inline \\(...\\) including nested parens', () => {
    const input = [
      'The equation',
      '',
      '\\[',
      'x^2 + y^2 = 4',
      '\\]',
      '',
      'represents a circle centered at the origin \\((0,0)\\) with radius',
      '',
      '\\[',
      'r = \\sqrt{4} = 2.',
      '\\]',
    ].join('\n')

    expect(normalizeMathDelimiters(input)).toBe([
      'The equation',
      '',
      '$$',
      'x^2 + y^2 = 4',
      '$$',
      '',
      'represents a circle centered at the origin $(0,0)$ with radius',
      '',
      '$$',
      'r = \\sqrt{4} = 2.',
      '$$',
    ].join('\n'))
  })

  it('promotes single-line \\[...\\] to a multi-line $$ block', () => {
    expect(normalizeMathDelimiters('\\[ x^2 + y^2 = 4 \\]')).toBe('$$\nx^2 + y^2 = 4\n$$')
    expect(normalizeMathDelimiters('Consider \\[x^2 = 4\\] here.')).toBe('Consider \n$$\nx^2 = 4\n$$\n here.')
  })

  it('trims surrounding spaces inside \\(...\\) while preserving LaTeX trailing space', () => {
    expect(normalizeMathDelimiters('\\( x + 1 \\)')).toBe('$x + 1$')
    expect(normalizeMathDelimiters('\\( a\\  \\)')).toBe('$a\\ $')
  })

  it('leaves fenced code blocks and inline code spans untouched', () => {
    const input = [
      'Inline `\\(x^2\\)` and ``\\[y^2\\]`` stay literal.',
      '',
      '```latex',
      '\\[',
      'x^2 + y^2 = 4',
      '\\]',
      '\\(a + b\\)',
      '```',
      '',
      '~~~',
      '\\(tilde fence\\)',
      '~~~',
      '',
      'Outside \\(z\\).',
    ].join('\n')

    expect(normalizeMathDelimiters(input)).toBe([
      'Inline `\\(x^2\\)` and ``\\[y^2\\]`` stay literal.',
      '',
      '```latex',
      '\\[',
      'x^2 + y^2 = 4',
      '\\]',
      '\\(a + b\\)',
      '```',
      '',
      '~~~',
      '\\(tilde fence\\)',
      '~~~',
      '',
      'Outside $z$.',
    ].join('\n'))
  })

  it('respects escaped backslashes and LaTeX row spacing like \\\\[4pt]', () => {
    expect(normalizeMathDelimiters('Literal \\\\[a\\\\] and \\\\(b\\\\)')).toBe(
      'Literal \\\\[a\\\\] and \\\\(b\\\\)',
    )
    expect(normalizeMathDelimiters('\\[\n\\begin{aligned}\na &= 1 \\\\[4pt]\nb &= 2\n\\end{aligned}\n\\]')).toBe(
      '$$\n\\begin{aligned}\na &= 1 \\\\[4pt]\nb &= 2\n\\end{aligned}\n$$',
    )
  })

  it('does not transform unclosed delimiters during streaming or across blank lines', () => {
    expect(normalizeMathDelimiters('Streaming \\(x^2 + ')).toBe('Streaming \\(x^2 + ')
    expect(normalizeMathDelimiters('Streaming \\[\nx^2')).toBe('Streaming \\[\nx^2')
    expect(normalizeMathDelimiters('Unclosed \\(x\n\nLater \\)')).toBe('Unclosed \\(x\n\nLater \\)')
  })

  it('preserves list indentation when promoting \\[...\\] inside numbered list items', () => {
    const input = [
      '1. Enter the equation:',
      '   \\[ x^2 + y^2 = 4 \\]',
      '2. Split into \\[ y = \\pm \\sqrt{4 - x^2} \\] if needed.',
      '3. Check the result.',
    ].join('\n')

    expect(normalizeMathDelimiters(input)).toBe([
      '1. Enter the equation:',
      '   $$',
      '   x^2 + y^2 = 4',
      '   $$',
      '2. Split into ',
      '   $$',
      '   y = \\pm \\sqrt{4 - x^2}',
      '   $$',
      '    if needed.',
      '3. Check the result.',
    ].join('\n'))
  })

  it('auto-wraps standalone LaTeX environments like align* and cases while avoiding double wrapping', () => {
    const input = [
      'Solve the system:',
      '\\begin{cases}',
      'x + y = 3 \\\\',
      'x - y = 1',
      '\\end{cases}',
      '',
      '$$',
      '\\begin{aligned}',
      'x &= 2 \\\\',
      'y &= 1',
      '\\end{aligned}',
      '$$',
    ].join('\n')

    expect(normalizeMathDelimiters(input)).toBe([
      'Solve the system:',
      '$$',
      '\\begin{cases}',
      'x + y = 3 \\\\',
      'x - y = 1',
      '\\end{cases}',
      '$$',
      '',
      '$$',
      '\\begin{aligned}',
      'x &= 2 \\\\',
      'y &= 1',
      '\\end{aligned}',
      '$$',
    ].join('\n'))
  })

  it('auto-wraps bare \\ce{...} and \\pu{...} chemistry notations outside math and code spans', () => {
    expect(
      normalizeMathDelimiters('Reaction: \\ce{2H2 + O2 -> 2H2O} releases \\pu{-285.8 kJ/mol}.'),
    ).toBe('Reaction: $\\ce{2H2 + O2 -> 2H2O}$ releases $\\pu{-285.8 kJ/mol}$.')

    expect(
      normalizeMathDelimiters('Inside math $\\ce{H2O}$ and code `\\ce{CO2}` remain intact.'),
    ).toBe('Inside math $\\ce{H2O}$ and code `\\ce{CO2}` remain intact.')
  })
})
