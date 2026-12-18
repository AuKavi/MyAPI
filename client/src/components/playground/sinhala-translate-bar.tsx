import { useState } from 'react'
import { BookText, ChevronDown, Languages, X } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { parseGlossaryText, type SinhalaTranslationTone } from '@/lib/sinhala'

export interface SinhalaTranslateBarProps {
  open: boolean
  onClose: () => void
  tone: SinhalaTranslationTone
  onToneChange: (tone: SinhalaTranslationTone) => void
  glossaryText: string
  onGlossaryTextChange: (value: string) => void
  backTranslate: boolean
  onBackTranslateChange: (enabled: boolean) => void
  preferSpecialist: boolean
  onPreferSpecialistChange: (enabled: boolean) => void
}

const TONES: SinhalaTranslationTone[] = ['natural', 'formal', 'literal']

export function SinhalaTranslateBar({
  open,
  onClose,
  tone,
  onToneChange,
  glossaryText,
  onGlossaryTextChange,
  backTranslate,
  onBackTranslateChange,
  preferSpecialist,
  onPreferSpecialistChange,
}: SinhalaTranslateBarProps) {
  const { t } = useI18n()
  const [glossaryOpen, setGlossaryOpen] = useState(false)

  if (!open) return null

  const glossaryCount = parseGlossaryText(glossaryText).length

  return (
    <div
      data-testid="sinhala-translate-bar"
      className="mb-2.5 rounded-xl border border-border/80 bg-card/90 px-3 py-2.5 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <Languages className="size-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-foreground">
              {t('playground.translateModeHeading')}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              {t('playground.translateModeHint')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.hide')}
          title={t('common.hide')}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border/60 pt-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">
            {t('playground.translateToneLabel')}
          </span>
          <div
            className="inline-flex items-center rounded-lg border bg-muted/40 p-0.5"
            role="radiogroup"
            aria-label={t('playground.translateToneLabel')}
          >
            {TONES.map(item => {
              const active = tone === item
              const labelKey =
                item === 'literal'
                  ? 'playground.translateToneLiteral'
                  : item === 'formal'
                    ? 'playground.translateToneFormal'
                    : 'playground.translateToneNatural'
              return (
                <button
                  key={item}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onToneChange(item)}
                  className={`whitespace-nowrap shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-background text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t(labelKey)}
                </button>
              )
            })}
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground">
          <Switch
            size="sm"
            checked={preferSpecialist}
            onCheckedChange={onPreferSpecialistChange}
            aria-label={t('playground.translatePreferSpecialist')}
          />
          <span className="whitespace-nowrap">{t('playground.translatePreferSpecialist')}</span>
        </label>

        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground">
          <Switch
            size="sm"
            checked={backTranslate}
            onCheckedChange={onBackTranslateChange}
            aria-label={t('playground.translateBackCheck')}
          />
          <span className="whitespace-nowrap">{t('playground.translateBackCheck')}</span>
        </label>

        <button
          type="button"
          onClick={() => setGlossaryOpen(o => !o)}
          aria-expanded={glossaryOpen}
          className={`ms-auto inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
            glossaryOpen || glossaryCount > 0
              ? 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300'
              : 'border-border/70 bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          <BookText className="size-3" />
          <span>
            {glossaryCount > 0
              ? t('playground.translateGlossaryCount', { count: glossaryCount })
              : t('playground.translateGlossary')}
          </span>
          <ChevronDown className={`size-3 transition-transform ${glossaryOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {glossaryOpen && (
        <div className="mt-2 space-y-1 border-t border-border/60 pt-2">
          <label htmlFor="sinhala-glossary-input" className="block text-[11px] font-medium text-muted-foreground">
            {t('playground.translateGlossaryHint')}
          </label>
          <textarea
            id="sinhala-glossary-input"
            value={glossaryText}
            onChange={e => onGlossaryTextChange(e.target.value)}
            placeholder={t('playground.translateGlossaryPlaceholder')}
            rows={2}
            className="w-full resize-y rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
          />
        </div>
      )}
    </div>
  )
}
