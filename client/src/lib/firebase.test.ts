// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

const mockFirestore = vi.hoisted(() => ({
  initializeFirestore: vi.fn((_app: unknown, _settings: unknown, dbId: string) => ({ kind: 'init-db', dbId })),
  getFirestore: vi.fn((_app: unknown, dbId: string) => ({ kind: 'get-db', dbId })),
  getDocFromServer: vi.fn(async () => ({ exists: () => false })),
  doc: vi.fn((_db: unknown, ...segments: string[]) => ({ path: segments.join('/') })),
}))

vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(() => ({ name: '[DEFAULT]' })),
}))

vi.mock('firebase/auth', () => ({
  getAuth: vi.fn(() => ({ currentUser: null })),
  GoogleAuthProvider: class {
    setCustomParameters = vi.fn()
  },
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  doc: mockFirestore.doc,
  getDocFromServer: mockFirestore.getDocFromServer,
  getFirestore: mockFirestore.getFirestore,
  initializeFirestore: mockFirestore.initializeFirestore,
}))

describe('firebase client configuration', () => {
  afterEach(() => {
    delete (globalThis as { __FORCE_BROWSER_FIRESTORE_PROBE__?: boolean }).__FORCE_BROWSER_FIRESTORE_PROBE__
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.resetModules()
    mockFirestore.initializeFirestore.mockClear()
    mockFirestore.getFirestore.mockClear()
    mockFirestore.getDocFromServer.mockClear()
    mockFirestore.doc.mockClear()
  })

  it('skips testConnection while browser is offline and runs it once online', async () => {
    const onLineSpy = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
    const mod = await import('./firebase')

    await mod.testConnection()
    expect(mockFirestore.getDocFromServer).not.toHaveBeenCalled()

    onLineSpy.mockReturnValue(true)
    await mod.testConnection()
    expect(mockFirestore.getDocFromServer).toHaveBeenCalledTimes(1)
    expect(mockFirestore.doc).toHaveBeenCalledWith(mod.db, 'test', 'connection')

    // Subsequent calls remain a no-op once tested
    await mod.testConnection()
    expect(mockFirestore.getDocFromServer).toHaveBeenCalledTimes(1)
  })

  it('uses direct getFirestore when direct WebChannel probe succeeds in browser runtime', async () => {
    ;(globalThis as { __FORCE_BROWSER_FIRESTORE_PROBE__?: boolean }).__FORCE_BROWSER_FIRESTORE_PROBE__ = true
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      void input
      return {
        ok: true,
        text: async () => '51\n[[0,["c","SID","",8,15,30000]]]',
      }
    })
    vi.stubGlobal('fetch', fetchMock)

    const mod = await import('./firebase')
    expect(mod.db).toBeNull()

    await mod.testConnection()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel')
    expect(mockFirestore.getFirestore).toHaveBeenCalledTimes(1)
    expect(mockFirestore.initializeFirestore).not.toHaveBeenCalled()
    expect(mockFirestore.getDocFromServer).toHaveBeenCalledTimes(1)
  })

  it('falls back to same-origin /_firestore proxy when direct probe fails in browser runtime', async () => {
    ;(globalThis as { __FORCE_BROWSER_FIRESTORE_PROBE__?: boolean }).__FORCE_BROWSER_FIRESTORE_PROBE__ = true
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('https://firestore.googleapis.com/')) {
        throw new Error('Blocked or timed out')
      }
      if (url === '/_firestore/health') {
        return {
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ ok: true }),
        }
      }
      throw new Error(`Unexpected URL: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const mod = await import('./firebase')
    await mod.testConnection()

    expect(mockFirestore.initializeFirestore).toHaveBeenCalledTimes(1)
    const settings = mockFirestore.initializeFirestore.mock.calls[0]?.[1] as Record<string, unknown>
    expect(settings.host).toBe(`${window.location.host}/_firestore`)
    expect(settings.ssl).toBe(window.location.protocol === 'https:')
    expect(settings.experimentalForceLongPolling).toBe(true)
    expect(settings.useFetchStreams).toBe(false)
    expect(mockFirestore.getDocFromServer).toHaveBeenCalledTimes(1)
  })
})
