// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { ProviderList } from './provider-list'
import type { ApiKey } from '../../../../shared/types'

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...actual,
    apiFetch: vi.fn(),
  }
})
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const makeKey = (over: Partial<ApiKey>): ApiKey => ({
  id: 1,
  platform: 'groq',
  label: '',
  maskedKey: 'gsk_…1111',
  baseUrl: null,
  status: 'healthy',
  enabled: true,
  keyless: false,
  exportable: true,
  createdAt: '2026-10-01 00:00:00',
  lastCheckedAt: null,
  lastHealthError: null,
  ...over,
})

let root: Root
let container: HTMLDivElement
let client: QueryClient

beforeAll(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  container.remove()
})

async function flush() {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise(r => setTimeout(r, 0))
    })
  }
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('Provider cards & multi-BYOK Sections', () => {
  it('renders all 3 sections and toggles Allow Keyless Failover', async () => {
    const calls: Array<{ path: string; method?: string; body?: string }> = []
    vi.mocked(apiFetch).mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
      calls.push({ path, method: init?.method, body: typeof init?.body === 'string' ? init.body : undefined })
      if (path === '/api/keys') return []
      if (path === '/api/health') return { platforms: [], keys: [], quotaStates: [] }
      if (path === '/api/settings/proxy') return { proxyUrl: '', enabled: false, bypassPlatforms: [], active: false }
      if (path === '/api/settings/keyless-failover') {
        if (init?.method === 'PUT') return { enabled: false }
        return { enabled: true }
      }
      if (path === '/api/keys/providers') {
        return {
          providers: [
            { platform: 'kilo', name: 'Kilo Gateway', keyless: true, configured: false, keyCount: 0, enabledKeyCount: 0, modelCount: 12 },
            { platform: 'google', name: 'Google Gemini', keyless: false, configured: false, keyCount: 0, enabledKeyCount: 0, modelCount: 10 },
          ],
          summary: { total: 2, configured: 0, unconfigured: 2 },
        }
      }
      return {}
    })

    act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <I18nProvider initialLocale="en">
            <ProviderList onAddKey={() => {}} />
          </I18nProvider>
        </QueryClientProvider>,
      )
    })
    await flush()

    expect(container.textContent).toContain('Keyless Anonymous Gateways & BYOK Privacy')
    expect(container.textContent).toContain('Custom OpenAI-Compatible Endpoints')
    expect(container.textContent).toContain('Free-Tier API Providers')
    expect(container.querySelector('[data-testid="provider-card-kilo"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="provider-card-google"]')).not.toBeNull()

    const failoverSwitch = container.querySelector('#allow-keyless-failover') as HTMLButtonElement | null
    expect(failoverSwitch).not.toBeNull()
    await act(async () => {
      failoverSwitch!.click()
    })
    await flush()

    expect(calls.some(c => c.path === '/api/settings/keyless-failover' && c.method === 'PUT')).toBe(true)
  })

  it('supports adding multiple BYOK keys on a card and updating rotating count', async () => {
    let serverKeys: ApiKey[] = [
      makeKey({ id: 1, platform: 'google', maskedKey: 'AIza…1111' }),
    ]
    vi.mocked(apiFetch).mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/keys' && (!init?.method || init.method === 'GET')) return serverKeys
      if (path === '/api/keys' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { platform: string; key: string }
        serverKeys = [
          ...serverKeys,
          makeKey({ id: 2, platform: body.platform as ApiKey['platform'], maskedKey: 'AIza…2222' }),
        ]
        return { id: 2 }
      }
      if (path === '/api/health') return { platforms: [], keys: [], quotaStates: [] }
      if (path === '/api/settings/proxy') return { proxyUrl: '', enabled: false, bypassPlatforms: [], active: false }
      if (path === '/api/settings/keyless-failover') return { enabled: true }
      if (path === '/api/keys/providers') return { providers: [], summary: { total: 0, configured: 0, unconfigured: 0 } }
      return {}
    })

    act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <I18nProvider initialLocale="en">
            <ProviderList onAddKey={() => {}} />
          </I18nProvider>
        </QueryClientProvider>,
      )
    })
    await flush()

    const googleCard = container.querySelector('[data-testid="provider-card-google"]')!
    expect(googleCard.textContent).toContain('1 Key Active')
    expect(googleCard.textContent).toContain('#1')

    const addBtn = [...googleCard.querySelectorAll('button')].find(b => b.textContent?.includes('Add Key'))!
    await act(async () => {
      addBtn.click()
    })
    await flush()

    const keyInput = googleCard.querySelector('input[type="password"]') as HTMLInputElement
    await act(async () => {
      setInputValue(keyInput, 'AIzaSySecondKey999')
    })
    const form = googleCard.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await flush()

    expect(googleCard.textContent).toContain('2 Keys (Rotating)')
    expect(googleCard.textContent).toContain('#1')
    expect(googleCard.textContent).toContain('#2')
  })

  it('submits custom endpoint from the horizontal 4-field bar and probes + opens models modal', async () => {
    const serverKeys: ApiKey[] = [
      makeKey({ id: 10, platform: 'kilo', keyless: true, maskedKey: 'keyless' }),
    ]
    let postedCustom: Record<string, unknown> | null = null

    vi.mocked(apiFetch).mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/keys') return serverKeys
      if (path === '/api/health') return { platforms: [], keys: [], quotaStates: [] }
      if (path === '/api/settings/proxy') return { proxyUrl: '', enabled: false, bypassPlatforms: [], active: false }
      if (path === '/api/settings/keyless-failover') return { enabled: true }
      if (path === '/api/keys/providers') {
        return {
          providers: [
            { platform: 'kilo', name: 'Kilo Gateway', keyless: true, configured: true, keyCount: 1, enabledKeyCount: 1, modelCount: 7 },
          ],
          summary: { total: 1, configured: 1, unconfigured: 0 },
        }
      }
      if (path === '/api/keys/custom' && init?.method === 'POST') {
        postedCustom = JSON.parse(String(init.body))
        return { id: 99 }
      }
      if (path === '/api/keys/provider/kilo/probe' && init?.method === 'POST') {
        return { ok: true, platform: 'kilo', latencyMs: 142, poolSize: 0, modelCount: 7 }
      }
      if (path === '/api/keys/provider/kilo/models') {
        return {
          platform: 'kilo',
          name: 'Kilo Gateway',
          apiUrl: 'https://api.kilo.ai/api/gateway/v1',
          canDiscoverLive: true,
          chat: [{ id: 1, modelId: 'kilo-free', displayName: 'Kilo Free', contextWindow: 128000, supportsVision: false, supportsTools: true, enabled: true }],
          embedding: [],
          media: [],
        }
      }
      return {}
    })

    act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <I18nProvider initialLocale="en">
            <ProviderList onAddKey={() => {}} />
          </I18nProvider>
        </QueryClientProvider>,
      )
    })
    await flush()

    // Submit custom endpoint form
    await act(async () => {
      setInputValue(container.querySelector('#custom-bar-name') as HTMLInputElement, 'My Cloud vLLM')
      setInputValue(container.querySelector('#custom-bar-url') as HTMLInputElement, 'https://vllm.example.com/v1')
      setInputValue(container.querySelector('#custom-bar-model') as HTMLInputElement, 'llama-3.3-70b')
      setInputValue(container.querySelector('#custom-bar-key') as HTMLInputElement, 'sk-test-123')
    })
    const customForm = (container.querySelector('#custom-bar-url') as HTMLInputElement).closest('form')!
    await act(async () => {
      customForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await flush()

    expect(postedCustom).toMatchObject({
      baseUrl: 'https://vllm.example.com/v1',
      models: ['llama-3.3-70b'],
      label: 'My Cloud vLLM',
      groupLabel: 'My Cloud vLLM',
      apiKey: 'sk-test-123',
    })

    // Probe Kilo card
    const kiloCard = container.querySelector('[data-testid="provider-card-kilo"]')!
    const probeBtn = [...kiloCard.querySelectorAll('button')].find(b => b.textContent?.includes('Probe'))!
    await act(async () => {
      probeBtn.click()
    })
    await flush()
    expect(kiloCard.textContent).toContain('Kilo Code Gateway operational (142ms) (keyless)')

    // Open Models modal
    const modelsBtn = [...kiloCard.querySelectorAll('button')].find(b => b.textContent?.includes('Models'))!
    await act(async () => {
      modelsBtn.click()
    })
    await flush()
    expect(document.body.textContent).toContain('Kilo Code Gateway models')
    expect(document.body.textContent).toContain('kilo-free')
  })
})
