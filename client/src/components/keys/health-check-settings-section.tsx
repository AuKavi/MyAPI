import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Clock } from 'lucide-react'
import {
  fetchHealthCheckSettings,
  updateHealthCheckSettings,
  type HealthCheckSettings,
} from '@/lib/api'
import { syncRoutingSettingsToCloud } from '@/lib/cloud-sync'
import { useI18n } from '@/i18n'

const INTERVAL_PRESETS: ReadonlyArray<{ ms: number; label: string }> = [
  { ms: 5 * 60 * 1000, label: '5m' },
  { ms: 15 * 60 * 1000, label: '15m' },
  { ms: 30 * 60 * 1000, label: '30m' },
  { ms: 60 * 60 * 1000, label: '1h' },
  { ms: 3 * 60 * 60 * 1000, label: '3h' },
  { ms: 6 * 60 * 60 * 1000, label: '6h' },
  { ms: 12 * 60 * 60 * 1000, label: '12h' },
  { ms: 24 * 60 * 60 * 1000, label: '24h' },
]

function formatIntervalSummary(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 60) return `${minutes}m`
  const hours = minutes / 60
  return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1)}h`
}

export function HealthCheckSettingsSection() {
  const { t } = useI18n()
  const queryClient = useQueryClient()

  const { data, isError } = useQuery<HealthCheckSettings>({
    queryKey: ['health-check-settings'],
    queryFn: fetchHealthCheckSettings,
  })

  const saveInterval = useMutation({
    meta: { silenceToast: true },
    mutationFn: (intervalMs: number) => updateHealthCheckSettings(intervalMs),
    onSuccess: (updated) => {
      queryClient.setQueryData(['health-check-settings'], updated)
      queryClient.invalidateQueries({ queryKey: ['health-check-settings'] })
      void syncRoutingSettingsToCloud()
    },
  })

  const activeIntervalMs = data?.intervalMs ?? 5 * 60 * 1000

  return (
    <section className="rounded-3xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-sm font-medium flex items-center gap-2">
            <Clock className="size-3.5 text-muted-foreground" />
            {t('keys.healthCheckSchedule')}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
            {t('keys.healthCheckScheduleDescription')}
          </p>
        </div>

        <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap shrink-0">
          {t('keys.healthCheckStartupActive')}
          {' · '}
          {formatIntervalSummary(activeIntervalMs)}
        </span>
      </div>

      {isError ? (
        <p className="text-xs text-muted-foreground mt-3">{t('keys.healthCheckLoadFailed')}</p>
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-medium text-foreground">
            {t('keys.healthCheckIntervalLabel')}
          </span>
          <div
            role="radiogroup"
            aria-label={t('keys.healthCheckIntervalLabel')}
            className="inline-flex flex-wrap items-center gap-1 rounded-lg border bg-muted/40 p-1"
          >
            {INTERVAL_PRESETS.map((preset) => {
              const selected = activeIntervalMs === preset.ms
              return (
                <button
                  key={preset.ms}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={!data || saveInterval.isPending}
                  onClick={() => saveInterval.mutate(preset.ms)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                    selected
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {saveInterval.isError && (
        <p className="text-destructive text-xs mt-2">
          {(saveInterval.error as Error).message}
        </p>
      )}
    </section>
  )
}
