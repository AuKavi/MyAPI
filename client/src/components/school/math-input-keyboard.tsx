import { useMemo, useState } from 'react'
import katex from 'katex'
import { X } from 'lucide-react'
import { MATH_INPUT_TABS, type MathSymbolKey } from '@/lib/school'
import { useI18n } from '@/i18n'

function renderSymbolHtml(expr: string): string {
  return katex.renderToString(expr, {
    throwOnError: false,
    displayMode: false,
    strict: false,
    trust: false,
  })
}

function SymbolKeyButton({
  symbol,
  onInsert,
}: {
  symbol: MathSymbolKey
  onInsert: (symbol: MathSymbolKey) => void
}) {
  const html = useMemo(() => renderSymbolHtml(symbol.katex), [symbol.katex])
  return (
    <button
      type="button"
      onMouseDown={e => {
        // Keep focus on the textarea when clicking math keys so cursor selection stays intact.
        e.preventDefault()
        onInsert(symbol)
      }}
      aria-label={symbol.label}
      title={symbol.label}
      className="flex h-10 min-w-[54px] items-center justify-center rounded-lg border border-border/80 bg-background px-2 text-sm text-foreground transition-colors hover:border-sky-500/50 hover:bg-sky-500/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50"
    >
      <span
        className="pointer-events-none select-none leading-none [&_.katex]:text-[0.95rem]"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </button>
  )
}

export function MathInputKeyboard({
  onInsert,
  onClose,
}: {
  onInsert: (symbol: MathSymbolKey) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [activeTabId, setActiveTabId] = useState(MATH_INPUT_TABS[0]!.id)
  const activeTab = MATH_INPUT_TABS.find(tab => tab.id === activeTabId) ?? MATH_INPUT_TABS[0]!

  return (
    <div
      className="mt-2.5 rounded-2xl border bg-card p-3 shadow-sm"
      role="region"
      aria-label={t('school.mathInput')}
    >
      <div className="flex items-center border-b border-border/70">
        <div
          className="flex flex-1 items-center gap-1 overflow-x-auto overflow-y-hidden"
          role="tablist"
          aria-label={t('school.mathInputCategories')}
        >
          {MATH_INPUT_TABS.map(tab => {
            const active = tab.id === activeTab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onMouseDown={e => e.preventDefault()}
                onClick={() => setActiveTabId(tab.id)}
                className={`relative shrink-0 whitespace-nowrap rounded-t-md px-3 py-2 text-xs font-medium transition-colors ${
                  active
                    ? 'text-sky-600 dark:text-sky-400 after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:bg-sky-600 dark:after:bg-sky-400'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
        <button
          type="button"
          onMouseDown={e => e.preventDefault()}
          onClick={onClose}
          aria-label={t('school.closeMathInput')}
          title={t('school.closeMathInput')}
          className="ms-2 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-5 gap-1.5 sm:grid-cols-10">
        {activeTab.keys.map(symbol => (
          <SymbolKeyButton key={symbol.id} symbol={symbol} onInsert={onInsert} />
        ))}
      </div>
    </div>
  )
}
