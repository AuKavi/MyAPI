import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { onAuthStateChanged, type User } from 'firebase/auth'
import { useQueryClient } from '@tanstack/react-query'
import {
  apiFetch,
  clearToken,
  getToken,
  registerLogoutHook,
  setToken,
  TOKEN_CHANGED_EVENT,
} from '@/lib/api'
import {
  ALLOWED_OWNER_EMAIL,
  auth,
  ensureFirestoreDb,
  isAllowedOwnerUser,
  isFirebaseClientConfigured,
  signInWithGooglePopup,
  signOutFirebase,
  testConnection,
} from '@/lib/firebase'
import {
  deleteConversationFromCloud,
  resetCloudSyncSession,
  setCloudSyncSessionAuthorized,
  subscribeToUserCloudSync,
  syncConversationToCloud,
  syncWithFirestore,
} from '@/lib/cloud-sync'
import { registerConversationSyncHooks } from '@/lib/playground-conversations'

type SessionAuthSource = 'password' | 'oidc' | 'desktop' | 'firebase'

interface FirebaseSyncContextValue {
  configured: boolean
  authReady: boolean
  user: User | null
  authError: string | null
  syncing: boolean
  lastSyncedAt: number | null
  syncError: string | null
  signInAndExchangeSession: () => Promise<{ token: string; email: string }>
  linkCloudAccount: () => Promise<void>
  unlinkCloudAccount: () => Promise<void>
  syncNow: () => Promise<void>
}

const FirebaseSyncContext = createContext<FirebaseSyncContextValue>({
  configured: false,
  authReady: true,
  user: null,
  authError: null,
  syncing: false,
  lastSyncedAt: null,
  syncError: null,
  signInAndExchangeSession: async () => {
    throw new Error('Firebase is not configured.')
  },
  linkCloudAccount: async () => {},
  unlinkCloudAccount: async () => {},
  syncNow: async () => {},
})

// eslint-disable-next-line react-refresh/only-export-components
export function useFirebaseSync(): FirebaseSyncContextValue {
  return useContext(FirebaseSyncContext)
}

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [authReady, setAuthReady] = useState(!isFirebaseClientConfigured)
  const [user, setUser] = useState<User | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)
  const [hasSessionToken, setHasSessionToken] = useState<boolean>(() => Boolean(getToken()))
  // `undefined` = still resolving session authSource; `null` = signed out / no session
  const [sessionAuthSource, setSessionAuthSource] = useState<SessionAuthSource | null | undefined>(() =>
    getToken() ? undefined : null,
  )
  const sessionAuthSourceRef = useRef<SessionAuthSource | null | undefined>(sessionAuthSource)
  const [syncing, setSyncing] = useState(false)
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const activeSyncPromise = useRef<Promise<void> | null>(null)
  const syncedUidRef = useRef<string | null>(null)

  const setResolvedAuthSource = useCallback((next: SessionAuthSource | null | undefined) => {
    sessionAuthSourceRef.current = next
    setSessionAuthSource(next)
    setCloudSyncSessionAuthorized(next === 'firebase')
  }, [])

  useEffect(() => {
    const updateTokenState = () => {
      const hasToken = Boolean(getToken())
      setHasSessionToken(hasToken)
      if (!hasToken) {
        setResolvedAuthSource(null)
      } else {
        setResolvedAuthSource(undefined)
      }
    }
    updateTokenState()
    window.addEventListener(TOKEN_CHANGED_EVENT, updateTokenState)
    return () => window.removeEventListener(TOKEN_CHANGED_EVENT, updateTokenState)
  }, [setResolvedAuthSource])

  // Resolve the active dashboard session's authSource so Google Cloud Sync is
  // strictly isolated from local/password/oidc/desktop accounts.
  useEffect(() => {
    if (!hasSessionToken) {
      setResolvedAuthSource(null)
      return
    }
    let cancelled = false
    apiFetch<{ authenticated?: boolean; authSource?: SessionAuthSource }>('/api/auth/status')
      .then(status => {
        if (cancelled) return
        if (!status?.authenticated) {
          setResolvedAuthSource(null)
          return
        }
        const source = status.authSource ?? null
        setResolvedAuthSource(source)
        if (source !== 'firebase') {
          syncedUidRef.current = null
          resetCloudSyncSession()
          setLastSyncedAt(null)
          setSyncError(null)
          if (auth?.currentUser) {
            void signOutFirebase()
          }
          setUser(null)
          setAuthError(null)
        }
      })
      .catch(() => {
        if (!cancelled) setResolvedAuthSource(null)
      })
    return () => {
      cancelled = true
    }
  }, [hasSessionToken, setResolvedAuthSource])

  useEffect(() => {
    if (!isFirebaseClientConfigured || !auth) {
      return
    }
    const unsubscribe = onAuthStateChanged(auth, nextUser => {
      const activeSource = sessionAuthSourceRef.current
      if (activeSource && activeSource !== 'firebase') {
        // Never allow a browser Google user to attach to or clear a local session.
        if (nextUser) {
          void signOutFirebase()
        }
        setUser(null)
        setAuthError(null)
        setAuthReady(true)
        syncedUidRef.current = null
        resetCloudSyncSession()
        return
      }

      if (nextUser && !isAllowedOwnerUser(nextUser)) {
        const deniedEmail = nextUser.email ?? 'unknown account'
        setAuthError(
          `Access denied for ${deniedEmail}. Only ${ALLOWED_OWNER_EMAIL} with a verified Google account is allowed.`,
        )
        setUser(null)
        setAuthReady(true)
        syncedUidRef.current = null
        resetCloudSyncSession()
        if (!getToken() || activeSource === 'firebase') {
          clearToken()
        }
        void signOutFirebase()
        return
      }

      if (nextUser) {
        setAuthError(null)
      }
      setUser(nextUser)
      setAuthReady(true)
      if (!nextUser) {
        syncedUidRef.current = null
        resetCloudSyncSession()
      }
    })
    return () => {
      unsubscribe()
    }
  }, [])

  const syncNow = useCallback(async () => {
    const activeUser = auth?.currentUser
    if (sessionAuthSourceRef.current !== 'firebase') return
    if (!activeUser || !isAllowedOwnerUser(activeUser) || !getToken()) return
    if (activeSyncPromise.current) return activeSyncPromise.current

    const job = (async () => {
      setSyncing(true)
      setSyncError(null)
      try {
        await syncWithFirestore(activeUser, queryClient)
        setLastSyncedAt(Date.now())
        syncedUidRef.current = activeUser.uid
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        setSyncError(msg)
        console.warn('[firebase-sync] Sync failed:', msg)
      } finally {
        setSyncing(false)
        activeSyncPromise.current = null
      }
    })()

    activeSyncPromise.current = job
    return job
  }, [queryClient])

  const authorizedUid = user && isAllowedOwnerUser(user) ? user.uid : null
  const isFirebaseSession = sessionAuthSource === 'firebase'

  // Probe Firestore connectivity only during an authorized Google session.
  useEffect(() => {
    if (!isFirebaseClientConfigured || !authReady || !authorizedUid || !hasSessionToken || !isFirebaseSession) {
      return
    }
    void testConnection()
    const handleOnline = () => {
      void testConnection()
    }
    window.addEventListener('online', handleOnline)
    return () => {
      window.removeEventListener('online', handleOnline)
    }
  }, [authReady, authorizedUid, hasSessionToken, isFirebaseSession])

  // Single primitive-dependency effect: runs initial Firestore restore once per
  // authorized Google session & UID, then attaches real-time onSnapshot listeners
  // and cleans them up cleanly on unmount, sign-out, or session change.
  useEffect(() => {
    if (!isFirebaseClientConfigured || !authReady || !authorizedUid || !hasSessionToken || !isFirebaseSession) {
      return
    }
    const activeUser = auth?.currentUser
    if (!activeUser || activeUser.uid !== authorizedUid || !isAllowedOwnerUser(activeUser)) {
      return
    }

    let cancelled = false
    let unsubscribeListeners: (() => void) | null = null

    ;(async () => {
      const firestore = await ensureFirestoreDb()
      if (cancelled || !firestore || sessionAuthSourceRef.current !== 'firebase') return
      if (syncedUidRef.current !== authorizedUid) {
        await syncNow()
      }
      if (cancelled || sessionAuthSourceRef.current !== 'firebase') return
      unsubscribeListeners = subscribeToUserCloudSync(activeUser, queryClient, {
        onSynced: () => setLastSyncedAt(Date.now()),
        onError: msg => setSyncError(msg),
      })
    })()

    return () => {
      cancelled = true
      unsubscribeListeners?.()
      unsubscribeListeners = null
    }
  }, [authReady, authorizedUid, hasSessionToken, isFirebaseSession, queryClient, syncNow])

  const signInAndExchangeSession = useCallback(async (): Promise<{ token: string; email: string }> => {
    setAuthError(null)
    const cred = await signInWithGooglePopup()
    const idToken = await cred.user.getIdToken()
    const res = await apiFetch<{ token: string; email: string }>('/api/auth/firebase', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    })
    setResolvedAuthSource('firebase')
    setToken(res.token)
    setResolvedAuthSource('firebase')
    syncedUidRef.current = null
    setUser(cred.user)
    return res
  }, [setResolvedAuthSource])

  const linkCloudAccount = useCallback(async () => {
    if (sessionAuthSourceRef.current && sessionAuthSourceRef.current !== 'firebase') {
      throw new Error('Google Cloud Sync is separate from local accounts. Sign in with Google to use Cloud Sync.')
    }
    setAuthError(null)
    await signInWithGooglePopup()
    setResolvedAuthSource('firebase')
    syncedUidRef.current = null
    await syncNow()
  }, [setResolvedAuthSource, syncNow])

  const unlinkCloudAccount = useCallback(async () => {
    await signOutFirebase()
    resetCloudSyncSession()
    setCloudSyncSessionAuthorized(false)
    syncedUidRef.current = null
    setLastSyncedAt(null)
    setSyncError(null)
    setAuthError(null)
    setUser(null)
  }, [])

  useEffect(() => {
    registerLogoutHook(unlinkCloudAccount)
    if (isFirebaseSession) {
      registerConversationSyncHooks({
        onSaved: conv => syncConversationToCloud(conv).catch(err => {
          setSyncError(err instanceof Error ? err.message : String(err))
        }),
        onDeleted: cloudId => deleteConversationFromCloud(cloudId).catch(err => {
          setSyncError(err instanceof Error ? err.message : String(err))
        }),
      })
    } else {
      registerConversationSyncHooks(null)
    }
    return () => {
      registerLogoutHook(null)
      registerConversationSyncHooks(null)
    }
  }, [isFirebaseSession, unlinkCloudAccount])

  return (
    <FirebaseSyncContext.Provider
      value={{
        configured: isFirebaseClientConfigured,
        authReady,
        user,
        authError,
        syncing,
        lastSyncedAt,
        syncError,
        signInAndExchangeSession,
        linkCloudAccount,
        unlinkCloudAccount,
        syncNow,
      }}
    >
      {children}
    </FirebaseSyncContext.Provider>
  )
}
