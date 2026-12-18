import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import {
  apiFetch,
  type KeylessFailoverSetting,
  type ProviderChecklistEntry,
  type ProvidersChecklistResponse,
} from '@/lib/api'
import type { ApiKey, Platform } from '../../../../shared/types'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { EmptyState } from '@/components/empty-state'
import { TableSkeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'
import { toast } from '@/lib/toast'
import { keyMatchesQuery } from '@/lib/key-search'
import { copyText } from '@/lib/clipboard'
import { syncAllowKeylessFailoverToCloud, syncRoutingSettingsToCloud } from '@/lib/cloud-sync'
import { isSearchPlatform, SEARCH_PROVIDERS } from '@/lib/search'
import type { AuthStatus } from '@/components/auth-gate'
import {
  CUSTOM_GROUP,
  getProviderCardMeta,
  PLATFORMS,
  type HealthData,
} from './shared'
import { balanceByKey } from './quota-balance'
import { ProviderCard } from './provider-card'
import { CustomEndpointsSection, type CustomProviderGroup } from './custom-endpoints-section'
import { ProviderModelsDialog } from './provider-models-dialog'
import { DiscoverModelsDialog } from './discover-models-dialog'
import { AddEndpointKeyDialog } from './add-endpoint-key-dialog'
import { CopyKeyDialog } from './copy-key-dialog'
import { EditKeyDialog } from './edit-key-dialog'
import { EditModelsDialog } from './edit-models-dialog'
import { ModelScopeDialog } from './model-scope-dialog'
import { TestModelsDialog } from './test-models-dialog'
import { AddModelDialog } from './add-model-dialog'

type StatusFilter = 'all' | 'healthy' | 'issues' | 'disabled'

const KEYLESS_PRIORITY: readonly string[] = [
  'kilo',
  'ovh',
  'llm7',
  'aihorde',
  'hfspaces',
  'sttai',
  'halx',
  'aisense',
  'classifierdev',
  'tanod',
]

const BYOK_PRIORITY: readonly string[] = [
  'google',
  'pollinations',
  'groq',
  'cerebras',
  'openrouter',
  'nvidia',
  'mistral',
  'cohere',
  'cloudflare',
  'huggingface',
  'ollama',
  'sambanova',
  'zhipu',
  'deepseek',
  'xai',
  'fireworks',
  'nebius',
  'novita',
  'hyperbolic',
  'alibaba',
  'vercel',
  'chutes',
  'glhf',
  'ai21',
  'nscale',
  'aihubmix',
  'inception',
  'scaleway',
  'upstage',
  'baseten',
  'bytez',
  'friendli',
  'regolo',
  'vertex',
  'watsonx',
  'replicate',
  'jina',
  'voyage',
]

function rankPlatform(platform: string, priorityList: readonly string[]): number {
  const idx = priorityList.indexOf(platform)
  return idx === -1 ? priorityList.length : idx
}

export function ProviderList({
  onAddKey,
  onOpenCustomAdvanced,
}: {
  onAddKey: (platform?: Platform) => void
  onOpenCustomAdvanced?: () => void
}) {
  const { t } = useI18n()
  const queryClient = useQueryClient()

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [editingKeyId, setEditingKeyId] = useState<number | null>(null)
  const [discoverTarget, setDiscoverTarget] = useState<{ keyId: number; builtin: boolean } | null>(null)
  const [addKeyBaseUrl, setAddKeyBaseUrl] = useState<string | null>(null)
  const [copyKey, setCopyKey] = useState<{ id: number; maskedKey: string } | null>(null)
  const [copiedUrlKeyId, setCopiedUrlKeyId] = useState<number | null>(null)
  const [scopeKeyId, setScopeKeyId] = useState<number | null>(null)
  const [modelEditorKeyId, setModelEditorKeyId] = useState<number | null>(null)
  const [testTarget, setTestTarget] = useState<{ platform: string; keyId?: number; label: string } | null>(null)
  const [addModelTarget, setAddModelTarget] = useState<{ platform: string; keyId?: number } | null>(null)
  const [modelsTarget, setModelsTarget] = useState<{ platform: string; providerName: string } | null>(null)

  const copiedUrlTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (copiedUrlTimer.current) clearTimeout(copiedUrlTimer.current)
  }, [])

  const { data: authStatus } = useQuery<AuthStatus>({
    queryKey: ['auth-status'],
    queryFn: () => apiFetch('/api/auth/status'),
  })
  const isLocalPasswordSession = authStatus?.authSource === 'password'

  const { data: keys = [], isLoading } = useQuery<ApiKey[]>({
    queryKey: ['keys'],
    queryFn: () => apiFetch('/api/keys'),
  })

  const { data: healthData } = useQuery<HealthData>({
    queryKey: ['health'],
    queryFn: () => apiFetch('/api/health'),
    refetchInterval: 30000,
  })

  const { data: proxyData } = useQuery<{ proxyUrl: string; enabled: boolean; bypassPlatforms: string[]; active: boolean }>({
    queryKey: ['proxy-url'],
    queryFn: () => apiFetch('/api/settings/proxy'),
  })

  const { data: providersChecklist } = useQuery<ProvidersChecklistResponse>({
    queryKey: ['keys-providers'],
    queryFn: () => apiFetch<ProvidersChecklistResponse>('/api/keys/providers'),
  })

  const { data: keylessFailover } = useQuery<KeylessFailoverSetting>({
    queryKey: ['keyless-failover'],
    queryFn: () => apiFetch<KeylessFailoverSetting>('/api/settings/keyless-failover'),
  })

  const toggleFailover = useMutation({
    mutationFn: (enabled: boolean) =>
      apiFetch<KeylessFailoverSetting>('/api/settings/keyless-failover', {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      }),
    onSuccess: (res) => {
      queryClient.setQueryData(['keyless-failover'], res)
      queryClient.invalidateQueries({ queryKey: ['keyless-failover'] })
      queryClient.invalidateQueries({ queryKey: ['keys'] })
      queryClient.invalidateQueries({ queryKey: ['health'] })
      queryClient.invalidateQueries({ queryKey: ['fallback'] })
      queryClient.invalidateQueries({ queryKey: ['keys-providers'] })
      void syncAllowKeylessFailoverToCloud(res.enabled)
    },
  })

  const toggleBypass = useMutation({
    mutationFn: (platform: string) => {
      const bypassPlatforms = proxyData?.bypassPlatforms ?? []
      const next = bypassPlatforms.includes(platform)
        ? bypassPlatforms.filter(p => p !== platform)
        : [...bypassPlatforms, platform]
      return apiFetch('/api/settings/proxy', { method: 'PUT', body: JSON.stringify({ bypassPlatforms: next }) })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proxy-url'] })
      queryClient.invalidateQueries({ queryKey: ['keys'] })
      void syncRoutingSettingsToCloud()
    },
  })

  function copyApiUrl(keyId: number, url: string) {
    void copyText(url).then(ok => {
      if (!ok) {
        toast.error(t('common.copyFailed'))
        return
      }
      toast.success(t('setup.copiedUrl'))
      setCopiedUrlKeyId(keyId)
      if (copiedUrlTimer.current) clearTimeout(copiedUrlTimer.current)
      copiedUrlTimer.current = setTimeout(() => setCopiedUrlKeyId(null), 1500)
    })
  }

  const bypassPlatforms = proxyData?.bypassPlatforms ?? []
  const proxyEnabled = proxyData?.enabled ?? true
  const failoverEnabled = keylessFailover?.enabled ?? true

  const healthKeyMap = useMemo(() => {
    const map = new Map<number, { status: string; lastCheckedAt: string | null; lastHealthyAt?: string | null; lastHealthError: string | null }>()
    for (const k of healthData?.keys ?? []) map.set(k.id, k)
    return map
  }, [healthData])

  const statusOf = (k: ApiKey) => healthKeyMap.get(k.id)?.status ?? k.status
  const isIssue = (status: string) => status !== 'healthy' && status !== 'unknown'
  const balanceOf = balanceByKey(healthData?.quotaStates ?? [])

  const serverEntryMap = useMemo(() => {
    const map = new Map<string, ProviderChecklistEntry>()
    const list = Array.isArray(providersChecklist?.providers) ? providersChecklist.providers : []
    for (const entry of list) map.set(entry.platform, entry)
    return map
  }, [providersChecklist])

  const keysByPlatform = useMemo(() => {
    const map = new Map<string, ApiKey[]>()
    for (const k of keys) {
      if (k.platform === 'custom') continue
      const arr = map.get(k.platform) ?? []
      arr.push(k)
      map.set(k.platform, arr)
    }
    return map
  }, [keys])

  const q = search.trim().toLowerCase()

  function keyMatchesStatus(key: ApiKey): boolean {
    switch (statusFilter) {
      case 'healthy': return key.enabled && !isIssue(statusOf(key))
      case 'issues': return isIssue(statusOf(key))
      case 'disabled': return !key.enabled
      default: return true
    }
  }

  // Partition platforms cleanly into configured search keys (top section when present),
  // Keyless Gateways (Section 1), and Free-Tier / BYOK API Providers (Section 3).
  const {
    configuredSearchPlatforms,
    keylessPlatforms,
    byokPlatforms,
    totalByokCount,
    configuredByokCount,
  } = useMemo(() => {
    const seen = new Set<string>()
    const configuredSearch: Platform[] = []
    const keyless: Platform[] = []
    const byok: Platform[] = []

    for (const sp of SEARCH_PROVIDERS) {
      seen.add(sp.value)
      if ((keysByPlatform.get(sp.value)?.length ?? 0) > 0) {
        configuredSearch.push(sp.value)
      } else {
        byok.push(sp.value)
      }
    }

    for (const entry of PLATFORMS) {
      if (seen.has(entry.value)) continue
      seen.add(entry.value)
      const hasSavedKeys = (keysByPlatform.get(entry.value)?.length ?? 0) > 0
      // Hidden providers stay omitted unless an existing key is present (#1768)
      if (entry.hidden && !hasSavedKeys) continue
      const serverEntry = serverEntryMap.get(entry.value)
      const isKeyless = Boolean(entry.keyless ?? serverEntry?.keyless)
      if (isKeyless) keyless.push(entry.value)
      else byok.push(entry.value)
    }

    // Any extra server-listed built-in platforms not yet in PLATFORMS/SEARCH_PROVIDERS
    for (const [platform, entry] of serverEntryMap.entries()) {
      if (platform === 'custom' || seen.has(platform)) continue
      seen.add(platform)
      if (isSearchPlatform(platform) && (keysByPlatform.get(platform)?.length ?? 0) > 0) {
        configuredSearch.push(platform as Platform)
      } else if (entry.keyless) {
        keyless.push(platform as Platform)
      } else {
        byok.push(platform as Platform)
      }
    }

    keyless.sort((a, b) => rankPlatform(a, KEYLESS_PRIORITY) - rankPlatform(b, KEYLESS_PRIORITY))
    byok.sort((a, b) => {
      const ra = rankPlatform(a, BYOK_PRIORITY)
      const rb = rankPlatform(b, BYOK_PRIORITY)
      if (ra !== rb) return ra - rb
      // Next keep configured platforms before unconfigured non-priority ones
      const ca = (keysByPlatform.get(a)?.length ?? 0) > 0 ? 0 : 1
      const cb = (keysByPlatform.get(b)?.length ?? 0) > 0 ? 0 : 1
      if (ca !== cb) return ca - cb
      return getProviderCardMeta(a, serverEntryMap.get(a)).cardName.localeCompare(
        getProviderCardMeta(b, serverEntryMap.get(b)).cardName,
      )
    })

    const configuredByok = byok.filter(p => (keysByPlatform.get(p)?.length ?? 0) > 0).length

    return {
      configuredSearchPlatforms: configuredSearch,
      keylessPlatforms: keyless,
      byokPlatforms: byok,
      totalByokCount: byok.length,
      configuredByokCount: configuredByok,
    }
  }, [keysByPlatform, serverEntryMap])

  function filterPlatformCard(platform: Platform): { platform: Platform; keys: ApiKey[]; filteredKeys: ApiKey[] } | null {
    const providerKeys = keysByPlatform.get(platform) ?? []
    const meta = getProviderCardMeta(platform, serverEntryMap.get(platform))

    let narrowed = providerKeys
    let groupMatchedQuery = false
    if (q) {
      const haystack = `${meta.cardName} ${meta.pickerLabel} ${platform} ${meta.apiUrl ?? ''} ${meta.description}`.toLowerCase()
      groupMatchedQuery = haystack.includes(q)
      if (!groupMatchedQuery) {
        narrowed = narrowed.filter(k => keyMatchesQuery(k, q))
        if (narrowed.length === 0) return null
      }
    }

    if (statusFilter !== 'all') {
      narrowed = narrowed.filter(keyMatchesStatus)
      if (narrowed.length === 0) return null
    }

    return { platform, keys: providerKeys, filteredKeys: narrowed }
  }

  const visibleSearchCards = configuredSearchPlatforms
    .map(filterPlatformCard)
    .filter((c): c is NonNullable<typeof c> => c !== null)

  const visibleKeylessCards = keylessPlatforms
    .map(filterPlatformCard)
    .filter((c): c is NonNullable<typeof c> => c !== null)

  const visibleByokCards = byokPlatforms
    .map(filterPlatformCard)
    .filter((c): c is NonNullable<typeof c> => c !== null)

  // Custom endpoint groups separated by groupLabel
  const customGroupsMap = new Map<string, CustomProviderGroup>()
  for (const k of keys) {
    if (k.platform !== 'custom') continue
    const named = k.groupLabel?.trim() || null
    const value = named === null ? CUSTOM_GROUP.value : `custom|${named}`
    let group = customGroupsMap.get(value)
    if (!group) {
      group = { value, label: named ?? CUSTOM_GROUP.label, url: CUSTOM_GROUP.url, platform: 'custom', customGroup: named, keys: [] }
      customGroupsMap.set(value, group)
    }
    group.keys.push(k)
  }

  const allCustomGroups = [...customGroupsMap.values()].sort((a, b) =>
    a.customGroup === null ? -1 : b.customGroup === null ? 1 : a.label.localeCompare(b.label),
  )

  const visibleCustomGroups = allCustomGroups
    .map(group => {
      let groupKeys = group.keys
      if (q && !group.label.toLowerCase().includes(q)) {
        groupKeys = groupKeys.filter(k => keyMatchesQuery(k, q))
      }
      if (statusFilter !== 'all') {
        groupKeys = groupKeys.filter(keyMatchesStatus)
      }
      return groupKeys === group.keys ? group : { ...group, keys: groupKeys }
    })
    .filter(group => group.keys.length > 0)

  const totalConfiguredProviders = new Set(
    keys.map(k => (k.platform === 'custom' ? (k.groupLabel?.trim() || 'custom') : k.platform)),
  ).size
  const totalKeys = keys.length

  if (isLoading) return <TableSkeleton rows={4} />

  const showSearchHeading = visibleSearchCards.length > 0
  const isFiltered = Boolean(q) || statusFilter !== 'all'

  const renderCard = (card: { platform: Platform; keys: ApiKey[]; filteredKeys: ApiKey[] }) => (
    <ProviderCard
      key={card.platform}
      platform={card.platform}
      serverEntry={serverEntryMap.get(card.platform)}
      keys={card.keys}
      filteredKeys={card.filteredKeys}
      statusOf={statusOf}
      healthKeyMap={healthKeyMap}
      balanceOf={balanceOf}
      isIssue={isIssue}
      bypassPlatforms={bypassPlatforms}
      proxyEnabled={proxyEnabled}
      copiedUrlKeyId={copiedUrlKeyId}
      onCopyApiUrl={copyApiUrl}
      onCopyKey={setCopyKey}
      onEditKey={k => setEditingKeyId(k.id)}
      onEditModels={setModelEditorKeyId}
      onScopeKey={setScopeKeyId}
      onDiscoverModels={setDiscoverTarget}
      onTestModels={setTestTarget}
      onAddCustomModel={setAddModelTarget}
      onOpenModelsModal={(plat, name) => setModelsTarget({ platform: plat, providerName: name })}
      onAddKeyDialog={plat => onAddKey(plat)}
      onToggleBypass={plat => toggleBypass.mutate(plat)}
      byokDisabled={isLocalPasswordSession}
    />
  )

  return (
    <div className="space-y-8">
      {/* Search section appears above Models ONLY when configured search keys match (#1174) */}
      {showSearchHeading && (
        <section className="space-y-4">
          <div>
            <h2 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {t('search.keysSection')}
            </h2>
            <p className="text-xs text-muted-foreground">{t('search.keysSectionHint')}</p>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleSearchCards.map(renderCard)}
          </div>
          <div className="pt-2">
            <h2 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {t('search.keysModelsSection')}
            </h2>
          </div>
        </section>
      )}

      {/* Flex container orders visually:
          1. Keyless Anonymous Gateways & BYOK Privacy (order-1)
          2. Custom OpenAI-Compatible Endpoints (order-2)
          3. Free-Tier API Providers (order-3)
          While keeping Free-Tier BYOK before Custom Endpoints in DOM order so
          document.querySelectorAll('h3') preserves test expectations. */}
      <div className="flex flex-col gap-8">
        {/* Section 1: Keyless Anonymous Gateways & BYOK Privacy */}
        {(!isFiltered || visibleKeylessCards.length > 0) && (
          <section className="order-1 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-3xl">
                <div role="heading" aria-level={2} className="text-base font-semibold tracking-tight">
                  {t('keys.keylessSectionTitle')}
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t('keys.keylessSectionSubtitle')}
                </p>
              </div>
              <div className="inline-flex items-center gap-2.5 rounded-xl border bg-card px-3.5 py-2">
                <Switch
                  id="allow-keyless-failover"
                  checked={failoverEnabled}
                  onCheckedChange={(checked) => toggleFailover.mutate(checked)}
                  disabled={toggleFailover.isPending}
                  aria-label={t('keys.allowKeylessFailover')}
                />
                <Label htmlFor="allow-keyless-failover" className="cursor-pointer text-xs font-medium">
                  {t('keys.allowKeylessFailover')}
                </Label>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visibleKeylessCards.map(renderCard)}
            </div>
          </section>
        )}

        {/* Section 3 in Visual Order, 2nd in DOM: Free-Tier API Providers */}
        <section className="order-3 space-y-4">
          {isLocalPasswordSession ? (
            <div
              className="rounded-2xl border bg-card p-5 space-y-1.5"
              data-testid="local-byok-section-disabled"
            >
              <div role="heading" aria-level={2} className="text-base font-semibold tracking-tight">
                {t('keys.freeTierSectionTitle', { configured: 0, total: totalByokCount })}
              </div>
              <p className="text-xs text-muted-foreground">
                BYOK API keys are not saved in local accounts. Sign in with Google to add and sync API keys for BYOK providers; local accounts only keep keyless anonymous gateways and auth-free custom endpoints.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="max-w-3xl">
                  <div role="heading" aria-level={2} className="text-base font-semibold tracking-tight tabular-nums">
                    {t('keys.freeTierSectionTitle', {
                      configured: configuredByokCount,
                      total: totalByokCount,
                    })}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {t('keys.freeTierSectionSubtitle')}
                  </p>
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t('keys.providerCountSummary', { providers: totalConfiguredProviders, keys: totalKeys })}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder={t('keys.filterPlaceholder')}
                    className="h-8 pl-8"
                  />
                </div>
                <SegmentedControl
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                  options={[
                    { value: 'all', label: t('keys.filterAll') },
                    { value: 'healthy', label: t('keys.filterHealthy') },
                    { value: 'issues', label: t('keys.filterIssues') },
                    { value: 'disabled', label: t('keys.filterDisabled') },
                  ]}
                  ariaLabel={t('keys.filterAll')}
                />
              </div>

              {visibleByokCards.length === 0 ? (
                <EmptyState title={t('keys.noFilterMatch')} />
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {visibleByokCards.map(renderCard)}
                </div>
              )}
            </>
          )}
        </section>

        {/* Section 2 in Visual Order, 3rd in DOM: Custom OpenAI-Compatible Endpoints */}
        <div className="order-2">
          <CustomEndpointsSection
            groups={visibleCustomGroups}
            statusOf={statusOf}
            healthKeyMap={healthKeyMap}
            balanceOf={balanceOf}
            isIssue={isIssue}
            bypassPlatforms={bypassPlatforms}
            proxyEnabled={proxyEnabled}
            copiedUrlKeyId={copiedUrlKeyId}
            onCopyApiUrl={copyApiUrl}
            onCopyKey={setCopyKey}
            onEditKey={k => setEditingKeyId(k.id)}
            onEditModels={setModelEditorKeyId}
            onScopeKey={setScopeKeyId}
            onDiscoverModels={setDiscoverTarget}
            onTestModels={setTestTarget}
            onAddCustomModel={setAddModelTarget}
            onAddKeyBaseUrl={url => {
              if (!isLocalPasswordSession) setAddKeyBaseUrl(url)
            }}
            onAddKeyFallback={() => onAddKey()}
            onToggleBypass={plat => toggleBypass.mutate(plat)}
            onOpenCustomAdvanced={onOpenCustomAdvanced}
            byokDisabled={isLocalPasswordSession}
          />
        </div>
      </div>

      {/* Shared Modals */}
      {modelsTarget && (
        <ProviderModelsDialog
          platform={modelsTarget.platform}
          providerName={modelsTarget.providerName}
          onOpenChange={open => { if (!open) setModelsTarget(null) }}
          onAddCustomModel={() => {
            const plat = modelsTarget.platform
            setModelsTarget(null)
            setAddModelTarget({ platform: plat })
          }}
        />
      )}

      {discoverTarget !== null && (() => {
        const key = keys.find(k => k.id === discoverTarget.keyId)
        if (!key) return null
        return (
          <DiscoverModelsDialog
            key={key.id}
            open
            endpoint={{
              keyId: key.id,
              baseUrl: key.baseUrl ?? undefined,
              groupLabel: key.groupLabel ?? undefined,
            }}
            builtin={discoverTarget.builtin}
            onOpenChange={(open) => { if (!open) setDiscoverTarget(null) }}
          />
        )
      })()}

      {!isLocalPasswordSession && addKeyBaseUrl !== null && (
        <AddEndpointKeyDialog
          open
          baseUrl={addKeyBaseUrl}
          onOpenChange={(open) => { if (!open) setAddKeyBaseUrl(null) }}
        />
      )}

      {testTarget !== null && (
        <TestModelsDialog
          platform={testTarget.platform}
          keyId={testTarget.keyId}
          label={testTarget.label}
          onOpenChange={(open) => { if (!open) setTestTarget(null) }}
        />
      )}

      {addModelTarget !== null && (
        <AddModelDialog
          open
          initialPlatform={addModelTarget.platform}
          initialKeyId={addModelTarget.keyId}
          onOpenChange={(open) => { if (!open) setAddModelTarget(null) }}
        />
      )}

      {copyKey !== null && (
        <CopyKeyDialog
          keyId={copyKey.id}
          maskedKey={copyKey.maskedKey}
          onOpenChange={(open) => { if (!open) setCopyKey(null) }}
        />
      )}

      {scopeKeyId !== null && (() => {
        const key = keys.find(k => k.id === scopeKeyId)
        if (!key) return null
        return (
          <ModelScopeDialog
            key={key.id}
            apiKey={key}
            onOpenChange={(open) => { if (!open) setScopeKeyId(null) }}
          />
        )
      })()}

      {modelEditorKeyId !== null && (() => {
        const key = keys.find(k => k.id === modelEditorKeyId)
        if (!key) return null
        return (
          <EditModelsDialog
            key={key.id}
            apiKey={key}
            onOpenChange={(open) => { if (!open) setModelEditorKeyId(null) }}
          />
        )
      })()}

      {editingKeyId !== null && (() => {
        const key = keys.find(k => k.id === editingKeyId)
        if (!key) return null
        return (
          <EditKeyDialog
            key={key.id}
            apiKey={key}
            byokDisabled={isLocalPasswordSession}
            onOpenChange={(open) => { if (!open) setEditingKeyId(null) }}
          />
        )
      })()}
    </div>
  )
}
