// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import en from '@/i18n/locales/en.json'
import { abortBackgroundRun } from '@/lib/background-chat-run'
import { PROMPT_PROCESSING_PREFS_KEY } from '@/lib/prompt-processing'
import PlaygroundPage from './PlaygroundPage'
import SchoolPage from './SchoolPage'

let root: Root
let container: HTMLDivElement
let client: QueryClient

interface StreamController {
  pushText: (text: string) => Promise<void>
  finish: () => Promise<void>
  signal: AbortSignal | undefined
}

function makeControlledSseResponse(
  onController: (ctrl: StreamController) => void,
  signal?: AbortSignal,
): Response {
  const encoder = new TextEncoder()
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller
    },
  })

  const pushFrame = async (payload: string) => {
    await act(async () => {
      controllerRef?.enqueue(encoder.encode(`data: ${payload}\n\n`))
      await Promise.resolve()
    })
  }

  onController({
    pushText: async (text: string) => {
      await pushFrame(JSON.stringify({ choices: [{ delta: { content: text } }] }))
    },
    finish: async () => {
      await act(async () => {
        controllerRef?.enqueue(encoder.encode('data: [DONE]\n\n'))
        controllerRef?.close()
        await new Promise(resolve => setTimeout(resolve, 0))
      })
    },
    signal,
  })

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'X-Routed-Via': 'groq/llama-3.3-70b-versatile',
    },
  })
}

function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  setter.call(textarea, value)
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  HTMLElement.prototype.scrollIntoView ??= () => {}
  window.matchMedia ??= vi.fn().mockReturnValue({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  })
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

beforeEach(() => {
  localStorage.clear()
  // Disable LLM prompt enhancement / fusion auto-escalation so tests hit /v1/chat/completions deterministically.
  localStorage.setItem(
    PROMPT_PROCESSING_PREFS_KEY,
    JSON.stringify({
      autoStructurePrompt: false,
      taskAwareDefaults: false,
      smartContextTrimming: false,
      intentFraming: false,
      verifyHardPrompts: false,
      twoStageVision: false,
      visionScaffolding: false,
    }),
  )
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  client = new QueryClient({ defaultOptions: { queries: { enabled: false } } })
  client.setQueryData(['unified-key'], { apiKey: 'gateway-key' })
})

afterEach(() => {
  abortBackgroundRun('playground')
  abortBackgroundRun('school')
  act(() => root.unmount())
  container.remove()
  client.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Tab-switching keeps response generation alive', () => {
  it('Playground: continues streaming after unmount and restores live updates on remount', async () => {
    let streamCtrl: StreamController | null = null
    const savedBodies: Array<{ messages: Array<{ role: string; content: string }> }> = []
    let getConversationCalls = 0

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string | URL, init?: RequestInit) => {
        const u = String(url)
        if (u.includes('/api/conversations') && init?.method === 'POST') {
          return Response.json({ id: 101, title: 'Explain gravity' })
        }
        if (u.includes('/api/conversations/101') && init?.method === 'PUT') {
          savedBodies.push(JSON.parse(String(init.body)))
          return Response.json({ id: 101, title: 'Explain gravity' })
        }
        if (u.includes('/api/conversations/101') && (!init?.method || init.method === 'GET')) {
          getConversationCalls += 1
          return Response.json({
            id: 101,
            title: 'Explain gravity',
            surface: 'playground',
            messages: [],
          })
        }
        if (u.includes('/v1/chat/completions')) {
          return makeControlledSseResponse(ctrl => {
            streamCtrl = ctrl
          }, init?.signal ?? undefined)
        }
        return Response.json({})
      }),
    )

    const renderPlayground = async () => {
      await act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <I18nProvider initialLocale="en">
              <PlaygroundPage />
            </I18nProvider>
          </QueryClientProvider>,
        )
      })
    }

    await renderPlayground()

    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="liquid-composer"] textarea')!
    await act(async () => {
      setTextareaValue(textarea, 'Explain gravity')
    })

    const sendBtn = container.querySelector<HTMLButtonElement>(`button[aria-label="${en.playground.send}"]`)!
    await act(async () => {
      sendBtn.click()
      await Promise.resolve()
    })

    expect(streamCtrl).not.toBeNull()
    await streamCtrl!.pushText('Gravity ')
    expect(container.textContent).toContain('Gravity')

    // Simulate switching away from the Playground tab (route unmount).
    await act(async () => {
      root.unmount()
    })

    // Stream must NOT be aborted on unmount.
    expect(streamCtrl!.signal?.aborted).toBe(false)

    // Subsequent chunks keep arriving while on another tab.
    await streamCtrl!.pushText('pulls masses.')
    expect(streamCtrl!.signal?.aborted).toBe(false)

    // Switch back to Playground mid-stream with a fresh React Root.
    root = createRoot(container)
    await renderPlayground()

    // Live progress is shown immediately and no stale GET overwrote it.
    expect(container.textContent).toContain('Explain gravity')
    expect(container.textContent).toContain('Gravity pulls masses.')
    expect(getConversationCalls).toBe(0)

    // Finish the stream after returning.
    await streamCtrl!.pushText(' Always.')
    await streamCtrl!.finish()

    expect(container.textContent).toContain('Gravity pulls masses. Always.')
    expect(savedBodies.length).toBeGreaterThanOrEqual(1)
    const lastSaved = savedBodies[savedBodies.length - 1]
    expect(lastSaved.messages[lastSaved.messages.length - 1]?.content).toBe('Gravity pulls masses. Always.')
  })

  it('Playground: restores completed background response if generation finished while on another tab', async () => {
    let streamCtrl: StreamController | null = null
    const savedBodies: Array<{ messages: Array<{ role: string; content: string }> }> = []
    let getConversationCalls = 0

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string | URL, init?: RequestInit) => {
        const u = String(url)
        if (u.includes('/api/conversations') && init?.method === 'POST') {
          return Response.json({ id: 102, title: 'Background test' })
        }
        if (u.includes('/api/conversations/102') && init?.method === 'PUT') {
          savedBodies.push(JSON.parse(String(init.body)))
          return Response.json({ id: 102, title: 'Background test' })
        }
        if (u.includes('/api/conversations/102') && (!init?.method || init.method === 'GET')) {
          getConversationCalls += 1
          return Response.json({
            id: 102,
            title: 'Background test',
            surface: 'playground',
            messages: [],
          })
        }
        if (u.includes('/v1/chat/completions')) {
          return makeControlledSseResponse(ctrl => {
            streamCtrl = ctrl
          }, init?.signal ?? undefined)
        }
        return Response.json({})
      }),
    )

    const renderPlayground = async () => {
      await act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <I18nProvider initialLocale="en">
              <PlaygroundPage />
            </I18nProvider>
          </QueryClientProvider>,
        )
      })
    }

    await renderPlayground()
    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="liquid-composer"] textarea')!
    await act(async () => {
      setTextareaValue(textarea, 'Background test')
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>(`button[aria-label="${en.playground.send}"]`)!.click()
      await Promise.resolve()
    })

    // Unmount before any tokens arrive.
    await act(async () => {
      root.unmount()
    })
    expect(streamCtrl!.signal?.aborted).toBe(false)

    // Complete entire response while unmounted.
    await streamCtrl!.pushText('Completed while away!')
    await streamCtrl!.finish()

    expect(savedBodies).toHaveLength(1)
    expect(savedBodies[0].messages[1]?.content).toBe('Completed while away!')

    // Return to Playground after completion.
    root = createRoot(container)
    await renderPlayground()

    expect(container.textContent).toContain('Completed while away!')
    expect(getConversationCalls).toBe(0)
  })

  it('School: keeps generating and persisting after tab switch away and restores on return', async () => {
    let streamCtrl: StreamController | null = null
    const savedBodies: Array<{ messages: Array<{ role: string; content: string }>; tutor?: string }> = []
    let getConversationCalls = 0

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string | URL, init?: RequestInit) => {
        const u = String(url)
        if (u.includes('/api/conversations') && init?.method === 'POST') {
          return Response.json({ id: 201, title: 'Solve x^2 - 4 = 0', tutor: 'mathgpt' })
        }
        if (u.includes('/api/conversations/201') && init?.method === 'PUT') {
          savedBodies.push(JSON.parse(String(init.body)))
          return Response.json({ id: 201, title: 'Solve x^2 - 4 = 0', tutor: 'mathgpt' })
        }
        if (u.includes('/api/conversations/201') && (!init?.method || init.method === 'GET')) {
          getConversationCalls += 1
          return Response.json({
            id: 201,
            title: 'Solve x^2 - 4 = 0',
            surface: 'school',
            tutor: 'mathgpt',
            messages: [],
          })
        }
        if (u.includes('/v1/chat/completions')) {
          return makeControlledSseResponse(ctrl => {
            streamCtrl = ctrl
          }, init?.signal ?? undefined)
        }
        return Response.json({})
      }),
    )

    const renderSchool = async () => {
      await act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <I18nProvider initialLocale="en">
              <SchoolPage />
            </I18nProvider>
          </QueryClientProvider>,
        )
      })
    }

    await renderSchool()

    const textarea = container.querySelector<HTMLTextAreaElement>(`textarea[placeholder="${en.school.inputPlaceholder}"]`)!
    await act(async () => {
      setTextareaValue(textarea, 'Solve x^2 - 4 = 0')
    })

    const sendBtn = container.querySelector<HTMLButtonElement>(`button[aria-label="${en.playground.send}"]`)!
    await act(async () => {
      sendBtn.click()
      await Promise.resolve()
    })

    expect(streamCtrl).not.toBeNull()
    await streamCtrl!.pushText('Step 1: ')
    expect(container.textContent).toContain('Step 1:')

    // Leave School tab mid-stream.
    await act(async () => {
      root.unmount()
    })
    expect(streamCtrl!.signal?.aborted).toBe(false)

    // Finish response in background while on another tab.
    await streamCtrl!.pushText('Factor as (x - 2)(x + 2) = 0.')
    await streamCtrl!.finish()

    expect(savedBodies).toHaveLength(1)
    expect(savedBodies[0].messages[1]?.content).toBe('Step 1: Factor as (x - 2)(x + 2) = 0.')

    // Return to School tab.
    root = createRoot(container)
    await renderSchool()

    expect(container.textContent).toContain('Factor as (x - 2)(x + 2) = 0.')
    expect(getConversationCalls).toBe(0)
  })

  it('Explicit New conversation still aborts an active stream', async () => {
    const streamRef: { current: StreamController | null } = { current: null }

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string | URL, init?: RequestInit) => {
        const u = String(url)
        if (u.includes('/api/conversations')) {
          return Response.json({ id: 301, title: 'Cancelable' })
        }
        if (u.includes('/v1/chat/completions')) {
          return makeControlledSseResponse(ctrl => {
            streamRef.current = ctrl
          }, init?.signal ?? undefined)
        }
        return Response.json({})
      }),
    )

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <I18nProvider initialLocale="en">
            <PlaygroundPage />
          </I18nProvider>
        </QueryClientProvider>,
      )
    })

    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="liquid-composer"] textarea')!
    await act(async () => {
      setTextareaValue(textarea, 'Cancelable')
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>(`button[aria-label="${en.playground.send}"]`)!.click()
      await Promise.resolve()
    })

    expect(streamRef.current).not.toBeNull()
    expect(streamRef.current?.signal?.aborted).toBe(false)

    const newBtn = container.querySelector<HTMLButtonElement>(`button[aria-label="${en.playgroundSessions.newChat}"], button[title="${en.playgroundSessions.newChat}"]`)
      ?? [...container.querySelectorAll('button')].find(b => b.textContent?.includes(en.playgroundSessions.newChat))
    expect(newBtn).toBeTruthy()

    await act(async () => {
      newBtn!.click()
      await Promise.resolve()
    })

    expect(streamRef.current?.signal?.aborted).toBe(true)
  })
})
