import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { User } from 'firebase/auth'
import type { QueryClient } from '@tanstack/react-query'
import type { ChatMessage, Conversation, ConversationPatch } from './playground-conversations'

interface MockSnapshotDoc {
  id: string
  data: () => Record<string, unknown>
}

interface MockSnapshotChange {
  type: 'added' | 'modified' | 'removed'
  doc: MockSnapshotDoc
}

interface MockSnapshot {
  metadata: { hasPendingWrites: boolean }
  docChanges: () => MockSnapshotChange[]
}

type SnapshotCallback = (snap: MockSnapshot) => void

const mockHooks = vi.hoisted(() => {
  const unsubscribes: Array<ReturnType<typeof vi.fn>> = []
  const snapshotCallbacks: Array<{ path: string; next: SnapshotCallback; error: (err: unknown) => void }> = []
  const whereCalls: Array<[string, string, unknown]> = []
  const limitCalls: number[] = []
  const setDoc = vi.fn(async () => {})
  const updateDoc = vi.fn(async () => {})
  const deleteDoc = vi.fn(async () => {})
  return {
    unsubscribes,
    snapshotCallbacks,
    whereCalls,
    limitCalls,
    setDoc,
    updateDoc,
    deleteDoc,
  }
})

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, ...segments: string[]) => ({ path: segments.join('/') })),
  doc: vi.fn((_db: unknown, ...segments: string[]) => ({ path: segments.join('/') })),
  query: vi.fn((target: { path: string }) => ({ path: target.path })),
  where: vi.fn((field: string, op: string, value: unknown) => {
    mockHooks.whereCalls.push([field, op, value])
    return { field, op, value }
  }),
  limit: vi.fn((n: number) => {
    mockHooks.limitCalls.push(n)
    return { n }
  }),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  getDoc: vi.fn(async () => ({ exists: () => false, data: () => ({}) })),
  getDocs: vi.fn(async () => ({ docs: [] })),
  getDocFromServer: vi.fn(async () => ({ exists: () => false })),
  getFirestore: vi.fn(() => ({ kind: 'mock-db' })),
  initializeFirestore: vi.fn(() => ({ kind: 'mock-db' })),
  setDoc: mockHooks.setDoc,
  updateDoc: mockHooks.updateDoc,
  deleteDoc: mockHooks.deleteDoc,
  onSnapshot: vi.fn((target: { path: string }, next: SnapshotCallback, error: (err: unknown) => void) => {
    const unsub = vi.fn()
    mockHooks.unsubscribes.push(unsub)
    mockHooks.snapshotCallbacks.push({ path: target.path, next, error })
    return unsub
  }),
}))

const mockApi = vi.hoisted(() => ({
  apiFetch: vi.fn(async () => []),
  updateKeylessFailover: vi.fn(async () => ({ enabled: false })),
  listConversations: vi.fn(async () => []),
  getConversation: vi.fn(async () => null),
  createConversation: vi.fn<
    (patch: ConversationPatch, options?: { skipCloudSync?: boolean }) => Promise<Conversation>
  >(async patch => ({
    id: 1,
    cloudId: patch.cloudId ?? null,
    surface: patch.surface ?? 'playground',
    tutor: patch.tutor ?? null,
    title: patch.title ?? '',
    model: patch.model ?? null,
    systemPrompt: patch.systemPrompt ?? null,
    messages: patch.messages ?? [],
    createdAt: patch.createdAt ?? 0,
    updatedAt: patch.updatedAt ?? 0,
  })),
  updateConversation: vi.fn<
    (id: number, patch: ConversationPatch, options?: { skipCloudSync?: boolean }) => Promise<Conversation>
  >(async (id, patch) => ({
    id,
    cloudId: patch.cloudId ?? null,
    surface: patch.surface ?? 'playground',
    tutor: patch.tutor ?? null,
    title: patch.title ?? '',
    model: patch.model ?? null,
    systemPrompt: patch.systemPrompt ?? null,
    messages: patch.messages ?? [],
    createdAt: patch.createdAt ?? 0,
    updatedAt: patch.updatedAt ?? 0,
  })),
  deleteConversation: vi.fn(async () => ({ success: true })),
}))

vi.mock('./api', () => ({
  apiFetch: mockApi.apiFetch,
  updateKeylessFailover: mockApi.updateKeylessFailover,
}))

vi.mock('./playground-conversations', () => ({
  listConversations: mockApi.listConversations,
  getConversation: mockApi.getConversation,
  createConversation: mockApi.createConversation,
  updateConversation: mockApi.updateConversation,
  deleteConversation: mockApi.deleteConversation,
  toStoredMessages: (msgs: ChatMessage[]) => msgs,
}))

vi.mock('./firebase', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./firebase')>()
  return {
    ...actual,
    db: { kind: 'mock-db' } as unknown as typeof actual.db,
    auth: { currentUser: null } as unknown as typeof actual.auth,
  }
})

import { ALLOWED_OWNER_EMAIL, isAllowedOwnerUser } from './firebase'
import {
  resetCloudSyncSession,
  setCloudSyncSessionAuthorized,
  subscribeToUserCloudSync,
  syncConversationToCloud,
  syncWithFirestore,
} from './cloud-sync'

function makeUser(overrides: Partial<User> = {}): User {
  return {
    uid: 'owner-uid-1',
    email: ALLOWED_OWNER_EMAIL,
    emailVerified: true,
    getIdToken: vi.fn(async () => 'id-token'),
    ...overrides,
  } as unknown as User
}

describe('cloud-sync single-user enforcement & onSnapshot lifecycle', () => {
  beforeEach(() => {
    resetCloudSyncSession()
    setCloudSyncSessionAuthorized(true)
    mockHooks.unsubscribes.length = 0
    mockHooks.snapshotCallbacks.length = 0
    mockHooks.whereCalls.length = 0
    mockHooks.limitCalls.length = 0
    mockHooks.setDoc.mockClear()
    mockHooks.updateDoc.mockClear()
    mockHooks.deleteDoc.mockClear()
    mockApi.apiFetch.mockClear()
    mockApi.updateKeylessFailover.mockClear()
    mockApi.listConversations.mockClear()
    mockApi.createConversation.mockClear()
    mockApi.updateConversation.mockClear()
    mockApi.deleteConversation.mockClear()
  })

  it('strictly restricts isAllowedOwnerUser to verified mymoneyinbank911@gmail.com', () => {
    expect(isAllowedOwnerUser(makeUser())).toBe(true)
    expect(isAllowedOwnerUser(makeUser({ email: '  MyMoneyInBank911@gmail.com ' }))).toBe(true)
    expect(isAllowedOwnerUser(makeUser({ emailVerified: false }))).toBe(false)
    expect(isAllowedOwnerUser(makeUser({ email: 'other@gmail.com' }))).toBe(false)
    expect(isAllowedOwnerUser(null)).toBe(false)
  })

  it('does not attach listeners for unauthorized users', () => {
    const unsub = subscribeToUserCloudSync(makeUser({ email: 'intruder@gmail.com' }))
    expect(mockHooks.snapshotCallbacks).toHaveLength(0)
    unsub()
  })

  it('attaches owner-scoped onSnapshot listeners, ignores pending writes, avoids Firestore echo writes, and cleans up on unmount', async () => {
    const onSynced = vi.fn()
    const invalidateQueries = vi.fn(async () => {})
    const queryClient = { invalidateQueries } as unknown as QueryClient

    const unsubscribe = subscribeToUserCloudSync(makeUser(), queryClient, { onSynced })

    expect(mockHooks.snapshotCallbacks.map(c => c.path)).toEqual([
      'users/owner-uid-1',
      'users/owner-uid-1/byokKeys',
      'users/owner-uid-1/conversations',
    ])
    expect(mockHooks.whereCalls).toEqual([
      ['ownerUid', '==', 'owner-uid-1'],
      ['ownerUid', '==', 'owner-uid-1'],
    ])
    expect(mockHooks.limitCalls).toEqual([500, 200])

    const convListener = mockHooks.snapshotCallbacks[2]!

    // Local optimistic echo write should be ignored completely.
    convListener.next({
      metadata: { hasPendingWrites: true },
      docChanges: () => [{
        type: 'added',
        doc: {
          id: 'conv-1',
          data: () => ({
            ownerUid: 'owner-uid-1',
            title: 'Local draft',
            model: 'auto',
            systemPrompt: '',
            messages: [],
            createdAtMs: 1000,
            updatedAtMs: 1000,
          }),
        },
      }],
    })
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(mockApi.createConversation).not.toHaveBeenCalled()

    // Remote confirmed snapshot reconciles into local SQLite with skipCloudSync: true and ZERO Firestore writes.
    const remoteChange: MockSnapshotChange = {
      type: 'added',
      doc: {
        id: 'conv-1',
        data: () => ({
          ownerUid: 'owner-uid-1',
          title: 'Synced from phone',
          model: 'auto',
          systemPrompt: '',
          messages: [{ role: 'user', content: 'hi' }],
          createdAtMs: 1000,
          updatedAtMs: 2000,
        }),
      },
    }
    convListener.next({
      metadata: { hasPendingWrites: false },
      docChanges: () => [remoteChange],
    })
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(mockApi.createConversation).toHaveBeenCalledTimes(1)
    expect(mockApi.createConversation.mock.calls[0]?.[0]).toMatchObject({
      cloudId: 'conv-1',
      surface: 'playground',
      tutor: null,
    })
    expect(mockApi.createConversation.mock.calls[0]?.[1]).toEqual({ skipCloudSync: true })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['conversations'] })
    expect(mockHooks.setDoc).not.toHaveBeenCalled()
    expect(mockHooks.updateDoc).not.toHaveBeenCalled()
    expect(onSynced).toHaveBeenCalledTimes(1)

    // Re-emitting an identical snapshot does not trigger redundant local writes (loop prevention).
    convListener.next({
      metadata: { hasPendingWrites: false },
      docChanges: () => [remoteChange],
    })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(mockApi.createConversation).toHaveBeenCalledTimes(1)
    expect(mockApi.updateConversation).not.toHaveBeenCalled()

    // Remote School conversation preserves surface='school' and tutor.
    convListener.next({
      metadata: { hasPendingWrites: false },
      docChanges: () => [{
        type: 'added',
        doc: {
          id: 'school-conv-1',
          data: () => ({
            ownerUid: 'owner-uid-1',
            title: 'Solve ODE',
            model: 'auto',
            systemPrompt: '',
            surface: 'school',
            tutor: 'mathgpt',
            messages: [{ role: 'user', content: 'dy/dx = x/y' }],
            createdAtMs: 1500,
            updatedAtMs: 2500,
          }),
        },
      }],
    })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(mockApi.createConversation).toHaveBeenCalledTimes(2)
    expect(mockApi.createConversation.mock.calls[1]?.[0]).toMatchObject({
      cloudId: 'school-conv-1',
      surface: 'school',
      tutor: 'mathgpt',
    })

    // Unmount cleans up all 3 listeners synchronously.
    unsubscribe()
    expect(mockHooks.unsubscribes).toHaveLength(3)
    for (const u of mockHooks.unsubscribes) {
      expect(u).toHaveBeenCalledTimes(1)
    }
  })

  it('includes surface and tutor when uploading a School conversation to Firestore', async () => {
    const firebaseMod = await import('./firebase')
    const mutableAuth = firebaseMod.auth as unknown as { currentUser: User | null }
    mutableAuth.currentUser = makeUser()
    try {
      await syncConversationToCloud({
        id: 7,
        cloudId: 'school-cloud-7',
        surface: 'school',
        tutor: 'chemgpt',
        title: 'ICE table',
        model: 'auto',
        systemPrompt: null,
        messages: [{ role: 'user', content: 'pH of acetic acid' }],
        createdAt: 1000,
        updatedAt: 2000,
      })

      const convWrite = (mockHooks.setDoc.mock.calls as unknown[][]).find(
        call => (call[0] as { path?: string } | undefined)?.path === 'users/owner-uid-1/conversations/school-cloud-7',
      )
      expect(convWrite).toBeDefined()
      expect(convWrite?.[1]).toMatchObject({
        ownerUid: 'owner-uid-1',
        surface: 'school',
        tutor: 'chemgpt',
        title: 'ICE table',
      })
    } finally {
      mutableAuth.currentUser = null
    }
  })

  it('applies remote relay routing, healthCheckIntervalMs, and per-key proxyUrl without Firestore echo writes', async () => {
    const queryClient = { invalidateQueries: vi.fn(async () => {}) } as unknown as QueryClient
    const unsubscribe = subscribeToUserCloudSync(makeUser(), queryClient)

    const profileListener = mockHooks.snapshotCallbacks[0] as unknown as {
      next: (snap: { metadata: { hasPendingWrites: boolean }; exists: () => boolean; data: () => Record<string, unknown> }) => void
    }
    const keysListener = mockHooks.snapshotCallbacks[1]!

    profileListener.next({
      metadata: { hasPendingWrites: false },
      exists: () => true,
      data: () => ({
        uid: 'owner-uid-1',
        allowKeylessFailover: true,
        proxyEnabled: true,
        proxyMode: 'fetch-relay',
        proxyUrl: 'https://worker.example.workers.dev',
        fetchRelayToken: 'secret-tok',
        proxyExtraKeysOnly: true,
        proxyBypassPlatforms: ['groq'],
        healthCheckIntervalMs: 3_600_000,
      }),
    })
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(mockApi.apiFetch).toHaveBeenCalledWith('/api/settings/proxy', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({
        proxyUrl: 'https://worker.example.workers.dev',
        proxyMode: 'fetch-relay',
        fetchRelayToken: 'secret-tok',
        enabled: true,
        extraKeysOnly: true,
        bypassPlatforms: ['groq'],
      }),
    }))
    expect(mockApi.apiFetch).toHaveBeenCalledWith('/api/settings/health-check', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ intervalMs: 3_600_000 }),
    }))
    expect(mockHooks.setDoc).not.toHaveBeenCalled()
    expect(mockHooks.updateDoc).not.toHaveBeenCalled()

    // Duplicate profile snapshot is ignored by signature guard
    const callCountAfterProfile = mockApi.apiFetch.mock.calls.length
    profileListener.next({
      metadata: { hasPendingWrites: false },
      exists: () => true,
      data: () => ({
        uid: 'owner-uid-1',
        allowKeylessFailover: true,
        proxyEnabled: true,
        proxyMode: 'fetch-relay',
        proxyUrl: 'https://worker.example.workers.dev',
        fetchRelayToken: 'secret-tok',
        proxyExtraKeysOnly: true,
        proxyBypassPlatforms: ['groq'],
        healthCheckIntervalMs: 3_600_000,
      }),
    })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(mockApi.apiFetch).toHaveBeenCalledTimes(callCountAfterProfile)

    // Remote BYOK key with per-key proxyUrl restores into SQLite cleanly
    mockApi.apiFetch.mockImplementation((async (path: string, init?: RequestInit) => {
      if (path === '/api/keys' && init?.method === 'POST') return { id: 42 }
      if (path === '/api/keys') return []
      return {}
    }) as typeof mockApi.apiFetch)
    keysListener.next({
      metadata: { hasPendingWrites: false },
      docChanges: () => [{
        type: 'added',
        doc: {
          id: 'cloud-key-42',
          data: () => ({
            ownerUid: 'owner-uid-1',
            platform: 'google',
            keyValue: 'AIza-secret',
            label: 'Extra Gemini',
            enabled: true,
            baseUrl: '',
            groupLabel: '',
            proxyUrl: 'socks5h://oracle-vm:1080',
            modelScope: [],
            customModels: [],
            monthlyRequestCap: 0,
            monthlyTokenCap: 0,
          }),
        },
      }],
    })
    await new Promise(resolve => setTimeout(resolve, 25))

    expect(mockApi.apiFetch).toHaveBeenCalledWith('/api/keys/42', expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ proxyUrl: 'socks5h://oracle-vm:1080' }),
    }))
    expect(mockHooks.setDoc).not.toHaveBeenCalled()
    expect(mockHooks.updateDoc).not.toHaveBeenCalled()

    unsubscribe()
  })

  it('refuses Firestore sync, listeners, and conversation writes when cloudSyncSessionAuthorized is false (local account isolation)', async () => {
    const firebaseMod = await import('./firebase')
    const mutableAuth = firebaseMod.auth as unknown as { currentUser: User | null }
    mutableAuth.currentUser = makeUser()
    setCloudSyncSessionAuthorized(false)
    try {
      const result = await syncWithFirestore(makeUser())
      expect(result).toEqual({ keysRestored: 0, keysUploaded: 0, chatsRestored: 0, chatsUploaded: 0 })

      const unsub = subscribeToUserCloudSync(makeUser())
      expect(mockHooks.snapshotCallbacks).toHaveLength(0)
      unsub()

      await syncConversationToCloud({
        id: 9,
        cloudId: 'local-conv-9',
        surface: 'playground',
        tutor: null,
        title: 'Local only',
        model: 'auto',
        systemPrompt: null,
        messages: [{ role: 'user', content: 'private local msg', visionTranscription: 'ocr text' }],
        createdAt: 1000,
        updatedAt: 2000,
      })

      expect(mockHooks.setDoc).not.toHaveBeenCalled()
      expect(mockHooks.updateDoc).not.toHaveBeenCalled()
    } finally {
      setCloudSyncSessionAuthorized(true)
      mutableAuth.currentUser = null
    }
  })

  it('preserves visionTranscription in synced conversation messages', async () => {
    const firebaseMod = await import('./firebase')
    const mutableAuth = firebaseMod.auth as unknown as { currentUser: User | null }
    mutableAuth.currentUser = makeUser()
    try {
      await syncConversationToCloud({
        id: 11,
        cloudId: 'conv-vision-11',
        surface: 'school',
        tutor: 'physicsgpt',
        title: 'Diagram question',
        model: 'auto',
        systemPrompt: null,
        messages: [{
          role: 'user',
          content: 'Solve circuit',
          visionTranscription: 'R1 = 10 ohm, V = 5V',
        }],
        createdAt: 1000,
        updatedAt: 2000,
      })

      const convWrite = (mockHooks.setDoc.mock.calls as unknown[][]).find(
        call => (call[0] as { path?: string } | undefined)?.path === 'users/owner-uid-1/conversations/conv-vision-11',
      )
      expect(convWrite).toBeDefined()
      expect(convWrite?.[1]).toMatchObject({
        messages: [
          {
            role: 'user',
            content: 'Solve circuit',
            visionTranscription: 'R1 = 10 ohm, V = 5V',
          },
        ],
      })
    } finally {
      mutableAuth.currentUser = null
    }
  })
})
