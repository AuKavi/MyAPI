import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { Dialog, DialogClose, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useI18n } from '@/i18n'
import type { Platform } from '../../../../shared/types'
import type { AuthStatus } from '@/components/auth-gate'
import { AddKeyForm, type AddedKeyScopeOffer } from './add-key-form'
import { ImportKeysSection } from './import-keys-section'
import { CustomProviderSection } from './custom-provider-section'
import { ModelSelectDialog } from './model-select-dialog'

type Pane = 'provider' | 'import' | 'custom'

// The single "Add key" surface: one dialog, three panes (paste a provider key,
// import a file, or point at a custom OpenAI-compatible endpoint). Each pane
// keeps its own mutation and asks the dialog to close on success.
// `initialPlatform` preselects a provider in the "Provider key" pane, for
// entry points like the checklist chips that already name the provider.
export function AddKeyDialog({ open, onOpenChange, initialPlatform, initialPane }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialPlatform?: Platform
  initialPane?: Pane
}) {
  const { t } = useI18n()
  const { data: authStatus } = useQuery<AuthStatus>({
    queryKey: ['auth-status'],
    queryFn: () => apiFetch('/api/auth/status'),
  })
  const isLocalPasswordSession = authStatus?.authSource === 'password'
  const [pane, setPane] = useState<Pane>(initialPane ?? 'provider')
  const close = () => onOpenChange(false)

  // #657: the scope picker for a key the provider pane just added. It lives
  // here, not in the pane, because the pane unmounts with this dialog — the
  // picker has to outlive the add form it follows. null = nothing pending, and
  // the whole flow is skippable: dismissing leaves the key exactly as added.
  const [scopeOffer, setScopeOffer] = useState<AddedKeyScopeOffer | null>(null)
  const finishAdd = (offer?: AddedKeyScopeOffer) => {
    close()
    setScopeOffer(offer ?? null)
  }

  // The pane sticks across opens (reopening to import twice should not reset
  // it), but a provider-specific or pane-specific entry point lands on the
  // requested pane right away. Adjusted during render (not in an effect) so
  // the first open paints the right pane.
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open && initialPlatform) setPane('provider')
    else if (open && initialPane) setPane(initialPane)
  }

  const effectivePane: Pane = isLocalPasswordSession && pane === 'import' ? 'provider' : pane
  const paneOptions = isLocalPasswordSession
    ? [
        { value: 'provider' as const, label: t('keys.paneProviderKey') },
        { value: 'custom' as const, label: t('keys.paneCustomEndpoint') },
      ]
    : [
        { value: 'provider' as const, label: t('keys.paneProviderKey') },
        { value: 'import' as const, label: t('keys.paneImportFile') },
        { value: 'custom' as const, label: t('keys.paneCustomEndpoint') },
      ]

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogPopup maxWidth="max-w-3xl">
          <div className="mb-4 flex items-center justify-between gap-4">
            <DialogTitle>{t('keys.addKey')}</DialogTitle>
            <DialogClose
              aria-label={t('common.dismiss')}
              className="-mr-1 rounded-lg p-1 text-muted-foreground/70 transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <X className="size-4" />
            </DialogClose>
          </div>

          <SegmentedControl
            value={effectivePane}
            onValueChange={setPane}
            options={paneOptions}
            ariaLabel={t('keys.addKey')}
            className="mb-5"
          />

          {effectivePane === 'provider' && <AddKeyForm onSuccess={finishAdd} initialPlatform={initialPlatform} />}
          {!isLocalPasswordSession && effectivePane === 'import' && <ImportKeysSection onImported={close} />}
          {effectivePane === 'custom' && <CustomProviderSection onAdded={close} />}
        </DialogPopup>
      </Dialog>

      {/* Mounted only while an offer is pending, so the tick state always starts
          from "all" without a reset effect. */}
      {scopeOffer && (
        <ModelSelectDialog
          keyId={scopeOffer.keyId}
          platformLabel={scopeOffer.platformLabel}
          candidates={scopeOffer.candidates}
          onOpenChange={() => setScopeOffer(null)}
        />
      )}
    </>
  )
}
