import type { User } from 'firebase/auth'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore'
import type { QueryClient } from '@tanstack/react-query'
import { apiFetch, updateKeylessFailover } from './api'
import {
  ALLOWED_OWNER_EMAIL,
  auth,
  db,
  ensureFirestoreDb,
  handleFirestoreError,
  isAllowedOwnerUser,
  OperationType,
} from './firebase'
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  toStoredMessages,
  updateConversation,
  type ChatMessage,
  type Conversation,
  type ConversationSurface,
  type ConversationTutor,
} from './playground-conversations'

const KEY_SYNC_LIMIT = 500
const CONV_SYNC_LIMIT = 200
const MAX_CLOUD_MESSAGES_BYTES = 750_000

interface SnapshotCustomModel {
  modelId: string
  displayName: string
  kind: string
}

export interface CloudRoutingSettings {
  proxyEnabled: boolean
  proxyMode: 'forward' | 'fetch-relay'
  proxyUrl: string
  fetchRelayToken: string
  proxyExtraKeysOnly: boolean
  proxyBypassPlatforms: string[]
  healthCheckIntervalMs: number
}

interface KeySnapshotItem {
  localId: number
  cloudId: string
  platform: string
  keyValue: string
  label: string
  enabled: boolean
  baseUrl: string
  groupLabel: string
  proxyUrl: string
  modelScope: string[]
  customModels: SnapshotCustomModel[]
  monthlyRequestCap: number
  monthlyTokenCap: number
}

interface LocalKeyListRow {
  id: number
  cloudId?: string | null
  platform: string
  baseUrl: string | null
}

interface CloudSnapshotResponse {
  keys: KeySnapshotItem[]
  allowKeylessFailover: boolean
  routingSettings?: CloudRoutingSettings
}

export interface CloudByokKeyDoc {
  ownerUid: string
  platform: string
  keyValue: string
  label: string
  enabled: boolean
  baseUrl: string
  groupLabel: string
  proxyUrl?: string
  modelScope: string[]
  customModels: SnapshotCustomModel[]
  monthlyRequestCap: number
  monthlyTokenCap: number
}

export interface CloudConversationDoc {
  ownerUid: string
  title: string
  model: string
  systemPrompt: string
  surface?: ConversationSurface
  tutor?: string
  messages: ChatMessage[]
  createdAtMs: number
  updatedAtMs: number
}

export interface RealtimeSyncCallbacks {
  onSynced?: () => void
  onError?: (message: string) => void
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(item => stripUndefined(item)) as unknown as T
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v)
      }
    }
    return out as T
  }
  return value
}

function clampString(value: string | null | undefined, max: number): string {
  if (!value) return ''
  return value.length <= max ? value : value.slice(0, max)
}

function sanitizeIdentifier(value: string | null | undefined, max: number, fallback: string): string {
  const cleaned = clampString(value, max).replace(/[^a-zA-Z0-9_-]/g, '')
  return cleaned || fallback
}

const VALID_CLOUD_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/

function isValidCloudDocId(id: string | null | undefined): id is string {
  return typeof id === 'string' && VALID_CLOUD_DOC_ID_RE.test(id)
}

function normalizeUrlScheme(url: string): string {
  return url.replace(/^[a-z0-9+.-]+:\/\//i, scheme => scheme.toLowerCase())
}

function sanitizeBaseUrl(value: string | null | undefined): string {
  const trimmed = clampString(value?.trim(), 512)
  if (!trimmed) return ''
  const normalized = normalizeUrlScheme(trimmed)
  return /^https?:\/\/.*/.test(normalized) ? normalized : ''
}

function sanitizeProxyUrl(value: string | null | undefined, max: number): string {
  const trimmed = clampString(value?.trim(), max)
  if (!trimmed) return ''
  const normalized = normalizeUrlScheme(trimmed)
  return /^(?:https?:\/\/.*|socks(?:4|4a|5|5h):\/\/.*)/.test(normalized) ? normalized : ''
}

const DEFAULT_HEALTH_CHECK_INTERVAL_MS = 5 * 60 * 1000
const MIN_HEALTH_CHECK_INTERVAL_MS = 60_000
const MAX_HEALTH_CHECK_INTERVAL_MS = 86_400_000

const DEFAULT_ROUTING_SETTINGS: CloudRoutingSettings = {
  proxyEnabled: true,
  proxyMode: 'forward',
  proxyUrl: '',
  fetchRelayToken: '',
  proxyExtraKeysOnly: false,
  proxyBypassPlatforms: [],
  healthCheckIntervalMs: DEFAULT_HEALTH_CHECK_INTERVAL_MS,
}

function normalizeRoutingSettings(raw?: Partial<CloudRoutingSettings> | null): CloudRoutingSettings {
  const bypass = Array.isArray(raw?.proxyBypassPlatforms)
    ? Array.from(
        new Set(
          raw.proxyBypassPlatforms
            .slice(0, 200)
            .map(s => (typeof s === 'string' ? sanitizeIdentifier(s, 64, '') : ''))
            .filter(Boolean),
        ),
      )
    : []
  return {
    proxyEnabled: typeof raw?.proxyEnabled === 'boolean' ? raw.proxyEnabled : true,
    proxyMode: raw?.proxyMode === 'fetch-relay' ? 'fetch-relay' : 'forward',
    proxyUrl: sanitizeProxyUrl(raw?.proxyUrl, 512),
    fetchRelayToken: clampString(raw?.fetchRelayToken, 512),
    proxyExtraKeysOnly: Boolean(raw?.proxyExtraKeysOnly),
    proxyBypassPlatforms: bypass,
    healthCheckIntervalMs: clampInt(
      raw?.healthCheckIntervalMs ?? DEFAULT_HEALTH_CHECK_INTERVAL_MS,
      MIN_HEALTH_CHECK_INTERVAL_MS,
      MAX_HEALTH_CHECK_INTERVAL_MS,
    ),
  }
}

function buildProfileRoutingFields(rs: CloudRoutingSettings) {
  return {
    proxyEnabled: rs.proxyEnabled,
    proxyMode: rs.proxyMode,
    proxyUrl: rs.proxyUrl,
    fetchRelayToken: rs.fetchRelayToken,
    proxyExtraKeysOnly: rs.proxyExtraKeysOnly,
    proxyBypassPlatforms: rs.proxyBypassPlatforms,
    healthCheckIntervalMs: rs.healthCheckIntervalMs,
  }
}

function computeProfileStateSignature(failover: boolean, rs: CloudRoutingSettings): string {
  return JSON.stringify([
    Boolean(failover),
    rs.proxyEnabled,
    rs.proxyMode,
    rs.proxyUrl,
    rs.fetchRelayToken,
    rs.proxyExtraKeysOnly,
    [...rs.proxyBypassPlatforms].sort(),
    rs.healthCheckIntervalMs,
  ])
}

function clampInt(value: number | undefined, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.trunc(value)))
}

function sanitizeCloudMessageMeta(meta: unknown): ChatMessage['meta'] | undefined {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return undefined
  const clean = stripUndefined(meta as Record<string, unknown>)
  return Object.keys(clean).length > 0 ? (clean as ChatMessage['meta']) : undefined
}

function sanitizeCloudMessage(msg: ChatMessage): ChatMessage {
  const out: ChatMessage = {
    role: msg.role === 'assistant' ? 'assistant' : 'user',
    content: clampString(typeof msg.content === 'string' ? msg.content : '', MAX_CLOUD_MESSAGES_BYTES),
  }
  if (Array.isArray(msg.images) && msg.images.length > 0) {
    const imgs = msg.images.filter((s): s is string => typeof s === 'string' && s.length > 0).slice(0, 10)
    if (imgs.length > 0) out.images = imgs
  }
  if (typeof msg.visionTranscription === 'string' && msg.visionTranscription.length > 0) {
    out.visionTranscription = clampString(msg.visionTranscription, 32_000)
  }
  if (typeof msg.isError === 'boolean') {
    out.isError = msg.isError
  }
  if (typeof msg.reasoning === 'string' && msg.reasoning.length > 0) {
    out.reasoning = clampString(msg.reasoning, 128_000)
  }
  const cleanMeta = sanitizeCloudMessageMeta(msg.meta)
  if (cleanMeta) {
    out.meta = cleanMeta
  }
  return out
}

function prepareCloudMessages(messages: ChatMessage[]): ChatMessage[] {
  const cleaned = toStoredMessages(messages).slice(-500).map(sanitizeCloudMessage)
  const serialized = JSON.stringify(cleaned)
  if (serialized.length <= MAX_CLOUD_MESSAGES_BYTES) return cleaned
  // Drop large inline image data URIs from cloud backup if transcript nears Firestore's 1 MiB cap.
  return cleaned.map(msg => {
    if (!msg.images || msg.images.length === 0) return msg
    const stripped = { ...msg }
    delete stripped.images
    return stripped
  })
}

function computeKeySignature(ck: {
  platform: string
  keyValue: string
  label: string
  enabled: boolean
  baseUrl: string
  groupLabel: string
  proxyUrl?: string
  modelScope: string[]
  customModels: SnapshotCustomModel[]
  monthlyRequestCap: number
  monthlyTokenCap: number
}): string {
  return JSON.stringify([
    ck.platform,
    ck.keyValue,
    ck.label,
    Boolean(ck.enabled),
    ck.baseUrl,
    ck.groupLabel,
    sanitizeProxyUrl(ck.proxyUrl, 2048),
    ck.modelScope ?? [],
    ck.customModels ?? [],
    ck.monthlyRequestCap ?? 0,
    ck.monthlyTokenCap ?? 0,
  ])
}

function sanitizeConversationSurface(value: unknown): ConversationSurface {
  return value === 'school' ? 'school' : 'playground'
}

function sanitizeConversationTutor(
  value: unknown,
  surface: ConversationSurface,
): ConversationTutor | null {
  if (surface !== 'school') return null
  if (value === 'mathgpt' || value === 'physicsgpt' || value === 'chemgpt') return value
  return null
}

function computeConversationSignature(conv: {
  title?: string | null
  model?: string | null
  systemPrompt?: string | null
  surface?: ConversationSurface | string | null
  tutor?: string | null
  messages?: ChatMessage[]
  updatedAtMs?: number
}): string {
  const surface = sanitizeConversationSurface(conv.surface)
  const tutor = sanitizeConversationTutor(conv.tutor, surface) ?? ''
  return JSON.stringify([
    conv.title ?? '',
    conv.model ?? '',
    conv.systemPrompt ?? '',
    surface,
    tutor,
    conv.messages ?? [],
    conv.updatedAtMs ?? 0,
  ])
}

async function fetchLocalKeySnapshot(user: User): Promise<CloudSnapshotResponse | null> {
  if (!isAllowedOwnerUser(user)) return null
  const idToken = await user.getIdToken()
  if (!idToken) return null
  return apiFetch<CloudSnapshotResponse>('/api/keys/cloud-snapshot', {
    method: 'POST',
    headers: {
      'X-Firebase-Id-Token': idToken,
    },
  })
}

function buildKeyCreatePayload(userId: string, item: KeySnapshotItem) {
  return {
    ownerUid: userId,
    platform: sanitizeIdentifier(item.platform, 64, 'custom'),
    keyValue: clampString(item.keyValue, 2048) || 'no-key',
    label: clampString(item.label, 200),
    enabled: Boolean(item.enabled),
    baseUrl: sanitizeBaseUrl(item.baseUrl),
    groupLabel: clampString(item.groupLabel, 80),
    proxyUrl: sanitizeProxyUrl(item.proxyUrl, 2048),
    modelScope: item.modelScope.slice(0, 100).map(s => clampString(s, 200)).filter(Boolean),
    customModels: item.customModels
      .slice(0, 200)
      .filter(m => Boolean(m.modelId?.trim()))
      .map(m => ({
        modelId: clampString(m.modelId, 256),
        displayName: clampString(m.displayName || m.modelId, 256),
        kind: sanitizeIdentifier(m.kind, 32, 'chat'),
      })),
    monthlyRequestCap: clampInt(item.monthlyRequestCap, 0, 1_000_000_000),
    monthlyTokenCap: clampInt(item.monthlyTokenCap, 0, 1_000_000_000_000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
}

function buildKeyUpdatePayload(item: KeySnapshotItem) {
  return {
    keyValue: clampString(item.keyValue, 2048) || 'no-key',
    label: clampString(item.label, 200),
    enabled: Boolean(item.enabled),
    groupLabel: clampString(item.groupLabel, 80),
    proxyUrl: sanitizeProxyUrl(item.proxyUrl, 2048),
    modelScope: item.modelScope.slice(0, 100).map(s => clampString(s, 200)).filter(Boolean),
    customModels: item.customModels
      .slice(0, 200)
      .filter(m => Boolean(m.modelId?.trim()))
      .map(m => ({
        modelId: clampString(m.modelId, 256),
        displayName: clampString(m.displayName || m.modelId, 256),
        kind: sanitizeIdentifier(m.kind, 32, 'chat'),
      })),
    monthlyRequestCap: clampInt(item.monthlyRequestCap, 0, 1_000_000_000),
    monthlyTokenCap: clampInt(item.monthlyTokenCap, 0, 1_000_000_000_000),
    updatedAt: serverTimestamp(),
  }
}

function buildConversationCreatePayload(
  userId: string,
  conv: {
    title: string
    model: string | null
    systemPrompt: string | null
    surface?: ConversationSurface | null
    tutor?: ConversationTutor | string | null
    messages: ChatMessage[]
    createdAt: number
    updatedAt: number
  },
) {
  const surface = sanitizeConversationSurface(conv.surface)
  const tutor = sanitizeConversationTutor(conv.tutor, surface) ?? ''
  return {
    ownerUid: userId,
    title: clampString(conv.title, 200),
    model: clampString(conv.model, 200),
    systemPrompt: clampString(conv.systemPrompt, 32_000),
    surface,
    tutor,
    messages: prepareCloudMessages(conv.messages),
    createdAtMs: Math.max(0, Math.trunc(conv.createdAt || Date.now())),
    updatedAtMs: Math.max(0, Math.trunc(conv.updatedAt || Date.now())),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
}

function buildConversationUpdatePayload(
  conv: {
    title: string
    model: string | null
    systemPrompt: string | null
    surface?: ConversationSurface | null
    tutor?: ConversationTutor | string | null
    messages: ChatMessage[]
    updatedAt: number
  },
) {
  const surface = sanitizeConversationSurface(conv.surface)
  const tutor = sanitizeConversationTutor(conv.tutor, surface) ?? ''
  return {
    title: clampString(conv.title, 200),
    model: clampString(conv.model, 200),
    systemPrompt: clampString(conv.systemPrompt, 32_000),
    surface,
    tutor,
    messages: prepareCloudMessages(conv.messages),
    updatedAtMs: Math.max(0, Math.trunc(conv.updatedAt || Date.now())),
    updatedAt: serverTimestamp(),
  }
}

async function restoreKeyIntoSqlite(cloudId: string, ck: CloudByokKeyDoc): Promise<void> {
  let restoredKeyId: number | null = null

  if (ck.platform === 'custom' && ck.baseUrl) {
    const customModels = (ck.customModels ?? []).filter(m => m.modelId)
    if (customModels.length > 0) {
      const res = await apiFetch<{ keyId?: number }>('/api/keys/custom', {
        method: 'POST',
        body: JSON.stringify({
          baseUrl: ck.baseUrl,
          apiKey: ck.keyValue === 'no-key' ? undefined : ck.keyValue,
          label: ck.label || undefined,
          groupLabel: ck.groupLabel || undefined,
          cloudId,
          models: customModels.map(m => ({
            model: m.modelId,
            displayName: m.displayName || m.modelId,
            ...(m.kind === 'embedding' || m.kind === 'image' || m.kind === 'audio' || m.kind === 'transcription' || m.kind === 'video'
              ? { kind: m.kind }
              : {}),
          })),
        }),
      })
      restoredKeyId = res.keyId ?? null
    } else {
      await apiFetch('/api/keys/import-selected', {
        method: 'POST',
        body: JSON.stringify({
          keys: [{
            keyName: ck.label || ck.baseUrl,
            keyValue: ck.keyValue || 'no-key',
            platform: 'custom',
            baseUrl: ck.baseUrl,
          }],
        }),
      })
      const list = await apiFetch<LocalKeyListRow[]>('/api/keys')
      const matched = list.find(k => k.platform === 'custom' && k.baseUrl === ck.baseUrl && !k.cloudId)
        ?? list.find(k => k.platform === 'custom' && k.baseUrl === ck.baseUrl)
      if (matched) {
        restoredKeyId = matched.id
        await apiFetch(`/api/keys/${matched.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            cloudId,
            ...(ck.groupLabel ? { groupLabel: ck.groupLabel } : {}),
          }),
        })
      }
    }
  } else {
    const res = await apiFetch<{ id?: number }>('/api/keys', {
      method: 'POST',
      body: JSON.stringify({
        platform: ck.platform,
        key: ck.keyValue === 'no-key' ? undefined : ck.keyValue,
        label: ck.label || undefined,
        cloudId,
      }),
    })
    restoredKeyId = res.id ?? null
  }

  if (restoredKeyId !== null) {
    const patchBody: Record<string, unknown> = {}
    if (!ck.enabled) patchBody.enabled = false
    const cleanProxy = sanitizeProxyUrl(ck.proxyUrl, 2048)
    if (cleanProxy) patchBody.proxyUrl = cleanProxy
    if (Array.isArray(ck.modelScope) && ck.modelScope.length > 0) {
      patchBody.modelScope = ck.modelScope
    }
    if (ck.monthlyRequestCap > 0) patchBody.monthlyRequestCap = ck.monthlyRequestCap
    if (ck.monthlyTokenCap > 0) patchBody.monthlyTokenCap = ck.monthlyTokenCap
    if (Object.keys(patchBody).length > 0) {
      await apiFetch(`/api/keys/${restoredKeyId}`, {
        method: 'PATCH',
        body: JSON.stringify(patchBody),
      })
    }
  }
}

async function applyRemoteKeyUpdateToSqlite(localKey: LocalKeyListRow, ck: CloudByokKeyDoc): Promise<void> {
  const patchBody: Record<string, unknown> = {
    enabled: Boolean(ck.enabled),
    label: ck.label ?? '',
    modelScope: Array.isArray(ck.modelScope) ? ck.modelScope : [],
    monthlyRequestCap: clampInt(ck.monthlyRequestCap, 0, 1_000_000_000),
    monthlyTokenCap: clampInt(ck.monthlyTokenCap, 0, 1_000_000_000_000),
  }
  if (typeof ck.proxyUrl === 'string') {
    patchBody.proxyUrl = sanitizeProxyUrl(ck.proxyUrl, 2048)
  }
  if (ck.keyValue && ck.keyValue !== 'no-key') {
    patchBody.key = ck.keyValue
  }
  if (localKey.platform === 'custom' && typeof ck.groupLabel === 'string') {
    patchBody.groupLabel = ck.groupLabel
  }
  await apiFetch(`/api/keys/${localKey.id}`, {
    method: 'PATCH',
    body: JSON.stringify(patchBody),
  })
}

const conversationQueues = new Map<string, Promise<void>>()
const knownCloudConversationIds = new Set<string>()
const appliedKeySignatures = new Map<string, string>()
const appliedConvSignatures = new Map<string, string>()
let lastKnownAllowKeylessFailover: boolean | null = null
let lastKnownRoutingSettings: CloudRoutingSettings | null = null
let lastKnownProfileSignature: string | null = null
let knownUserProfileUid: string | null = null
let knownCloudOwnerUid: string | null = null
let keySyncQueue: Promise<void> = Promise.resolve()
let convSnapshotQueue: Promise<void> = Promise.resolve()
let cloudSyncSessionAuthorized = true

export function setCloudSyncSessionAuthorized(authorized: boolean): void {
  cloudSyncSessionAuthorized = authorized
}

export function resetCloudSyncSession(): void {
  knownCloudOwnerUid = null
  knownUserProfileUid = null
  lastKnownAllowKeylessFailover = null
  lastKnownRoutingSettings = null
  lastKnownProfileSignature = null
  knownCloudConversationIds.clear()
  appliedKeySignatures.clear()
  appliedConvSignatures.clear()
}

function ensureKnownOwner(uid: string): void {
  if (knownCloudOwnerUid !== uid) {
    knownCloudOwnerUid = uid
    knownUserProfileUid = null
    lastKnownAllowKeylessFailover = null
    lastKnownRoutingSettings = null
    lastKnownProfileSignature = null
    knownCloudConversationIds.clear()
    appliedKeySignatures.clear()
    appliedConvSignatures.clear()
  }
}

function enqueueConversationTask(cloudId: string, task: () => Promise<void>): Promise<void> {
  const previous = conversationQueues.get(cloudId) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(task)
  conversationQueues.set(cloudId, next)
  return next.finally(() => {
    if (conversationQueues.get(cloudId) === next) {
      conversationQueues.delete(cloudId)
    }
  })
}

function enqueueKeySyncTask(task: () => Promise<void>): Promise<void> {
  const next = keySyncQueue.catch(() => {}).then(task)
  keySyncQueue = next
  return next
}

function enqueueConversationSnapshotTask(task: () => Promise<void>): Promise<void> {
  const next = convSnapshotQueue.catch(() => {}).then(task)
  convSnapshotQueue = next
  return next
}

function firestoreErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code
  }
  return ''
}

function isOfflineFirestoreError(err: unknown): boolean {
  const code = firestoreErrorCode(err)
  if (code === 'unavailable') return true
  const msg = err instanceof Error ? err.message : String(err)
  return /the client is offline|failed to get document because the client is offline/i.test(msg)
}

function isNotFoundFirestoreError(err: unknown): boolean {
  return firestoreErrorCode(err) === 'not-found'
}

function invalidateKeyQueries(queryClient?: QueryClient): void {
  if (!queryClient) return
  void queryClient.invalidateQueries({ queryKey: ['keys'] })
  void queryClient.invalidateQueries({ queryKey: ['health'] })
  void queryClient.invalidateQueries({ queryKey: ['keys-providers'] })
  void queryClient.invalidateQueries({ queryKey: ['models'] })
  void queryClient.invalidateQueries({ queryKey: ['fallback'] })
  void queryClient.invalidateQueries({ queryKey: ['embeddings'] })
  void queryClient.invalidateQueries({ queryKey: ['media'] })
  void queryClient.invalidateQueries({ queryKey: ['decision-models'] })
}

function invalidateRoutingQueries(queryClient?: QueryClient): void {
  if (!queryClient) return
  void queryClient.invalidateQueries({ queryKey: ['proxy-url'] })
  void queryClient.invalidateQueries({ queryKey: ['health-check-settings'] })
  void queryClient.invalidateQueries({ queryKey: ['keys'] })
}

async function applyRemoteRoutingToLocalServer(
  remote: CloudRoutingSettings,
  currentLocal?: CloudRoutingSettings | null,
  queryClient?: QueryClient,
): Promise<boolean> {
  let changed = false
  const localProxySig = currentLocal
    ? JSON.stringify([
        currentLocal.proxyEnabled,
        currentLocal.proxyMode,
        currentLocal.proxyUrl,
        currentLocal.fetchRelayToken,
        currentLocal.proxyExtraKeysOnly,
        [...currentLocal.proxyBypassPlatforms].sort(),
      ])
    : null
  const remoteProxySig = JSON.stringify([
    remote.proxyEnabled,
    remote.proxyMode,
    remote.proxyUrl,
    remote.fetchRelayToken,
    remote.proxyExtraKeysOnly,
    [...remote.proxyBypassPlatforms].sort(),
  ])

  if (localProxySig === null || localProxySig !== remoteProxySig) {
    await apiFetch('/api/settings/proxy', {
      method: 'PUT',
      body: JSON.stringify({
        proxyUrl: remote.proxyUrl,
        proxyMode: remote.proxyMode,
        fetchRelayToken: remote.fetchRelayToken,
        enabled: remote.proxyEnabled,
        extraKeysOnly: remote.proxyExtraKeysOnly,
        bypassPlatforms: remote.proxyBypassPlatforms,
      }),
    })
    changed = true
  }

  if (!currentLocal || currentLocal.healthCheckIntervalMs !== remote.healthCheckIntervalMs) {
    await apiFetch('/api/settings/health-check', {
      method: 'PUT',
      body: JSON.stringify({ intervalMs: remote.healthCheckIntervalMs }),
    })
    changed = true
  }

  if (changed) invalidateRoutingQueries(queryClient)
  return changed
}

async function ensureUserProfileDoc(
  user: User,
  defaultFailover = true,
  defaultRouting: CloudRoutingSettings = DEFAULT_ROUTING_SETTINGS,
): Promise<void> {
  const firestore = db ?? await ensureFirestoreDb()
  if (!firestore || !isAllowedOwnerUser(user)) return
  ensureKnownOwner(user.uid)
  if (knownUserProfileUid === user.uid) return

  const profilePath = `users/${user.uid}`
  const profileRef = doc(firestore, 'users', user.uid)
  let snap
  try {
    snap = await getDoc(profileRef)
  } catch (err) {
    if (isOfflineFirestoreError(err)) return
    handleFirestoreError(err, OperationType.GET, profilePath)
  }
  const normalizedRouting = normalizeRoutingSettings(defaultRouting)
  if (!snap.exists()) {
    try {
      await setDoc(profileRef, {
        uid: user.uid,
        email: ALLOWED_OWNER_EMAIL,
        displayName: clampString(user.displayName, 120),
        allowKeylessFailover: Boolean(defaultFailover),
        ...buildProfileRoutingFields(normalizedRouting),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
      lastKnownAllowKeylessFailover = Boolean(defaultFailover)
      lastKnownRoutingSettings = normalizedRouting
      lastKnownProfileSignature = computeProfileStateSignature(Boolean(defaultFailover), normalizedRouting)
    } catch (err) {
      if (isOfflineFirestoreError(err)) return
      handleFirestoreError(err, OperationType.CREATE, profilePath)
    }
  } else {
    const data = snap.data()
    if (typeof data.allowKeylessFailover === 'boolean') {
      lastKnownAllowKeylessFailover = data.allowKeylessFailover
    }
    if (typeof data.proxyEnabled === 'boolean' && typeof data.proxyMode === 'string') {
      const parsed = normalizeRoutingSettings(data as Partial<CloudRoutingSettings>)
      lastKnownRoutingSettings = parsed
      lastKnownProfileSignature = computeProfileStateSignature(
        typeof data.allowKeylessFailover === 'boolean' ? data.allowKeylessFailover : defaultFailover,
        parsed,
      )
    }
  }
  knownUserProfileUid = user.uid
}

export async function syncWithFirestore(
  user: User,
  queryClient?: QueryClient,
): Promise<{ keysRestored: number; keysUploaded: number; chatsRestored: number; chatsUploaded: number }> {
  const firestore = db ?? await ensureFirestoreDb()
  if (!cloudSyncSessionAuthorized || !firestore || !isAllowedOwnerUser(user)) {
    return { keysRestored: 0, keysUploaded: 0, chatsRestored: 0, chatsUploaded: 0 }
  }

  ensureKnownOwner(user.uid)

  let keysRestored = 0
  let keysUploaded = 0
  let chatsRestored = 0
  let chatsUploaded = 0

  // 1. Sync user profile & settings (allowKeylessFailover, proxy/relay, health interval)
  const profilePath = `users/${user.uid}`
  const profileRef = doc(firestore, 'users', user.uid)
  const localSnapshot = await fetchLocalKeySnapshot(user)
  const localFailover = localSnapshot?.allowKeylessFailover ?? true
  const localRouting = normalizeRoutingSettings(localSnapshot?.routingSettings)

  let profileSnap
  try {
    profileSnap = await getDoc(profileRef)
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      console.warn('[cloud-sync] Offline during profile sync, skipping for now.')
      return { keysRestored: 0, keysUploaded: 0, chatsRestored: 0, chatsUploaded: 0 }
    }
    handleFirestoreError(err, OperationType.GET, profilePath)
  }

  if (!profileSnap.exists()) {
    try {
      await setDoc(profileRef, {
        uid: user.uid,
        email: ALLOWED_OWNER_EMAIL,
        displayName: clampString(user.displayName, 120),
        allowKeylessFailover: Boolean(localFailover),
        ...buildProfileRoutingFields(localRouting),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
      knownUserProfileUid = user.uid
      lastKnownAllowKeylessFailover = Boolean(localFailover)
      lastKnownRoutingSettings = localRouting
      lastKnownProfileSignature = computeProfileStateSignature(Boolean(localFailover), localRouting)
    } catch (err) {
      if (isOfflineFirestoreError(err)) {
        console.warn('[cloud-sync] Offline during profile creation, skipping for now.')
        return { keysRestored: 0, keysUploaded: 0, chatsRestored: 0, chatsUploaded: 0 }
      }
      handleFirestoreError(err, OperationType.CREATE, profilePath)
    }
  } else {
    knownUserProfileUid = user.uid
    const data = profileSnap.data()
    if (typeof data.allowKeylessFailover === 'boolean') {
      lastKnownAllowKeylessFailover = data.allowKeylessFailover
      if (data.allowKeylessFailover !== localFailover) {
        await updateKeylessFailover(data.allowKeylessFailover).catch(() => {})
        if (queryClient) {
          void queryClient.invalidateQueries({ queryKey: ['keyless-failover'] })
        }
      }
    }

    const hasRemoteRouting =
      typeof data.proxyEnabled === 'boolean' &&
      typeof data.proxyMode === 'string' &&
      typeof data.healthCheckIntervalMs === 'number'
    if (hasRemoteRouting) {
      const remoteRouting = normalizeRoutingSettings(data as Partial<CloudRoutingSettings>)
      lastKnownRoutingSettings = remoteRouting
      lastKnownProfileSignature = computeProfileStateSignature(
        lastKnownAllowKeylessFailover ?? localFailover,
        remoteRouting,
      )
      await applyRemoteRoutingToLocalServer(remoteRouting, localRouting, queryClient).catch(() => {})
    } else {
      // Upgrade pre-existing user profile doc cleanly with local routing/interval defaults.
      try {
        const missingCoreFields: Record<string, unknown> = {}
        if (typeof data.displayName !== 'string') {
          missingCoreFields.displayName = clampString(user.displayName, 120)
        }
        if (typeof data.allowKeylessFailover !== 'boolean') {
          missingCoreFields.allowKeylessFailover = Boolean(localFailover)
        }
        await updateDoc(profileRef, {
          ...missingCoreFields,
          ...buildProfileRoutingFields(localRouting),
          updatedAt: serverTimestamp(),
        })
        lastKnownRoutingSettings = localRouting
        lastKnownProfileSignature = computeProfileStateSignature(
          lastKnownAllowKeylessFailover ?? localFailover,
          localRouting,
        )
      } catch (err) {
        if (!isOfflineFirestoreError(err)) {
          handleFirestoreError(err, OperationType.UPDATE, profilePath)
        }
      }
    }
  }

  // 2. Sync BYOK Keys & Custom Endpoints (Pillar 8: scoped with ownerUid == user.uid)
  const keysCollectionPath = `users/${user.uid}/byokKeys`
  const keysQuery = query(
    collection(firestore, 'users', user.uid, 'byokKeys'),
    where('ownerUid', '==', user.uid),
    limit(KEY_SYNC_LIMIT),
  )
  let cloudKeySnaps
  try {
    cloudKeySnaps = await getDocs(keysQuery)
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      console.warn('[cloud-sync] Offline during keys sync, skipping for now.')
      return { keysRestored: 0, keysUploaded: 0, chatsRestored: 0, chatsUploaded: 0 }
    }
    handleFirestoreError(err, OperationType.LIST, keysCollectionPath)
  }

  const cloudKeysById = new Map<string, CloudByokKeyDoc>()
  for (const snap of cloudKeySnaps.docs) {
    const ck = snap.data() as CloudByokKeyDoc
    cloudKeysById.set(snap.id, ck)
    appliedKeySignatures.set(snap.id, computeKeySignature(ck))
  }

  const localKeys = localSnapshot?.keys ?? []
  const localByCloudId = new Map<string, KeySnapshotItem>()
  for (const lk of localKeys) {
    localByCloudId.set(lk.cloudId, lk)
  }

  // Push any keys added locally prior to sign-in into Firestore (or backfill proxyUrl on legacy docs).
  for (const lk of localKeys) {
    if (!isValidCloudDocId(lk.cloudId)) continue
    const existingCloud = cloudKeysById.get(lk.cloudId)
    if (!existingCloud) {
      const keyPath = `users/${user.uid}/byokKeys/${lk.cloudId}`
      try {
        const payload = buildKeyCreatePayload(user.uid, lk)
        await setDoc(doc(firestore, 'users', user.uid, 'byokKeys', lk.cloudId), payload)
        appliedKeySignatures.set(lk.cloudId, computeKeySignature(payload))
        keysUploaded++
      } catch (err) {
        if (isOfflineFirestoreError(err)) {
          console.warn('[cloud-sync] Offline while uploading key, skipping:', keyPath)
          continue
        }
        handleFirestoreError(err, OperationType.CREATE, keyPath)
      }
    } else if (existingCloud.proxyUrl === undefined) {
      const keyPath = `users/${user.uid}/byokKeys/${lk.cloudId}`
      try {
        const payload = buildKeyUpdatePayload(lk)
        await updateDoc(doc(firestore, 'users', user.uid, 'byokKeys', lk.cloudId), payload)
        appliedKeySignatures.set(lk.cloudId, computeKeySignature({
          ...lk,
          platform: sanitizeIdentifier(lk.platform, 64, 'custom'),
          baseUrl: sanitizeBaseUrl(lk.baseUrl),
        }))
      } catch (err) {
        if (!isOfflineFirestoreError(err)) {
          handleFirestoreError(err, OperationType.UPDATE, keyPath)
        }
      }
    }
  }

  // Restore any cloud keys missing from this fresh/ephemeral SQLite container
  for (const [cloudId, ck] of cloudKeysById.entries()) {
    if (localByCloudId.has(cloudId)) continue
    try {
      await restoreKeyIntoSqlite(cloudId, ck)
      appliedKeySignatures.set(cloudId, computeKeySignature(ck))
      keysRestored++
    } catch (err) {
      console.warn('[cloud-sync] Failed to restore BYOK key into local store:', err)
    }
  }

  if (keysRestored > 0) {
    // Keep startup verification working when keys are restored onto an ephemeral container.
    void apiFetch('/api/health/check-pending', { method: 'POST' }).catch(() => {})
  }

  // 3. Sync Playground & School Conversations (Pillar 8: scoped with ownerUid == user.uid)
  const convCollectionPath = `users/${user.uid}/conversations`
  const convQuery = query(
    collection(firestore, 'users', user.uid, 'conversations'),
    where('ownerUid', '==', user.uid),
    limit(CONV_SYNC_LIMIT),
  )
  let cloudConvSnaps
  try {
    cloudConvSnaps = await getDocs(convQuery)
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      console.warn('[cloud-sync] Offline during conversations sync, skipping for now.')
      return { keysRestored, keysUploaded, chatsRestored: 0, chatsUploaded: 0 }
    }
    handleFirestoreError(err, OperationType.LIST, convCollectionPath)
  }

  const cloudConvsById = new Map<string, CloudConversationDoc>()
  for (const snap of cloudConvSnaps.docs) {
    const cc = snap.data() as CloudConversationDoc
    cloudConvsById.set(snap.id, cc)
    knownCloudConversationIds.add(snap.id)
    appliedConvSignatures.set(snap.id, computeConversationSignature(cc))
  }

  const localSummaries = await listConversations()
  const localConvCloudIds = new Set<string>()
  for (const summary of localSummaries) {
    if (summary.cloudId) localConvCloudIds.add(summary.cloudId)
    const cloudDoc = summary.cloudId ? cloudConvsById.get(summary.cloudId) : undefined
    const needsUpload = !cloudDoc
      || summary.updatedAt > (cloudDoc.updatedAtMs ?? 0) + 1000
      || !cloudDoc.surface
    if (isValidCloudDocId(summary.cloudId) && needsUpload) {
      const full = await getConversation(summary.id)
      const docId = full.cloudId || summary.cloudId
      if (!isValidCloudDocId(docId)) continue
      const convPath = `users/${user.uid}/conversations/${docId}`
      await enqueueConversationTask(docId, async () => {
        const ref = doc(firestore, 'users', user.uid, 'conversations', docId)
        try {
          if (!cloudDoc && !knownCloudConversationIds.has(docId)) {
            const payload = buildConversationCreatePayload(user.uid, full)
            await setDoc(ref, payload)
            appliedConvSignatures.set(docId, computeConversationSignature(payload))
            knownCloudConversationIds.add(docId)
          } else {
            const updatePayload = buildConversationUpdatePayload(full)
            try {
              await updateDoc(ref, updatePayload)
              appliedConvSignatures.set(docId, computeConversationSignature(updatePayload))
            } catch (updateErr) {
              if (isNotFoundFirestoreError(updateErr)) {
                const createPayload = buildConversationCreatePayload(user.uid, full)
                await setDoc(ref, createPayload)
                appliedConvSignatures.set(docId, computeConversationSignature(createPayload))
              } else {
                throw updateErr
              }
            }
            knownCloudConversationIds.add(docId)
          }
          chatsUploaded++
        } catch (err) {
          if (isOfflineFirestoreError(err)) {
            console.warn('[cloud-sync] Offline while syncing conversation, deferring:', convPath)
            return
          }
          handleFirestoreError(err, cloudDoc ? OperationType.UPDATE : OperationType.CREATE, convPath)
        }
      })
    }
  }

  for (const [convCloudId, cc] of cloudConvsById.entries()) {
    if (localConvCloudIds.has(convCloudId)) continue
    try {
      const surface = sanitizeConversationSurface(cc.surface)
      const tutor = sanitizeConversationTutor(cc.tutor, surface)
      await createConversation({
        cloudId: convCloudId,
        surface,
        tutor,
        title: cc.title ?? '',
        model: cc.model || null,
        systemPrompt: cc.systemPrompt || null,
        messages: Array.isArray(cc.messages) ? cc.messages : [],
        createdAt: cc.createdAtMs,
        updatedAt: cc.updatedAtMs,
      }, { skipCloudSync: true })
      appliedConvSignatures.set(convCloudId, computeConversationSignature(cc))
      chatsRestored++
    } catch (err) {
      console.warn('[cloud-sync] Failed to restore conversation into local store:', err)
    }
  }

  if (queryClient && (keysRestored > 0 || chatsRestored > 0)) {
    if (keysRestored > 0) invalidateKeyQueries(queryClient)
    if (chatsRestored > 0) {
      void queryClient.invalidateQueries({ queryKey: ['conversations'] })
    }
  }

  return { keysRestored, keysUploaded, chatsRestored, chatsUploaded }
}

/**
 * Subscribe to real-time Cloud Firestore changes under users/{userId}/...
 * Uses bounded, owner-scoped queries and strict diff signatures so remote updates
 * reconcile cleanly into local SQLite without echo writes or useEffect loops.
 * Returns a synchronous cleanup function that unsubscribes all listeners.
 */
export function subscribeToUserCloudSync(
  user: User,
  queryClient?: QueryClient,
  callbacks?: RealtimeSyncCallbacks,
): Unsubscribe {
  if (!cloudSyncSessionAuthorized || !db || !isAllowedOwnerUser(user)) {
    return () => {}
  }
  const firestore = db
  ensureKnownOwner(user.uid)

  let disposed = false

  const emitListenerError = (error: unknown, operationType: OperationType, path: string): void => {
    if (disposed) return
    if (isOfflineFirestoreError(error)) {
      console.warn('[cloud-sync] Realtime listener offline:', path)
      return
    }
    try {
      handleFirestoreError(error, operationType, path)
    } catch (formatted) {
      callbacks?.onError?.(formatted instanceof Error ? formatted.message : String(formatted))
    }
  }

  // 1. User profile real-time listener (allowKeylessFailover, proxy/relay, health interval)
  const profilePath = `users/${user.uid}`
  const profileRef = doc(firestore, 'users', user.uid)
  const unsubProfile = onSnapshot(
    profileRef,
    snapshot => {
      if (disposed || snapshot.metadata.hasPendingWrites || !snapshot.exists()) return
      const data = snapshot.data()
      const hasFailover = typeof data.allowKeylessFailover === 'boolean'
      const hasRouting =
        typeof data.proxyEnabled === 'boolean' &&
        typeof data.proxyMode === 'string' &&
        typeof data.healthCheckIntervalMs === 'number'
      if (!hasFailover && !hasRouting) return

      const nextFailover = hasFailover ? (data.allowKeylessFailover as boolean) : (lastKnownAllowKeylessFailover ?? true)
      const nextRouting = hasRouting
        ? normalizeRoutingSettings(data as Partial<CloudRoutingSettings>)
        : (lastKnownRoutingSettings ?? DEFAULT_ROUTING_SETTINGS)
      const nextSig = computeProfileStateSignature(nextFailover, nextRouting)
      if (nextSig === lastKnownProfileSignature) return
      lastKnownProfileSignature = nextSig

      const jobs: Array<Promise<unknown>> = []
      if (hasFailover && data.allowKeylessFailover !== lastKnownAllowKeylessFailover) {
        lastKnownAllowKeylessFailover = data.allowKeylessFailover
        jobs.push(
          updateKeylessFailover(data.allowKeylessFailover).then(() => {
            if (!disposed && queryClient) {
              void queryClient.invalidateQueries({ queryKey: ['keyless-failover'] })
            }
          }),
        )
      }
      if (hasRouting) {
        const prevRouting = lastKnownRoutingSettings
        lastKnownRoutingSettings = nextRouting
        jobs.push(applyRemoteRoutingToLocalServer(nextRouting, prevRouting, queryClient))
      }

      if (jobs.length === 0) return
      void Promise.all(jobs)
        .then(() => {
          if (!disposed) callbacks?.onSynced?.()
        })
        .catch(err => {
          console.warn('[cloud-sync] Failed applying remote profile preferences:', err)
        })
    },
    error => emitListenerError(error, OperationType.GET, profilePath),
  )

  // 2. BYOK keys real-time listener
  const keysCollectionPath = `users/${user.uid}/byokKeys`
  const keysQuery = query(
    collection(firestore, 'users', user.uid, 'byokKeys'),
    where('ownerUid', '==', user.uid),
    limit(KEY_SYNC_LIMIT),
  )
  const unsubKeys = onSnapshot(
    keysQuery,
    snapshot => {
      if (disposed || snapshot.metadata.hasPendingWrites) return
      const changes = snapshot.docChanges()
      if (changes.length === 0) return

      const pendingChanges = changes.filter(change => {
        if (change.type === 'removed') {
          return appliedKeySignatures.has(change.doc.id)
        }
        const sig = computeKeySignature(change.doc.data() as CloudByokKeyDoc)
        return appliedKeySignatures.get(change.doc.id) !== sig
      })
      if (pendingChanges.length === 0) return

      void enqueueKeySyncTask(async () => {
        if (disposed) return
        let localKeys: LocalKeyListRow[] = []
        try {
          localKeys = await apiFetch<LocalKeyListRow[]>('/api/keys')
        } catch (err) {
          console.warn('[cloud-sync] Failed reading local keys during realtime sync:', err)
          return
        }
        const byCloudId = new Map<string, LocalKeyListRow>()
        for (const row of localKeys) {
          if (row.cloudId) byCloudId.set(row.cloudId, row)
        }

        let changed = false
        for (const change of pendingChanges) {
          if (disposed) return
          const cloudId = change.doc.id
          if (change.type === 'removed') {
            appliedKeySignatures.delete(cloudId)
            const local = byCloudId.get(cloudId)
            if (local) {
              try {
                await apiFetch(`/api/keys/${local.id}`, { method: 'DELETE' })
                byCloudId.delete(cloudId)
                changed = true
              } catch (err) {
                console.warn('[cloud-sync] Failed deleting local key removed remotely:', err)
              }
            }
            continue
          }

          const ck = change.doc.data() as CloudByokKeyDoc
          const sig = computeKeySignature(ck)
          if (appliedKeySignatures.get(cloudId) === sig) continue

          const local = byCloudId.get(cloudId)
          try {
            if (!local) {
              await restoreKeyIntoSqlite(cloudId, ck)
              changed = true
            } else {
              await applyRemoteKeyUpdateToSqlite(local, ck)
              changed = true
            }
            appliedKeySignatures.set(cloudId, sig)
          } catch (err) {
            console.warn('[cloud-sync] Failed applying remote BYOK key update:', err)
          }
        }

        if (!disposed && changed) {
          invalidateKeyQueries(queryClient)
          callbacks?.onSynced?.()
        }
      })
    },
    error => emitListenerError(error, OperationType.LIST, keysCollectionPath),
  )

  // 3. Conversations real-time listener
  const convCollectionPath = `users/${user.uid}/conversations`
  const convQuery = query(
    collection(firestore, 'users', user.uid, 'conversations'),
    where('ownerUid', '==', user.uid),
    limit(CONV_SYNC_LIMIT),
  )
  const unsubConvs = onSnapshot(
    convQuery,
    snapshot => {
      if (disposed || snapshot.metadata.hasPendingWrites) return
      const changes = snapshot.docChanges()
      if (changes.length === 0) return

      const pendingChanges = changes.filter(change => {
        if (change.type === 'removed') {
          return knownCloudConversationIds.has(change.doc.id) || appliedConvSignatures.has(change.doc.id)
        }
        const sig = computeConversationSignature(change.doc.data() as CloudConversationDoc)
        return appliedConvSignatures.get(change.doc.id) !== sig
      })
      if (pendingChanges.length === 0) return

      void enqueueConversationSnapshotTask(async () => {
        if (disposed) return
        let summaries = [] as Awaited<ReturnType<typeof listConversations>>
        try {
          summaries = await listConversations()
        } catch (err) {
          console.warn('[cloud-sync] Failed listing local conversations during realtime sync:', err)
          return
        }

        const localByCloudId = new Map<string, (typeof summaries)[number]>()
        for (const s of summaries) {
          if (s.cloudId) localByCloudId.set(s.cloudId, s)
        }

        let changed = false
        for (const change of pendingChanges) {
          if (disposed) return
          const cloudId = change.doc.id
          if (change.type === 'removed') {
            appliedConvSignatures.delete(cloudId)
            knownCloudConversationIds.delete(cloudId)
            const local = localByCloudId.get(cloudId)
            if (local) {
              try {
                await deleteConversation(local.id, cloudId, { skipCloudSync: true })
                localByCloudId.delete(cloudId)
                changed = true
              } catch (err) {
                console.warn('[cloud-sync] Failed deleting local conversation removed remotely:', err)
              }
            }
            continue
          }

          const cc = change.doc.data() as CloudConversationDoc
          const sig = computeConversationSignature(cc)
          if (appliedConvSignatures.get(cloudId) === sig) continue

          const surface = sanitizeConversationSurface(cc.surface)
          const tutor = sanitizeConversationTutor(cc.tutor, surface)
          const local = localByCloudId.get(cloudId)
          try {
            if (!local) {
              const created = await createConversation({
                cloudId,
                surface,
                tutor,
                title: cc.title ?? '',
                model: cc.model || null,
                systemPrompt: cc.systemPrompt || null,
                messages: Array.isArray(cc.messages) ? cc.messages : [],
                createdAt: cc.createdAtMs,
                updatedAt: cc.updatedAtMs,
              }, { skipCloudSync: true })
              localByCloudId.set(cloudId, { ...created, messageCount: created.messages.length })
              knownCloudConversationIds.add(cloudId)
              appliedConvSignatures.set(cloudId, sig)
              changed = true
            } else if ((cc.updatedAtMs ?? 0) >= local.updatedAt) {
              const updated = await updateConversation(local.id, {
                surface,
                tutor,
                title: cc.title ?? '',
                model: cc.model || null,
                systemPrompt: cc.systemPrompt || null,
                messages: Array.isArray(cc.messages) ? cc.messages : [],
                updatedAt: cc.updatedAtMs,
              }, { skipCloudSync: true })
              localByCloudId.set(cloudId, { ...updated, messageCount: updated.messages.length })
              knownCloudConversationIds.add(cloudId)
              appliedConvSignatures.set(cloudId, sig)
              changed = true
            }
          } catch (err) {
            console.warn('[cloud-sync] Failed applying remote conversation update:', err)
          }
        }

        if (!disposed && changed) {
          if (queryClient) {
            void queryClient.invalidateQueries({ queryKey: ['conversations'] })
          }
          callbacks?.onSynced?.()
        }
      })
    },
    error => emitListenerError(error, OperationType.LIST, convCollectionPath),
  )

  return () => {
    disposed = true
    unsubProfile()
    unsubKeys()
    unsubConvs()
  }
}

/**
 * Push all current local BYOK keys (creates or updates changed docs) cleanly to
 * the authorized user's Firestore vault. Safe no-op when not signed in as owner.
 */
export async function syncLocalKeysToCloud(): Promise<void> {
  if (!cloudSyncSessionAuthorized) return
  const user = auth?.currentUser
  const firestore = db ?? await ensureFirestoreDb()
  if (!cloudSyncSessionAuthorized || !firestore || !user || !isAllowedOwnerUser(user)) return
  return enqueueKeySyncTask(async () => {
    if (!cloudSyncSessionAuthorized) return
    try {
      await ensureUserProfileDoc(user)
      const snapshot = await fetchLocalKeySnapshot(user)
      if (!snapshot) return
      const existingSnaps = await getDocs(
        query(
          collection(firestore, 'users', user.uid, 'byokKeys'),
          where('ownerUid', '==', user.uid),
          limit(KEY_SYNC_LIMIT),
        ),
      )
      const existingIds = new Set(existingSnaps.docs.map(d => d.id))
      for (const item of snapshot.keys) {
        if (!isValidCloudDocId(item.cloudId)) continue
        const nextSig = computeKeySignature({
          ...item,
          platform: sanitizeIdentifier(item.platform, 64, 'custom'),
          baseUrl: sanitizeBaseUrl(item.baseUrl),
        })
        if (existingIds.has(item.cloudId) && appliedKeySignatures.get(item.cloudId) === nextSig) {
          continue
        }
        const ref = doc(firestore, 'users', user.uid, 'byokKeys', item.cloudId)
        const path = `users/${user.uid}/byokKeys/${item.cloudId}`
        try {
          if (existingIds.has(item.cloudId)) {
            const payload = buildKeyUpdatePayload(item)
            await updateDoc(ref, payload)
            appliedKeySignatures.set(item.cloudId, nextSig)
          } else {
            const payload = buildKeyCreatePayload(user.uid, item)
            await setDoc(ref, payload)
            appliedKeySignatures.set(item.cloudId, computeKeySignature(payload))
          }
        } catch (err) {
          if (isOfflineFirestoreError(err)) {
            console.warn('[cloud-sync] Offline while mirroring key, deferring:', path)
            return
          }
          handleFirestoreError(err, existingIds.has(item.cloudId) ? OperationType.UPDATE : OperationType.CREATE, path)
        }
      }
    } catch (err) {
      if (isOfflineFirestoreError(err)) {
        console.warn('[cloud-sync] Offline while mirroring local keys, deferring.')
        return
      }
      console.warn('[cloud-sync] Failed to mirror local keys:', err)
    }
  })
}

export async function deleteKeyFromCloud(cloudId: string | null | undefined): Promise<void> {
  if (!cloudSyncSessionAuthorized) return
  const user = auth?.currentUser
  const firestore = db ?? await ensureFirestoreDb()
  if (!cloudSyncSessionAuthorized || !firestore || !user || !isAllowedOwnerUser(user) || !isValidCloudDocId(cloudId)) return
  const keyPath = `users/${user.uid}/byokKeys/${cloudId}`
  appliedKeySignatures.delete(cloudId)
  try {
    await deleteDoc(doc(firestore, 'users', user.uid, 'byokKeys', cloudId))
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      console.warn('[cloud-sync] Offline while deleting key, deferring:', keyPath)
      return
    }
    handleFirestoreError(err, OperationType.DELETE, keyPath)
  }
}

export async function syncAllowKeylessFailoverToCloud(enabled: boolean): Promise<void> {
  if (!cloudSyncSessionAuthorized) return
  const user = auth?.currentUser
  const firestore = db ?? await ensureFirestoreDb()
  if (!cloudSyncSessionAuthorized || !firestore || !user || !isAllowedOwnerUser(user)) return
  const profilePath = `users/${user.uid}`
  const profileRef = doc(firestore, 'users', user.uid)
  lastKnownAllowKeylessFailover = Boolean(enabled)
  const snapshot = await fetchLocalKeySnapshot(user).catch(() => null)
  const routing = normalizeRoutingSettings(snapshot?.routingSettings ?? lastKnownRoutingSettings)
  lastKnownRoutingSettings = routing
  lastKnownProfileSignature = computeProfileStateSignature(Boolean(enabled), routing)
  try {
    const existing = await getDoc(profileRef)
    if (existing.exists()) {
      const data = existing.data()
      const missingDisplayName = typeof data.displayName !== 'string'
        ? { displayName: clampString(user.displayName, 120) }
        : {}
      await updateDoc(profileRef, {
        ...missingDisplayName,
        allowKeylessFailover: Boolean(enabled),
        updatedAt: serverTimestamp(),
      })
    } else {
      await setDoc(profileRef, {
        uid: user.uid,
        email: ALLOWED_OWNER_EMAIL,
        displayName: clampString(user.displayName, 120),
        allowKeylessFailover: Boolean(enabled),
        ...buildProfileRoutingFields(routing),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    }
    knownUserProfileUid = user.uid
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      console.warn('[cloud-sync] Offline while syncing keyless failover setting, deferring.')
      return
    }
    handleFirestoreError(err, OperationType.WRITE, profilePath)
  }
}

export async function syncRoutingSettingsToCloud(): Promise<void> {
  if (!cloudSyncSessionAuthorized) return
  const user = auth?.currentUser
  const firestore = db ?? await ensureFirestoreDb()
  if (!cloudSyncSessionAuthorized || !firestore || !user || !isAllowedOwnerUser(user)) return
  const profileRef = doc(firestore, 'users', user.uid)
  try {
    const snapshot = await fetchLocalKeySnapshot(user)
    if (!snapshot?.routingSettings) return
    const routing = normalizeRoutingSettings(snapshot.routingSettings)
    const failover = snapshot.allowKeylessFailover ?? lastKnownAllowKeylessFailover ?? true
    lastKnownAllowKeylessFailover = failover
    lastKnownRoutingSettings = routing
    lastKnownProfileSignature = computeProfileStateSignature(failover, routing)

    const existing = await getDoc(profileRef)
    if (existing.exists()) {
      const data = existing.data()
      const missingCore: Record<string, unknown> = {}
      if (typeof data.displayName !== 'string') {
        missingCore.displayName = clampString(user.displayName, 120)
      }
      if (typeof data.allowKeylessFailover !== 'boolean') {
        missingCore.allowKeylessFailover = Boolean(failover)
      }
      await updateDoc(profileRef, {
        ...missingCore,
        ...buildProfileRoutingFields(routing),
        updatedAt: serverTimestamp(),
      })
    } else {
      await setDoc(profileRef, {
        uid: user.uid,
        email: ALLOWED_OWNER_EMAIL,
        displayName: clampString(user.displayName, 120),
        allowKeylessFailover: Boolean(failover),
        ...buildProfileRoutingFields(routing),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    }
    knownUserProfileUid = user.uid
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      console.warn('[cloud-sync] Offline while syncing routing settings, deferring.')
      return
    }
    console.warn('[cloud-sync] Failed to sync routing settings:', err)
  }
}

export async function syncConversationToCloud(conv: Conversation): Promise<void> {
  if (!cloudSyncSessionAuthorized) return
  const user = auth?.currentUser
  const firestore = db ?? await ensureFirestoreDb()
  if (!cloudSyncSessionAuthorized || !firestore || !user || !isAllowedOwnerUser(user) || !isValidCloudDocId(conv.cloudId)) return
  const cloudId = conv.cloudId
  ensureKnownOwner(user.uid)

  return enqueueConversationTask(cloudId, async () => {
    if (!cloudSyncSessionAuthorized) return
    const convPath = `users/${user.uid}/conversations/${cloudId}`
    const convRef = doc(firestore, 'users', user.uid, 'conversations', cloudId)
    try {
      await ensureUserProfileDoc(user)
      if (knownCloudConversationIds.has(cloudId)) {
        try {
          const updatePayload = buildConversationUpdatePayload(conv)
          await updateDoc(convRef, updatePayload)
          appliedConvSignatures.set(cloudId, computeConversationSignature(updatePayload))
          return
        } catch (updateErr) {
          if (!isNotFoundFirestoreError(updateErr)) throw updateErr
          knownCloudConversationIds.delete(cloudId)
        }
      }

      const existing = await getDoc(convRef)
      if (existing.exists()) {
        knownCloudConversationIds.add(cloudId)
        const updatePayload = buildConversationUpdatePayload(conv)
        await updateDoc(convRef, updatePayload)
        appliedConvSignatures.set(cloudId, computeConversationSignature(updatePayload))
      } else {
        const createPayload = buildConversationCreatePayload(user.uid, conv)
        await setDoc(convRef, createPayload)
        appliedConvSignatures.set(cloudId, computeConversationSignature(createPayload))
        knownCloudConversationIds.add(cloudId)
      }
    } catch (err) {
      if (isOfflineFirestoreError(err)) {
        console.warn('[cloud-sync] Offline while syncing conversation, deferring:', convPath)
        return
      }
      handleFirestoreError(err, OperationType.WRITE, convPath)
    }
  })
}

export async function deleteConversationFromCloud(cloudId: string | null | undefined): Promise<void> {
  if (!cloudSyncSessionAuthorized) return
  const user = auth?.currentUser
  const firestore = db ?? await ensureFirestoreDb()
  if (!cloudSyncSessionAuthorized || !firestore || !user || !isAllowedOwnerUser(user) || !isValidCloudDocId(cloudId)) return
  ensureKnownOwner(user.uid)

  return enqueueConversationTask(cloudId, async () => {
    if (!cloudSyncSessionAuthorized) return
    const convPath = `users/${user.uid}/conversations/${cloudId}`
    knownCloudConversationIds.delete(cloudId)
    appliedConvSignatures.delete(cloudId)
    try {
      await deleteDoc(doc(firestore, 'users', user.uid, 'conversations', cloudId))
    } catch (err) {
      if (isOfflineFirestoreError(err)) {
        console.warn('[cloud-sync] Offline while deleting conversation, deferring:', convPath)
        return
      }
      handleFirestoreError(err, OperationType.DELETE, convPath)
    }
  })
}
