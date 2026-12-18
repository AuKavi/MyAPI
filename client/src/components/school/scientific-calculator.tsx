import { useMemo, useState } from 'react'
import { CornerDownLeft, Delete, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { evaluateCalculatorExpression } from '@/lib/school'
import { useI18n } from '@/i18n'

const CALC_BUTTONS: Array<{ label: string; insert: string; kind?: 'op' | 'fn' | 'num' }> = [
  { label: 'sin', insert: 'sin(', kind: 'fn' },
  { label: 'cos', insert: 'cos(', kind: 'fn' },
  { label: 'tan', insert: 'tan(', kind: 'fn' },
  { label: '(', insert: '(', kind: 'op' },
  { label: ')', insert: ')', kind: 'op' },

  { label: 'ln', insert: 'ln(', kind: 'fn' },
  { label: 'log', insert: 'log(', kind: 'fn' },
  { label: '√', insert: 'sqrt(', kind: 'fn' },
  { label: 'x²', insert: '^2', kind: 'op' },
  { label: 'x^y', insert: '^', kind: 'op' },

  { label: '7', insert: '7', kind: 'num' },
  { label: '8', insert: '8', kind: 'num' },
  { label: '9', insert: '9', kind: 'num' },
  { label: '÷', insert: '/', kind: 'op' },
  { label: 'π', insert: 'pi', kind: 'fn' },

  { label: '4', insert: '4', kind: 'num' },
  { label: '5', insert: '5', kind: 'num' },
  { label: '6', insert: '6', kind: 'num' },
  { label: '×', insert: '*', kind: 'op' },
  { label: 'e', insert: 'e', kind: 'fn' },

  { label: '1', insert: '1', kind: 'num' },
  { label: '2', insert: '2', kind: 'num' },
  { label: '3', insert: '3', kind: 'num' },
  { label: '−', insert: '-', kind: 'op' },
  { label: 'abs', insert: 'abs(', kind: 'fn' },

  { label: '0', insert: '0', kind: 'num' },
  { label: '.', insert: '.', kind: 'num' },
  { label: ',', insert: ',', kind: 'op' },
  { label: '+', insert: '+', kind: 'op' },
  { label: 'ANS', insert: 'ANS', kind: 'fn' },
]

export function ScientificCalculator({
  onInsert,
  onClose,
}: {
  onInsert: (text: string) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [expr, setExpr] = useState('')
  const [angleUnit, setAngleUnit] = useState<'deg' | 'rad'>('deg')
  const [lastAns, setLastAns] = useState('')

  const liveResult = useMemo(() => evaluateCalculatorExpression(expr, angleUnit), [expr, angleUnit])

  const appendToken = (token: string) => {
    if (token === 'ANS') {
      if (lastAns) setExpr(prev => `${prev}${lastAns}`)
      return
    }
    setExpr(prev => `${prev}${token}`)
  }

  const commitEval = () => {
    if (liveResult === null) return
    setLastAns(liveResult)
    setExpr(liveResult)
  }

  return (
    <div
      className="mb-2.5 rounded-2xl border bg-card p-3 shadow-sm"
      role="region"
      aria-label={t('school.calculator')}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold">{t('school.calculator')}</span>
          <div className="inline-flex rounded-md border bg-muted/50 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setAngleUnit('deg')}
              className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                angleUnit === 'deg' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground'
              }`}
            >
              DEG
            </button>
            <button
              type="button"
              onClick={() => setAngleUnit('rad')}
              className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                angleUnit === 'rad' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground'
              }`}
            >
              RAD
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setExpr('')}
            disabled={!expr}
          >
            {t('school.calcClear')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => setExpr(prev => prev.slice(0, -1))}
            disabled={!expr}
            aria-label={t('school.calcBackspace')}
            title={t('school.calcBackspace')}
          >
            <Delete className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={onClose}
            aria-label={t('school.closeCalculator')}
            title={t('school.closeCalculator')}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="mb-2.5 rounded-xl border bg-background px-3 py-2">
        <input
          type="text"
          value={expr}
          onChange={e => setExpr(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commitEval()
            }
          }}
          placeholder="2 * sin(30) + sqrt(16)"
          aria-label={t('school.calcExpression')}
          className="w-full bg-transparent font-mono text-sm outline-none placeholder:text-muted-foreground/60"
        />
        <div className="mt-1 flex items-center justify-between gap-2 text-xs">
          <span className="font-mono tabular-nums text-muted-foreground">
            {liveResult !== null ? `= ${liveResult}` : expr.trim() ? t('school.calcInvalid') : '0'}
          </span>
          <div className="flex items-center gap-1.5">
            {liveResult !== null && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onInsert(liveResult)}
                className="gap-1"
              >
                <CornerDownLeft className="size-3" />
                {t('school.calcInsertResult')}
              </Button>
            )}
            {expr.trim() && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => onInsert(liveResult !== null ? `${expr.trim()} = ${liveResult}` : expr.trim())}
              >
                {t('school.calcInsertExpr')}
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-5 gap-1.5">
        {CALC_BUTTONS.map(btn => (
          <button
            key={btn.label}
            type="button"
            onClick={() => appendToken(btn.insert)}
            className={`h-8 rounded-lg border text-xs font-medium transition-colors hover:bg-muted ${
              btn.kind === 'num'
                ? 'bg-background text-foreground'
                : btn.kind === 'op'
                  ? 'bg-muted/40 text-foreground'
                  : 'bg-muted/20 text-muted-foreground hover:text-foreground'
            }`}
          >
            {btn.label}
          </button>
        ))}
      </div>
    </div>
  )
}
