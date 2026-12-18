import { initializeApp, type FirebaseApp } from 'firebase/app'
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
  type UserCredential,
} from 'firebase/auth'
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
  type FirestoreSettings,
} from 'firebase/firestore'
import firebaseConfig from '../../../firebase-applet-config.json'

const PLACEHOLDER_PROJECT_ID = 'remixed-project-id'
export const ALLOWED_OWNER_EMAIL = 'mymoneyinbank911@gmail.com'

export function isAllowedOwnerUser(
  user: Pick<User, 'email' | 'emailVerified'> | null | undefined,
): boolean {
  if (!user || user.emailVerified !== true || typeof user.email !== 'string') {
    return false
  }
  return user.email.trim().toLowerCase() === ALLOWED_OWNER_EMAIL
}

export const isFirebaseClientConfigured = Boolean(
  firebaseConfig?.projectId &&
  firebaseConfig.projectId !== PLACEHOLDER_PROJECT_ID &&
  firebaseConfig?.apiKey &&
  firebaseConfig?.firestoreDatabaseId,
)

type BrowserFirestoreSettings = FirestoreSettings & {
  useFetchStreams?: boolean
}

const DIRECT_PROBE_TIMEOUT_MS = 3_000
const PROXY_HEALTH_TIMEOUT_MS = 1_500

function isRealBrowserRuntime(): boolean {
  const g = globalThis as {
    process?: { versions?: { node?: string } }
    __FORCE_BROWSER_FIRESTORE_PROBE__?: boolean
  }
  return (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    (!g.process?.versions?.node || g.__FORCE_BROWSER_FIRESTORE_PROBE__ === true)
  )
}

async function probeDirectFirestore(): Promise<boolean> {
  if (typeof fetch !== 'function' || !firebaseConfig?.projectId || !firebaseConfig?.firestoreDatabaseId) {
    return false
  }
  const databasePath = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}`
  const params = new URLSearchParams({
    VER: '8',
    database: databasePath,
    RID: '1',
    CVER: '22',
  })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DIRECT_PROBE_TIMEOUT_MS)
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel?${params.toString()}`,
      {
        method: 'POST',
        mode: 'cors',
        credentials: 'include',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'count=0',
        cache: 'no-store',
        signal: controller.signal,
      },
    )
    if (!res.ok) return false
    const text = await res.text()
    return text.includes('["c",')
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

async function probeSameOriginProxy(): Promise<boolean> {
  if (typeof fetch !== 'function' || typeof window === 'undefined' || !window.location?.host) {
    return false
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROXY_HEALTH_TIMEOUT_MS)
  try {
    const res = await fetch('/_firestore/health', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!res.ok) return false
    const contentType = res.headers.get('content-type') ?? ''
    if (!contentType.includes('application/json')) return false
    const data = (await res.json()) as { ok?: unknown }
    return data?.ok === true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

let app: FirebaseApp | null = null
let db: Firestore | null = null
let auth: Auth | null = null
let googleProvider: GoogleAuthProvider | null = null
let dbInitPromise: Promise<Firestore | null> | null = null

if (isFirebaseClientConfigured) {
  app = initializeApp(firebaseConfig)
  // In Node/test runtimes initialize synchronously; in real browsers resolve direct vs
  // same-origin proxy transport first so blocked WebChannel streams never hang 10s.
  if (!isRealBrowserRuntime()) {
    db = getFirestore(app, firebaseConfig.firestoreDatabaseId)
  }
  auth = getAuth(app)
  googleProvider = new GoogleAuthProvider()
  googleProvider.setCustomParameters({
    prompt: 'select_account',
    login_hint: ALLOWED_OWNER_EMAIL,
  })
}

export async function ensureFirestoreDb(): Promise<Firestore | null> {
  if (!isFirebaseClientConfigured || !app) return null
  if (db) return db
  if (dbInitPromise) return dbInitPromise

  const firebaseApp = app
  const databaseId = firebaseConfig.firestoreDatabaseId

  dbInitPromise = (async () => {
    if (!isRealBrowserRuntime()) {
      db = getFirestore(firebaseApp, databaseId)
      return db
    }

    const directOk = await probeDirectFirestore()
    if (directOk) {
      db = getFirestore(firebaseApp, databaseId)
      return db
    }

    const proxyOk = await probeSameOriginProxy()
    if (proxyOk && typeof window !== 'undefined' && window.location?.host) {
      try {
        const settings: BrowserFirestoreSettings = {
          host: `${window.location.host}/_firestore`,
          ssl: window.location.protocol === 'https:',
          experimentalForceLongPolling: true,
          useFetchStreams: false,
        }
        db = initializeFirestore(firebaseApp, settings, databaseId)
        return db
      } catch {
        db = getFirestore(firebaseApp, databaseId)
        return db
      }
    }

    db = getFirestore(firebaseApp, databaseId)
    return db
  })()

  try {
    return await dbInitPromise
  } finally {
    dbInitPromise = null
  }
}

export { app, db, auth, firebaseConfig }

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const

export type OperationType = (typeof OperationType)[keyof typeof OperationType]

export interface FirestoreErrorInfo {
  error: string
  operationType: OperationType
  path: string | null
  authInfo: {
    userId: string | undefined
    email: string | null | undefined
    emailVerified: boolean | undefined
    isAnonymous: boolean | undefined
    tenantId: string | null | undefined
    providerInfo: Array<{
      providerId: string
      displayName: string | null
      email: string | null
      photoUrl: string | null
    }>
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = auth?.currentUser
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo: (currentUser?.providerData ?? []).map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL,
      })),
    },
    operationType,
    path,
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo))
  throw new Error(JSON.stringify(errInfo))
}

let connectionTested = false

export async function testConnection(): Promise<void> {
  if (!isFirebaseClientConfigured || connectionTested) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  connectionTested = true
  try {
    const firestore = await ensureFirestoreDb()
    if (!firestore) return
    await getDocFromServer(doc(firestore, 'test', 'connection'))
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.')
    }
  }
}

export async function signInWithGooglePopup(): Promise<UserCredential> {
  if (!auth || !googleProvider) {
    throw new Error('Firebase authentication is not configured.')
  }
  const cred = await signInWithPopup(auth, googleProvider)
  if (!isAllowedOwnerUser(cred.user)) {
    await signOut(auth).catch(() => {})
    throw new Error(`Access denied: only ${ALLOWED_OWNER_EMAIL} with a verified Google account is authorized.`)
  }
  return cred
}

export async function signOutFirebase(): Promise<void> {
  if (!auth?.currentUser) return
  await signOut(auth)
}

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  if (!auth?.currentUser) return null
  return auth.currentUser.getIdToken(forceRefresh)
}
