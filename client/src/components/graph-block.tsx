import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type WheelEvent,
} from 'react'
import {
  Code2,
  Compass,
  Crosshair,
  Download,
  FileCode2,
  LineChart as LineChartIcon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  SquareEqual,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/copy-button'
import { CodeBlock } from '@/components/code-block'
import { useI18n } from '@/i18n'
import {
  compileExpressionLine,
  detectKeyFeatures,
  GRAPH_PALETTE,
  numericalDerivative,
  parseGraphSpec,
  simpsonIntegral,
  type DataChartSpec,
  type GraphKeyFeature,
  type MathExpression,
  type MathGraphSpec,
  type MathSlider,
} from '@/lib/graph'
import { extractMathParams } from '@/lib/math-eval'

interface Viewport {
  xMin: number
  xMax: number
  yMin: number
  yMax: number
}

interface SnappedSample {
  x: number
  y: number
  px: number
  py: number
  color: string
  label: string
  slope?: number
  featureKind?: GraphKeyFeature['kind']
  polar?: { r: number; theta: number }
  t?: number
}

function niceStep(range: number, targetTicks = 7): number {
  const rough = range / targetTicks
  const pow = Math.pow(10, Math.floor(Math.log10(rough)))
  const norm = rough / pow
  const nice = norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10
  return nice * pow
}

function formatTick(val: number, step: number): string {
  if (Math.abs(val) < step * 1e-6) return '0'
  const decimals = Math.max(0, -Math.floor(Math.log10(step)))
  if (Math.abs(val) >= 10000 || (Math.abs(val) > 0 && Math.abs(val) < 0.001)) {
    return val.toExponential(1)
  }
  const fixed = val.toFixed(Math.min(4, decimals + 1))
  return String(Number(fixed))
}

function formatCoord(val: number): string {
  if (!Number.isFinite(val)) return '—'
  if (Math.abs(val) < 1e-9) return '0'
  if (Math.abs(val) >= 10000 || Math.abs(val) < 0.001) return val.toExponential(2)
  return Number(val.toFixed(3)).toString()
}

function computeEffectiveViewport(vp: Viewport, width: number, height: number, equalAspect: boolean): Viewport {
  if (!equalAspect || width <= 0 || height <= 0) return vp
  const cx = (vp.xMin + vp.xMax) / 2
  const cy = (vp.yMin + vp.yMax) / 2
  const xSpan = vp.xMax - vp.xMin
  const ySpan = vp.yMax - vp.yMin
  const scale = Math.max(xSpan / width, ySpan / height)
  const halfW = (scale * width) / 2
  const halfH = (scale * height) / 2
  return {
    xMin: cx - halfW,
    xMax: cx + halfW,
    yMin: cy - halfH,
    yMax: cy + halfH,
  }
}

function bisectDomainBoundary(
  fn: (x: number) => number,
  xInside: number,
  xOutside: number,
): { x: number; y: number } | null {
  let lo = xInside
  let hi = xOutside
  let bestY = fn(lo)
  if (!Number.isFinite(bestY)) return null
  let bestX = lo
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2
    const val = fn(mid)
    if (Number.isFinite(val)) {
      bestX = mid
      bestY = val
      lo = mid
    } else {
      hi = mid
    }
  }
  return { x: bestX, y: bestY }
}

function hexWithAlpha(color: string, alpha: number): string {
  if (color.startsWith('#') && (color.length === 7 || color.length === 4)) {
    const hex = color.length === 4
      ? `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`
      : color
    const r = parseInt(hex.slice(1, 3), 16)
    const g = parseInt(hex.slice(3, 5), 16)
    const b = parseInt(hex.slice(5, 7), 16)
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  }
  return color
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function useIsDark(): boolean {
  const [dark, setDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  )
  useEffect(() => {
    const root = document.documentElement
    const obs = new MutationObserver(() => {
      setDark(root.classList.contains('dark'))
    })
    obs.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => obs.disconnect()
  }, [])
  return dark
}

interface DrawPlotOptions {
  spec: MathGraphSpec
  expressions: MathExpression[]
  viewport: Viewport
  vars: Record<string, number>
  hiddenIds: Set<string>
  polarGrid: boolean
  equalAspect: boolean
  features: GraphKeyFeature[]
  showFeatures: boolean
  showTangent: boolean
  hoverWorld: { x: number; y: number } | null
  snapped: SnappedSample | null
  dark: boolean
}

function findNearestSnap(
  pointerPx: { x: number; y: number },
  cssW: number,
  cssH: number,
  vp: Viewport,
  expressions: MathExpression[],
  vars: Record<string, number>,
  hiddenIds: Set<string>,
  features: GraphKeyFeature[],
  showFeatures: boolean,
  specPoints: MathGraphSpec['points'],
): SnappedSample | null {
  const toPxX = (x: number) => ((x - vp.xMin) / (vp.xMax - vp.xMin)) * cssW
  const toPxY = (y: number) => ((vp.yMax - y) / (vp.yMax - vp.yMin)) * cssH
  const toWorldX = (px: number) => vp.xMin + (px / cssW) * (vp.xMax - vp.xMin)

  let best: SnappedSample | null = null
  let bestDist2 = 26 * 26

  // Check plotted points & calculus key features first with slightly tighter priority
  for (const pt of specPoints) {
    const px = toPxX(pt.x)
    const py = toPxY(pt.y)
    const d2 = (px - pointerPx.x) ** 2 + (py - pointerPx.y) ** 2
    if (d2 < bestDist2) {
      bestDist2 = d2
      best = { x: pt.x, y: pt.y, px, py, color: pt.color, label: pt.label ?? 'Point' }
    }
  }

  if (showFeatures) {
    for (const ft of features) {
      const px = toPxX(ft.x)
      const py = toPxY(ft.y)
      const d2 = (px - pointerPx.x) ** 2 + (py - pointerPx.y) ** 2
      if (d2 <= bestDist2) {
        bestDist2 = d2
        best = {
          x: ft.x,
          y: ft.y,
          px,
          py,
          color: ft.color,
          label: ft.label,
          featureKind: ft.kind,
        }
      }
    }
  }

  // If we snapped close to a feature/point (<= 11px), prefer locking onto that landmark
  if (best && bestDist2 <= 11 * 11) return best

  const xWorld = toWorldX(pointerPx.x)
  const derivStep = Math.max(1e-5, (vp.xMax - vp.xMin) * 1e-4)

  for (const expr of expressions) {
    if (hiddenIds.has(expr.id)) continue

    if (expr.kind.type === 'explicit') {
      const dom = expr.kind.domain
      if (dom && (xWorld < dom[0] || xWorld > dom[1])) continue
      const y = expr.kind.fn({ ...vars, x: xWorld })
      if (!Number.isFinite(y)) continue
      const px = toPxX(xWorld)
      const py = toPxY(y)
      const d2 = (px - pointerPx.x) ** 2 + (py - pointerPx.y) ** 2
      if (d2 < bestDist2) {
        bestDist2 = d2
        const slope = numericalDerivative(vx => expr.kind.type === 'explicit' ? expr.kind.fn({ ...vars, x: vx }) : NaN, xWorld, derivStep)
        best = {
          x: xWorld,
          y,
          px,
          py,
          color: expr.color,
          label: expr.label,
          slope: Number.isFinite(slope) ? slope : undefined,
        }
      }
    } else if (expr.kind.type === 'parametric') {
      const { xFn, yFn, tDomain } = expr.kind
      const samples = 180
      const dt = (tDomain[1] - tDomain[0]) / samples
      for (let i = 0; i <= samples; i++) {
        const t = tDomain[0] + i * dt
        const x = xFn({ ...vars, t })
        const y = yFn({ ...vars, t })
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue
        const px = toPxX(x)
        const py = toPxY(y)
        const d2 = (px - pointerPx.x) ** 2 + (py - pointerPx.y) ** 2
        if (d2 < bestDist2) {
          bestDist2 = d2
          best = { x, y, px, py, color: expr.color, label: expr.label, t }
        }
      }
    } else if (expr.kind.type === 'polar') {
      const { fn, tDomain } = expr.kind
      const samples = 240
      const dt = (tDomain[1] - tDomain[0]) / samples
      for (let i = 0; i <= samples; i++) {
        const theta = tDomain[0] + i * dt
        const r = fn({ ...vars, theta, t: theta })
        if (!Number.isFinite(r)) continue
        const x = r * Math.cos(theta)
        const y = r * Math.sin(theta)
        const px = toPxX(x)
        const py = toPxY(y)
        const d2 = (px - pointerPx.x) ** 2 + (py - pointerPx.y) ** 2
        if (d2 < bestDist2) {
          bestDist2 = d2
          best = { x, y, px, py, color: expr.color, label: expr.label, polar: { r, theta } }
        }
      }
    }
  }

  return best
}

function drawMathPlot(canvas: HTMLCanvasElement, opts: DrawPlotOptions) {
  const {
    spec,
    expressions,
    viewport,
    vars,
    hiddenIds,
    polarGrid,
    equalAspect,
    features,
    showFeatures,
    showTangent,
    hoverWorld,
    snapped,
    dark,
  } = opts

  const rect = canvas.getBoundingClientRect()
  const cssW = Math.max(1, Math.round(rect.width))
  const cssH = Math.max(1, Math.round(rect.height))
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1
  if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
    canvas.width = cssW * dpr
    canvas.height = cssH * dpr
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  const vp = computeEffectiveViewport(viewport, cssW, cssH, equalAspect)
  const toPxX = (x: number) => ((x - vp.xMin) / (vp.xMax - vp.xMin)) * cssW
  const toPxY = (y: number) => ((vp.yMax - y) / (vp.yMax - vp.yMin)) * cssH

  // Background
  ctx.fillStyle = dark ? '#171717' : '#ffffff'
  ctx.fillRect(0, 0, cssW, cssH)

  const xSpan = vp.xMax - vp.xMin
  const ySpan = vp.yMax - vp.yMin
  const stepX = niceStep(xSpan, Math.max(4, Math.floor(cssW / 70)))
  const stepY = equalAspect ? stepX : niceStep(ySpan, Math.max(4, Math.floor(cssH / 60)))

  // Grid (Polar or Cartesian)
  if (spec.grid) {
    if (polarGrid) {
      const originX = toPxX(0)
      const originY = toPxY(0)
      const maxWorldR = Math.hypot(
        Math.max(Math.abs(vp.xMin), Math.abs(vp.xMax)),
        Math.max(Math.abs(vp.yMin), Math.abs(vp.yMax)),
      )
      const rStep = stepX
      const pxPerUnitX = cssW / xSpan
      const pxPerUnitY = cssH / ySpan

      // Minor polar rings
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.045)'
      ctx.lineWidth = 1
      for (let r = rStep / 2; r <= maxWorldR; r += rStep) {
        ctx.beginPath()
        ctx.ellipse(originX, originY, r * pxPerUnitX, r * pxPerUnitY, 0, 0, Math.PI * 2)
        ctx.stroke()
      }

      // Major polar rings & spokes every 30 deg
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.09)'
      for (let r = rStep; r <= maxWorldR; r += rStep) {
        ctx.beginPath()
        ctx.ellipse(originX, originY, r * pxPerUnitX, r * pxPerUnitY, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
      const spokeLen = maxWorldR * 1.1
      for (let deg = 0; deg < 180; deg += 30) {
        const rad = (deg * Math.PI) / 180
        const dx = Math.cos(rad) * spokeLen
        const dy = Math.sin(rad) * spokeLen
        ctx.beginPath()
        ctx.moveTo(toPxX(-dx), toPxY(-dy))
        ctx.lineTo(toPxX(dx), toPxY(dy))
        ctx.stroke()
      }
    } else {
      // Minor Cartesian grid
      const minorX = stepX / 2
      const minorY = stepY / 2
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let x = Math.ceil(vp.xMin / minorX) * minorX; x <= vp.xMax; x += minorX) {
        const px = Math.round(toPxX(x)) + 0.5
        ctx.moveTo(px, 0)
        ctx.lineTo(px, cssH)
      }
      for (let y = Math.ceil(vp.yMin / minorY) * minorY; y <= vp.yMax; y += minorY) {
        const py = Math.round(toPxY(y)) + 0.5
        ctx.moveTo(0, py)
        ctx.lineTo(cssW, py)
      }
      ctx.stroke()

      // Major Cartesian grid
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.08)'
      ctx.beginPath()
      for (let x = Math.ceil(vp.xMin / stepX) * stepX; x <= vp.xMax; x += stepX) {
        const px = Math.round(toPxX(x)) + 0.5
        ctx.moveTo(px, 0)
        ctx.lineTo(px, cssH)
      }
      for (let y = Math.ceil(vp.yMin / stepY) * stepY; y <= vp.yMax; y += stepY) {
        const py = Math.round(toPxY(y)) + 0.5
        ctx.moveTo(0, py)
        ctx.lineTo(cssW, py)
      }
      ctx.stroke()
    }
  }

  // Primary axes
  const axisX = toPxY(0)
  const axisY = toPxX(0)
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.38)' : 'rgba(0,0,0,0.35)'
  ctx.lineWidth = 1.25
  ctx.beginPath()
  if (axisX >= 0 && axisX <= cssH) {
    const py = Math.round(axisX) + 0.5
    ctx.moveTo(0, py)
    ctx.lineTo(cssW, py)
  }
  if (axisY >= 0 && axisY <= cssW) {
    const px = Math.round(axisY) + 0.5
    ctx.moveTo(px, 0)
    ctx.lineTo(px, cssH)
  }
  ctx.stroke()

  // Tick labels
  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace'
  ctx.fillStyle = dark ? 'rgba(255,255,255,0.58)' : 'rgba(0,0,0,0.55)'
  const labelY = axisX >= 14 && axisX <= cssH - 18 ? axisX + 13 : cssH - 6
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  for (let x = Math.ceil(vp.xMin / stepX) * stepX; x <= vp.xMax; x += stepX) {
    if (Math.abs(x) < stepX * 1e-6) continue
    const px = toPxX(x)
    if (px < 14 || px > cssW - 14) continue
    ctx.fillText(formatTick(x, stepX), px, labelY)
  }

  const labelX = axisY >= 28 && axisY <= cssW - 14 ? axisY - 6 : 28
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  for (let y = Math.ceil(vp.yMin / stepY) * stepY; y <= vp.yMax; y += stepY) {
    if (Math.abs(y) < stepY * 1e-6) continue
    const py = toPxY(y)
    if (py < 10 || py > cssH - 10) continue
    ctx.fillText(formatTick(y, stepY), labelX, py)
  }

  if (axisX >= 10 && axisX <= cssH - 14 && axisY >= 14 && axisY <= cssW - 10) {
    ctx.textAlign = 'right'
    ctx.textBaseline = 'top'
    ctx.fillText('0', axisY - 5, axisX + 4)
  }

  // ODE Slope field (dy/dx = F(x, y))
  if (spec.slopeField) {
    const cols = 18
    const rows = Math.max(10, Math.round((cols * cssH) / cssW))
    const dx = xSpan / cols
    const dy = ySpan / rows
    const segPx = Math.min(cssW / cols, cssH / rows) * 0.36
    ctx.save()
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.55)' : 'rgba(71, 85, 105, 0.5)'
    ctx.lineWidth = 1.25
    ctx.beginPath()
    for (let j = 0; j < rows; j++) {
      const y = vp.yMin + (j + 0.5) * dy
      for (let i = 0; i < cols; i++) {
        const x = vp.xMin + (i + 0.5) * dx
        const slope = spec.slopeField.fn({ ...vars, x, y })
        if (!Number.isFinite(slope)) continue
        const pxPerX = cssW / xSpan
        const pxPerY = cssH / ySpan
        // Visual vector in canvas pixel coordinates (dx = 1, dy_px = -slope * pxPerY)
        const vx = pxPerX
        const vy = -slope * pxPerY
        const len = Math.hypot(vx, vy)
        if (len < 1e-9) continue
        const ux = (vx / len) * segPx
        const uy = (vy / len) * segPx
        const cx = toPxX(x)
        const cy = toPxY(y)
        ctx.moveTo(cx - ux, cy - uy)
        ctx.lineTo(cx + ux, cy + uy)
      }
    }
    ctx.stroke()
    ctx.restore()
  }

  // 2D Vector field F(x, y) = (fx, fy)
  if (spec.vectorField) {
    const cols = 14
    const rows = Math.max(8, Math.round((cols * cssH) / cssW))
    const dx = xSpan / cols
    const dy = ySpan / rows
    const maxArrowPx = Math.min(cssW / cols, cssH / rows) * 0.42

    // Sample magnitudes for normalization
    const samples: Array<{ cx: number; cy: number; vx: number; vy: number; mag: number }> = []
    let maxMag = 0
    for (let j = 0; j < rows; j++) {
      const y = vp.yMin + (j + 0.5) * dy
      for (let i = 0; i < cols; i++) {
        const x = vp.xMin + (i + 0.5) * dx
        const fx = spec.vectorField.fx({ ...vars, x, y })
        const fy = spec.vectorField.fy({ ...vars, x, y })
        if (!Number.isFinite(fx) || !Number.isFinite(fy)) continue
        const mag = Math.hypot(fx, fy)
        if (mag > maxMag) maxMag = mag
        samples.push({ cx: toPxX(x), cy: toPxY(y), vx: fx, vy: -fy, mag })
      }
    }

    ctx.save()
    ctx.lineWidth = 1.3
    for (const s of samples) {
      if (s.mag < 1e-9 || maxMag < 1e-9) continue
      const ratio = Math.min(1, s.mag / maxMag)
      const lenPx = maxArrowPx * (0.35 + 0.65 * Math.sqrt(ratio))
      const dirLen = Math.hypot(s.vx, s.vy)
      const ux = s.vx / dirLen
      const uy = s.vy / dirLen
      const tipX = s.cx + ux * lenPx
      const tipY = s.cy + uy * lenPx
      const tailX = s.cx - ux * lenPx * 0.35
      const tailY = s.cy - uy * lenPx * 0.35
      const colorAlpha = 0.38 + 0.48 * ratio
      ctx.strokeStyle = dark
        ? `rgba(56, 189, 248, ${colorAlpha.toFixed(2)})`
        : `rgba(2, 132, 199, ${colorAlpha.toFixed(2)})`
      ctx.beginPath()
      ctx.moveTo(tailX, tailY)
      ctx.lineTo(tipX, tipY)
      // Arrowhead
      const headLen = Math.max(4, Math.min(7, lenPx * 0.35))
      const angle = Math.atan2(uy, ux)
      ctx.lineTo(tipX - headLen * Math.cos(angle - Math.PI / 6), tipY - headLen * Math.sin(angle - Math.PI / 6))
      ctx.moveTo(tipX, tipY)
      ctx.lineTo(tipX - headLen * Math.cos(angle + Math.PI / 6), tipY - headLen * Math.sin(angle + Math.PI / 6))
      ctx.stroke()
    }
    ctx.restore()
  }

  // Definite integral shaded areas
  for (const reg of spec.integrals) {
    const a = Math.min(reg.from, reg.to)
    const b = Math.max(reg.from, reg.to)
    const visA = Math.max(a, vp.xMin)
    const visB = Math.min(b, vp.xMax)
    if (visA >= visB) continue

    const steps = Math.max(80, Math.round(((visB - visA) / xSpan) * cssW))
    const dx = (visB - visA) / steps
    const upperPts: Array<[number, number]> = []
    const lowerPts: Array<[number, number]> = []
    for (let i = 0; i <= steps; i++) {
      const x = visA + i * dx
      const y1 = reg.fn({ ...vars, x })
      const y2 = reg.fn2 ? reg.fn2({ ...vars, x }) : 0
      if (Number.isFinite(y1) && Number.isFinite(y2)) {
        upperPts.push([toPxX(x), toPxY(y1)])
        lowerPts.push([toPxX(x), toPxY(y2)])
      }
    }
    if (upperPts.length > 1) {
      ctx.save()
      ctx.fillStyle = hexWithAlpha(reg.color, 0.2)
      ctx.beginPath()
      ctx.moveTo(upperPts[0]![0], upperPts[0]![1])
      for (let i = 1; i < upperPts.length; i++) {
        ctx.lineTo(upperPts[i]![0], upperPts[i]![1])
      }
      for (let i = lowerPts.length - 1; i >= 0; i--) {
        ctx.lineTo(lowerPts[i]![0], lowerPts[i]![1])
      }
      ctx.closePath()
      ctx.fill()

      // Boundary dashed verticals
      ctx.strokeStyle = hexWithAlpha(reg.color, 0.65)
      ctx.lineWidth = 1.25
      ctx.setLineDash([4, 3])
      ctx.beginPath()
      for (const boundX of [a, b]) {
        if (boundX < vp.xMin || boundX > vp.xMax) continue
        const y1 = reg.fn({ ...vars, x: boundX })
        const y2 = reg.fn2 ? reg.fn2({ ...vars, x: boundX }) : 0
        if (Number.isFinite(y1) && Number.isFinite(y2)) {
          const px = toPxX(boundX)
          ctx.moveTo(px, toPxY(y1))
          ctx.lineTo(px, toPxY(y2))
        }
      }
      ctx.stroke()
      ctx.restore()
    }
  }

  // Plotted expressions
  for (const expr of expressions) {
    if (hiddenIds.has(expr.id)) continue
    ctx.save()
    ctx.strokeStyle = expr.color
    ctx.lineWidth = 2.25
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    const isStrictIneq = expr.kind.type === 'implicit' && (expr.kind.inequality === '<' || expr.kind.inequality === '>')
    if (expr.dashed || isStrictIneq) {
      ctx.setLineDash([6, 4])
    }

    if (expr.kind.type === 'explicit') {
      const fn = expr.kind.fn
      const dom = expr.kind.domain
      const startX = dom ? Math.max(vp.xMin, dom[0]) : vp.xMin
      const endX = dom ? Math.min(vp.xMax, dom[1]) : vp.xMax
      if (startX < endX) {
        const samples = Math.max(480, Math.round(cssW * 1.5))
        const dx = (endX - startX) / samples
        ctx.beginPath()
        let drawing = false
        let prevX = startX
        let prevY = NaN
        for (let i = 0; i <= samples; i++) {
          const x = startX + i * dx
          const y = fn({ ...vars, x })
          const finite = Number.isFinite(y)
          if (finite) {
            if (!drawing && i > 0 && !Number.isFinite(prevY)) {
              const edge = bisectDomainBoundary(vx => fn({ ...vars, x: vx }), x, prevX)
              if (edge) {
                ctx.moveTo(toPxX(edge.x), toPxY(edge.y))
                drawing = true
              }
            }
            const discontinuity = drawing && Number.isFinite(prevY) && Math.abs(y - prevY) > ySpan * 1.25
            if (!drawing || discontinuity) {
              ctx.moveTo(toPxX(x), toPxY(y))
              drawing = true
            } else {
              ctx.lineTo(toPxX(x), toPxY(y))
            }
          } else if (drawing && Number.isFinite(prevY)) {
            const edge = bisectDomainBoundary(vx => fn({ ...vars, x: vx }), prevX, x)
            if (edge) ctx.lineTo(toPxX(edge.x), toPxY(edge.y))
            drawing = false
          }
          prevX = x
          prevY = y
        }
        ctx.stroke()
      }
    } else if (expr.kind.type === 'explicit-x') {
      const fn = expr.kind.fn
      const samples = Math.max(360, Math.round(cssH * 1.5))
      const dy = ySpan / samples
      ctx.beginPath()
      let drawing = false
      let prevX = NaN
      for (let i = 0; i <= samples; i++) {
        const y = vp.yMin + i * dy
        const x = fn({ ...vars, y })
        if (Number.isFinite(x)) {
          const discontinuity = drawing && Number.isFinite(prevX) && Math.abs(x - prevX) > xSpan * 1.25
          if (!drawing || discontinuity) {
            ctx.moveTo(toPxX(x), toPxY(y))
            drawing = true
          } else {
            ctx.lineTo(toPxX(x), toPxY(y))
          }
        } else {
          drawing = false
        }
        prevX = x
      }
      ctx.stroke()
    } else if (expr.kind.type === 'parametric') {
      const { xFn, yFn, tDomain } = expr.kind
      const samples = 720
      const dt = (tDomain[1] - tDomain[0]) / samples
      ctx.beginPath()
      let drawing = false
      for (let i = 0; i <= samples; i++) {
        const t = tDomain[0] + i * dt
        const x = xFn({ ...vars, t })
        const y = yFn({ ...vars, t })
        if (Number.isFinite(x) && Number.isFinite(y)) {
          if (!drawing) {
            ctx.moveTo(toPxX(x), toPxY(y))
            drawing = true
          } else {
            ctx.lineTo(toPxX(x), toPxY(y))
          }
        } else {
          drawing = false
        }
      }
      ctx.stroke()
    } else if (expr.kind.type === 'polar') {
      const { fn, tDomain } = expr.kind
      const samples = 720
      const dt = (tDomain[1] - tDomain[0]) / samples
      ctx.beginPath()
      let drawing = false
      for (let i = 0; i <= samples; i++) {
        const theta = tDomain[0] + i * dt
        const r = fn({ ...vars, theta, t: theta })
        if (Number.isFinite(r)) {
          const x = r * Math.cos(theta)
          const y = r * Math.sin(theta)
          if (!drawing) {
            ctx.moveTo(toPxX(x), toPxY(y))
            drawing = true
          } else {
            ctx.lineTo(toPxX(x), toPxY(y))
          }
        } else {
          drawing = false
        }
      }
      ctx.stroke()
    } else if (expr.kind.type === 'implicit') {
      const { fn, inequality } = expr.kind
      const cols = 150
      const rows = Math.max(96, Math.round((cols * cssH) / cssW))
      const dx = xSpan / cols
      const dy = ySpan / rows
      const grid = new Float64Array((cols + 1) * (rows + 1))

      for (let j = 0; j <= rows; j++) {
        const y = vp.yMin + j * dy
        for (let i = 0; i <= cols; i++) {
          const x = vp.xMin + i * dx
          grid[j * (cols + 1) + i] = fn({ ...vars, x, y })
        }
      }

      if (inequality) {
        const satisfies = (v: number) =>
          Number.isFinite(v) &&
          (inequality === '<='
            ? v <= 0
            : inequality === '<'
              ? v < 0
              : inequality === '>='
                ? v >= 0
                : v > 0)
        ctx.fillStyle = hexWithAlpha(expr.color, 0.16)
        for (let j = 0; j < rows; j++) {
          const y0 = vp.yMin + j * dy
          const y1 = vp.yMin + (j + 1) * dy
          const pyTop = toPxY(y1)
          const pyH = toPxY(y0) - pyTop + 0.5
          for (let i = 0; i < cols; i++) {
            const x0 = vp.xMin + i * dx
            const vMid = fn({ ...vars, x: x0 + dx / 2, y: y0 + dy / 2 })
            if (satisfies(vMid)) {
              const pxLeft = toPxX(x0)
              const pxW = toPxX(x0 + dx) - pxLeft + 0.5
              ctx.fillRect(pxLeft, pyTop, pxW, pyH)
            }
          }
        }
      }

      ctx.beginPath()
      const interp = (p0: number, p1: number, v0: number, v1: number) => {
        const denom = v0 - v1
        if (Math.abs(denom) < 1e-12) return (p0 + p1) / 2
        const t = v0 / denom
        return p0 + Math.max(0, Math.min(1, t)) * (p1 - p0)
      }

      for (let j = 0; j < rows; j++) {
        const y0 = vp.yMin + j * dy
        const y1 = y0 + dy
        for (let i = 0; i < cols; i++) {
          const x0 = vp.xMin + i * dx
          const x1 = x0 + dx
          const v00 = grid[j * (cols + 1) + i]!
          const v10 = grid[j * (cols + 1) + i + 1]!
          const v11 = grid[(j + 1) * (cols + 1) + i + 1]!
          const v01 = grid[(j + 1) * (cols + 1) + i]!
          if (
            !Number.isFinite(v00) ||
            !Number.isFinite(v10) ||
            !Number.isFinite(v11) ||
            !Number.isFinite(v01)
          ) {
            continue
          }

          const b0 = v00 >= 0 ? 1 : 0
          const b1 = v10 >= 0 ? 2 : 0
          const b2 = v11 >= 0 ? 4 : 0
          const b3 = v01 >= 0 ? 8 : 0
          const mask = b0 | b1 | b2 | b3
          if (mask === 0 || mask === 15) continue

          const pt = (edge: number): [number, number] => {
            switch (edge) {
              case 0:
                return [toPxX(interp(x0, x1, v00, v10)), toPxY(y0)]
              case 1:
                return [toPxX(x1), toPxY(interp(y0, y1, v10, v11))]
              case 2:
                return [toPxX(interp(x0, x1, v01, v11)), toPxY(y1)]
              default:
                return [toPxX(x0), toPxY(interp(y0, y1, v00, v01))]
            }
          }

          const seg = (eA: number, eB: number) => {
            const [ax, ay] = pt(eA)
            const [bx, by] = pt(eB)
            ctx.moveTo(ax, ay)
            ctx.lineTo(bx, by)
          }

          switch (mask) {
            case 1:
            case 14:
              seg(3, 0)
              break
            case 2:
            case 13:
              seg(0, 1)
              break
            case 3:
            case 12:
              seg(3, 1)
              break
            case 4:
            case 11:
              seg(1, 2)
              break
            case 5: {
              const center = fn({ ...vars, x: (x0 + x1) / 2, y: (y0 + y1) / 2 })
              if (center >= 0) {
                seg(3, 2)
                seg(0, 1)
              } else {
                seg(3, 0)
                seg(1, 2)
              }
              break
            }
            case 6:
            case 9:
              seg(0, 2)
              break
            case 7:
            case 8:
              seg(3, 2)
              break
            case 10: {
              const center = fn({ ...vars, x: (x0 + x1) / 2, y: (y0 + y1) / 2 })
              if (center >= 0) {
                seg(3, 0)
                seg(1, 2)
              } else {
                seg(3, 2)
                seg(0, 1)
              }
              break
            }
          }
        }
      }
      ctx.stroke()
    }
    ctx.restore()
  }

  // Static declared tangent lines
  for (const tan of spec.tangents) {
    const x0 = tan.at
    const y0 = tan.fn({ ...vars, x: x0 })
    const slope = numericalDerivative(vx => tan.fn({ ...vars, x: vx }), x0, Math.max(1e-5, xSpan * 1e-4))
    if (!Number.isFinite(y0) || !Number.isFinite(slope)) continue

    ctx.save()
    ctx.strokeStyle = tan.color
    ctx.lineWidth = 1.6
    ctx.setLineDash([6, 4])
    ctx.beginPath()
    ctx.moveTo(toPxX(vp.xMin), toPxY(y0 + slope * (vp.xMin - x0)))
    ctx.lineTo(toPxX(vp.xMax), toPxY(y0 + slope * (vp.xMax - x0)))
    ctx.stroke()

    // Tangent contact point
    ctx.setLineDash([])
    ctx.fillStyle = tan.color
    ctx.strokeStyle = dark ? '#171717' : '#ffffff'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(toPxX(x0), toPxY(y0), 4, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }

  // Auto-detected key features (roots, extrema, y-intercept, intersections)
  if (showFeatures) {
    for (const ft of features) {
      const px = toPxX(ft.x)
      const py = toPxY(ft.y)
      if (px < -12 || px > cssW + 12 || py < -12 || py > cssH + 12) continue
      ctx.save()
      ctx.fillStyle = dark ? '#171717' : '#ffffff'
      ctx.strokeStyle = ft.color
      ctx.lineWidth = 2
      ctx.beginPath()
      if (ft.kind === 'intersection') {
        const r = 4.5
        ctx.moveTo(px, py - r)
        ctx.lineTo(px + r, py)
        ctx.lineTo(px, py + r)
        ctx.lineTo(px - r, py)
        ctx.closePath()
      } else {
        ctx.arc(px, py, 3.8, 0, Math.PI * 2)
      }
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
  }

  // Plotted points
  for (const pt of spec.points) {
    const px = toPxX(pt.x)
    const py = toPxY(pt.y)
    if (px < -16 || px > cssW + 16 || py < -16 || py > cssH + 16) continue
    ctx.save()
    ctx.fillStyle = pt.color
    ctx.strokeStyle = dark ? '#171717' : '#ffffff'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(px, py, 4.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    if (pt.label) {
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace'
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.88)' : 'rgba(0,0,0,0.85)'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'bottom'
      ctx.fillText(pt.label, px + 7, py - 5)
    }
    ctx.restore()
  }

  // Interactive hover tangent line + snapped tracer dot OR subtle crosshair
  if (snapped) {
    if (showTangent && snapped.slope !== undefined && Number.isFinite(snapped.slope)) {
      ctx.save()
      ctx.strokeStyle = hexWithAlpha(snapped.color, 0.78)
      ctx.lineWidth = 1.6
      ctx.setLineDash([5, 4])
      const yLeft = snapped.y + snapped.slope * (vp.xMin - snapped.x)
      const yRight = snapped.y + snapped.slope * (vp.xMax - snapped.x)
      ctx.beginPath()
      ctx.moveTo(toPxX(vp.xMin), toPxY(yLeft))
      ctx.lineTo(toPxX(vp.xMax), toPxY(yRight))
      ctx.stroke()
      ctx.restore()
    }

    ctx.save()
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.16)'
    ctx.lineWidth = 1
    ctx.setLineDash([4, 4])
    ctx.beginPath()
    ctx.moveTo(snapped.px, 0)
    ctx.lineTo(snapped.px, cssH)
    ctx.moveTo(0, snapped.py)
    ctx.lineTo(cssW, snapped.py)
    ctx.stroke()

    ctx.setLineDash([])
    ctx.fillStyle = snapped.color
    ctx.strokeStyle = dark ? '#171717' : '#ffffff'
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.arc(snapped.px, snapped.py, 5.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  } else if (hoverWorld) {
    const hx = toPxX(hoverWorld.x)
    const hy = toPxY(hoverWorld.y)
    if (hx >= 0 && hx <= cssW && hy >= 0 && hy <= cssH) {
      ctx.save()
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.22)'
      ctx.lineWidth = 1
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.moveTo(hx, 0)
      ctx.lineTo(hx, cssH)
      ctx.moveTo(0, hy)
      ctx.lineTo(cssW, hy)
      ctx.stroke()
      ctx.restore()
    }
  }
}

function buildPlotSvg(opts: {
  width: number
  height: number
  spec: MathGraphSpec
  expressions: MathExpression[]
  viewport: Viewport
  vars: Record<string, number>
  hiddenIds: Set<string>
  polarGrid: boolean
  equalAspect: boolean
  dark: boolean
}): string {
  const { width, height, spec, expressions, viewport, vars, hiddenIds, polarGrid, equalAspect, dark } = opts
  const vp = computeEffectiveViewport(viewport, width, height, equalAspect)
  const toPxX = (x: number) => ((x - vp.xMin) / (vp.xMax - vp.xMin)) * width
  const toPxY = (y: number) => ((vp.yMax - y) / (vp.yMax - vp.yMin)) * height
  const xSpan = vp.xMax - vp.xMin
  const ySpan = vp.yMax - vp.yMin
  const stepX = niceStep(xSpan, 8)
  const stepY = equalAspect ? stepX : niceStep(ySpan, 6)

  const bg = dark ? '#171717' : '#ffffff'
  const gridStroke = dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)'
  const axisStroke = dark ? 'rgba(255,255,255,0.42)' : 'rgba(0,0,0,0.38)'
  const textFill = dark ? 'rgba(255,255,255,0.65)' : 'rgba(0,0,0,0.6)'

  const elements: string[] = [
    `<rect width="${width}" height="${height}" fill="${bg}"/>`,
  ]

  if (spec.grid) {
    if (polarGrid) {
      const ox = toPxX(0).toFixed(2)
      const oy = toPxY(0).toFixed(2)
      const maxR = Math.hypot(Math.max(Math.abs(vp.xMin), Math.abs(vp.xMax)), Math.max(Math.abs(vp.yMin), Math.abs(vp.yMax)))
      const rxUnit = width / xSpan
      const ryUnit = height / ySpan
      for (let r = stepX; r <= maxR; r += stepX) {
        elements.push(
          `<ellipse cx="${ox}" cy="${oy}" rx="${(r * rxUnit).toFixed(2)}" ry="${(r * ryUnit).toFixed(2)}" fill="none" stroke="${gridStroke}" stroke-width="1"/>`,
        )
      }
      for (let deg = 0; deg < 180; deg += 30) {
        const rad = (deg * Math.PI) / 180
        const dx = Math.cos(rad) * maxR * 1.1
        const dy = Math.sin(rad) * maxR * 1.1
        elements.push(
          `<line x1="${toPxX(-dx).toFixed(2)}" y1="${toPxY(-dy).toFixed(2)}" x2="${toPxX(dx).toFixed(2)}" y2="${toPxY(dy).toFixed(2)}" stroke="${gridStroke}" stroke-width="1"/>`,
        )
      }
    } else {
      for (let x = Math.ceil(vp.xMin / stepX) * stepX; x <= vp.xMax; x += stepX) {
        const px = toPxX(x).toFixed(2)
        elements.push(`<line x1="${px}" y1="0" x2="${px}" y2="${height}" stroke="${gridStroke}" stroke-width="1"/>`)
      }
      for (let y = Math.ceil(vp.yMin / stepY) * stepY; y <= vp.yMax; y += stepY) {
        const py = toPxY(y).toFixed(2)
        elements.push(`<line x1="0" y1="${py}" x2="${width}" y2="${py}" stroke="${gridStroke}" stroke-width="1"/>`)
      }
    }
  }

  const axisY = toPxY(0)
  const axisX = toPxX(0)
  if (axisY >= 0 && axisY <= height) {
    elements.push(`<line x1="0" y1="${axisY.toFixed(2)}" x2="${width}" y2="${axisY.toFixed(2)}" stroke="${axisStroke}" stroke-width="1.25"/>`)
  }
  if (axisX >= 0 && axisX <= width) {
    elements.push(`<line x1="${axisX.toFixed(2)}" y1="0" x2="${axisX.toFixed(2)}" y2="${height}" stroke="${axisStroke}" stroke-width="1.25"/>`)
  }

  // Curves (explicit, parametric, polar, explicit-x)
  for (const expr of expressions) {
    if (hiddenIds.has(expr.id)) continue
    const dashAttr = expr.dashed ? ' stroke-dasharray="6 4"' : ''

    const flushPolylines = (pts: Array<[number, number] | null>) => {
      let d = ''
      let pen = false
      for (const p of pts) {
        if (!p) {
          pen = false
          continue
        }
        const cmd = pen ? 'L' : 'M'
        d += `${cmd}${p[0].toFixed(2)},${p[1].toFixed(2)} `
        pen = true
      }
      if (d) {
        elements.push(
          `<path d="${d.trim()}" fill="none" stroke="${escapeXml(expr.color)}" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"${dashAttr}/>`,
        )
      }
    }

    if (expr.kind.type === 'explicit') {
      const { fn, domain } = expr.kind
      const startX = domain ? Math.max(vp.xMin, domain[0]) : vp.xMin
      const endX = domain ? Math.min(vp.xMax, domain[1]) : vp.xMax
      if (startX < endX) {
        const samples = 480
        const dx = (endX - startX) / samples
        const pts: Array<[number, number] | null> = []
        let prevY = NaN
        for (let i = 0; i <= samples; i++) {
          const x = startX + i * dx
          const y = fn({ ...vars, x })
          if (Number.isFinite(y)) {
            if (Number.isFinite(prevY) && Math.abs(y - prevY) > ySpan * 1.25) {
              pts.push(null)
            }
            pts.push([toPxX(x), toPxY(y)])
          } else {
            pts.push(null)
          }
          prevY = y
        }
        flushPolylines(pts)
      }
    } else if (expr.kind.type === 'explicit-x') {
      const { fn } = expr.kind
      const samples = 360
      const dy = ySpan / samples
      const pts: Array<[number, number] | null> = []
      for (let i = 0; i <= samples; i++) {
        const y = vp.yMin + i * dy
        const x = fn({ ...vars, y })
        pts.push(Number.isFinite(x) ? [toPxX(x), toPxY(y)] : null)
      }
      flushPolylines(pts)
    } else if (expr.kind.type === 'parametric') {
      const { xFn, yFn, tDomain } = expr.kind
      const samples = 540
      const dt = (tDomain[1] - tDomain[0]) / samples
      const pts: Array<[number, number] | null> = []
      for (let i = 0; i <= samples; i++) {
        const t = tDomain[0] + i * dt
        const x = xFn({ ...vars, t })
        const y = yFn({ ...vars, t })
        pts.push(Number.isFinite(x) && Number.isFinite(y) ? [toPxX(x), toPxY(y)] : null)
      }
      flushPolylines(pts)
    } else if (expr.kind.type === 'polar') {
      const { fn, tDomain } = expr.kind
      const samples = 540
      const dt = (tDomain[1] - tDomain[0]) / samples
      const pts: Array<[number, number] | null> = []
      for (let i = 0; i <= samples; i++) {
        const theta = tDomain[0] + i * dt
        const r = fn({ ...vars, theta, t: theta })
        pts.push(Number.isFinite(r) ? [toPxX(r * Math.cos(theta)), toPxY(r * Math.sin(theta))] : null)
      }
      flushPolylines(pts)
    }
  }

  for (const pt of spec.points) {
    const px = toPxX(pt.x)
    const py = toPxY(pt.y)
    elements.push(
      `<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="4.5" fill="${escapeXml(pt.color)}" stroke="${bg}" stroke-width="2"/>`,
    )
    if (pt.label) {
      elements.push(
        `<text x="${(px + 7).toFixed(2)}" y="${(py - 5).toFixed(2)}" fill="${textFill}" font-family="ui-monospace, monospace" font-size="11">${escapeXml(pt.label)}</text>`,
      )
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n${elements.join('\n')}\n</svg>`
}

function MathPlotView({
  spec,
  code,
  view,
  onToggleView,
}: {
  spec: MathGraphSpec
  code: string
  view: 'graph' | 'code'
  onToggleView: () => void
}) {
  const { t } = useI18n()
  const dark = useIsDark()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const initialViewport = useMemo<Viewport>(
    () => ({
      xMin: spec.xDomain[0],
      xMax: spec.xDomain[1],
      yMin: spec.yDomain[0],
      yMax: spec.yDomain[1],
    }),
    [spec.xDomain, spec.yDomain],
  )
  const [viewportOverride, setViewportOverride] = useState<Viewport | null>(null)
  const viewport = viewportOverride ?? initialViewport
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set())
  const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set())
  const [exprEdits, setExprEdits] = useState<Record<string, string>>({})
  const [addedExprRaws, setAddedExprRaws] = useState<Array<{ id: string; raw: string; color: string }>>([])
  const [newExprInput, setNewExprInput] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const [showFeatures, setShowFeatures] = useState(true)
  const [showTangent, setShowTangent] = useState(false)
  const [polarGridOverride, setPolarGridOverride] = useState<boolean | null>(null)
  const [equalAspectOverride, setEqualAspectOverride] = useState<boolean | null>(null)
  const [sliderOverrides, setSliderOverrides] = useState<Record<string, number>>({})
  const [playingSlider, setPlayingSlider] = useState<string | null>(null)

  const [hoverWorld, setHoverWorld] = useState<{ x: number; y: number } | null>(null)
  const [hoverPointerPx, setHoverPointerPx] = useState<{ x: number; y: number } | null>(null)
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({ width: 640, height: 340 })
  const [pinnedSample, setPinnedSample] = useState<SnappedSample | null>(null)
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef<{ startX: number; startY: number; startVp: Viewport; moved: boolean } | null>(null)

  const polarGrid = polarGridOverride ?? spec.polarGrid
  const equalAspect = equalAspectOverride ?? spec.equalAspect

  // Merge declared sliders with any parameters used in live-edited or added expressions
  const activeSliders = useMemo<MathSlider[]>(() => {
    const existingNames = new Set(spec.sliders.map(s => s.name))
    const merged: MathSlider[] = spec.sliders.map(s => ({
      ...s,
      value: sliderOverrides[s.name] ?? s.value,
    }))
    const candidateTexts = [
      ...Object.values(exprEdits),
      ...addedExprRaws.map(a => a.raw),
    ]
    for (const raw of candidateTexts) {
      for (const param of extractMathParams(raw, existingNames)) {
        if (existingNames.has(param)) continue
        existingNames.add(param)
        merged.push({
          name: param,
          value: sliderOverrides[param] ?? 1,
          min: -5,
          max: 5,
          step: 0.1,
          label: param,
        })
      }
    }
    return merged
  }, [spec.sliders, sliderOverrides, exprEdits, addedExprRaws])

  const sliderVarNames = useMemo(() => new Set(activeSliders.map(s => s.name)), [activeSliders])
  const sliderVars = useMemo(
    () => Object.fromEntries(activeSliders.map(s => [s.name, s.value])),
    [activeSliders],
  )

  const effectiveExpressions = useMemo<MathExpression[]>(() => {
    const list: MathExpression[] = []
    for (const expr of spec.expressions) {
      if (removedIds.has(expr.id)) continue
      const editedRaw = exprEdits[expr.id]
      if (editedRaw !== undefined && editedRaw !== expr.raw) {
        const recompiled = compileExpressionLine(editedRaw, { extraVars: sliderVarNames })
        if (recompiled) {
          list.push({ ...expr, raw: editedRaw, label: editedRaw.trim(), kind: recompiled })
          continue
        }
      }
      list.push(expr)
    }
    for (const added of addedExprRaws) {
      const compiled = compileExpressionLine(added.raw, { extraVars: sliderVarNames })
      if (compiled) {
        list.push({
          id: added.id,
          raw: added.raw,
          label: added.raw.trim(),
          color: added.color,
          kind: compiled,
        })
      }
    }
    return list
  }, [spec.expressions, removedIds, exprEdits, addedExprRaws, sliderVarNames])

  // Compute calculus key features for current viewport & active parameters
  const keyFeatures = useMemo(
    () => detectKeyFeatures(effectiveExpressions, viewport, sliderVars, hiddenIds),
    [effectiveExpressions, viewport, sliderVars, hiddenIds],
  )

  // Compute numerical integrals for display strip
  const computedIntegrals = useMemo(
    () =>
      spec.integrals.map(reg => {
        const value = simpsonIntegral(
          x => {
            const y1 = reg.fn({ ...sliderVars, x })
            const y2 = reg.fn2 ? reg.fn2({ ...sliderVars, x }) : 0
            return y1 - y2
          },
          reg.from,
          reg.to,
        )
        return { ...reg, value }
      }),
    [spec.integrals, sliderVars],
  )

  // Live curve/feature snapping
  const hoveredSnap = useMemo<SnappedSample | null>(() => {
    if (!hoverPointerPx || canvasSize.width <= 0 || canvasSize.height <= 0) return null
    const eff = computeEffectiveViewport(viewport, canvasSize.width, canvasSize.height, equalAspect)
    return findNearestSnap(
      hoverPointerPx,
      canvasSize.width,
      canvasSize.height,
      eff,
      effectiveExpressions,
      sliderVars,
      hiddenIds,
      keyFeatures,
      showFeatures,
      spec.points,
    )
  }, [
    hoverPointerPx,
    canvasSize,
    viewport,
    equalAspect,
    effectiveExpressions,
    sliderVars,
    hiddenIds,
    keyFeatures,
    showFeatures,
    spec.points,
  ])

  const activeSnap = hoveredSnap ?? pinnedSample

  // Animate playing parameter slider smoothly via RAF
  useEffect(() => {
    if (!playingSlider) return
    const target = activeSliders.find(s => s.name === playingSlider)
    if (!target) return
    let rafId = 0
    let lastTs = performance.now()
    let direction = 1
    let current = target.value

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000)
      lastTs = now
      const span = target.max - target.min
      current += direction * span * 0.22 * dt
      if (current >= target.max) {
        current = target.max
        direction = -1
      } else if (current <= target.min) {
        current = target.min
        direction = 1
      }
      const snappedVal = Math.round(current / target.step) * target.step
      setSliderOverrides(prev => ({
        ...prev,
        [target.name]: Number(snappedVal.toFixed(4)),
      }))
      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
    // Intentionally depend only on playingSlider so RAF preserves smooth bounce direction
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playingSlider])

  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || view !== 'graph') return
    drawMathPlot(canvas, {
      spec,
      expressions: effectiveExpressions,
      viewport,
      vars: sliderVars,
      hiddenIds,
      polarGrid,
      equalAspect,
      features: keyFeatures,
      showFeatures,
      showTangent,
      hoverWorld,
      snapped: activeSnap,
      dark,
    })
  }, [
    spec,
    effectiveExpressions,
    viewport,
    sliderVars,
    hiddenIds,
    polarGrid,
    equalAspect,
    keyFeatures,
    showFeatures,
    showTangent,
    hoverWorld,
    activeSnap,
    dark,
    view,
  ])

  useEffect(() => {
    redraw()
  }, [redraw])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(entries => {
      const entry = entries[0]
      if (entry) {
        const w = Math.max(1, Math.round(entry.contentRect.width))
        const h = Math.max(1, Math.round(entry.contentRect.height))
        setCanvasSize(prev => (prev.width === w && prev.height === h ? prev : { width: w, height: h }))
      }
      redraw()
    })
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [redraw])

  const zoom = (factor: number, centerWorld?: { x: number; y: number }) => {
    setViewportOverride(prev => {
      const vp = prev ?? initialViewport
      const cx = centerWorld?.x ?? (vp.xMin + vp.xMax) / 2
      const cy = centerWorld?.y ?? (vp.yMin + vp.yMax) / 2
      return {
        xMin: cx - (cx - vp.xMin) * factor,
        xMax: cx + (vp.xMax - cx) * factor,
        yMin: cy - (cy - vp.yMin) * factor,
        yMax: cy + (vp.yMax - cy) * factor,
      }
    })
  }

  const pointerToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const vp = computeEffectiveViewport(viewport, rect.width, rect.height, equalAspect)
    const x = vp.xMin + ((clientX - rect.left) / rect.width) * (vp.xMax - vp.xMin)
    const y = vp.yMax - ((clientY - rect.top) / rect.height) * (vp.yMax - vp.yMin)
    return { x, y, px: clientX - rect.left, py: clientY - rect.top }
  }

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { startX: e.clientX, startY: e.clientY, startVp: viewport, moved: false }
    setDragging(true)
  }

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    if (dragRef.current && rect.width > 0 && rect.height > 0) {
      const { startX, startY, startVp } = dragRef.current
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 3) {
        dragRef.current.moved = true
      }
      const eff = computeEffectiveViewport(startVp, rect.width, rect.height, equalAspect)
      const dxWorld = -((e.clientX - startX) / rect.width) * (eff.xMax - eff.xMin)
      const dyWorld = ((e.clientY - startY) / rect.height) * (eff.yMax - eff.yMin)
      setViewportOverride({
        xMin: eff.xMin + dxWorld,
        xMax: eff.xMax + dxWorld,
        yMin: eff.yMin + dyWorld,
        yMax: eff.yMax + dyWorld,
      })
      return
    }
    const world = pointerToWorld(e.clientX, e.clientY)
    if (world) {
      setHoverWorld({ x: world.x, y: world.y })
      setHoverPointerPx({ x: world.px, y: world.py })
    }
  }

  const onPointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current) return
    const wasClick = !dragRef.current.moved
    dragRef.current = null
    setDragging(false)
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* already released */
    }
    if (wasClick) {
      setPinnedSample(prev => {
        if (hoveredSnap) {
          if (
            prev &&
            Math.abs(prev.x - hoveredSnap.x) < 1e-4 &&
            Math.abs(prev.y - hoveredSnap.y) < 1e-4
          ) {
            return null
          }
          return hoveredSnap
        }
        return null
      })
    }
  }

  const onWheel = (e: WheelEvent<HTMLCanvasElement>) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    const center = pointerToWorld(e.clientX, e.clientY) ?? undefined
    zoom(e.deltaY > 0 ? 1.15 : 0.87, center)
  }

  const downloadPng = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const url = canvas.toDataURL('image/png')
    const a = document.createElement('a')
    a.href = url
    a.download = 'graph.png'
    a.click()
  }

  const downloadSvg = () => {
    const canvas = canvasRef.current
    const rect = canvas?.getBoundingClientRect()
    const width = Math.max(480, Math.round(rect?.width ?? 640))
    const height = Math.max(300, Math.round(rect?.height ?? 340))
    const svg = buildPlotSvg({
      width,
      height,
      spec,
      expressions: effectiveExpressions,
      viewport,
      vars: sliderVars,
      hiddenIds,
      polarGrid,
      equalAspect,
      dark,
    })
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'graph.svg'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const resetAll = () => {
    setViewportOverride(null)
    setPolarGridOverride(null)
    setEqualAspectOverride(null)
    setSliderOverrides({})
    setPlayingSlider(null)
    setPinnedSample(null)
  }

  const toggleExpr = (id: string) => {
    setHiddenIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleAddExpr = () => {
    const trimmed = newExprInput.trim()
    if (!trimmed) return
    const tempExtra = new Set(sliderVarNames)
    for (const p of extractMathParams(trimmed, tempExtra)) {
      tempExtra.add(p)
    }
    if (!compileExpressionLine(trimmed, { extraVars: tempExtra })) return
    const color = GRAPH_PALETTE[(effectiveExpressions.length + addedExprRaws.length) % GRAPH_PALETTE.length]!
    setAddedExprRaws(prev => [
      ...prev,
      { id: `user-${Date.now()}-${prev.length}`, raw: trimmed, color },
    ])
    setNewExprInput('')
  }

  const handleAddKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleAddExpr()
    }
  }

  const headerTitle = spec.title ?? effectiveExpressions[0]?.label ?? t('playground.graphPlot')
  const newExprValid = useMemo(() => {
    const trimmed = newExprInput.trim()
    if (!trimmed) return true
    const tempExtra = new Set(sliderVarNames)
    for (const p of extractMathParams(trimmed, tempExtra)) {
      tempExtra.add(p)
    }
    return compileExpressionLine(trimmed, { extraVars: tempExtra }) !== null
  }, [newExprInput, sliderVarNames])

  return (
    <div className="my-2 w-full overflow-hidden rounded-xl border bg-card text-card-foreground first:mt-0 last:mb-0" data-testid="graph-block">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5">
        <span className="min-w-0 truncate text-xs font-medium" title={headerTitle}>
          {headerTitle}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          {view === 'graph' && (
            <>
              <Button
                type="button"
                variant={showFeatures ? 'secondary' : 'ghost'}
                size="icon-sm"
                className="size-7"
                onClick={() => setShowFeatures(v => !v)}
                aria-pressed={showFeatures}
                aria-label={t('playground.graphFeatures')}
                title={t('playground.graphFeatures')}
              >
                <Sparkles className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant={showTangent ? 'secondary' : 'ghost'}
                size="icon-sm"
                className="size-7"
                onClick={() => setShowTangent(v => !v)}
                aria-pressed={showTangent}
                aria-label={t('playground.graphTangent')}
                title={t('playground.graphTangent')}
              >
                <Crosshair className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant={polarGrid ? 'secondary' : 'ghost'}
                size="icon-sm"
                className="size-7"
                onClick={() => setPolarGridOverride(!polarGrid)}
                aria-pressed={polarGrid}
                aria-label={t('playground.graphPolarGrid')}
                title={t('playground.graphPolarGrid')}
              >
                <Compass className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant={equalAspect ? 'secondary' : 'ghost'}
                size="icon-sm"
                className="size-7"
                onClick={() => setEqualAspectOverride(!equalAspect)}
                aria-pressed={equalAspect}
                aria-label={t('playground.graphEqualAspect')}
                title={t('playground.graphEqualAspect')}
              >
                <SquareEqual className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant={editorOpen ? 'secondary' : 'ghost'}
                size="icon-sm"
                className="size-7"
                onClick={() => setEditorOpen(v => !v)}
                aria-pressed={editorOpen}
                aria-label={t('playground.graphEditExprs')}
                title={t('playground.graphEditExprs')}
              >
                <SlidersHorizontal className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="size-7"
                onClick={() => zoom(0.75)}
                aria-label={t('playground.graphZoomIn')}
                title={t('playground.graphZoomIn')}
              >
                <ZoomIn className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="size-7"
                onClick={() => zoom(1.333)}
                aria-label={t('playground.graphZoomOut')}
                title={t('playground.graphZoomOut')}
              >
                <ZoomOut className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="size-7"
                onClick={resetAll}
                aria-label={t('playground.graphReset')}
                title={t('playground.graphReset')}
              >
                <RotateCcw className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="size-7"
                onClick={downloadPng}
                aria-label={t('playground.graphDownloadPng')}
                title={t('playground.graphDownloadPng')}
              >
                <Download className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="size-7"
                onClick={downloadSvg}
                aria-label={t('playground.graphDownloadSvg')}
                title={t('playground.graphDownloadSvg')}
              >
                <FileCode2 className="size-3.5" />
              </Button>
            </>
          )}
          <CopyButton text={code} label={t('common.copy')} className="size-7 border-0 bg-transparent" />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="size-7"
            onClick={onToggleView}
            aria-label={view === 'graph' ? t('playground.graphViewCode') : t('playground.graphViewGraph')}
            title={view === 'graph' ? t('playground.graphViewCode') : t('playground.graphViewGraph')}
          >
            {view === 'graph' ? <Code2 className="size-3.5" /> : <LineChartIcon className="size-3.5" />}
          </Button>
        </div>
      </div>

      {view === 'graph' ? (
        <>
          <div className="relative aspect-[2/1] min-h-[340px] w-full select-none">
            <canvas
              ref={canvasRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onPointerLeave={() => {
                if (!dragRef.current) {
                  setHoverWorld(null)
                  setHoverPointerPx(null)
                }
              }}
              onWheel={onWheel}
              className={`absolute inset-0 block h-full w-full touch-none ${dragging ? 'cursor-grabbing' : hoveredSnap ? 'cursor-crosshair' : 'cursor-grab'}`}
            />
            {(activeSnap || hoverWorld) && (
              <div className="pointer-events-none absolute right-2.5 bottom-2 flex items-center gap-2 rounded-md border bg-background/90 px-2 py-1 font-mono text-[11px] tabular-nums text-foreground/90 shadow-xs backdrop-blur-xs">
                {activeSnap ? (
                  <>
                    <span
                      className="inline-block size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: activeSnap.color }}
                    />
                    <span>
                      ({formatCoord(activeSnap.x)}, {formatCoord(activeSnap.y)})
                    </span>
                    {activeSnap.featureKind && (
                      <span className="text-muted-foreground">{activeSnap.label}</span>
                    )}
                    {activeSnap.slope !== undefined && Number.isFinite(activeSnap.slope) && (
                      <span className="text-sky-600 dark:text-sky-400">
                        f&apos;={formatCoord(activeSnap.slope)}
                      </span>
                    )}
                    {activeSnap.polar && (
                      <span className="text-muted-foreground">
                        r={formatCoord(activeSnap.polar.r)} θ={formatCoord(activeSnap.polar.theta)}
                      </span>
                    )}
                    {activeSnap.t !== undefined && (
                      <span className="text-muted-foreground">t={formatCoord(activeSnap.t)}</span>
                    )}
                  </>
                ) : hoverWorld ? (
                  <span>
                    ({formatCoord(hoverWorld.x)}, {formatCoord(hoverWorld.y)})
                  </span>
                ) : null}
              </div>
            )}
          </div>

          {/* Interactive parameter sliders */}
          {activeSliders.length > 0 && (
            <div className="grid gap-1.5 border-t bg-muted/20 px-3 py-2 sm:grid-cols-2">
              {activeSliders.map(slider => {
                const isPlaying = playingSlider === slider.name
                return (
                  <div key={slider.name} className="flex items-center gap-2 text-xs">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="size-6 shrink-0"
                      onClick={() => setPlayingSlider(isPlaying ? null : slider.name)}
                      aria-label={isPlaying ? t('playground.graphPause') : t('playground.graphPlay')}
                      title={isPlaying ? t('playground.graphPause') : t('playground.graphPlay')}
                    >
                      {isPlaying ? <Pause className="size-3" /> : <Play className="size-3" />}
                    </Button>
                    <span className="w-16 shrink-0 truncate font-mono text-[11px] font-medium tabular-nums">
                      {slider.label ?? slider.name} = {formatCoord(slider.value)}
                    </span>
                    <input
                      type="range"
                      min={slider.min}
                      max={slider.max}
                      step={slider.step}
                      value={slider.value}
                      onChange={e => {
                        const nextVal = Number(e.target.value)
                        setSliderOverrides(prev => ({ ...prev, [slider.name]: nextVal }))
                      }}
                      aria-label={slider.label ?? slider.name}
                      className="h-1.5 min-w-0 flex-1 cursor-pointer accent-sky-600"
                    />
                  </div>
                )
              })}
            </div>
          )}

          {/* Live expression editor drawer */}
          {editorOpen && (
            <div className="space-y-1.5 border-t bg-muted/15 px-3 py-2 text-xs">
              {spec.expressions.map(expr => {
                if (removedIds.has(expr.id)) return null
                const val = exprEdits[expr.id] ?? expr.raw
                const valid = compileExpressionLine(val, { extraVars: sliderVarNames }) !== null
                return (
                  <div key={expr.id} className="flex items-center gap-1.5">
                    <span
                      className="inline-block size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: expr.color }}
                    />
                    <input
                      type="text"
                      value={val}
                      onChange={e => setExprEdits(prev => ({ ...prev, [expr.id]: e.target.value }))}
                      className={`h-7 min-w-0 flex-1 rounded-md border bg-background px-2 font-mono text-[11px] focus:outline-none focus:ring-1 ${
                        valid ? 'border-border focus:ring-sky-500' : 'border-destructive focus:ring-destructive'
                      }`}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => setRemovedIds(prev => new Set([...prev, expr.id]))}
                      aria-label={t('playground.graphRemoveExpr')}
                      title={t('playground.graphRemoveExpr')}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                )
              })}
              {addedExprRaws.map(added => {
                const valid = compileExpressionLine(added.raw, { extraVars: sliderVarNames }) !== null
                return (
                  <div key={added.id} className="flex items-center gap-1.5">
                    <span
                      className="inline-block size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: added.color }}
                    />
                    <input
                      type="text"
                      value={added.raw}
                      onChange={e =>
                        setAddedExprRaws(prev =>
                          prev.map(row => (row.id === added.id ? { ...row, raw: e.target.value } : row)),
                        )
                      }
                      className={`h-7 min-w-0 flex-1 rounded-md border bg-background px-2 font-mono text-[11px] focus:outline-none focus:ring-1 ${
                        valid ? 'border-border focus:ring-sky-500' : 'border-destructive focus:ring-destructive'
                      }`}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => setAddedExprRaws(prev => prev.filter(r => r.id !== added.id))}
                      aria-label={t('playground.graphRemoveExpr')}
                      title={t('playground.graphRemoveExpr')}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                )
              })}
              <div className="flex items-center gap-1.5 pt-0.5">
                <input
                  type="text"
                  value={newExprInput}
                  onChange={e => setNewExprInput(e.target.value)}
                  onKeyDown={handleAddKeyDown}
                  placeholder={t('playground.graphExprPlaceholder')}
                  className={`h-7 min-w-0 flex-1 rounded-md border bg-background px-2 font-mono text-[11px] focus:outline-none focus:ring-1 ${
                    newExprValid ? 'border-border focus:ring-sky-500' : 'border-destructive focus:ring-destructive'
                  }`}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 shrink-0 gap-1 px-2 text-xs whitespace-nowrap"
                  onClick={handleAddExpr}
                  disabled={!newExprInput.trim() || !newExprValid}
                >
                  <Plus className="size-3.5" />
                  <span>{t('playground.graphAddExpr')}</span>
                </Button>
              </div>
            </div>
          )}

          {/* Legend */}
          {(effectiveExpressions.length > 0 || spec.slopeField || spec.vectorField) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-3 py-2 text-xs">
              {effectiveExpressions.map((expr: MathExpression) => {
                const hidden = hiddenIds.has(expr.id)
                return (
                  <button
                    key={expr.id}
                    type="button"
                    onClick={() => toggleExpr(expr.id)}
                    aria-pressed={!hidden}
                    title={t('playground.graphLegendHint')}
                    className={`inline-flex items-center gap-1.5 font-mono transition-opacity ${
                      hidden ? 'opacity-40 line-through' : 'hover:opacity-80'
                    }`}
                  >
                    <span
                      className="inline-block h-0.5 w-3.5 shrink-0 rounded-full"
                      style={{ backgroundColor: expr.color }}
                    />
                    <span>{expr.label}</span>
                  </button>
                )
              })}
              {spec.slopeField && (
                <span className="inline-flex items-center gap-1.5 font-mono text-muted-foreground">
                  <span className="inline-block h-0.5 w-3.5 shrink-0 rounded-full bg-slate-400" />
                  {spec.slopeField.label}
                </span>
              )}
              {spec.vectorField && (
                <span className="inline-flex items-center gap-1.5 font-mono text-muted-foreground">
                  <span className="inline-block h-0.5 w-3.5 shrink-0 rounded-full bg-sky-500" />
                  {spec.vectorField.label}
                </span>
              )}
            </div>
          )}

          {/* Definite integral numerical summary */}
          {computedIntegrals.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t bg-muted/20 px-3 py-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
              {computedIntegrals.map(reg => (
                <span key={reg.id} className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block size-2 shrink-0 rounded-xs"
                    style={{ backgroundColor: reg.color }}
                  />
                  <span>
                    {reg.label} ≈ {formatCoord(reg.value)}
                  </span>
                </span>
              ))}
            </div>
          )}
        </>
      ) : (
        <pre className="overflow-x-auto bg-background/60 p-3">
          <CodeBlock code={code} language="graph" />
        </pre>
      )}
    </div>
  )
}

function DataChartView({
  spec,
  code,
  view,
  onToggleView,
}: {
  spec: DataChartSpec
  code: string
  view: 'graph' | 'code'
  onToggleView: () => void
}) {
  const { t } = useI18n()
  const dark = useIsDark()
  const headerTitle = spec.title ?? t('playground.graphPlot')
  const tooltipStyle = useMemo(
    () => ({
      backgroundColor: dark ? '#1f1f1f' : '#ffffff',
      borderColor: dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)',
      borderRadius: '8px',
      fontSize: '12px',
      color: dark ? '#f4f4f5' : '#18181b',
    }),
    [dark],
  )

  return (
    <div className="my-2 w-full overflow-hidden rounded-xl border bg-card text-card-foreground first:mt-0 last:mb-0" data-testid="graph-block">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-1.5">
        <span className="min-w-0 truncate text-xs font-medium" title={headerTitle}>
          {headerTitle}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          <CopyButton text={code} label={t('common.copy')} className="size-7 border-0 bg-transparent" />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="size-7"
            onClick={onToggleView}
            aria-label={view === 'graph' ? t('playground.graphViewCode') : t('playground.graphViewGraph')}
            title={view === 'graph' ? t('playground.graphViewCode') : t('playground.graphViewGraph')}
          >
            {view === 'graph' ? <Code2 className="size-3.5" /> : <LineChartIcon className="size-3.5" />}
          </Button>
        </div>
      </div>

      {view === 'graph' ? (
        <div className="relative aspect-[2.3/1] min-h-[290px] w-full">
          <div className="absolute inset-0 p-3">
            <ResponsiveContainer width="100%" height="100%">
            {spec.chartType === 'bar' ? (
              <BarChart data={spec.data}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                <XAxis dataKey={spec.xKey} tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tooltipStyle} />
                {spec.series.length > 1 && <Legend />}
                {spec.series.map(s => (
                  <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} />
                ))}
              </BarChart>
            ) : spec.chartType === 'area' ? (
              <AreaChart data={spec.data}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                <XAxis dataKey={spec.xKey} tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tooltipStyle} />
                {spec.series.length > 1 && <Legend />}
                {spec.series.map(s => (
                  <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} fill={s.color} fillOpacity={0.18} />
                ))}
              </AreaChart>
            ) : spec.chartType === 'scatter' ? (
              <ScatterChart>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                <XAxis dataKey={spec.xKey} name={spec.xKey} type="number" tick={{ fontSize: 11 }} />
                <YAxis type="number" tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tooltipStyle} />
                {spec.series.length > 1 && <Legend />}
                {spec.series.map(s => {
                  const seriesData = spec.data
                    .filter(row => Number.isFinite(Number(row[spec.xKey])) && Number.isFinite(Number(row[s.key])))
                    .map(row => ({
                      ...row,
                      [spec.xKey]: Number(row[spec.xKey]),
                      y: Number(row[s.key]),
                    }))
                  return (
                    <Scatter
                      key={s.key}
                      name={s.label}
                      data={seriesData}
                      dataKey="y"
                      fill={s.color}
                    />
                  )
                })}
              </ScatterChart>
            ) : (
              <LineChart data={spec.data}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                <XAxis dataKey={spec.xKey} tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tooltipStyle} />
                {spec.series.length > 1 && <Legend />}
                {spec.series.map(s => (
                  <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={spec.data.length <= 25} />
                ))}
              </LineChart>
            )}
            </ResponsiveContainer>
          </div>
        </div>
      ) : (
        <pre className="overflow-x-auto bg-background/60 p-3">
          <CodeBlock code={code} language="chart" />
        </pre>
      )}
    </div>
  )
}

export function GraphBlock({ code, language }: { code: string; language?: string | null }) {
  const [view, setView] = useState<'graph' | 'code'>('graph')
  const spec = useMemo(() => parseGraphSpec(code), [code])

  if (!spec) {
    return (
      <pre className="group relative my-2 overflow-x-auto rounded-lg border bg-background/60 p-3 first:mt-0 last:mb-0">
        <CopyButton
          text={code}
          label="Copy code"
          className="absolute right-2 top-2 size-7 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
        />
        <CodeBlock code={code} language={language} />
      </pre>
    )
  }

  if (spec.kind === 'chart') {
    return (
      <DataChartView
        spec={spec}
        code={code}
        view={view}
        onToggleView={() => setView(v => (v === 'graph' ? 'code' : 'graph'))}
      />
    )
  }

  return (
    <MathPlotView
      spec={spec}
      code={code}
      view={view}
      onToggleView={() => setView(v => (v === 'graph' ? 'code' : 'graph'))}
    />
  )
}
