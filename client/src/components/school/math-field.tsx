import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { MathfieldElement } from 'mathlive'
import 'mathlive/fonts.css'
import { X } from 'lucide-react'

let mathliveConfigured = false
function ensureMathliveConfigured() {
  if (mathliveConfigured || typeof window === 'undefined') return
  mathliveConfigured = true
  MathfieldElement.fontsDirectory = null
  MathfieldElement.soundsDirectory = null
}

export interface MathFieldHandle {
  focus: (edge?: 'start' | 'end') => void
  insertTemplate: (template: string, emptyTemplate?: string) => void
  insertPlain: (text: string) => void
}

export interface MathFieldBoxProps {
  id: string
  latex: string
  autoFocus?: boolean
  initialInsert?: { template: string; emptyTemplate?: string } | null
  handleRef?: Ref<MathFieldHandle | null>
  removeLabel: string
  onFocusBox: (id: string) => void
  onChange: (id: string, latex: string) => void
  onMoveOut: (id: string, direction: 'forward' | 'backward') => void
  onDeleteEmpty: (id: string) => void
  onRemove: (id: string) => void
  onSubmit: () => void
  onInitialInsertConsumed?: (id: string) => void
}

export function MathFieldBox({
  id,
  latex,
  autoFocus = false,
  initialInsert = null,
  handleRef,
  removeLabel,
  onFocusBox,
  onChange,
  onMoveOut,
  onDeleteEmpty,
  onRemove,
  onSubmit,
  onInitialInsertConsumed,
}: MathFieldBoxProps) {
  const hostRef = useRef<HTMLSpanElement>(null)
  const mfRef = useRef<MathfieldElement | null>(null)
  const [focused, setFocused] = useState(false)

  const callbacksRef = useRef({
    onFocusBox,
    onChange,
    onMoveOut,
    onDeleteEmpty,
    onSubmit,
    onInitialInsertConsumed,
  })
  useEffect(() => {
    callbacksRef.current = {
      onFocusBox,
      onChange,
      onMoveOut,
      onDeleteEmpty,
      onSubmit,
      onInitialInsertConsumed,
    }
  })

  const initialPropsRef = useRef({ latex, autoFocus, initialInsert })

  useImperativeHandle(handleRef, () => ({
    focus(edge?: 'start' | 'end') {
      const mf = mfRef.current
      if (!mf) return
      mf.focus()
      if (edge === 'start') mf.executeCommand('moveToMathfieldStart')
      else if (edge === 'end') mf.executeCommand('moveToMathfieldEnd')
    },
    insertTemplate(template: string, emptyTemplate?: string) {
      const mf = mfRef.current
      if (!mf) return
      const current = mf.getValue('latex-without-placeholders').trim()
      const tpl = current === '' && emptyTemplate ? emptyTemplate : template
      mf.insert(tpl, {
        insertionMode: 'replaceSelection',
        selectionMode: 'placeholder',
        focus: true,
      })
      const nextLatex = mf.getValue('latex-without-placeholders')
      callbacksRef.current.onChange(id, nextLatex)
    },
    insertPlain(text: string) {
      const mf = mfRef.current
      if (!mf) return
      mf.insert(text, {
        insertionMode: 'replaceSelection',
        selectionMode: 'after',
        focus: true,
      })
      const nextLatex = mf.getValue('latex-without-placeholders')
      callbacksRef.current.onChange(id, nextLatex)
    },
  }), [id])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    ensureMathliveConfigured()

    const mf = new MathfieldElement()
    mf.className = 'school-math-field'
    mf.mathVirtualKeyboardPolicy = 'manual'
    mf.smartFence = true
    mf.smartSuperscript = true
    mf.removeExtraneousParentheses = true

    const { latex: initLatex, autoFocus: initFocus, initialInsert: initTpl } = initialPropsRef.current
    if (initLatex) {
      mf.setValue(initLatex, { silenceNotifications: true })
    }

    const handleInput = () => {
      callbacksRef.current.onChange(id, mf.getValue('latex-without-placeholders'))
    }
    const handleFocus = () => {
      setFocused(true)
      callbacksRef.current.onFocusBox(id)
    }
    const handleBlur = () => {
      setFocused(false)
    }
    const handleMoveOut = (ev: Event) => {
      const detail = (ev as CustomEvent<{ direction: 'forward' | 'backward' | 'upward' | 'downward' }>).detail
      if (detail?.direction === 'forward' || detail?.direction === 'backward') {
        ev.preventDefault()
        callbacksRef.current.onMoveOut(id, detail.direction)
      }
    }
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault()
        ev.stopPropagation()
        callbacksRef.current.onSubmit()
        return
      }
      if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
        callbacksRef.current.onMoveOut(id, 'forward')
        return
      }
      if (ev.key === 'Backspace') {
        const raw = mf.getValue('latex').trim()
        if (raw === '' || raw === '\\placeholder{}') {
          ev.preventDefault()
          ev.stopPropagation()
          callbacksRef.current.onDeleteEmpty(id)
        }
      }
    }

    mf.addEventListener('input', handleInput)
    mf.addEventListener('focus', handleFocus)
    mf.addEventListener('blur', handleBlur)
    mf.addEventListener('move-out', handleMoveOut)
    mf.addEventListener('keydown', handleKeyDown, true)

    host.appendChild(mf)
    mfRef.current = mf

    const applyMenuConfig = () => {
      try {
        mf.menuItems = []
      } catch {
        // Ignore if the underlying mathfield instance was not created (e.g. unsupported DOM env)
      }
    }
    if (mf.isConnected) {
      applyMenuConfig()
    } else {
      mf.addEventListener('mount', applyMenuConfig, { once: true })
    }

    if (initTpl) {
      requestAnimationFrame(() => {
        if (mfRef.current !== mf) return
        const current = mf.getValue('latex-without-placeholders').trim()
        const tpl = current === '' && initTpl.emptyTemplate ? initTpl.emptyTemplate : initTpl.template
        mf.insert(tpl, {
          insertionMode: 'replaceSelection',
          selectionMode: 'placeholder',
          focus: true,
        })
        callbacksRef.current.onChange(id, mf.getValue('latex-without-placeholders'))
        callbacksRef.current.onInitialInsertConsumed?.(id)
      })
    } else if (initFocus) {
      requestAnimationFrame(() => {
        if (mfRef.current === mf) mf.focus()
      })
    }

    return () => {
      mf.removeEventListener('mount', applyMenuConfig)
      mf.removeEventListener('input', handleInput)
      mf.removeEventListener('focus', handleFocus)
      mf.removeEventListener('blur', handleBlur)
      mf.removeEventListener('move-out', handleMoveOut)
      mf.removeEventListener('keydown', handleKeyDown, true)
      mfRef.current = null
      mf.remove()
    }
  }, [id])

  useEffect(() => {
    const mf = mfRef.current
    if (!mf) return
    const current = mf.getValue('latex-without-placeholders')
    if (current !== latex) {
      mf.setValue(latex, { silenceNotifications: true })
    }
  }, [latex])

  return (
    <span
      onClick={e => {
        e.stopPropagation()
        mfRef.current?.focus()
      }}
      className={`group/math relative inline-flex max-w-full items-center rounded-lg border px-1.5 py-0.5 transition-all ${
        focused
          ? 'border-sky-500 bg-sky-500/[0.04] ring-2 ring-sky-500/20'
          : 'border-border/80 bg-muted/40 hover:border-sky-500/50'
      }`}
    >
      {focused && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-1 left-2 size-1.5 rounded-full bg-sky-500"
        />
      )}
      <span ref={hostRef} className="inline-flex max-w-full items-center" />
      <button
        type="button"
        tabIndex={-1}
        aria-label={removeLabel}
        title={removeLabel}
        onMouseDown={e => e.preventDefault()}
        onClick={e => {
          e.stopPropagation()
          onRemove(id)
        }}
        className="ms-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover/math:opacity-100"
      >
        <X className="size-2.5" />
      </button>
    </span>
  )
}
