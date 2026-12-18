// Playground file attachments (#325). Two kinds only, on purpose:
//
//   - images (png/jpeg/webp/gif) → downscaled in the browser and sent as an
//     OpenAI `image_url` data-URI content part, which the server already
//     accepts and routes to a vision-capable model (server/src/lib/content.ts).
//   - text-like files (txt/md/csv/tsv/json/log) → inlined into the message text
//     as a fenced block labelled with the filename.
//
// Binary documents (pdf/xlsx/docx) are deliberately NOT handled here: extracting
// their text needs a parser, and that is a separate piece of work.
//
// The caps below exist because every request leaves through a FREE-TIER
// provider: base64 images inflate the prompt ~33%, and free tiers have small
// per-request body limits and tight token budgets. They are intentionally
// conservative — a 1024px edge is enough for a model to read a screenshot.

/** Longest edge, in pixels, an attached image is downscaled to by default. */
export const MAX_IMAGE_EDGE = 1024
/** Higher edge ceiling used when compressing sharp text/scans that easily fit in budget. */
export const MAX_SCAN_IMAGE_EDGE = 1536
/** Cap for one encoded image data URI (~1.2 MB ≈ 0.9 MB of pixels). */
export const MAX_IMAGE_BYTES = 1_200_000
/** Minimum per-image byte budget floor when squeezing into remaining message capacity. */
export const MIN_IMAGE_BYTES = 40_000
/** Cap for all images on a single message. */
export const MAX_TOTAL_IMAGE_BYTES = 3_000_000
/**
 * Cap for all text-like files on a single message, before inlining them into
 * the prompt. One file may use all of it. 512 KB is roughly 130k tokens of
 * English: enough for a long document, still inside the large-context models.
 * The server stays the authority on fit: auto routing skips models whose
 * context window cannot hold the request and says so when none can (#507).
 * It was 128 KB per file, with no message total, so five files could already
 * add up to 640 KB (#2167).
 */
export const MAX_TEXT_BYTES = 512_000
/** Attachments allowed on a single message. */
export const MAX_ATTACHMENTS = 5

export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
export const TEXT_EXTENSIONS = ['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log']

/** `accept` for the file input — mirrors what classifyFile() lets through. */
export const ACCEPT_ATTRIBUTE = [...IMAGE_MIME_TYPES, ...TEXT_EXTENSIONS.map(e => `.${e}`)].join(',')

export type AttachmentKind = 'image' | 'text'
export type ImageDetail = 'auto' | 'low' | 'high'

export interface Attachment {
  id: string
  kind: AttachmentKind
  name: string
  /** Downscaled data URI — images only (may have Scan Mode applied). */
  dataUrl?: string
  /** Original unfiltered downscaled data URI so toggling Scan Mode is lossless. */
  originalDataUrl?: string
  /** True when high-contrast grayscale + sharpen Scan Mode filter is active. */
  scanMode?: boolean
  /** Decoded UTF-8 contents — text-like files only. */
  text?: string
}

/** OpenAI multimodal content parts, exactly as the proxy expects them. */
export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: ImageDetail } }

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
}

// Type sniffing is extension-first because browsers report inconsistent MIME
// types for text-like files (empty string for .md, application/vnd.ms-excel for
// .csv on Windows). Anything we don't recognize is rejected loudly rather than
// guessed at.
export function classifyFile(file: { name: string; type?: string }): AttachmentKind | null {
  const type = (file.type ?? '').toLowerCase()
  if (IMAGE_MIME_TYPES.includes(type)) return 'image'
  const ext = fileExtension(file.name)
  if (TEXT_EXTENSIONS.includes(ext)) return 'text'
  if (!type && ext === '') return null
  if (type.startsWith('text/')) return 'text'
  if (type === 'application/json') return 'text'
  return null
}

/** Scale (w, h) down so the longest edge is at most `maxEdge`; never scales up. */
export function fitWithin(width: number, height: number, maxEdge = MAX_IMAGE_EDGE): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= maxEdge) return { width, height }
  const scale = maxEdge / longest
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/**
 * Compute remaining per-image byte budget given already-staged image bytes.
 * Returns null only when remaining message capacity is too tiny even for a compact thumbnail.
 */
export function remainingImageBudget(
  usedImageBytes: number,
  perImageCap = MAX_IMAGE_BYTES,
  totalCap = MAX_TOTAL_IMAGE_BYTES,
): number | null {
  const remaining = totalCap - Math.max(0, usedImageBytes)
  if (remaining < MIN_IMAGE_BYTES) return null
  return Math.min(perImageCap, remaining)
}

const FENCE_LANGUAGE: Record<string, string> = {
  md: 'markdown', markdown: 'markdown', json: 'json', csv: 'csv', tsv: 'tsv', log: 'text', txt: 'text',
}

export function fenceLanguage(name: string): string {
  return FENCE_LANGUAGE[fileExtension(name)] ?? 'text'
}

// Inlined as a fenced block so the model sees the filename AND a boundary; the
// fence is widened past any run of backticks inside the file so pasted markdown
// can't break out of it.
export function inlineTextAttachment(name: string, text: string): string {
  const longestRun = Math.max(0, ...[...text.matchAll(/`+/g)].map(m => m[0].length))
  const fence = '`'.repeat(Math.max(3, longestRun + 1))
  return `${name}:\n${fence}${fenceLanguage(name)}\n${text.replace(/\s+$/, '')}\n${fence}`
}

/**
 * The user-visible message text: what was typed, followed by one fenced block
 * per text-like attachment. Text files live in the prompt itself, so the chat
 * transcript shows exactly what the model was given.
 */
export function composeText(text: string, attachments: Attachment[] = []): string {
  return [
    text.trim(),
    ...attachments.filter(a => a.kind === 'text').map(a => inlineTextAttachment(a.name, a.text ?? '')),
  ].filter(Boolean).join('\n\n')
}

/** The data URIs of the attachments that made it through image encoding. */
export function attachmentImages(attachments: Attachment[] = []): string[] {
  return attachments.flatMap(a => (a.kind === 'image' && a.dataUrl ? [a.dataUrl] : []))
}

/**
 * Build the `content` field for a message. Stays a plain string when there are
 * no images; becomes the OpenAI multimodal array as soon as one image is attached.
 * Pass `{ detail: 'high' }` for vision OCR/diagram scaffolding while preserving
 * backward-compatible `{ url }` when `detail` is omitted.
 */
export function toMessageContent(
  text: string,
  images: string[] = [],
  opts?: { detail?: ImageDetail },
): string | ContentPart[] {
  if (images.length === 0) return text
  const detail = opts?.detail
  return [
    ...(text ? [{ type: 'text' as const, text }] : []),
    ...images.map(url => ({
      type: 'image_url' as const,
      image_url: detail ? { url, detail } : { url },
    })),
  ]
}

/** Approximate decoded byte size of a data URI (base64 is 4 chars per 3 bytes). */
export function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',')
  const payload = comma === -1 ? dataUrl : dataUrl.slice(comma + 1)
  return Math.floor((payload.length * 3) / 4)
}

/** UTF-8 byte size of the text already staged on a message. */
export function attachedTextBytes(attachments: Attachment[] = []): number {
  const encoder = new TextEncoder()
  return attachments.reduce((sum, a) => (a.kind === 'text' ? sum + encoder.encode(a.text ?? '').length : sum), 0)
}

/** True when a text file of `fileBytes` still fits beside `usedBytes` of staged text. */
export function fitsTextBudget(fileBytes: number, usedBytes = 0): boolean {
  return usedBytes + fileBytes <= MAX_TEXT_BYTES
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) return `${Math.round(bytes / 100_000) / 10} MB`
  return `${Math.round(bytes / 1000)} KB`
}

/**
 * Pure Scan Mode pixel filter (grayscale + percentile contrast stretch + 3×3 sharpen)
 * for whiteboard photos, handwritten homework, and blurry receipts/documents.
 * Mutates and returns `data` in place, preserving alpha.
 */
export function applyScanFilterToRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Uint8ClampedArray {
  const pixelCount = width * height
  if (pixelCount <= 0 || data.length < pixelCount * 4) return data

  const lum = new Uint8ClampedArray(pixelCount)
  const hist = new Uint32Array(256)

  for (let p = 0; p < pixelCount; p += 1) {
    const i = p * 4
    const y = Math.max(0, Math.min(255, Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!)))
    lum[p] = y
    hist[y] += 1
  }

  // Percentile stretch (2%..98%) neutralizes uneven warm shadows/glare while
  // avoiding a single stray black/white speck dictating the full range.
  const lowTarget = Math.max(1, Math.floor(pixelCount * 0.02))
  const highTarget = Math.min(pixelCount, Math.max(1, Math.ceil(pixelCount * 0.98)))
  let acc = 0
  let low = 0
  let high = 255
  let foundLow = false
  for (let bin = 0; bin < 256; bin += 1) {
    acc += hist[bin]!
    if (!foundLow && acc >= lowTarget) {
      low = bin
      foundLow = true
    }
    if (acc >= highTarget) {
      high = bin
      break
    }
  }

  const contrast = new Uint8ClampedArray(pixelCount)
  const span = high - low
  if (span < 12) {
    contrast.set(lum)
  } else {
    for (let p = 0; p < pixelCount; p += 1) {
      const norm = Math.max(0, Math.min(1, (lum[p]! - low) / span))
      // Crisp document contrast boost around midtone
      const boosted = Math.max(0, Math.min(255, Math.round(((norm - 0.5) * 1.35 + 0.5) * 255)))
      contrast[p] = boosted
    }
  }

  // Apply blended 3×3 Laplacian sharpening kernel on interior pixels so faint
  // pencil strokes and subscripts stay sharp without amplifying border noise.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x
      let gray = contrast[p]!
      if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        const sharp =
          5 * contrast[p]! -
          contrast[p - 1]! -
          contrast[p + 1]! -
          contrast[p - width]! -
          contrast[p + width]!
        const clampedSharp = Math.max(0, Math.min(255, sharp))
        gray = Math.max(0, Math.min(255, Math.round(0.55 * gray + 0.45 * clampedSharp)))
      }
      const i = p * 4
      data[i] = gray
      data[i + 1] = gray
      data[i + 2] = gray
    }
  }

  return data
}

// ── Browser-only readers ────────────────────────────────────────────────────
// Kept in this module so pages stay clean: pure helpers above carry unit tests
// while canvas downscaling/encoding lives here.

export type AttachmentErrorReason = 'unsupported' | 'too-large' | 'unreadable'

export class AttachmentError extends Error {
  reason: AttachmentErrorReason

  constructor(reason: AttachmentErrorReason, message?: string) {
    super(message ?? reason)
    this.reason = reason
  }
}

export interface ReadImageAttachmentOptions {
  scanMode?: boolean
  maxBytes?: number
  maxEdge?: number
}

const EDGE_LADDER = [1536, 1280, 1024, 896, 768, 640, 512, 384, 256]

function buildEdgeAttempts(sourceLongest: number, initialMaxEdge: number): number[] {
  const ceiling = Math.min(Math.max(1, sourceLongest), initialMaxEdge)
  const edges = [ceiling, ...EDGE_LADDER.filter(e => e < ceiling)]
  return [...new Set(edges)]
}

async function encodeImageSourceToBudget(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  sourceType: string,
  opts?: ReadImageAttachmentOptions,
): Promise<string> {
  const maxBytes = Math.max(MIN_IMAGE_BYTES, opts?.maxBytes ?? MAX_IMAGE_BYTES)
  const scanMode = Boolean(opts?.scanMode)
  const initialEdge = opts?.maxEdge ?? (scanMode ? MAX_SCAN_IMAGE_EDGE : MAX_IMAGE_EDGE)
  const sourceLongest = Math.max(sourceWidth, sourceHeight)
  const edges = buildEdgeAttempts(sourceLongest, initialEdge)
  const preferPngFirst = !scanMode && (sourceType === 'image/png' || sourceType === 'image/webp')

  for (const edge of edges) {
    const { width, height } = fitWithin(sourceWidth, sourceHeight, edge)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new AttachmentError('unreadable')

    // White paper backdrop before rasterizing ensures transparent PNG/WebP
    // screenshots don't turn black when compressed to JPEG.
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(source, 0, 0, width, height)

    if (scanMode) {
      try {
        const imgData = ctx.getImageData(0, 0, width, height)
        applyScanFilterToRgba(imgData.data, width, height)
        ctx.putImageData(imgData, 0, 0)
      } catch {
        // Fallback: keep grayscale-free canvas if tainted/unavailable
      }
    }

    const attempts: [string, number | undefined][] = preferPngFirst && edge >= 768
      ? [
          ['image/png', undefined],
          ['image/jpeg', 0.86],
          ['image/jpeg', 0.74],
          ['image/jpeg', 0.6],
          ['image/jpeg', 0.45],
          ['image/jpeg', 0.32],
        ]
      : [
          ['image/jpeg', 0.88],
          ['image/jpeg', 0.76],
          ['image/jpeg', 0.62],
          ['image/jpeg', 0.48],
          ['image/jpeg', 0.34],
        ]

    for (const [type, quality] of attempts) {
      const encoded = canvas.toDataURL(type, quality)
      if (dataUrlBytes(encoded) <= maxBytes) return encoded
    }
  }

  throw new AttachmentError('too-large')
}

async function decodeBlobBitmap(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob)
  } catch {
    throw new AttachmentError('unreadable')
  }
}

/**
 * Downscale and compress an image file cleanly on a canvas so large phone
 * photos and Retina screenshots stay within byte budgets instead of failing.
 */
export async function readImageAttachment(
  file: File,
  opts?: ReadImageAttachmentOptions,
): Promise<string> {
  const bitmap = await decodeBlobBitmap(file)
  try {
    return await encodeImageSourceToBudget(
      bitmap,
      bitmap.width,
      bitmap.height,
      (file.type ?? '').toLowerCase(),
      opts,
    )
  } finally {
    bitmap.close?.()
  }
}

/**
 * Decode a `data:` URI into a `Blob` locally without calling `fetch()`, which
 * strict Content-Security-Policy (`connect-src`) rules block.
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',')
  if (!dataUrl.startsWith('data:') || comma === -1) {
    throw new AttachmentError('unreadable')
  }
  const header = dataUrl.slice(5, comma)
  const payload = dataUrl.slice(comma + 1)
  const parts = header.split(';')
  const mime = parts[0] || 'application/octet-stream'
  const isBase64 = parts.some(p => p.toLowerCase() === 'base64')

  try {
    if (isBase64) {
      const binary = atob(payload)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i)
      }
      return new Blob([bytes], { type: mime })
    }
    return new Blob([decodeURIComponent(payload)], { type: mime })
  } catch {
    throw new AttachmentError('unreadable')
  }
}

/**
 * Re-encode an already staged image data URI with or without Scan Mode applied.
 */
export async function reprocessImageDataUrl(
  dataUrl: string,
  opts?: ReadImageAttachmentOptions,
): Promise<string> {
  const blob = dataUrlToBlob(dataUrl)
  const bitmap = await decodeBlobBitmap(blob)
  try {
    return await encodeImageSourceToBudget(
      bitmap,
      bitmap.width,
      bitmap.height,
      blob.type.toLowerCase(),
      opts,
    )
  } finally {
    bitmap.close?.()
  }
}

/**
 * Read a text-like file, rejecting it when it would take the message's text
 * past MAX_TEXT_BYTES. `usedBytes` is the text already staged on the message.
 */
export async function readTextAttachment(file: File, usedBytes = 0): Promise<string> {
  if (!fitsTextBudget(file.size, usedBytes)) throw new AttachmentError('too-large')
  try {
    return await file.text()
  } catch {
    throw new AttachmentError('unreadable')
  }
}
