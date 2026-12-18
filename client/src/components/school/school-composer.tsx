import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type Ref,
} from 'react'
import { ArrowUp, Calculator, Globe, Languages, Loader2, Paperclip, Plus, RotateCcw, ScanSearch, Wand2 } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import { DictationButton, type DictationButtonProps, type DictationPhase } from '@/components/playground/dictation-button'
import { DictationWave } from '@/components/playground/dictation-wave'
import { composerHeight, sendButtonInteractive } from '@/lib/composer-geometry'
import { appendDictation } from '@/lib/transcription'
import {
  createMathSegment,
  createTextSegment,
  normalizeSegments,
  parseTextToSegments,
  type ComposerSegment,
  type MathSymbolKey,
} from '@/lib/school'
import { MathFieldBox, type MathFieldHandle } from './math-field'
import { useI18n } from '@/i18n'

export interface SchoolComposerHandle {
  focus: () => void
  insertSymbol: (symbol: MathSymbolKey) => void
  insertText: (text: string, asMath?: boolean) => void
  appendDictation: (text: string) => void
}

export interface SchoolComposerProps {
  composerRef?: Ref<SchoolComposerHandle | null>
  segments: ComposerSegment[]
  onSegmentsChange: (segments: ComposerSegment[]) => void
  onPasteFiles: (files: File[]) => void
  placeholder: string
  hasContent: boolean
  loading: boolean
  onSend: () => void
  onAttach: () => void
  mathInputOpen: boolean
  onToggleMathInput: () => void
  calculatorOpen: boolean
  onToggleCalculator: () => void
  labels: { add: string; attach: string; send: string; sending: string }
  dictation: Pick<DictationButtonProps, 'onUnavailable' | 'model' | 'apiKey'>
  webSearch?: {
    enabled: boolean
    available: boolean
    label: string
    unavailableHint: string
    onToggle: (on: boolean) => void
  }
  scanMode?: {
    enabled: boolean
    label: string
    hint?: string
    onToggle: (on: boolean) => void
  }
  translateMode?: {
    enabled: boolean
    label: string
    hint?: string
    onToggle: (on: boolean) => void
  }
  enhance?: {
    enhancing: boolean
    canUndo?: boolean
    label: string
    enhancingLabel?: string
    undoLabel?: string
    onEnhance: () => void
    onUndo?: () => void
  }
}

export function SchoolComposer({
  composerRef,
  segments,
  onSegmentsChange,
  onPasteFiles,
  placeholder,
  hasContent,
  loading,
  onSend,
  onAttach,
  mathInputOpen,
  onToggleMathInput,
  calculatorOpen,
  onToggleCalculator,
  labels,
  dictation,
  webSearch,
  scanMode,
  translateMode,
  enhance,
}: SchoolComposerProps) {
  const { t } = useI18n()
  const [dictationPhase, setDictationPhase] = useState<DictationPhase>('idle')
  const [micStream, setMicStream] = useState<MediaStream | null>(null)
  const recording = dictationPhase === 'recording' && micStream !== null
  const interactive = sendButtonInteractive(hasContent, loading)

  const textRefs = useRef<Map<string, HTMLTextAreaElement | HTMLInputElement>>(new Map())
  const mathRefs = useRef<Map<string, MathFieldHandle>>(new Map())
  const activeFocusRef = useRef<{ type: 'text' | 'math'; id: string } | null>(null)
  const [pendingMathInsert, setPendingMathInsert] = useState<{
    id: string
    template: string
    emptyTemplate?: string
  } | null>(null)
  const [autoFocusMathId, setAutoFocusMathId] = useState<string | null>(null)

  const hasMathSegments = segments.some(seg => seg.type === 'math')
  const isSinglePlainText = segments.length === 1 && segments[0]?.type === 'text'

  // Reset single textarea height when cleared
  useEffect(() => {
    if (!isSinglePlainText) return
    const first = segments[0]
    if (!first || first.type !== 'text' || first.value !== '') return
    const el = textRefs.current.get(first.id)
    if (el && el.tagName === 'TEXTAREA') {
      el.style.height = 'auto'
    }
  }, [isSinglePlainText, segments])

  const focusTextSegment = (id: string, caret?: number) => {
    activeFocusRef.current = { type: 'text', id }
    requestAnimationFrame(() => {
      const el = textRefs.current.get(id)
      if (!el) return
      el.focus()
      const pos = caret ?? el.value.length
      el.setSelectionRange(pos, pos)
    })
  }

  const focusMathSegment = (id: string, edge?: 'start' | 'end') => {
    activeFocusRef.current = { type: 'math', id }
    requestAnimationFrame(() => {
      mathRefs.current.get(id)?.focus(edge)
    })
  }

  const focusLastSegment = () => {
    const last = segments[segments.length - 1]
    if (!last) return
    if (last.type === 'text') focusTextSegment(last.id, last.value.length)
    else focusMathSegment(last.id, 'end')
  }

  const splitTextWithMath = (
    textSegId: string,
    start: number,
    end: number,
    initialInsert?: { template: string; emptyTemplate?: string },
    initialLatex = '',
  ) => {
    const idx = segments.findIndex(s => s.id === textSegId)
    if (idx === -1) return
    const target = segments[idx]
    if (!target || target.type !== 'text') return

    const before = target.value.slice(0, start)
    const after = target.value.slice(end)
    const mathSeg = createMathSegment(initialLatex)
    const trailingSeg = createTextSegment(after)

    const replacement: ComposerSegment[] = []
    if (before.length > 0 || idx === 0) {
      replacement.push({ ...target, value: before })
    }
    replacement.push(mathSeg)
    replacement.push(trailingSeg)

    const next = normalizeSegments([
      ...segments.slice(0, idx),
      ...replacement,
      ...segments.slice(idx + 1),
    ])
    onSegmentsChange(next)
    activeFocusRef.current = { type: 'math', id: mathSeg.id }
    if (initialInsert) {
      setPendingMathInsert({ id: mathSeg.id, ...initialInsert })
    } else {
      setAutoFocusMathId(mathSeg.id)
      focusMathSegment(mathSeg.id, 'end')
    }
  }

  const insertPlainIntoText = (textSegId: string, start: number, end: number, inserted: string) => {
    const next = segments.map(seg => {
      if (seg.id !== textSegId || seg.type !== 'text') return seg
      return {
        ...seg,
        value: `${seg.value.slice(0, start)}${inserted}${seg.value.slice(end)}`,
      }
    })
    onSegmentsChange(next)
    focusTextSegment(textSegId, start + inserted.length)
  }

  const insertParsedSegmentsAtText = (textSegId: string, start: number, end: number, raw: string) => {
    const idx = segments.findIndex(s => s.id === textSegId)
    if (idx === -1) return
    const target = segments[idx]
    if (!target || target.type !== 'text') return

    const parsed = parseTextToSegments(raw)
    if (parsed.every(s => s.type === 'text')) {
      insertPlainIntoText(textSegId, start, end, raw)
      return
    }

    const before = target.value.slice(0, start)
    const after = target.value.slice(end)
    const next = normalizeSegments([
      ...segments.slice(0, idx),
      createTextSegment(before),
      ...parsed,
      createTextSegment(after),
      ...segments.slice(idx + 1),
    ])
    onSegmentsChange(next)
    const lastSeg = next[next.length - 1]
    if (lastSeg?.type === 'text') focusTextSegment(lastSeg.id, lastSeg.value.length)
  }

  useImperativeHandle(composerRef, () => ({
    focus() {
      const current = activeFocusRef.current
      if (current?.type === 'text' && textRefs.current.has(current.id)) {
        textRefs.current.get(current.id)?.focus()
        return
      }
      if (current?.type === 'math' && mathRefs.current.has(current.id)) {
        mathRefs.current.get(current.id)?.focus()
        return
      }
      focusLastSegment()
    },

    insertSymbol(symbol: MathSymbolKey) {
      const active = activeFocusRef.current
      if (active?.type === 'math') {
        const handle = mathRefs.current.get(active.id)
        if (handle) {
          handle.insertTemplate(symbol.mathlive, symbol.emptyMathlive)
          return
        }
      }

      // Resolve target text segment
      let targetText = active?.type === 'text'
        ? segments.find(s => s.id === active.id && s.type === 'text')
        : undefined
      if (!targetText) {
        targetText = [...segments].reverse().find(s => s.type === 'text')
      }

      if (!targetText || targetText.type !== 'text') {
        // Fallback: append a math segment at the end
        const mathSeg = createMathSegment('')
        const trailing = createTextSegment('')
        onSegmentsChange(normalizeSegments([...segments, mathSeg, trailing]))
        setPendingMathInsert({
          id: mathSeg.id,
          template: symbol.mathlive,
          emptyTemplate: symbol.emptyMathlive,
        })
        return
      }

      const el = textRefs.current.get(targetText.id)
      const isElFocused = el && document.activeElement === el
      const start = isElFocused ? (el.selectionStart ?? targetText.value.length) : targetText.value.length
      const end = isElFocused ? (el.selectionEnd ?? targetText.value.length) : targetText.value.length

      if (symbol.wrapMath === false) {
        const clean = symbol.template.replace('|CURSOR|', '')
        insertPlainIntoText(targetText.id, start, end, clean)
        return
      }

      splitTextWithMath(targetText.id, start, end, {
        template: symbol.mathlive,
        emptyTemplate: symbol.emptyMathlive,
      })
    },

    insertText(text: string, asMath = false) {
      const active = activeFocusRef.current
      if (active?.type === 'math') {
        const handle = mathRefs.current.get(active.id)
        if (handle) {
          handle.insertPlain(text)
          return
        }
      }

      let targetText = active?.type === 'text'
        ? segments.find(s => s.id === active.id && s.type === 'text')
        : undefined
      if (!targetText) {
        targetText = [...segments].reverse().find(s => s.type === 'text')
      }
      if (!targetText || targetText.type !== 'text') return

      const el = textRefs.current.get(targetText.id)
      const isElFocused = el && document.activeElement === el
      const start = isElFocused ? (el.selectionStart ?? targetText.value.length) : targetText.value.length
      const end = isElFocused ? (el.selectionEnd ?? targetText.value.length) : targetText.value.length

      if (asMath) {
        splitTextWithMath(targetText.id, start, end, undefined, text)
      } else {
        insertPlainIntoText(targetText.id, start, end, text)
      }
    },

    appendDictation(dictated: string) {
      const last = segments[segments.length - 1]
      if (last && last.type === 'text') {
        const nextVal = appendDictation(last.value, dictated)
        onSegmentsChange(segments.map(s => (s.id === last.id ? { ...s, value: nextVal } : s)))
        focusTextSegment(last.id, nextVal.length)
      } else {
        const clean = dictated.trim()
        if (!clean) return
        const nextVal = ` ${clean}`
        const newText = createTextSegment(nextVal)
        onSegmentsChange(normalizeSegments([...segments, newText]))
        focusTextSegment(newText.id, nextVal.length)
      }
    },
  }))

  const handleMathChange = (id: string, latex: string) => {
    onSegmentsChange(segments.map(seg => (seg.id === id && seg.type === 'math' ? { ...seg, latex } : seg)))
  }

  const removeMathSegment = (id: string) => {
    const idx = segments.findIndex(s => s.id === id)
    if (idx === -1) return
    const prevSeg = segments[idx - 1]
    const prevLen = prevSeg?.type === 'text' ? prevSeg.value.length : 0
    const next = normalizeSegments([...segments.slice(0, idx), ...segments.slice(idx + 1)])
    onSegmentsChange(next)
    const focusTarget = prevSeg?.type === 'text'
      ? next.find(s => s.id === prevSeg.id) ?? next[Math.max(0, idx - 1)]
      : next[Math.max(0, idx - 1)]
    if (focusTarget?.type === 'text') {
      focusTextSegment(focusTarget.id, prevLen)
    } else if (focusTarget?.type === 'math') {
      focusMathSegment(focusTarget.id, 'end')
    }
  }

  const handleMathMoveOut = (id: string, direction: 'forward' | 'backward') => {
    const idx = segments.findIndex(s => s.id === id)
    if (idx === -1) return
    if (direction === 'forward') {
      const nextSeg = segments[idx + 1]
      if (nextSeg?.type === 'text') {
        focusTextSegment(nextSeg.id, 0)
      } else if (nextSeg?.type === 'math') {
        focusMathSegment(nextSeg.id, 'start')
      } else {
        const trailing = createTextSegment('')
        onSegmentsChange([...segments, trailing])
        focusTextSegment(trailing.id, 0)
      }
    } else {
      const prevSeg = segments[idx - 1]
      if (prevSeg?.type === 'text') {
        focusTextSegment(prevSeg.id, prevSeg.value.length)
      } else if (prevSeg?.type === 'math') {
        focusMathSegment(prevSeg.id, 'end')
      } else {
        const leading = createTextSegment('')
        onSegmentsChange([leading, ...segments])
        focusTextSegment(leading.id, 0)
      }
    }
  }

  const handleTextPaste = (textSegId: string, e: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const files = [...e.clipboardData.files]
    if (files.length > 0) {
      e.preventDefault()
      onPasteFiles(files)
      return
    }
    const pasted = e.clipboardData.getData('text/plain')
    if (!pasted) return
    if (/\$[^$\n]+\$/.test(pasted)) {
      e.preventDefault()
      const el = e.currentTarget
      const start = el.selectionStart ?? el.value.length
      const end = el.selectionEnd ?? el.value.length
      insertParsedSegmentsAtText(textSegId, start, end, pasted)
    }
  }

  const handleInlineTextKeyDown = (
    segIndex: number,
    e: KeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      onSend()
      return
    }
    const el = e.currentTarget
    const pos = el.selectionStart ?? 0
    const endPos = el.selectionEnd ?? 0

    if (e.key === 'ArrowRight' && pos === el.value.length && endPos === el.value.length) {
      const next = segments[segIndex + 1]
      if (next?.type === 'math') {
        e.preventDefault()
        focusMathSegment(next.id, 'start')
      }
    } else if (e.key === 'ArrowLeft' && pos === 0 && endPos === 0) {
      const prev = segments[segIndex - 1]
      if (prev?.type === 'math') {
        e.preventDefault()
        focusMathSegment(prev.id, 'end')
      }
    } else if (e.key === 'Backspace' && pos === 0 && endPos === 0) {
      const prev = segments[segIndex - 1]
      if (prev?.type === 'math') {
        e.preventDefault()
        if (prev.latex.trim() === '') removeMathSegment(prev.id)
        else focusMathSegment(prev.id, 'end')
      }
    }
  }

  return (
    <div className="rounded-2xl border bg-card px-3.5 pt-3 pb-2.5 shadow-sm transition-shadow focus-within:border-sky-500/50 focus-within:ring-2 focus-within:ring-sky-500/20">
      <div
        className="relative min-h-[36px]"
        onClick={() => {
          if (hasMathSegments) focusLastSegment()
        }}
      >
        {isSinglePlainText && segments[0]?.type === 'text' ? (
          <textarea
            ref={el => {
              const id = segments[0]!.id
              if (el) textRefs.current.set(id, el)
              else textRefs.current.delete(id)
            }}
            value={segments[0].value}
            onFocus={() => {
              activeFocusRef.current = { type: 'text', id: segments[0]!.id }
            }}
            onChange={e => {
              const id = segments[0]!.id
              onSegmentsChange([{ id, type: 'text', value: e.target.value }])
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                onSend()
              }
            }}
            onPaste={e => handleTextPaste(segments[0]!.id, e)}
            placeholder={placeholder}
            rows={1}
            className={`block min-h-[36px] w-full resize-none bg-transparent py-1 text-sm outline-none placeholder:text-muted-foreground transition-opacity ${
              recording ? 'opacity-0' : ''
            }`}
            style={{ height: 'auto', overflow: 'hidden' }}
            onInput={e => {
              const el = e.target as HTMLTextAreaElement
              el.style.height = 'auto'
              const next = composerHeight(el.scrollHeight)
              el.style.height = `${next.height}px`
            }}
          />
        ) : (
          <div
            className={`flex min-h-[36px] flex-wrap items-center gap-x-1 gap-y-1.5 py-0.5 cursor-text transition-opacity ${
              recording ? 'opacity-0' : ''
            }`}
          >
            {segments.map((seg, idx) => {
              if (seg.type === 'text') {
                const isLast = idx === segments.length - 1
                return (
                  <div
                    key={seg.id}
                    onClick={e => e.stopPropagation()}
                    className={`inline-grid max-w-full grid-cols-1 items-center ${isLast ? 'min-w-[2.5rem] flex-1' : ''}`}
                  >
                    <span
                      aria-hidden="true"
                      className="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre px-0.5 py-1 text-sm"
                    >
                      {seg.value || ' '}
                    </span>
                    <input
                      ref={el => {
                        if (el) textRefs.current.set(seg.id, el)
                        else textRefs.current.delete(seg.id)
                      }}
                      type="text"
                      size={1}
                      value={seg.value}
                      aria-label={placeholder}
                      onFocus={() => {
                        activeFocusRef.current = { type: 'text', id: seg.id }
                      }}
                      onChange={e => {
                        const val = e.target.value
                        onSegmentsChange(
                          segments.map(s => (s.id === seg.id && s.type === 'text' ? { ...s, value: val } : s)),
                        )
                      }}
                      onKeyDown={e => handleInlineTextKeyDown(idx, e)}
                      onPaste={e => handleTextPaste(seg.id, e)}
                      className="col-start-1 row-start-1 w-0 min-w-full bg-transparent px-0.5 py-1 text-sm outline-none placeholder:text-muted-foreground"
                    />
                  </div>
                )
              }

              const initialInsert =
                pendingMathInsert && pendingMathInsert.id === seg.id
                  ? { template: pendingMathInsert.template, emptyTemplate: pendingMathInsert.emptyTemplate }
                  : null

              return (
                <MathFieldBox
                  key={seg.id}
                  id={seg.id}
                  latex={seg.latex}
                  autoFocus={autoFocusMathId === seg.id}
                  initialInsert={initialInsert}
                  handleRef={h => {
                    if (h) mathRefs.current.set(seg.id, h)
                    else mathRefs.current.delete(seg.id)
                  }}
                  removeLabel={t('common.remove')}
                  onFocusBox={boxId => {
                    activeFocusRef.current = { type: 'math', id: boxId }
                    setAutoFocusMathId(prev => (prev === boxId ? null : prev))
                  }}
                  onChange={handleMathChange}
                  onMoveOut={handleMathMoveOut}
                  onDeleteEmpty={removeMathSegment}
                  onRemove={removeMathSegment}
                  onSubmit={onSend}
                  onInitialInsertConsumed={consumedId => {
                    setPendingMathInsert(prev => (prev?.id === consumedId ? null : prev))
                  }}
                />
              )
            })}
          </div>
        )}

        {recording && (
          <DictationWave
            stream={micStream}
            className="pointer-events-none absolute inset-y-0 left-0 right-0 h-full w-full text-foreground"
          />
        )}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger
              className={`${buttonVariants({ variant: 'ghost', size: 'icon-sm' })} relative shrink-0 rounded-full text-muted-foreground hover:text-foreground`}
              disabled={loading}
              aria-label={[labels.add, webSearch?.enabled ? webSearch.label : null, scanMode?.enabled ? scanMode.label : null, translateMode?.enabled ? translateMode.label : null].filter(Boolean).join(' · ')}
              title={[labels.add, webSearch?.enabled ? webSearch.label : null, scanMode?.enabled ? scanMode.label : null, translateMode?.enabled ? translateMode.label : null].filter(Boolean).join(' · ')}
            >
              <Plus className={`size-4 ${webSearch?.enabled || scanMode?.enabled || translateMode?.enabled ? 'text-sky-600 dark:text-sky-400' : ''}`} />
              {(webSearch?.enabled || scanMode?.enabled || translateMode?.enabled) && (
                <span className="pointer-events-none absolute top-1 right-1 size-1.5 rounded-full bg-sky-500" />
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-60">
              <DropdownMenuItem onClick={onAttach}>
                <Paperclip />
                {labels.attach}
              </DropdownMenuItem>
              {scanMode && (
                <DropdownMenuItem
                  closeOnClick={false}
                  onClick={() => scanMode.onToggle(!scanMode.enabled)}
                  title={scanMode.hint}
                  aria-checked={scanMode.enabled}
                  role="menuitemcheckbox"
                >
                  <ScanSearch />
                  <span className="flex-1">{scanMode.label}</span>
                  <Switch
                    size="sm"
                    checked={scanMode.enabled}
                    tabIndex={-1}
                    aria-hidden
                    className="pointer-events-none"
                  />
                </DropdownMenuItem>
              )}
              {translateMode && (
                <DropdownMenuItem
                  closeOnClick={false}
                  onClick={() => translateMode.onToggle(!translateMode.enabled)}
                  title={translateMode.hint}
                  aria-checked={translateMode.enabled}
                  role="menuitemcheckbox"
                >
                  <Languages />
                  <span className="flex-1">{translateMode.label}</span>
                  <Switch
                    size="sm"
                    checked={translateMode.enabled}
                    tabIndex={-1}
                    aria-hidden
                    className="pointer-events-none"
                  />
                </DropdownMenuItem>
              )}
              {webSearch && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    closeOnClick={false}
                    disabled={!webSearch.available}
                    onClick={() => webSearch.onToggle(!webSearch.enabled)}
                    title={webSearch.available ? undefined : webSearch.unavailableHint}
                    aria-checked={webSearch.enabled}
                    role="menuitemcheckbox"
                  >
                    <Globe />
                    <span className="flex-1">{webSearch.label}</span>
                    <Switch
                      size="sm"
                      checked={webSearch.enabled}
                      tabIndex={-1}
                      aria-hidden
                      className="pointer-events-none"
                    />
                  </DropdownMenuItem>
                  {!webSearch.available && (
                    <p className="px-1.5 pt-0.5 pb-1 text-[11px] leading-snug text-muted-foreground">
                      {webSearch.unavailableHint}
                    </p>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={onToggleCalculator}
            aria-pressed={calculatorOpen}
            aria-label={t('school.calculator')}
            title={t('school.calculator')}
            className={`inline-flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              calculatorOpen
                ? 'border-sky-500/50 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <Calculator className="size-4" />
          </button>

          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={onToggleMathInput}
            aria-pressed={mathInputOpen}
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-colors ${
              mathInputOpen
                ? 'border-sky-500/50 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                : 'border-border/80 bg-muted/50 text-foreground hover:bg-muted'
            }`}
          >
            <span className="font-mono text-[11px] opacity-80">(×)</span>
            <span>{t('school.mathInput')}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {enhance && (hasContent || enhance.canUndo) && (
            <>
              {enhance.canUndo && enhance.onUndo && (
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={enhance.onUndo}
                  disabled={loading || enhance.enhancing}
                  aria-label={enhance.undoLabel ?? 'Undo enhancement'}
                  title={enhance.undoLabel ?? 'Undo enhancement'}
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
                >
                  <RotateCcw className="size-3.5" />
                </button>
              )}
              {hasContent && (
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={enhance.onEnhance}
                  disabled={loading || enhance.enhancing}
                  aria-label={enhance.enhancing ? (enhance.enhancingLabel ?? enhance.label) : enhance.label}
                  title={enhance.enhancing ? (enhance.enhancingLabel ?? enhance.label) : enhance.label}
                  data-testid="enhance-prompt-button"
                  className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-border/70 bg-muted/40 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-sky-500/40 hover:bg-muted hover:text-foreground disabled:opacity-40"
                >
                  {enhance.enhancing ? (
                    <Loader2 className="size-3.5 animate-spin text-sky-600 dark:text-sky-400" />
                  ) : (
                    <Wand2 className="size-3.5 text-sky-600 dark:text-sky-400" />
                  )}
                  <span className="hidden sm:inline">{enhance.enhancing ? (enhance.enhancingLabel ?? enhance.label) : enhance.label}</span>
                </button>
              )}
            </>
          )}
          <DictationButton
            {...dictation}
            disabled={loading}
            onText={text => {
              const last = segments[segments.length - 1]
              if (last && last.type === 'text') {
                const nextVal = appendDictation(last.value, text)
                onSegmentsChange(segments.map(s => (s.id === last.id ? { ...s, value: nextVal } : s)))
                focusTextSegment(last.id, nextVal.length)
              } else {
                const clean = text.trim()
                if (!clean) return
                const nextVal = ` ${clean}`
                const newText = createTextSegment(nextVal)
                onSegmentsChange(normalizeSegments([...segments, newText]))
                focusTextSegment(newText.id, nextVal.length)
              }
            }}
            onPhaseChange={setDictationPhase}
            onStreamChange={setMicStream}
          />
          <button
            type="button"
            onClick={onSend}
            disabled={!interactive}
            aria-label={loading ? labels.sending : labels.send}
            title={loading ? labels.sending : labels.send}
            className={`flex size-9 shrink-0 items-center justify-center rounded-full text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 ${
              interactive
                ? 'bg-sky-600 hover:bg-sky-700'
                : 'cursor-default bg-sky-500/40 dark:bg-sky-500/30'
            }`}
          >
            <ArrowUp className={`size-4 ${loading ? 'opacity-50' : ''}`} />
          </button>
        </div>
      </div>
    </div>
  )
}
