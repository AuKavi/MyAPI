export const API_BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const BASE = API_BASE;
const TOKEN_KEY = 'freellmapi_dashboard_token';

export const UNAUTHORIZED_EVENT = 'freellmapi:unauthorized';
export const TOKEN_CHANGED_EVENT = 'freellmapi:token-changed';

function emitTokenChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TOKEN_CHANGED_EVENT));
  }
}

// Dashboard session token (#35). Stored in localStorage; sent as a Bearer on
// every /api request and cleared on a 401.
export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(token: string): void {
  try { localStorage.setItem(TOKEN_KEY, token); } catch { /* ignore */ }
  emitTokenChanged();
}
export function clearToken(): void {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
  emitTokenChanged();
}

// Error thrown by apiFetch on a non-2xx response. Carries the HTTP status and
// the server's machine-readable `error.type` so callers can branch on them.
export interface ApiError extends Error {
  status?: number;
  code?: string;
}

export async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getToken();
  const headers = new Headers(options?.headers);
  const isFormData = typeof FormData !== 'undefined' && options?.body instanceof FormData;
  if (!isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(`${BASE}${path}`, {
    // `...options` first so an explicit method/body/signal applies, but headers
    // are merged last — otherwise an options.headers would clobber the
    // Content-Type and Authorization we set here.
    ...options,
    headers,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: { message: res.statusText } }));
    // A 401 ends the dashboard session ONLY when it is OUR auth saying so.
    // Discover/probe endpoints deliberately relay an upstream provider's 401
    // ("the endpoint rejected the key") with its status intact; treating those
    // as session-expired signed the operator out every time they tested a bad
    // provider key. The auth middleware and every session 401 carry
    // type 'authentication_error'; upstream relays never do.
    if (res.status === 401 && body.error?.type === 'authentication_error') {
      clearToken();
      window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
    }
    // Surface the HTTP status and the machine-readable error type on the thrown
    // Error so callers can branch on them (e.g. the setup form reveals a code
    // field on a `setup_code_required` 403). `.message` behaviour is unchanged.
    // Most routes send { error: { message, type } }; some (e.g. /api/premium)
    // send { error: '...' }. Without the string case those users only saw
    // "HTTP 502".
    const message = typeof body.error === 'string' ? body.error : body.error?.message;
    const err = new Error(message || `HTTP ${res.status}`) as ApiError;
    err.status = res.status;
    err.code = body.error?.type;
    throw err;
  }
  if (res.status === 204) return undefined as T;
  // A 200 whose body isn't JSON means this request never reached the API — the
  // usual cause is a reverse proxy (or static host) serving the dashboard's
  // index.html for /api/* instead of forwarding it to the backend. Without this
  // guard the raw res.json() throws an opaque "Unexpected token '<'", which on
  // the setup/login form surfaces as "sign up page cannot work". Say what's
  // actually wrong. (#257)
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      `Expected JSON from ${path} but got a non-JSON response. The API isn't reachable at this origin — ` +
      `make sure the backend is running and that /api is forwarded to it, not served as the dashboard's static files.`,
    );
  }
}

type LogoutHook = () => Promise<void>;
let logoutHook: LogoutHook | null = null;

export function registerLogoutHook(hook: LogoutHook | null): void {
  logoutHook = hook;
}

export async function logout(): Promise<void> {
  let endSessionUrl: string | undefined;
  try {
    const res = await apiFetch<{ success?: boolean; endSessionUrl?: string }>('/api/auth/logout', { method: 'POST' });
    endSessionUrl = res?.endSessionUrl;
  } catch { /* ignore */ }
  if (logoutHook) {
    try { await logoutHook(); } catch { /* ignore */ }
  }
  clearToken();
  if (endSessionUrl) {
    window.location.assign(endSessionUrl);
    return;
  }
  window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
}

export interface ProviderChecklistEntry {
  platform: string;
  name: string;
  apiUrl: string | null;
  kind: 'chat' | 'search';
  supportsChat: boolean;
  supportsLiveModels: boolean;
  keyless: boolean;
  configured: boolean;
  keyCount: number;
  enabledKeyCount: number;
  modelCount: number;
  bestRank: number | null;
}

export interface ProvidersChecklistResponse {
  providers: ProviderChecklistEntry[];
  summary: { total: number; configured: number; unconfigured: number };
}

export interface KeylessFailoverSetting {
  enabled: boolean;
}

export interface ProviderProbeResult {
  ok: boolean;
  latencyMs: number;
  poolSize: number;
  healthyCount: number;
  modelCount: number;
  keyless: boolean;
  error?: string;
}

export interface ProviderModelsResponse {
  platform: string;
  name: string;
  apiUrl: string | null;
  supportsChat: boolean;
  canDiscoverLive: boolean;
  chat: Array<{
    id: number;
    modelId: string;
    displayName: string;
    contextWindow: number | null;
    sizeLabel: string | null;
    enabled: boolean;
    supportsVision: boolean;
    supportsTools: boolean;
    source?: string;
  }>;
  embedding: Array<{
    id: number;
    modelId: string;
    displayName: string;
    family: string;
    dimensions: number | null;
    maxInputTokens: number | null;
    enabled: boolean;
  }>;
  media: Array<{
    id: number;
    modelId: string;
    displayName: string;
    modality: string;
    enabled: boolean;
  }>;
}

export interface ProviderDiscoverModelsResponse {
  platform: string;
  baseUrl: string;
  models: Array<{
    id: string;
    ownedBy: string | null;
    registered: boolean;
    contextWindow?: number;
    priceNote?: string;
    isFree?: boolean;
    vision?: boolean;
    kind?: 'embedding' | 'image' | 'audio' | 'transcription' | 'video';
  }>;
  total: number;
  registeredCount: number;
}

export function fetchProvidersChecklist(): Promise<ProvidersChecklistResponse> {
  return apiFetch('/api/keys/providers');
}

export function fetchKeylessFailover(): Promise<KeylessFailoverSetting> {
  return apiFetch('/api/settings/keyless-failover');
}

export function updateKeylessFailover(enabled: boolean): Promise<KeylessFailoverSetting> {
  return apiFetch('/api/settings/keyless-failover', {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  });
}

export function probeProviderPool(platform: string, keyId?: number): Promise<ProviderProbeResult> {
  return apiFetch(`/api/keys/provider/${encodeURIComponent(platform)}/probe`, {
    method: 'POST',
    body: JSON.stringify(keyId ? { keyId } : {}),
  });
}

export function fetchProviderModels(platform: string): Promise<ProviderModelsResponse> {
  return apiFetch(`/api/keys/provider/${encodeURIComponent(platform)}/models`);
}

export function discoverBuiltinProviderModels(platform: string): Promise<ProviderDiscoverModelsResponse> {
  return apiFetch(`/api/keys/provider/${encodeURIComponent(platform)}/models/discover`, {
    method: 'POST',
  });
}

export function registerBuiltinProviderModels(
  platform: string,
  models: Array<{ modelId: string; contextWindow?: number | null; vision?: boolean }>,
): Promise<{ platform: string; created: number; registered: string[]; existing: string[]; skippedNonChat: string[] }> {
  return apiFetch(`/api/keys/provider/${encodeURIComponent(platform)}/models/register`, {
    method: 'POST',
    body: JSON.stringify({ models }),
  });
}

export interface HealthCheckSettings {
  intervalMs: number;
  envDefaultMs: number;
  minMs: number;
  maxMs: number;
  startupCheckEnabled: boolean;
}

export function fetchHealthCheckSettings(): Promise<HealthCheckSettings> {
  return apiFetch('/api/settings/health-check');
}

export function updateHealthCheckSettings(intervalMs: number): Promise<HealthCheckSettings> {
  return apiFetch('/api/settings/health-check', {
    method: 'PUT',
    body: JSON.stringify({ intervalMs }),
  });
}

