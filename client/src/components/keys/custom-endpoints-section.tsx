import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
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
  Zap,
} from 'lucide-react'
import { apiFetch } from '@/lib/api'
import type { ApiKey, ApiKeyModel } from '../../../../shared/types'
import { Button, buttonVariants } from '@/components/ui/button'
import { ConfirmButton } from '@/components/confirm-button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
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
import { isHttpUrl } from '@/lib/validate'
import { formatSqliteUtcToLocalTime } from '@/lib/utils'
import { copyText } from '@/lib/clipboard'
import { groupHandle } from '@/lib/endpoint-groups'
import { formatPauseReturnTime, keyPausedUntil } from '@/lib/paused-keys'
import { deleteKeyFromCloud, syncLocalKeysToCloud } from '@/lib/cloud-sync'
import { invalidateSearchQueries } from '@/lib/search'
import {
  CUSTOM_MODEL_KIND_LABEL,
  customModelDeleteKey,
  customModelDeletePath,
  statusDot,
  statusLabelKey,
} from './shared'
import type { KeyBalance } from './quota-balance'
import { KeyCheckNotice } from './key-check-notice'
import { noAutoCheckHintKey } from './key-check-hint'

export interface CustomProviderGroup {
  value: string
  label: string
  url: string
  platform: string
  customGroup?: string | null
  keys: ApiKey[]
}

const METRIC_LABEL_KEY = {
  requests: 'freeTier.metricRequests',
  tokens: 'freeTier.metricTokens',
  credits: 'freeTier.metricCredits',
  neurons: 'freeTier.metricNeurons',
} as const

export function CustomEndpointsSection({
  groups,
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
  onAddKeyBaseUrl,
  onAddKeyFallback,
  onToggleBypass,
  onOpenCustomAdvanced,
  byokDisabled = false,
}: {
  groups: CustomProviderGroup[]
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
  onAddKeyBaseUrl: (baseUrl: string) => void
  onAddKeyFallback: () => void
  onToggleBypass: (platform: string) => void
  onOpenCustomAdvanced?: () => void
  byokDisabled?: boolean
}) {
  const { t, locale } = useI18n()
  const queryClient = useQueryClient()

  // Inline 4-field horizontal add form (matches Screenshot 2)
  const [endpointName, setEndpointName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [defaultModelId, setDefaultModelId] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [expandedKeyIds, setExpandedKeyIds] = useState<Set<number>>(new Set())

  const invalidateAll = () => {
    for (const qk of ['keys', 'health', 'fallback', 'models', 'embeddings', 'media', 'decision-models']) {
      queryClient.invalidateQueries({ queryKey: [qk] })
    }
    queryClient.invalidateQueries({ queryKey: ['fallback', 'routing'] })
    invalidateSearchQueries(queryClient)
  }

  const addCustomEndpoint = useMutation({
    meta: { silenceToast: true },
    mutationFn: () => {
      const trimmedName = endpointName.trim()
      const models = defaultModelId
        .split(/[\n,]+/)
        .map(s => s.trim())
        .filter(Boolean)
      return apiFetch('/api/keys/custom', {
        method: 'POST',
        body: JSON.stringify({
          baseUrl: baseUrl.trim(),
          models,
          label: trimmedName || undefined,
          groupLabel: trimmedName || undefined,
          apiKey: byokDisabled ? undefined : (apiKey.trim() || undefined),
          supportsTools: true,
        }),
      })
    },
    onSuccess: () => {
      invalidateAll()
      void syncLocalKeysToCloud()
      setEndpointName('')
      setBaseUrl('')
      setDefaultModelId('')
      setApiKey('')
      setShowKey(false)
      setFormError(null)
      toast.success(t('keys.modelAdded'))
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : String(err))
    },
  })

  const deleteKey = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/keys/${id}`, { method: 'DELETE' }),
    onMutate: (id: number) => ({ cloudId: groups.flatMap(g => g.keys).find(k => k.id === id)?.cloudId }),
    onSuccess: (_data, _id, context) => {
      invalidateAll()
      if (context?.cloudId) void deleteKeyFromCloud(context.cloudId)
    },
  })

  const deleteCustomModel = useMutation({
    mutationFn: (model: ApiKeyModel) => apiFetch(customModelDeletePath(model), { method: 'DELETE' }),
    onSuccess: () => {
      invalidateAll()
      void syncLocalKeysToCloud()
    },
  })

  const checkKey = useMutation({
    mutationFn: (keyId: number) => apiFetch(`/api/health/check/${keyId}`, { method: 'POST' }),
    onSuccess: (_data, keyId) => {
      const checked = groups.flatMap(g => g.keys).find(k => k.id === keyId)
      if (checked?.autoHealthCheck === false) toast.info(t(noAutoCheckHintKey(checked.keyCheckUnavailable)))
      invalidateAll()
    },
  })

  const probeKey = useMutation({
    meta: { silenceToast: true },
    mutationFn: (keyId: number) =>
      apiFetch<{ modelId: string; latencyMs: number; reasoning?: boolean; toolCalls?: boolean }>('/api/keys/custom/probe', {
        method: 'POST',
        body: JSON.stringify({ keyId }),
      }),
    onSuccess: (data) => {
      invalidateAll()
      const capability = (value: boolean | undefined) =>
        value === undefined ? t('keys.probeCapUnknown') : value ? t('keys.probeCapYes') : t('keys.probeCapNo')
      const capabilities = t('keys.probeCapabilities', {
        reasoning: capability(data.reasoning),
        tools: capability(data.toolCalls),
      })
      toast.success(`${t('keys.probeSuccess', { model: data.modelId, latency: data.latencyMs })} — ${capabilities}`)
    },
    onError: (error) => {
      toast.error(t('keys.probeFailed', { reason: error instanceof Error ? error.message : String(error) }))
    },
  })

  const togglePlatform = useMutation({
    mutationFn: ({ enabled, group }: { enabled: boolean; group?: string | null }) =>
      apiFetch('/api/keys/platform/custom', {
        method: 'PATCH',
        body: JSON.stringify(group === undefined ? { enabled } : { enabled, group }),
      }),
    onSuccess: () => {
      invalidateAll()
      void syncLocalKeysToCloud()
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

  function copyGroupHandle(label: string) {
    const handle = `#${groupHandle(label)}`
    void copyText(handle).then(ok => {
      if (ok) toast.success(t('keys.groupHandleCopied', { handle }))
      else toast.error(t('keys.groupHandleCopyFailed'))
    })
  }

  function toggleExpandedKey(id: number) {
    setExpandedKeyIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!baseUrl.trim() || !isHttpUrl(baseUrl.trim())) {
      setFormError(`${t('validation.url')} (https://api.example.com/v1)`)
      return
    }
    if (!defaultModelId.trim()) {
      setFormError(t('keys.customModelRequired'))
      return
    }
    setFormError(null)
    addCustomEndpoint.mutate()
  }

  return (
    <section className="rounded-2xl border bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div role="heading" aria-level={2} className="text-base font-semibold tracking-tight">
            {t('keys.customSectionTitle')}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t('keys.customSectionSubtitle')}
          </p>
        </div>
        {onOpenCustomAdvanced && (
          <Button type="button" variant="outline" size="xs" onClick={onOpenCustomAdvanced}>
            <Sparkles className="size-3" />
            {t('keys.customAdvanced')}
          </Button>
        )}
      </div>

      {/* Horizontal 4-field add bar matching Screenshot 2 */}
      <form
        onSubmit={handleAddSubmit}
        className="rounded-xl border bg-muted/20 p-3.5"
      >
        <div className={`grid grid-cols-1 gap-3 md:items-end ${byokDisabled ? 'md:grid-cols-[1fr_1.3fr_1fr_auto]' : 'md:grid-cols-[1fr_1.3fr_1fr_1fr_auto]'}`}>
          <div className="space-y-1.5">
            <Label htmlFor="custom-bar-name" className="text-xs text-muted-foreground">
              {t('keys.customEndpointName')}
            </Label>
            <Input
              id="custom-bar-name"
              value={endpointName}
              onChange={e => setEndpointName(e.target.value)}
              placeholder={t('keys.customEndpointNamePlaceholder')}
              className="h-9 bg-background text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="custom-bar-url" className="text-xs text-muted-foreground">
              {t('keys.customBaseUrlOpenAI')}
            </Label>
            <Input
              id="custom-bar-url"
              value={baseUrl}
              onChange={e => setBaseUrl(e.target.value)}
              placeholder="https://api.example.com/v1"
              className="h-9 bg-background font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="custom-bar-model" className="text-xs text-muted-foreground">
              {t('keys.customDefaultModelId')}
            </Label>
            <Input
              id="custom-bar-model"
              value={defaultModelId}
              onChange={e => setDefaultModelId(e.target.value)}
              placeholder="llama-3.3-70b"
              className="h-9 bg-background font-mono text-xs"
            />
          </div>
          {!byokDisabled && (
            <div className="space-y-1.5">
              <Label htmlFor="custom-bar-key" className="text-xs text-muted-foreground">
                {t('keys.customApiKeyOptional')}
              </Label>
              <div className="relative">
                <Input
                  id="custom-bar-key"
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={e => setApiKey(e.target.value)}
                  placeholder="sk-..."
                  autoComplete="new-password"
                  className="h-9 bg-background pr-8 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowKey(v => !v)}
                  aria-label={showKey ? t('keys.hideKey') : t('keys.showKey')}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>
              </div>
            </div>
          )}
          <Button
            type="submit"
            disabled={addCustomEndpoint.isPending}
            className="h-9 bg-foreground text-background hover:bg-foreground/90 px-4 shrink-0"
          >
            <Plus className="size-3.5" />
            {addCustomEndpoint.isPending ? t('common.saving') : t('keys.customBarAdd')}
          </Button>
        </div>
        {byokDisabled && (
          <p className="mt-2 text-[11px] text-muted-foreground">
            Auth-free custom endpoints only — BYOK API keys are not saved in local accounts.
          </p>
        )}
        {formError && <p className="mt-2 text-xs text-destructive">{formError}</p>}
      </form>

      {/* Configured Custom Endpoints */}
      {groups.length > 0 && (
        <div className="space-y-3">
          {groups.map(group => {
            const healthyCount = group.keys.filter(k => statusOf(k) === 'healthy' && keyPausedUntil(k) === null).length
            const pausedCount = group.keys.filter(k => keyPausedUntil(k) !== null).length
            const issueCount = group.keys.filter(k => isIssue(statusOf(k))).length

            return (
              <div key={group.value} className="rounded-xl border bg-background/60 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Switch
                    checked={group.keys.some(k => k.enabled)}
                    onCheckedChange={(checked) =>
                      togglePlatform.mutate({ enabled: checked, group: group.customGroup })
                    }
                    disabled={togglePlatform.isPending}
                  />
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold">{group.label}</h3>
                    <Badge variant="secondary" className="tabular-nums">{group.keys.length}</Badge>
                    {group.customGroup && (
                      <Tooltip text={t('keys.groupHandleHint', { handle: groupHandle(group.customGroup) })}>
                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                          #{groupHandle(group.customGroup)}
                        </code>
                      </Tooltip>
                    )}
                    <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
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
                  </div>

                  <DropdownMenu>
                    <DropdownMenuTrigger
                      className={buttonVariants({ variant: 'ghost', size: 'icon-xs' })}
                      aria-label={t('keys.providerActions')}
                    >
                      <MoreHorizontal />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      {!byokDisabled && (
                        <DropdownMenuItem
                          onClick={() => {
                            const baseUrls = [...new Set(group.keys.map(k => k.baseUrl).filter((u): u is string => Boolean(u)))]
                            if (baseUrls.length === 1) {
                              onAddKeyBaseUrl(baseUrls[0])
                              return
                            }
                            onAddKeyFallback()
                          }}
                        >
                          {t('keys.addAnotherKey')}
                          <KeyRound className="ml-auto size-3.5" />
                        </DropdownMenuItem>
                      )}
                      {group.customGroup && (
                        <DropdownMenuItem onClick={() => copyGroupHandle(group.customGroup!)}>
                          {t('keys.copyGroupHandle')}
                          <Copy className="ml-auto size-3.5" />
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onClick={() => onAddCustomModel({ platform: 'custom' })}>
                        {t('keys.addCustomModel')}
                        <Sparkles className="ml-auto size-3.5" />
                      </DropdownMenuItem>
                      {proxyEnabled && (
                        <DropdownMenuCheckboxItem
                          checked={!bypassPlatforms.includes('custom')}
                          onCheckedChange={() => onToggleBypass('custom')}
                          closeOnClick={false}
                        >
                          {t('keys.routeViaProxy')}
                        </DropdownMenuCheckboxItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <div className="rounded-xl border divide-y bg-card overflow-hidden">
                  {group.keys.map((k, idx) => {
                    const status = statusOf(k)
                    const health = healthKeyMap.get(k.id)
                    const lastChecked = health?.lastCheckedAt ?? k.lastCheckedAt
                    const lastWorked = health?.lastHealthyAt ?? k.lastHealthyAt ?? null
                    const lastHealthError = health?.lastHealthError ?? k.lastHealthError
                    const balance = balanceOf.get(k.id)
                    const customModels = k.models ?? []
                    const hasCustomModels = customModels.length > 0
                    const isExpanded = expandedKeyIds.has(k.id)
                    const isChecking = checkKey.isPending && checkKey.variables === k.id
                    const pausedUntilMs = keyPausedUntil(k)
                    const pausedUntilLabel = pausedUntilMs !== null ? formatPauseReturnTime(pausedUntilMs) : ''
                    const apiUrl = k.apiUrl ?? k.baseUrl ?? null

                    return (
                      <div key={k.id} className="bg-card">
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-2.5 gap-y-1.5 px-3.5 py-2.5 hover:bg-muted/30 transition-colors">
                          <Switch
                            size="sm"
                            checked={k.enabled}
                            onCheckedChange={(checked) => setKeyEnabled.mutate({ id: k.id, enabled: checked })}
                            disabled={setKeyEnabled.isPending && setKeyEnabled.variables?.id === k.id}
                            aria-label={t('keys.enable')}
                          />
                          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">#{idx + 1}</span>
                          <span className={`size-1.5 rounded-full flex-shrink-0 ${pausedUntilMs !== null ? 'bg-amber-500' : (statusDot[status] ?? statusDot.unknown)}`} />
                          {hasCustomModels && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="size-6 p-0 text-muted-foreground"
                              onClick={() => toggleExpandedKey(k.id)}
                              title={isExpanded ? t('common.hide') : t('common.show')}
                            >
                              <ChevronDown className={`size-3 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                            </Button>
                          )}
                          <code className={`text-xs font-mono shrink-0 ${k.enabled ? '' : 'opacity-50'}`}>{k.maskedKey}</code>
                          <button
                            type="button"
                            onClick={() => onEditKey(k)}
                            title={t('keys.editKey')}
                            className={`max-w-[180px] truncate rounded text-xs hover:text-foreground hover:underline underline-offset-2 ${k.label ? 'text-muted-foreground' : 'text-muted-foreground/50'}`}
                          >
                            {k.label || t('keys.editKey')}
                          </button>
                          {k.baseUrl && (
                            <code className="max-w-[220px] truncate font-mono text-[11px] text-muted-foreground" title={k.baseUrl}>
                              {k.baseUrl}
                            </code>
                          )}
                          {pausedUntilMs !== null ? (
                            <span
                              className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium tabular-nums text-amber-800 dark:bg-amber-400/15 dark:text-amber-300"
                              data-testid="key-paused-badge"
                            >
                              {pausedUntilLabel
                                ? t('pausedKeys.keyPausedUntil', { time: pausedUntilLabel })
                                : t('pausedKeys.keyPaused')}
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">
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
                            <Badge variant="secondary" className="text-[10px] text-muted-foreground">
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
                              <span className="text-[11px] text-muted-foreground tabular-nums">
                                {formatSqliteUtcToLocalTime(lastChecked, { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </Tooltip>
                          )}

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
                            {!k.keyless && (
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
                            {!byokDisabled && !k.keyless && (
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
                            {k.baseUrl && (
                              <>
                                {!byokDisabled && (
                                  <Tooltip text={t('keys.cardAddKey')}>
                                    <Button
                                      variant="ghost"
                                      size="icon-xs"
                                      onClick={() => onAddKeyBaseUrl(k.baseUrl!)}
                                      aria-label={t('keys.addKey')}
                                    >
                                      <KeyRound className="size-3" />
                                    </Button>
                                  </Tooltip>
                                )}
                                <Tooltip text={t('keys.discoverModels')}>
                                  <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    onClick={() => onDiscoverModels({ keyId: k.id, builtin: false })}
                                    aria-label={t('keys.discoverModels')}
                                  >
                                    <ListPlus className="size-3" />
                                  </Button>
                                </Tooltip>
                                <Tooltip text={t('keys.addCustomModel')}>
                                  <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    onClick={() => onAddCustomModel({ platform: 'custom', keyId: k.id })}
                                    aria-label={t('keys.addCustomModel')}
                                  >
                                    <Sparkles className="size-3" />
                                  </Button>
                                </Tooltip>
                                <Tooltip text={t('keys.testModels')}>
                                  <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    onClick={() => onTestModels({ platform: 'custom', keyId: k.id, label: k.label || k.baseUrl! })}
                                    aria-label={t('keys.testModels')}
                                  >
                                    <FlaskConical className="size-3" />
                                  </Button>
                                </Tooltip>
                                <Tooltip text={t('keys.probeNow')}>
                                  <ConfirmButton
                                    variant="ghost"
                                    size="icon-xs"
                                    armedSize="xs"
                                    confirmLabel={t('keys.probeConfirm')}
                                    onConfirm={() => probeKey.mutate(k.id)}
                                    disabled={probeKey.isPending}
                                    title={t('keys.probeNow')}
                                    aria-label={t('keys.probeNow')}
                                  >
                                    <Zap className={`size-3 ${probeKey.isPending ? 'animate-pulse' : ''}`} />
                                  </ConfirmButton>
                                </Tooltip>
                              </>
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

                        <KeyCheckNotice
                          autoHealthCheck={k.autoHealthCheck}
                          keyCheckUnavailable={k.keyCheckUnavailable}
                          status={status}
                          lastHealthError={lastHealthError}
                          modelsAvailable={k.modelsAvailable}
                        />

                        {hasCustomModels && isExpanded && (
                          <div className="border-t bg-muted/20 px-4 py-2.5 flex flex-wrap gap-2">
                            {customModels.map(model => (
                              <div key={customModelDeleteKey(model)} className="inline-flex min-w-0 items-center gap-2 rounded-md border bg-background px-2 py-1 text-[11px]">
                                <span className="rounded border px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                                  {t(CUSTOM_MODEL_KIND_LABEL[model.kind])}
                                </span>
                                <span className="max-w-[180px] truncate font-medium" title={model.modelId}>
                                  {model.displayName}
                                </span>
                                <ConfirmButton
                                  className="h-5 px-1 text-muted-foreground hover:text-destructive"
                                  disabled={deleteCustomModel.isPending}
                                  onConfirm={() => deleteCustomModel.mutate(model)}
                                  title={t('common.remove')}
                                  aria-label={t('common.remove')}
                                >
                                  <Trash2 className="size-3" />
                                </ConfirmButton>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
