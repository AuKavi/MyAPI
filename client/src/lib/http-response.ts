const HTML_PREFIX_RE = /^(?:<!doctype\s+html\b|<html\b|<head\b|<body\b)/i
const NGINX_WARMUP_RE = /<title>\s*Starting Server(?:\.\.\.|…)?\s*<\/title>/i

/**
 * Build a clear, actionable error message when an endpoint expected to return
 * JSON returns HTML (e.g. a reverse proxy replacing 502/503/504 with a warmup
 * page) or another non-JSON payload.
 */
export function describeNonJsonResponse(
  res: Pick<Response, 'status' | 'statusText' | 'headers'>,
  bodyText: string,
  endpointLabel = 'API',
): string {
  const trimmed = bodyText.trimStart()
  const contentType = (res.headers.get('Content-Type') ?? '').toLowerCase()
  const isHtml = contentType.includes('text/html') || HTML_PREFIX_RE.test(trimmed)

  if (isHtml && NGINX_WARMUP_RE.test(trimmed)) {
    return (
      'The gateway returned an HTTP 502/503/504 error page via the reverse proxy. ' +
      'All upstream providers may have failed or timed out — check Logs or Keys, or try again.'
    )
  }

  if (isHtml) {
    return `Expected JSON from ${endpointLabel}, but received an HTML page (HTTP ${res.status}). Check that the backend server is reachable and try again.`
  }

  return `Expected JSON from ${endpointLabel}, but received a non-JSON response (HTTP ${res.status}).`
}

/**
 * Parse a 2xx JSON Response safely without letting `res.json()` throw raw
 * `Unexpected token '<'` errors when a proxy or upstream returns HTML.
 */
export async function readJsonResponse<T>(res: Response, endpointLabel = 'API'): Promise<T> {
  const text = await res.text()
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(describeNonJsonResponse(res, text, endpointLabel))
  }
}

/**
 * Parse a non-2xx error body, falling back to an HTML/status description when
 * the server or reverse proxy did not return JSON.
 */
export async function readErrorBody(
  res: Response,
  endpointLabel = 'API',
): Promise<{ error?: { message?: string; code?: string; type?: string; pausedKeyCount?: number; retryAtMs?: number; allReturnSameMinute?: boolean }; message?: string }> {
  const text = await res.text().catch(() => '')
  const trimmed = text.trim()
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed && typeof parsed === 'object') {
        return parsed as { error?: { message?: string; code?: string; type?: string; pausedKeyCount?: number; retryAtMs?: number; allReturnSameMinute?: boolean }; message?: string }
      }
    } catch {
      const contentType = (res.headers.get('Content-Type') ?? '').toLowerCase()
      if (contentType.includes('text/html') || HTML_PREFIX_RE.test(trimmed)) {
        return { error: { message: describeNonJsonResponse(res, trimmed, endpointLabel) } }
      }
    }
  }
  return {
    error: {
      message: res.statusText ? `HTTP ${res.status} (${res.statusText})` : `HTTP ${res.status}`,
    },
  }
}
