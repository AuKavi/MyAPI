import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Eye, Image as ImageIcon, Plus, RefreshCw, Sparkles, Volume2, X } from 'lucide-react'
import {
  apiFetch,
  type ProviderDiscoverModelsResponse,
  type ProviderModelsResponse,
} from '@/lib/api'
import { Dialog, DialogClose, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { toast } from '@/lib/toast'
import { formatContext } from '@/lib/routing'

export function ProviderModelsDialog({
  platform,
  providerName,
  onOpenChange,
  onAddCustomModel,
}: {
  platform: string
  providerName: string
  onOpenChange: (open: boolean) => void
  onAddCustomModel?: () => void
}) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [selectedDiscover, setSelectedDiscover] = useState<Set<string>>(new Set())
  const [discoverRequested, setDiscoverRequested] = useState(false)

  const modelsQuery = useQuery<ProviderModelsResponse>({
    queryKey: ['provider-models', platform],
    queryFn: () => apiFetch<ProviderModelsResponse>(`/api/keys/provider/${encodeURIComponent(platform)}/models`),
    staleTime: 10_000,
  })

  const discoverMutation = useMutation({
    meta: { silenceToast: true },
    mutationFn: () =>
      apiFetch<ProviderDiscoverModelsResponse>(`/api/keys/provider/${encodeURIComponent(platform)}/models/discover`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      setDiscoverRequested(true)
      const autoPick = new Set<string>()
      for (const m of res.models) {
        if (!m.registered && !m.kind && m.isFree !== false) {
          autoPick.add(m.id)
        }
      }
      setSelectedDiscover(autoPick)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err))
    },
  })

  const registerMutation = useMutation({
    meta: { silenceToast: true },
    mutationFn: () => {
      const discoveredList = discoverMutation.data?.models ?? []
      const items = [...selectedDiscover].map(id => {
        const match = discoveredList.find(m => m.id === id)
        return {
          modelId: id,
          contextWindow: match?.contextWindow ?? null,
          vision: match?.vision ?? false,
        }
      })
      return apiFetch<{ created: number }>(`/api/keys/provider/${encodeURIComponent(platform)}/models/register`, {
        method: 'POST',
        body: JSON.stringify({ models: items }),
      })
    },
    onSuccess: (res) => {
      toast.success(t('keys.modelsAdded', { count: res.created }))
      setSelectedDiscover(new Set())
      queryClient.invalidateQueries({ queryKey: ['provider-models', platform] })
      queryClient.invalidateQueries({ queryKey: ['keys-providers'] })
      queryClient.invalidateQueries({ queryKey: ['fallback'] })
      queryClient.invalidateQueries({ queryKey: ['models'] })
      if (discoverRequested) discoverMutation.mutate()
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err))
    },
  })

  const toggleModel = useMutation({
    mutationFn: ({ id, enabled }: { id: number; enabled: boolean }) =>
      apiFetch(`/api/models/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['provider-models', platform] })
      queryClient.invalidateQueries({ queryKey: ['keys-providers'] })
      queryClient.invalidateQueries({ queryKey: ['fallback'] })
      queryClient.invalidateQueries({ queryKey: ['models'] })
    },
  })

  const data = modelsQuery.data
  const chatModels = data?.chat ?? []
  const embeddingModels = data?.embedding ?? []
  const mediaModels = data?.media ?? []
  const totalCount = chatModels.length + embeddingModels.length + mediaModels.length

  const discoveredModels = discoverMutation.data?.models ?? []
  const unregisteredChat = discoveredModels.filter(m => !m.registered && !m.kind)

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogPopup maxWidth="max-w-2xl">
        <div className="mb-3 flex items-start justify-between gap-4">
          <div>
            <DialogTitle>{t('keys.providerModelsTitle', { provider: providerName })}</DialogTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {data?.apiUrl ? <code className="font-mono">{data.apiUrl}</code> : null}
            </p>
          </div>
          <DialogClose
            aria-label={t('common.dismiss')}
            className="-mr-1 rounded-lg p-1 text-muted-foreground/70 transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <X className="size-4" />
          </DialogClose>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground tabular-nums">
            {t('keys.providerModelsSummary', { count: totalCount })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {onAddCustomModel && (
              <Button type="button" variant="outline" size="xs" onClick={onAddCustomModel}>
                <Plus className="size-3" />
                {t('keys.addCustomModel')}
              </Button>
            )}
            {data?.canDiscoverLive && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => discoverMutation.mutate()}
                disabled={discoverMutation.isPending}
              >
                <RefreshCw className={`size-3 ${discoverMutation.isPending ? 'animate-spin' : ''}`} />
                {discoverMutation.isPending ? t('common.loading') : t('keys.discoverModels')}
              </Button>
            )}
          </div>
        </div>

        {modelsQuery.isPending && (
          <p className="py-6 text-center text-xs text-muted-foreground">{t('common.loading')}</p>
        )}

        {modelsQuery.isError && (
          <p className="py-4 text-xs text-destructive">{(modelsQuery.error as Error).message}</p>
        )}

        {!modelsQuery.isPending && totalCount === 0 && !discoverMutation.data && (
          <div className="rounded-xl border border-dashed p-5 text-center text-xs text-muted-foreground">
            {t('keys.providerModelsEmpty')}
          </div>
        )}

        {chatModels.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {t('keys.customTypeChat')} ({chatModels.length})
            </div>
            <div className="max-h-60 overflow-y-auto rounded-xl border divide-y">
              {chatModels.map(m => (
                <div key={m.id} className="flex items-center gap-3 px-3 py-2 text-xs">
                  <Switch
                    size="sm"
                    checked={m.enabled}
                    onCheckedChange={(checked) => toggleModel.mutate({ id: m.id, enabled: checked })}
                    aria-label={m.displayName || m.modelId}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground">{m.displayName || m.modelId}</div>
                    <code className="block truncate font-mono text-[11px] text-muted-foreground">{m.modelId}</code>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
                    {m.supportsVision && <span title={t('models.visionTitle')}><Eye className="size-3.5" /></span>}
                    {m.supportsTools && <span title={t('models.toolsTitle')}><Sparkles className="size-3.5" /></span>}
                    {m.contextWindow ? <span>{formatContext(m.contextWindow)}</span> : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {embeddingModels.length > 0 && (
          <div className="mt-4 space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {t('keys.customTypeEmbedding')} ({embeddingModels.length})
            </div>
            <div className="max-h-40 overflow-y-auto rounded-xl border divide-y">
              {embeddingModels.map(m => (
                <div key={m.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{m.displayName || m.modelId}</div>
                    <code className="block truncate font-mono text-[11px] text-muted-foreground">{m.modelId}</code>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                    {m.dimensions ? `${m.dimensions}d` : m.family}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {mediaModels.length > 0 && (
          <div className="mt-4 space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {t('keys.providerMediaModels')} ({mediaModels.length})
            </div>
            <div className="max-h-40 overflow-y-auto rounded-xl border divide-y">
              {mediaModels.map(m => (
                <div key={m.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    {m.modality === 'image' ? <ImageIcon className="size-3.5 text-muted-foreground" /> : <Volume2 className="size-3.5 text-muted-foreground" />}
                    <div className="min-w-0">
                      <div className="truncate font-medium">{m.displayName || m.modelId}</div>
                      <code className="block truncate font-mono text-[11px] text-muted-foreground">{m.modelId}</code>
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] uppercase text-muted-foreground">{m.modality}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {discoverMutation.data && (
          <div className="mt-4 space-y-2 border-t pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium">
                {t('keys.discoverTitle')} ({discoverMutation.data.total})
              </div>
              {unregisteredChat.length > 0 && (
                <Button
                  type="button"
                  size="xs"
                  disabled={selectedDiscover.size === 0 || registerMutation.isPending}
                  onClick={() => registerMutation.mutate()}
                >
                  <Check className="size-3" />
                  {registerMutation.isPending
                    ? t('common.saving')
                    : t('keys.addModels', { count: selectedDiscover.size })}
                </Button>
              )}
            </div>
            {discoveredModels.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t('keys.discoverEmpty')}</p>
            ) : (
              <div className="max-h-48 overflow-y-auto rounded-xl border divide-y">
                {discoveredModels.map(m => {
                  const locked = m.registered || Boolean(m.kind)
                  const checked = m.registered || selectedDiscover.has(m.id)
                  return (
                    <label
                      key={m.id}
                      className={`flex items-center gap-2.5 px-3 py-2 text-xs ${locked ? 'opacity-60' : 'cursor-pointer hover:bg-muted/30'}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={locked}
                        onChange={() => {
                          setSelectedDiscover(prev => {
                            const next = new Set(prev)
                            if (next.has(m.id)) next.delete(m.id)
                            else next.add(m.id)
                            return next
                          })
                        }}
                        className="size-3.5 accent-primary"
                      />
                      <code className="min-w-0 flex-1 truncate font-mono text-[11px]">{m.id}</code>
                      {m.registered && (
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          {t('keys.discoverAlreadyAdded')}
                        </span>
                      )}
                      {m.isFree && !m.registered && (
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400">free</span>
                      )}
                      {m.contextWindow ? (
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {formatContext(m.contextWindow)}
                        </span>
                      ) : null}
                    </label>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </DialogPopup>
    </Dialog>
  )
}
