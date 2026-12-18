import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nProvider } from '@/i18n'
import { Markdown } from './markdown'

const require = createRequire(import.meta.url)

function renderMarkdown(source: string): string {
  return renderToStaticMarkup(
    <I18nProvider>
      <Markdown>{source}</Markdown>
    </I18nProvider>,
  )
}

describe('Markdown math rendering', () => {
  it('renders \\[...\\] display math and \\(...\\) inline math with KaTeX', () => {
    const html = renderMarkdown([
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
    ].join('\n'))

    expect(html).toContain('class="katex-display"')
    expect(html).toContain('class="katex"')
    expect(html).toContain('class="katex-html"')
    expect(html).not.toContain('((0,0))')
    expect(html.replace(/<annotation[^>]*>[\s\S]*?<\/annotation>/g, '')).not.toContain('\\sqrt{4}')
  })

  it('renders standard $...$, $$...$$, and ```math blocks with KaTeX', () => {
    const inlineHtml = renderMarkdown('Intercepts: $(\\pm 2, 0)$ and $(0, \\pm 2)$.')
    expect(inlineHtml).toContain('class="katex"')
    expect(inlineHtml.replace(/<annotation[^>]*>[\s\S]*?<\/annotation>/g, '')).not.toContain('\\pm')

    const blockHtml = renderMarkdown('$$\ny = \\pm \\sqrt{4 - x^2}\n$$')
    expect(blockHtml).toContain('class="katex-display"')

    const fenceHtml = renderMarkdown('```math\n-2 \\le x \\le 2\n```')
    expect(fenceHtml).toContain('class="katex-display"')
  })

  it('keeps math delimiters inside code spans and fenced blocks literal', () => {
    const html = renderMarkdown('Use `\\(x^2\\)` in LaTeX:\n\n```tex\n\\[x^2 + y^2 = 4\\]\n```')
    expect(html).not.toContain('class="katex"')
    expect(html).toContain('\\(x^2\\)')
    expect(html).toContain('\\[x^2 + y^2 = 4\\]')
  })

  it('renders unlabeled preformatted blocks (e.g. ASCII graphs) without inline code pill styling', () => {
    const html = renderMarkdown('```\n  y\n  |\n0 +--- x\n```')
    expect(html).toContain('<pre ')
    expect(html).toContain('whitespace-pre')
    expect(html).not.toContain('px-1 py-0.5')
  })

  it('keeps numbered lists unbroken when list items contain \\[...\\] display math', () => {
    const html = renderMarkdown([
      '1. First item with \\[ x^2 + y^2 = 4 \\] inline.',
      '2. Second item with \\(-3\\) to \\(3\\).',
      '3. Third item.',
    ].join('\n'))
    expect(html.match(/<ol\b/g)?.length).toBe(1)
    expect(html.match(/<li\b/g)?.length).toBe(3)
  })

  it('renders ```graph code blocks as interactive GraphBlock widgets', () => {
    const html = renderMarkdown('```graph\nx^2 + y^2 = 4\n```')
    expect(html).toContain('data-testid="graph-block"')
    expect(html).toContain('x^2 + y^2 = 4')
  })

  it('matches katex.min.css selectors to rehype-katex output for \\neq and \\boxed', () => {
    const html = renderMarkdown('Assume $a \\neq 0$.\n\n$$\n\\boxed{x = \\pm \\sqrt{b^2 - \\frac{t^2}{a^2}}}\n$$')
    const katexCss = readFileSync(require.resolve('katex/dist/katex.min.css'), 'utf8')

    // Keep client KaTeX CSS aligned with rehype-katex's KaTeX version so overlap
    // (rlap/thinbox/inner) and stretchy box (stretchy/fbox) rules actually match.
    if (html.includes('stretchy fbox')) {
      expect(katexCss).toContain('.katex .stretchy')
    } else {
      expect(html).toContain('katex-stretchy fbox')
      expect(katexCss).toContain('.katex .katex-stretchy')
    }

    if (html.includes('class="thinbox"')) {
      expect(katexCss).toContain('.katex .thinbox')
      expect(katexCss).toContain('.rlap>.inner')
    } else {
      expect(html).toContain('class="katex-thinbox"')
      expect(katexCss).toContain('.katex .katex-thinbox')
      expect(katexCss).toContain('.rlap>.katex-inner')
    }
  })

  it('renders chemistry equations via mhchem, custom STEM macros, and align* blocks', () => {
    const chemHtml = renderMarkdown('Combustion: \\ce{CH4 + 2O2 -> CO2 + 2H2O} at \\pu{298 K}.')
    expect(chemHtml).toContain('class="katex"')
    expect(chemHtml.replace(/<annotation[^>]*>[\s\S]*?<\/annotation>/g, '')).not.toContain('\\ce')

    const macroHtml = renderMarkdown('Evaluate $\\int_{\\R} f(x)\\,\\dx$.')
    expect(macroHtml).toContain('class="katex"')
    expect(macroHtml.replace(/<annotation[^>]*>[\s\S]*?<\/annotation>/g, '')).not.toContain('\\dx')

    const alignHtml = renderMarkdown('\\begin{align*}\na &= b \\\\\nc &= d\n\\end{align*}')
    expect(alignHtml).toContain('class="katex-display"')
  })
})
