// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@/i18n'
import { clearToken, getToken, setToken } from '@/lib/api'

const mockState = vi.hoisted(() => ({
  configured: true,
  authReady: true,
  user: null as null | { uid: string; email: string | null; emailVerified: boolean },
  authError: null as string | null,
  signInAndExchangeSession: vi.fn(async () => ({ token: 'ok', email: 'mymoneyinbank911@gmail.com' })),
}))

vi.mock('@/components/firebase-provider', () => ({
  useFirebaseSync: () => ({
    configured: mockState.configured,
    authReady: mockState.authReady,
    user: mockState.user,
    authError: mockState.authError,
    syncing: false,
    lastSyncedAt: null,
    syncError: null,
    signInAndExchangeSession: mockState.signInAndExchangeSession,
    linkCloudAccount: vi.fn(async () => {}),
    unlinkCloudAccount: vi.fn(async () => {}),
    syncNow: vi.fn(async () => {}),
  }),
}))

import { AuthGate } from './auth-gate'

let root: Root
let container: HTMLDivElement

beforeAll(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  clearToken()
  mockState.configured = true
  mockState.authReady = true
  mockState.user = null
  mockState.authError = null
  mockState.signInAndExchangeSession.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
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

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en">
          <AuthGate><div data-testid="app">Main App</div></AuthGate>
        </I18nProvider>
      </QueryClientProvider>,
    )
  })
}

describe('AuthGate local accounts + strict owner Google Sign-On', () => {
  it('shows local account creation alongside owner-restricted Google Sign-In during setup', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/api/auth/status')) {
        return json({ needsSetup: true, authenticated: false, email: null, firebaseEnabled: true })
      }
      return json({}, 404)
    }))

    mount()
    await flush()

    expect(container.querySelector('[data-testid="app"]')).toBeNull()
    expect(container.querySelector('#auth-email')).not.toBeNull()
    expect(container.querySelector('#auth-password')).not.toBeNull()
    expect(container.textContent).toContain('Create account')
    expect(container.textContent).toContain('Continue with Google')
    expect(container.textContent).toContain('mymoneyinbank911@gmail.com')
  })

  it('allows a local password account session without requiring Google Sign-In', async () => {
    setToken('local-session-token')

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/api/auth/status')) {
        return json({
          needsSetup: false,
          authenticated: true,
          email: 'localuser@example.com',
          authSource: 'password',
          hasLocalPassword: true,
          firebaseEnabled: true,
        })
      }
      return json({}, 404)
    }))

    mount()
    await flush()

    expect(container.querySelector('[data-testid="app"]')?.textContent).toBe('Main App')
    expect(getToken()).toBe('local-session-token')
  })

  it('blocks main app for unverified or non-owner Google accounts and surfaces auth error', async () => {
    mockState.user = { uid: 'uid-other', email: 'intruder@gmail.com', emailVerified: true }
    mockState.authError = 'Access denied for intruder@gmail.com. Only mymoneyinbank911@gmail.com with a verified Google account is allowed.'
    setToken('stale-token')

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/api/auth/status')) {
        return json({ needsSetup: false, authenticated: true, email: 'intruder@gmail.com', authSource: 'firebase', firebaseEnabled: true })
      }
      return json({}, 404)
    }))

    mount()
    await flush()

    expect(container.querySelector('[data-testid="app"]')).toBeNull()
    expect(getToken()).toBeNull()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Access denied')
  })

  it('renders main app when signed in via Google with verified mymoneyinbank911@gmail.com and valid session', async () => {
    mockState.user = { uid: 'uid-owner', email: 'mymoneyinbank911@gmail.com', emailVerified: true }
    setToken('owner-session-token')

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/api/auth/status')) {
        return json({
          needsSetup: false,
          authenticated: true,
          email: 'mymoneyinbank911@gmail.com',
          authSource: 'firebase',
          firebaseEnabled: true,
        })
      }
      return json({}, 404)
    }))

    mount()
    await flush()

    expect(container.querySelector('[data-testid="app"]')?.textContent).toBe('Main App')
  })

  it('keeps local password session active even if Google auth error state is present', async () => {
    mockState.user = { uid: 'uid-other', email: 'intruder@gmail.com', emailVerified: true }
    mockState.authError = 'Access denied for intruder@gmail.com.'
    setToken('local-session-token')

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/api/auth/status')) {
        return json({
          needsSetup: false,
          authenticated: true,
          email: 'localuser@example.com',
          authSource: 'password',
          hasLocalPassword: true,
          firebaseEnabled: true,
        })
      }
      return json({}, 404)
    }))

    mount()
    await flush()

    expect(container.querySelector('[data-testid="app"]')?.textContent).toBe('Main App')
    expect(getToken()).toBe('local-session-token')
  })
})
