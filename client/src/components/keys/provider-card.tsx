import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FlaskConical,
  Layers,
  Link2,
  ListFilter,
  ListPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { apiFetch, type ProviderChecklistEntry, type ProviderProbeResult } from '@/lib/api'
import type { ApiKey, Platform } from '../../../../shared/types'
import { Button, buttonVariants } from '@/components/ui/button'
import { ConfirmButton } from '@/components/confirm-button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Tooltip } from '@/components/tooltip'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n'
import { toast } from '@/lib/toast'
import { formatSqliteUtcToLocalTime } from '@/lib/utils'
import { formatPauseReturnTime, keyPausedUntil } from '@/lib/paused-keys'
import { deleteKeyFromCloud, syncLocalKeysToCloud } from '@/lib/cloud-sync'
import { invalidateSearchQueries } from '@/lib/search'
import { getProviderCardMeta, statusDot, statusLabelKey } from './shared'
import type { KeyBalance } from './quota-balance'
import { ApinexCheckinNotice } from './apinex-checkin-notice'
import { KeyCheckNotice } from './key-check-notice'
import { noAutoCheckHintKey } from './key-check-hint'

const METRIC_LABEL_KEY = {
  requests: 'freeTier.metricRequests',
  tokens: 'freeTier.metricTokens',
  credits: 'freeTier.metricCredits',
  neurons: 'freeTier.metricNeurons',
} as const

export interface ProviderCardProps {
  platform: Platform
  serverEntry?: ProviderChecklistEntry
  keys: ApiKey[]
  filteredKeys: ApiKey[]
  statusOf: (k: ApiKey) => string
  healthKeyMap: Map<number, { status: string; lastCheckedAt: string | null; lastHealthyAt?: string | null; lastHealthError: string | null }>
  balanceOf: Map<number, KeyBalance>
  isIssue: (status: string) => boolean
  bypassPlatforms: string[]
  proxyEnabled: boolean
  copiedUrlKeyId: number | null
  onCopyApiUrl: (keyId: number, url: string) => void
  onCopyKey: (key: { id: number; maskedKey: string }) => void
  onEditKey: (key: ApiKey) => void
  onEditModels: (keyId: number) => void
  onScopeKey: (keyId: number) => void
  onDiscoverModels: (target: { keyId: number; builtin: boolean }) => void
  onTestModels: (target: { platform: string; keyId?: number; label: string }) => void
  onAddCustomModel: (target: { platform: string; keyId?: number }) => void
  onOpenModelsModal: (platform: string, providerName: string) => void
  onAddKeyDialog: (platform: Platform) => void
  onToggleBypass: (platform: string) => void
  byokDisabled?: boolean
}

export function ProviderCard({
  platform,
  serverEntry,
  keys,
  filteredKeys,
  statusOf,
  healthKeyMap,
  balanceOf,
  isIssue,
  bypassPlatforms,
  proxyEnabled,
  copiedUrlKeyId,
  onCopyApiUrl,
  onCopyKey,
  onEditKey,
  onEditModels,
  onScopeKey,
  onDiscoverModels,
  onTestModels,
  onAddCustomModel,
  onOpenModelsModal,
  onAddKeyDialog,
  onToggleBypass,
  byokDisabled = false,
}: ProviderCardProps) {
  const { t, locale } = useI18n()
  const queryClient = useQueryClient()
  const meta = getProviderCardMeta(platform, serverEntry)

  const [inlineKey, setInlineKey] = useState('')
  const [secondaryId, setSecondaryId] = useState('')
  const [showSecret, setShowSecret] = useState(false)
  const [addingInline, setAddingInline] = useState(false)
  const [probeResult, setProbeResult] = useState<ProviderProbeResult | null>(null)
  const [probeError, setProbeError] = useState<string | null>(null)

  const needsAccountId = platform === 'cloudflare' || platform === 'speechflow'
  const needsProjectId = platform === 'jamai'
  const configured = keys.length > 0
  const realKeys = filteredKeys.filter(k => !k.keyless)
  const anonymousKeys = filteredKeys.filter(k => k.keyless)

  const healthyCount = filteredKeys.filter(k => statusOf(k) === 'healthy' && keyPausedUntil(k) === null).length
  const pausedCount = filteredKeys.filter(k => keyPausedUntil(k) !== null).length
  const issueCount = filteredKeys.filter(k => isIssue(statusOf(k))).length

  const invalidateAll = () => {
    for (const qk of ['keys', 'health', 'fallback', 'keys-providers', 'provider-models']) {
      queryClient.invalidateQueries({ queryKey: [qk] })
    }
    invalidateSearchQueries(queryClient)
  }

  const saveKey = useMutation({
    meta: { silenceToast: true },
    mutationFn: (credential: string) =>
      apiFetch<{ id: number; notice?: string | null }>('/api/keys', {
        method: 'POST',
        body: JSON.stringify({ platform, key: credential }),
      }),
    onSuccess: (data) => {
      invalidateAll()
      void syncLocalKeysToCloud()
      setInlineKey('')
      setSecondaryId('')
      setAddingInline(false)
      setShowSecret(false)
      toast.success(t('keys.keyAdded'))
      if (data?.notice) toast.info(data.notice)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err))
    },
  })

  const deleteKey = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/keys/${id}`, { method: 'DELETE' }),
    onMutate: (id: number) => ({ cloudId: keys.find(k => k.id === id)?.cloudId }),
    onSuccess: (_data, _id, context) => {
      invalidateAll()
      if (context?.cloudId) void deleteKeyFromCloud(context.cloudId)
    },
  })

  const setKeyEnabled = useMutation({
    mutationFn: ({ id, enabled }: { id: number; enabled: boolean }) =>
      apiFetch(`/api/keys/${id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) }),
    onSuccess: () => {
      invalidateAll()
      void syncLocalKeysToCloud()
    },
  })

  const togglePlatform = useMutation({
    mutationFn: (enabled: boolean) =>
      apiFetch(`/api/keys/platform/${platform}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      }),
    onSuccess: () => {
      invalidateAll()
      void syncLocalKeysToCloud()
    },
  })

  const checkKey = useMutation({
    mutationFn: (keyId: number) => apiFetch(`/api/health/check/${keyId}`, { method: 'POST' }),
    onSuccess: (_data, keyId) => {
      const checked = keys.find(k => k.id === keyId)
      if (checked?.autoHealthCheck === false) toast.info(t(noAutoCheckHintKey(checked.keyCheckUnavailable)))
      invalidateAll()
    },
  })

  const resumeCheckinKey = useMutation({
    mutationFn: (keyId: number) => apiFetch<{ cleared: number }>(`/api/keys/${keyId}/cooldowns/checkin`, { method: 'DELETE' }),
    onSuccess: invalidateAll,
  })

  const probe = useMutation({
    meta: { silenceToast: true },
    mutationFn: () =>
      apiFetch<ProviderProbeResult>(`/api/keys/provider/${encodeURIComponent(platform)}/probe`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      setProbeResult(res)
      setProbeError(res.ok ? null : (res.error ?? t('keys.probePoolFailed', { provider: meta.cardName })))
      invalidateAll()
    },
    onError: (err) => {
      setProbeResult(null)
      setProbeError(err instanceof Error ? err.message : String(err))
    },
  })

  const handleInlineSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const raw = inlineKey.trim()
    const sec = secondaryId.trim()

    if (meta.keyless && (!raw || byokDisabled) && !configured) {
      saveKey.mutate('')
      return
    }
    if (byokDisabled) return
    if (needsAccountId || needsProjectId) {
      if (sec && raw) {
        saveKey.mutate(`${sec}:${raw}`)
        return
      }
      if (raw.includes(':')) {
        saveKey.mutate(raw)
        return
      }
      return
    }
    if (!raw) return
    saveKey.mutate(raw)
  }

  // Match exact screenshot status text and existing test assertions:
  // - Configured providers render `<h3>` with the provider label (`group.label`),
  //   count `.tabular-nums`, and summary text inside `h3.parentElement`.
  // - Unconfigured cards render a `<span>` title so `querySelectorAll('h3')`
  //   in existing tests only enumerates configured provider groups.
  const headingText = configured ? meta.pickerLabel : meta.cardName
  const poolCount = realKeys.length
  const statusPillText = (() => {
    if (poolCount > 1) return t('keys.cardKeysRotating', { count: poolCount })
    if (poolCount === 1) return t('keys.cardOneKeyActive')
    if (meta.keyless) return t('keys.cardKeylessActive')
    return t('keys.cardNeedsKey')
  })()

  const statusTone = poolCount > 0 || meta.keyless
    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
    : 'text-muted-foreground'

  const showKeyInput = byokDisabled
    ? (!configured && meta.keyless)
    : (!configured || addingInline || (meta.keyless && realKeys.length === 0))
  const canSubmitInline = byokDisabled
    ? (meta.keyless && !configured)
    : (meta.keyless && !configured && !inlineKey.trim()
        ? true
        : needsAccountId || needsProjectId
          ? Boolean((secondaryId.trim() && inlineKey.trim()) || inlineKey.trim().includes(':'))
          : Boolean(inlineKey.trim()))

  const modelCount = serverEntry?.modelCount ?? 0

  return (
    <div
      data-testid={`provider-card-${platform}`}
      className="flex flex-col rounded-2xl border bg-card p-4 transition-colors hover:border-foreground/20"
    >
      {/* Top Header Row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          {configured && (
            <Switch
              size="sm"
              checked={keys.some(k => k.enabled)}
              onCheckedChange={(checked) => togglePlatform.mutate(checked)}
              disabled={togglePlatform.isPending}
              aria-label={`${meta.cardName} ${t('keys.enable')}`}
            />
          )}
          {configured ? (
            <h3 className="text-sm font-semibold leading-tight text-foreground">{headingText}</h3>
          ) : (
            <span className="text-sm font-semibold leading-tight text-foreground">{meta.cardName}</span>
          )}
          {meta.isSearch && configured && (
            <Badge variant="outline" className="border-sky-600/30 text-[10px] text-sky-700 dark:text-sky-300">
              {t('search.badge')}
            </Badge>
          )}
          <span className={`text-xs ${statusTone}`}>{statusPillText}</span>
          {configured && (
            <Badge variant="secondary" className="tabular-nums text-[11px]">
              {filteredKeys.length}
            </Badge>
          )}
          {configured && (
            <span className="inline-flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
              {healthyCount > 0 && (
                <span className="inline-flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-emerald-500" />
                  {t('keys.summaryHealthy', { count: healthyCount })}
                </span>
              )}
              {pausedCount > 0 && (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                  <span className="size-1.5 rounded-full bg-amber-500" />
                  {t('pausedKeys.groupPaused', { count: pausedCount })}
                </span>
              )}
              {issueCount > 0 && (
                <span className="inline-flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-rose-500" />
                  {t(issueCount === 1 ? 'keys.summaryIssueOne' : 'keys.summaryIssueOther', { count: issueCount })}
                </span>
              )}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {meta.url && (
            <a
              href={meta.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              {t('keys.cardGetKey')}
              <ExternalLink className="size-3" />
            </a>
          )}
          {configured && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={buttonVariants({ variant: 'ghost', size: 'icon-xs' })}
                aria-label={t('keys.providerActions')}
              >
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {!byokDisabled && (
                  <DropdownMenuItem onClick={() => onAddKeyDialog(platform)}>
                    {t('keys.addAnotherKey')}
                    <Plus className="ml-auto size-3.5" />
                  </DropdownMenuItem>
                )}
                {!meta.isSearch && (
                  <DropdownMenuItem onClick={() => onTestModels({ platform, label: headingText })}>
                    {t('keys.testModels')}
                    <FlaskConical className="ml-auto size-3.5" />
                  </DropdownMenuItem>
                )}
                {!meta.isSearch && (
                  <DropdownMenuItem onClick={() => onAddCustomModel({ platform })}>
                    {t('keys.addCustomModel')}
                    <Sparkles className="ml-auto size-3.5" />
                  </DropdownMenuItem>
                )}
                {meta.url && (
                  <DropdownMenuItem onClick={() => window.open(meta.url, '_blank', 'noopener,noreferrer')}>
                    {t('keys.getApiKey')}
                    <ExternalLink className="ml-auto size-3.5" />
                  </DropdownMenuItem>
                )}
                {proxyEnabled && (
                  <DropdownMenuCheckboxItem
                    checked={!bypassPlatforms.includes(platform)}
                    onCheckedChange={() => onToggleBypass(platform)}
                    closeOnClick={false}
                  >
                    {t('keys.routeViaProxy')}
                  </DropdownMenuCheckboxItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* Monospace API Base URL Box */}
      {meta.apiUrl && (
        <div className="mt-2.5 flex items-center rounded-lg border bg-muted/40 px-2.5 py-1.5">
          <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground/85" title={meta.apiUrl}>
            {meta.apiUrl}
          </code>
        </div>
      )}

      {/* Description & Meta */}
      <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
        {meta.description}
      </p>
      <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-muted-foreground tabular-nums">
        {meta.rateMeta}
      </p>

      {/* Hairline Divider & Multi-BYOK Pool Area */}
      <div className="mt-auto pt-3">
        <div className="border-t pt-3 space-y-2">
          {/* Numbered key rows when configured */}
          {filteredKeys.length > 0 && (
            <div className="space-y-1.5">
              {filteredKeys.map((k, idx) => {
                const status = statusOf(k)
                const health = healthKeyMap.get(k.id)
                const lastChecked = health?.lastCheckedAt ?? k.lastCheckedAt
                const lastWorked = health?.lastHealthyAt ?? k.lastHealthyAt ?? null
                const lastHealthError = health?.lastHealthError ?? k.lastHealthError
                const balance = balanceOf.get(k.id)
                const isChecking = checkKey.isPending && checkKey.variables === k.id
                const checkinRequired = k.platform === 'apinex' && k.cooldowns?.some(c => c.source === 'checkin')
                const pausedUntilMs = keyPausedUntil(k)
                const pausedUntilLabel = pausedUntilMs !== null ? formatPauseReturnTime(pausedUntilMs) : ''
                const apiUrl = k.apiUrl ?? k.baseUrl ?? null
                const keyIndex = realKeys.indexOf(k) + 1

                return (
                  <div key={k.id} className="rounded-lg border bg-muted/20 px-2.5 py-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Switch
                        size="sm"
                        checked={k.enabled}
                        onCheckedChange={(checked) => setKeyEnabled.mutate({ id: k.id, enabled: checked })}
                        disabled={setKeyEnabled.isPending && setKeyEnabled.variables?.id === k.id}
                        aria-label={t('keys.enable')}
                      />
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {k.keyless ? 'anon' : `#${keyIndex || idx + 1}`}
                      </span>
                      <span className={`size-1.5 shrink-0 rounded-full ${pausedUntilMs !== null ? 'bg-amber-500' : (statusDot[status] ?? statusDot.unknown)}`} />
                      <code className={`min-w-0 truncate font-mono text-xs ${k.enabled ? '' : 'opacity-50'}`}>
                        {k.keyless ? t('keys.cardKeylessSentinel') : k.maskedKey}
                      </code>
                      <button
                        type="button"
                        onClick={() => onEditKey(k)}
                        title={t('keys.editKey')}
                        className={`max-w-[110px] truncate text-[11px] hover:underline ${k.label ? 'text-muted-foreground' : 'text-muted-foreground/60'}`}
                      >
                        {k.label || t('keys.editKey')}
                      </button>

                      {pausedUntilMs !== null ? (
                        <span
                          className="inline-flex items-center rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300 tabular-nums"
                          data-testid="key-paused-badge"
                        >
                          {pausedUntilLabel
                            ? t('pausedKeys.keyPausedUntil', { time: pausedUntilLabel })
                            : t('pausedKeys.keyPaused')}
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">
                          {statusLabelKey[status] ? t(statusLabelKey[status]) : status}
                        </span>
                      )}

                      {(k.effectiveProxyRole === 'primary_direct' || k.effectiveProxyRole === 'extra_relay' || k.effectiveProxyRole === 'custom') && (
                        <span className="text-[10px] text-muted-foreground whitespace-nowrap shrink-0">
                          {'· '}
                          {k.effectiveProxyRole === 'custom'
                            ? t('keys.proxyRoleCustom')
                            : k.effectiveProxyRole === 'primary_direct'
                              ? t('keys.proxyRolePrimaryDirect')
                              : t('keys.proxyRoleExtraRelay')}
                        </span>
                      )}

                      {(k.modelScope?.length ?? 0) > 0 && (
                        <Badge
                          variant="secondary"
                          className="text-[10px] text-muted-foreground"
                          title={k.modelScope!.join(', ')}
                        >
                          {t(k.modelScope!.length === 1 ? 'keys.modelScopeBadgeOne' : 'keys.modelScopeBadgeOther', { count: k.modelScope!.length })}
                        </Badge>
                      )}

                      {balance && (
                        <Tooltip
                          text={balance.limit != null
                            ? t('keys.quotaBalanceHint', { remaining: new Intl.NumberFormat(locale).format(balance.remaining), limit: new Intl.NumberFormat(locale).format(balance.limit), metric: t(METRIC_LABEL_KEY[balance.metric]) })
                            : t('keys.quotaBalanceLeft', { remaining: new Intl.NumberFormat(locale).format(balance.remaining) })}
                        >
                          <Badge
                            variant="outline"
                            aria-label={t('keys.quotaBalanceLeft', { remaining: new Intl.NumberFormat(locale).format(balance.remaining) })}
                            className={`text-[10px] tabular-nums ${balance.fraction != null && balance.fraction <= 0.2
                              ? 'border-amber-600/30 text-amber-700 dark:text-amber-300'
                              : 'text-muted-foreground'}`}
                          >
                            {balance.limit != null && balance.fraction != null
                              ? `${Math.round(balance.fraction * 100)}% ${t(METRIC_LABEL_KEY[balance.metric])}`
                              : `${new Intl.NumberFormat(locale).format(balance.remaining)} ${t(METRIC_LABEL_KEY[balance.metric])}`}
                          </Badge>
                        </Tooltip>
                      )}

                      <div className="flex-1" />

                      {lastChecked && (
                        <Tooltip
                          text={lastWorked
                            ? t('keys.lastWorkedHint', { when: formatSqliteUtcToLocalTime(lastWorked, { hour: '2-digit', minute: '2-digit' }) })
                            : t('keys.lastWorkedNever')}
                        >
                          <span className="text-[10px] text-muted-foreground tabular-nums">
                            {formatSqliteUtcToLocalTime(lastChecked, { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </Tooltip>
                      )}

                      {/* Action button cluster */}
                      <div className="flex items-center gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => onEditKey(k)}
                          aria-label={t('keys.editKey')}
                          title={t('keys.editKey')}
                        >
                          <Pencil className="size-3" />
                        </Button>
                        {!k.keyless && !meta.isSearch && (
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => onEditModels(k.id)}
                            aria-label={t('keys.editModels')}
                            title={t('keys.editModels')}
                          >
                            <Layers className="size-3" />
                          </Button>
                        )}
                        {!k.keyless && (
                          <Tooltip text={t('keys.copyFullKey')}>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => onCopyKey({ id: k.id, maskedKey: k.maskedKey })}
                              aria-label={t('keys.copyFullKey')}
                            >
                              <Copy className="size-3" />
                            </Button>
                          </Tooltip>
                        )}
                        {apiUrl && (
                          <Tooltip text={copiedUrlKeyId === k.id ? t('setup.copiedUrl') : `${t('setup.copyUrl')}\n${apiUrl}`}>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => onCopyApiUrl(k.id, apiUrl)}
                              aria-label={copiedUrlKeyId === k.id ? t('setup.copiedUrl') : t('setup.copyUrl')}
                            >
                              {copiedUrlKeyId === k.id
                                ? <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
                                : <Link2 className="size-3" />}
                            </Button>
                          </Tooltip>
                        )}
                        {k.modelDiscovery && (
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => onDiscoverModels({ keyId: k.id, builtin: true })}
                            aria-label={t('keys.discoverModels')}
                            title={t('keys.discoverModels')}
                          >
                            <ListPlus className="size-3" />
                          </Button>
                        )}
                        {!k.keyless && (
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => onScopeKey(k.id)}
                            aria-label={t('keys.modelScope')}
                            title={t('keys.modelScope')}
                          >
                            <ListFilter className="size-3" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => checkKey.mutate(k.id)}
                          disabled={checkKey.isPending}
                          aria-label={t('keys.checkNow')}
                          title={t('keys.checkNow')}
                        >
                          <RefreshCw className={`size-3 ${isChecking ? 'animate-spin' : ''}`} />
                        </Button>
                        <ConfirmButton
                          variant="ghost"
                          size="icon-xs"
                          armedSize="xs"
                          className="text-muted-foreground hover:text-destructive"
                          confirmLabel={t('keys.confirmRemove')}
                          onConfirm={() => deleteKey.mutate(k.id)}
                          disabled={deleteKey.isPending}
                          title={t('common.remove')}
                          aria-label={t('common.remove')}
                        >
                          <Trash2 className="size-3" />
                        </ConfirmButton>
                      </div>
                    </div>

                    {checkinRequired && (
                      <ApinexCheckinNotice
                        disabled={resumeCheckinKey.isPending}
                        resuming={resumeCheckinKey.isPending && resumeCheckinKey.variables === k.id}
                        onResume={() => resumeCheckinKey.mutate(k.id)}
                      />
                    )}

                    <KeyCheckNotice
                      autoHealthCheck={k.autoHealthCheck}
                      keyCheckUnavailable={k.keyCheckUnavailable}
                      status={status}
                      lastHealthError={lastHealthError}
                      modelsAvailable={k.modelsAvailable}
                    />
                  </div>
                )
              })}
            </div>
          )}

          {/* Inline API key input (when unconfigured, or adding another BYOK key) */}
          {showKeyInput && (
            byokDisabled ? (
              <form onSubmit={handleInlineSubmit} className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">{t('keys.cardKeylessActiveHint')}</span>
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  className="h-8 px-3 shrink-0"
                  disabled={!canSubmitInline || saveKey.isPending}
                >
                  {saveKey.isPending ? t('common.saving') : t('keys.enable')}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleInlineSubmit} className="space-y-1.5">
                {(needsAccountId || needsProjectId) && (
                  <Input
                    value={secondaryId}
                    onChange={e => setSecondaryId(e.target.value)}
                    placeholder={platform === 'speechflow' ? 'keyId' : needsProjectId ? t('keys.projectId') : t('keys.accountId')}
                    className="h-8 font-mono text-xs"
                    autoComplete="off"
                  />
                )}
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <Input
                      type={showSecret ? 'text' : 'password'}
                      value={inlineKey}
                      onChange={e => setInlineKey(e.target.value)}
                      placeholder={
                        meta.keyless
                          ? t('keys.cardOptionalKeyPlaceholder')
                          : t('keys.cardPasteKeyPlaceholder', { provider: meta.cardName })
                      }
                      className="h-8 pr-8 font-mono text-xs"
                      autoComplete="new-password"
                      aria-label={t('keys.cardPasteKeyPlaceholder', { provider: meta.cardName })}
                    />
                    <button
                      type="button"
                      onClick={() => setShowSecret(v => !v)}
                      aria-label={showSecret ? t('keys.hideKey') : t('keys.showKey')}
                      className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showSecret ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </button>
                  </div>
                  <Button
                    type="submit"
                    variant="outline"
                    size="sm"
                    className="h-8 px-3 shrink-0"
                    disabled={!canSubmitInline || saveKey.isPending}
                  >
                    {saveKey.isPending ? t('common.saving') : t('common.save')}
                  </Button>
                  {addingInline && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 shrink-0"
                      onClick={() => { setAddingInline(false); setInlineKey(''); setSecondaryId('') }}
                    >
                      {t('common.cancel')}
                    </Button>
                  )}
                </div>
                {anonymousKeys.length > 0 && meta.keyless && (
                  <p className="text-[11px] text-muted-foreground">{t('keys.cardKeylessActiveHint')}</p>
                )}
              </form>
            )
          )}

          {/* Bottom Row: + Add Key (multi-BYOK), Models, Probe */}
          <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
            {!byokDisabled && configured && !addingInline && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs mr-auto"
                onClick={() => setAddingInline(true)}
              >
                <Plus className="size-3" />
                {t('keys.cardAddKey')}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={() => onOpenModelsModal(platform, meta.cardName)}
            >
              <RefreshCw className="size-3" />
              {modelCount > 0 ? `${t('nav.models')} (${modelCount})` : t('nav.models')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={probe.isPending || (!configured && !meta.keyless)}
              onClick={() => probe.mutate()}
            >
              <Activity className={`size-3 ${probe.isPending ? 'animate-pulse' : ''}`} />
              {probe.isPending ? t('keys.cardProbing') : t('keys.cardProbe')}
            </Button>
          </div>

          {/* Live Probe Status Line */}
          {probeResult && probeResult.ok && (
            <div className="flex items-start gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
              <span className="tabular-nums">
                {probeResult.poolSize > 0
                  ? t('keys.cardProbeOkPool', {
                      provider: meta.cardName,
                      ms: probeResult.latencyMs,
                      keys: probeResult.poolSize,
                      models: probeResult.modelCount,
                    })
                  : t('keys.cardProbeOkAnon', {
                      provider: meta.cardName,
                      ms: probeResult.latencyMs,
                      models: probeResult.modelCount,
                    })}
              </span>
            </div>
          )}
          {(probeError || (probeResult && !probeResult.ok)) && (
            <div className="flex items-start gap-1.5 text-xs text-rose-600 dark:text-rose-400">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span>{probeError || probeResult?.error}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
