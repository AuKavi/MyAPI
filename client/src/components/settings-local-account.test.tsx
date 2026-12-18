// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@/i18n'
import { ThemeProvider } from '@/theme'
import { clearToken, getToken, setToken } from '@/lib/api'

const mockFns = vi.hoisted(() => ({
  getFirebaseIdToken: vi.fn(async () => 'firebase-id-token-123'),
  unlinkCloudAccount: vi.fn(async () => {}),
  linkCloudAccount: vi.fn(async () => {}),
}))

vi.mock('@/lib/firebase', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/firebase')>()
  return {
    ...actual,
    getFirebaseIdToken: mockFns.getFirebaseIdToken,
  }
})

vi.mock('@/components/firebase-provider', () => ({
  useFirebaseSync: () => ({
    configured: true,
    authReady: true,
    user: { uid: 'uid-owner', email: 'mymoneyinbank911@gmail.com', emailVerified: true },
    authError: null,
    syncing: false,
    lastSyncedAt: null,
    syncError: null,
    signInAndExchangeSession: vi.fn(async () => ({ token: 'ok', email: 'mymoneyinbank911@gmail.com' })),
    linkCloudAccount: mockFns.linkCloudAccount,
    unlinkCloudAccount: mockFns.unlinkCloudAccount,
    syncNow: vi.fn(async () => {}),
  }),
}))

import { SettingsDialog } from './settings-dialog'

let root: Root
let container: HTMLDivElement

beforeAll(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: () => ({
        matches: false,
        media: '',
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    })
  }
})

beforeEach(() => {
  clearToken()
  mockFns.getFirebaseIdToken.mockClear()
  mockFns.unlinkCloudAccount.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  clearToken()
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

async function flush() {
  for (let i = 0; i < 8; i++) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })
  }
}

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!
  descriptor.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function mountSettings(onOpenChange = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <ThemeProvider>
          <I18nProvider initialLocale="en">
            <SettingsDialog open onOpenChange={onOpenChange} />
          </I18nProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    )
  })
}

describe('SettingsDialog Local account management', () => {
  it('hides local account management and shows Cloud Sync when signed in via Google/Firebase', async () => {
    setToken('firebase-dash-token')

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/api/auth/status')) {
        return json({
          needsSetup: true,
          hasLocalAccount: false,
          localAccountEmail: null,
          localAccountHasPassword: false,
          authenticated: true,
          email: 'mymoneyinbank911@gmail.com',
          authSource: 'firebase',
          hasLocalPassword: false,
          firebaseEnabled: true,
        })
      }
      if (url.endsWith('/api/settings/compression')) return json({ mode: 'off', engines: {}, trustProjectFilters: false, prefixFreeze: false })
      if (url.endsWith('/api/compression/stats')) return json({ requests: 0, compressedRequests: 0, estSavedTokens: 0, savingsPercent: 0 })
      if (url.endsWith('/api/settings/system-date')) return json({ mode: 'off' })
      if (url.endsWith('/api/settings/models-ready-only')) return json({ enabled: false })
      if (url.endsWith('/api/settings/sinhala-auto-reply')) return json({ enabled: false })
      return json({}, 404)
    }))

    mountSettings()
    await flush()

    const setButton = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Set local account'))
    expect(setButton).toBeUndefined()
    expect(document.body.textContent).not.toContain('Local account')
    expect(document.body.textContent).toContain('mymoneyinbank911@gmail.com')
    expect(document.body.textContent).toContain('Sync now')
  })

  it('shows local account management without Cloud Sync in a local password session and clears stale Google state on reset', async () => {
    setToken('local-dash-token')
    const onOpenChange = vi.fn()
    let resetBody: { currentPassword?: string } | null = null

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/api/auth/status')) {
        return json({
          needsSetup: false,
          hasLocalAccount: true,
          localAccountEmail: 'admin@example.com',
          localAccountHasPassword: true,
          authenticated: true,
          email: 'admin@example.com',
          authSource: 'password',
          hasLocalPassword: true,
          firebaseEnabled: true,
        })
      }
      if (url.endsWith('/api/auth/reset-local-account')) {
        resetBody = JSON.parse(String(init?.body ?? '{}'))
        return json({ success: true, needsSetup: true, hasLocalAccount: false, signedOut: true })
      }
      if (url.endsWith('/api/settings/compression')) return json({ mode: 'off', engines: {}, trustProjectFilters: false, prefixFreeze: false })
      if (url.endsWith('/api/compression/stats')) return json({ requests: 0, compressedRequests: 0, estSavedTokens: 0, savingsPercent: 0 })
      if (url.endsWith('/api/settings/system-date')) return json({ mode: 'off' })
      if (url.endsWith('/api/settings/models-ready-only')) return json({ enabled: false })
      if (url.endsWith('/api/settings/sinhala-auto-reply')) return json({ enabled: false })
      return json({}, 404)
    }))

    mountSettings(onOpenChange)
    await flush()

    expect(document.body.textContent).not.toContain('Sync now')

    const resetBtn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Reset local account'))
    expect(resetBtn).toBeTruthy()
    await act(async () => { resetBtn!.click() })
    await flush()

    const pwInput = document.querySelector('#local-account-reset-pw') as HTMLInputElement
    expect(pwInput).toBeTruthy()
    await act(async () => {
      setInputValue(pwInput, 'currentpass123')
    })

    const confirmBtn = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Reset account')
    expect(confirmBtn).toBeTruthy()
    await act(async () => { confirmBtn!.click() })
    await flush()

    expect(resetBody).toEqual({ currentPassword: 'currentpass123' })
    expect(mockFns.unlinkCloudAccount).toHaveBeenCalled()
    expect(getToken()).toBeNull()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
