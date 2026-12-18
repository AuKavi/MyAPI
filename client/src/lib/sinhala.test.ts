import { afterEach, describe, expect, it } from 'vitest'
import {
  detectSinhalaLocal,
  extractSiToEnPromptPayload,
  isSinhalaToEnglishTranslationPrompt,
  parseGlossaryText,
  readSinhalaAutoReplyOverride,
  resolveSinhalaAutoReplyEnabled,
  writeSinhalaAutoReplyOverride,
} from './sinhala'

describe('Sinhala client detection & translation helpers', () => {
  afterEach(() => {
    try {
      localStorage.clear()
    } catch {
      // ignore in non-browser envs
    }
  })

  it('detects Sinhala Unicode locally and ignores pure English/code', () => {
    const si = detectSinhalaLocal('කරුණාකර මෙම ගණිත ගැටළුව විසඳන්න.')
    expect(si.isSinhala).toBe(true)
    expect(si.language).toBe('si')
    expect(si.script).toBe('Sinhala')
    expect(si.needsModelAssist).toBe(false)

    const en = detectSinhalaLocal('Explain how async/await works in `TypeScript` with https://example.com')
    expect(en.isSinhala).toBe(false)
    expect(en.language).toBe('other')
    expect(en.needsModelAssist).toBe(false)
  })

  it('flags romanized Singlish for model-assisted detection', () => {
    const singlish = detectSinhalaLocal('Kohomada machan ada podi udaw ekak karanna puluwanda?')
    expect(singlish.script).toBe('Latin')
    expect(singlish.needsModelAssist).toBe(true)
    expect(singlish.singlishHits).toBeGreaterThanOrEqual(3)
    expect(singlish.isSinhala).toBe(true)
  })

  it('recognizes Sinhala-to-English translate prompts without hijacking other languages', () => {
    expect(isSinhalaToEnglishTranslationPrompt('Translate මම පාසල් යනවා to English')).toBe(true)
    expect(isSinhalaToEnglishTranslationPrompt('Translate from Sinhala to English: Kohomada oyaata?')).toBe(true)
    expect(extractSiToEnPromptPayload('Translate "මම ගෙදර යනවා" to English')).toBe('මම ගෙදර යනවා')

    expect(isSinhalaToEnglishTranslationPrompt('Translate Bonjour tout le monde to English')).toBe(false)
    expect(isSinhalaToEnglishTranslationPrompt('Translate this paragraph from French into English')).toBe(false)
  })

  it('parses custom glossary lines cleanly and deduplicates', () => {
    const parsed = parseGlossaryText([
      '# comment line',
      'සමීකරණය = equation',
      'ප්‍රතික්‍රියාව -> chemical reaction',
      'සමීකරණය => duplicate ignored',
      'බලය : force',
    ].join('\n'))

    expect(parsed).toEqual([
      { term: 'සමීකරණය', translation: 'equation' },
      { term: 'ප්‍රතික්‍රියාව', translation: 'chemical reaction' },
      { term: 'බලය', translation: 'force' },
    ])
  })

  it('resolves global setting + per-workspace override with default OFF behavior', () => {
    expect(resolveSinhalaAutoReplyEnabled(false, 'inherit')).toBe(false)
    expect(resolveSinhalaAutoReplyEnabled(true, 'inherit')).toBe(true)
    expect(resolveSinhalaAutoReplyEnabled(false, 'on')).toBe(true)
    expect(resolveSinhalaAutoReplyEnabled(true, 'off')).toBe(false)

    if (typeof localStorage !== 'undefined') {
      expect(readSinhalaAutoReplyOverride('playground')).toBe('inherit')
      writeSinhalaAutoReplyOverride('playground', 'on')
      expect(readSinhalaAutoReplyOverride('playground')).toBe('on')
      expect(readSinhalaAutoReplyOverride('school')).toBe('inherit')
    }
  })
})
