import { describe, expect, it } from 'vitest'
import { describeNonJsonResponse, readErrorBody, readJsonResponse } from './http-response'

describe('http-response helpers', () => {
  it('parses valid JSON responses', async () => {
    const res = new Response(JSON.stringify({ ok: true, value: 42 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
    await expect(readJsonResponse<{ ok: boolean; value: number }>(res, '/v1/chat/completions')).resolves.toEqual({
      ok: true,
      value: 42,
    })
  })

  it('explains nginx warmup HTML responses instead of throwing SyntaxError', async () => {
    const html = '<!doctype html><html lang="en"><head><title>Starting Server...</title></head><body>Starting</body></html>'
    const res = new Response(html, {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    })
    await expect(readJsonResponse(res, '/v1/chat/completions')).rejects.toThrow(/502\/503\/504.*reverse proxy/i)
  })

  it('explains generic HTML responses without exposing raw JSON syntax errors', async () => {
    const res = new Response('<!DOCTYPE html><html><body>502 Bad Gateway</body></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    })
    await expect(readJsonResponse(res, '/v1/search')).rejects.toThrow(/Expected JSON from \/v1\/search, but received an HTML page/)
  })

  it('parses JSON error bodies and falls back cleanly on non-2xx HTML', async () => {
    const jsonErr = new Response(JSON.stringify({ error: { message: 'Model overloaded', code: 'upstream_failed' } }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    })
    await expect(readErrorBody(jsonErr, '/v1/chat/completions')).resolves.toEqual({
      error: { message: 'Model overloaded', code: 'upstream_failed' },
    })

    const htmlErr = new Response('<html><title>Starting Server...</title></html>', {
      status: 503,
      headers: { 'Content-Type': 'text/html' },
    })
    const parsedHtmlErr = await readErrorBody(htmlErr, '/v1/chat/completions')
    expect(parsedHtmlErr.error?.message).toMatch(/reverse proxy/i)
  })

  it('handles non-HTML non-JSON bodies cleanly', () => {
    const msg = describeNonJsonResponse(
      { status: 500, statusText: 'Internal Server Error', headers: new Headers({ 'Content-Type': 'text/plain' }) },
      'plain error text',
      '/v1/chat/completions',
    )
    expect(msg).toBe('Expected JSON from /v1/chat/completions, but received a non-JSON response (HTTP 500).')
  })
})
