import { interior, type Tile } from "./interior.js"
import { bitmapLimits, canvasLook } from "./scatter-canvas.js"
import type { ResolvedTheme } from "./theme.js"

interface Box {
  x: number
  y: number
  width: number
  height: number
}
interface RectMark extends Box {
  id: string
  fill: string
  radius?: number
  paint?: {
    state?: string
    tile?: Tile
    tileOpacity?: number
    stroke?: string
    strokeWidth?: number
    dash?: string
    fillOpacity?: number
    strokeOpacity?: number
  }
  texture?(context: CanvasRenderingContext2D, box: Box): void
}
interface Sample extends Box {
  fillRgb?: [number, number, number]
  id: string
  reveal: number
  opacity: number
  exiting: boolean
}
interface Motion {
  marks: readonly Sample[]
  opacity: number
}
type Ink = (context: CanvasRenderingContext2D) => void
type Labels = (context: CanvasRenderingContext2D, undimmedId: string | null) => void

export function hasRectFill(mark: RectMark) {
  return (mark.fill !== "none" && mark.paint?.fillOpacity !== 0) || !!mark.texture || !!mark.paint?.tile
}

export function hasRectStroke(mark: RectMark) {
  const paint = mark.paint
  return !!paint?.stroke && paint.stroke !== "none" && paint.strokeOpacity !== 0 && paint.strokeWidth !== 0
}

/** SVG provides the axes and coordinate system. The bitmap owns every data mark. */
export function rectCanvas(doc: Document, owns?: (mark: RectMark, x: number, y: number) => boolean) {
  const canvas = doc.createElement("canvas")
  const context = canvas.getContext("2d")
  if (!context) return
  const ctx = context
  canvas.setAttribute("aria-hidden", "true")
  canvas.style.cssText = "display:block;position:absolute;left:0;top:0;width:100%;height:100%"
  let bounds: Box = { x: 0, y: 0, width: 1, height: 1 }
  let marks: readonly RectMark[] = []
  let indexed = new Map<string, RectMark>()
  let samples = new Map<string, Sample>()
  let motion: Motion | undefined
  let overlay: Ink | undefined
  let underlay: Ink | undefined
  let labels: Labels | undefined
  let corner = 0
  let look = canvasLook()
  let cursor: string | null = null
  let chosen: string | null = null
  // How much of every other mark stays when one is selected.
  let kept = 0.35
  // The reader's own ink, while the system forces its colors on the page.
  let system: { highlight: string } | undefined

  function visible(id: string, includeStroke = true) {
    const mark = indexed.get(id)
    if (!mark) return
    const sample = samples.get(id)
    const box = sample ?? mark
    if (box.width <= 0 || box.height <= 0 || (sample?.opacity ?? 1) * (motion?.opacity ?? 1) <= 0) return
    const stroke = includeStroke && mark.paint?.stroke
    const edge =
      stroke && stroke !== "none" && mark.paint?.strokeOpacity !== 0
        ? (mark.paint?.strokeWidth ?? 1) / 2
        : 0
    const reveal = sample?.reveal ?? 1
    if (reveal <= 0) return
    const left = Math.max(bounds.x, box.x - edge),
      top = Math.max(bounds.y, box.y - edge)
    const right = Math.min(bounds.x + bounds.width, box.x - edge + (box.width + 2 * edge) * reveal)
    const bottom = Math.min(bounds.y + bounds.height, box.y + box.height + edge)
    if (right > left && bottom > top)
      return { x: left, y: top, width: right - left, height: bottom - top }
  }

  let pendingPulse = 1
  function visibleFill(mark: RectMark) {
    const rgb = samples.get(mark.id)?.fillRgb
    return rgb ? "rgb(" + rgb.join(" ") + ")" : mark.fill
  }
  function paintMark(mark: RectMark) {
    const sample = samples.get(mark.id)
    const box = sample ?? mark
    if (box.width <= 0 || box.height <= 0 || sample?.opacity === 0 || sample?.reveal === 0) return
    const alpha = (sample?.opacity ?? 1) * (motion?.opacity ?? 1)
    const paint = mark.paint
    ctx.save()
    if (sample && sample.reveal < 1) {
      const shown = visible(mark.id)
      if (!shown) {
        ctx.restore()
        return
      }
      ctx.beginPath()
      ctx.rect(shown.x, shown.y, shown.width, shown.height)
      ctx.clip()
    }
    ctx.beginPath()
    const radius = mark.radius ?? corner
    if (radius)
      ctx.roundRect(
        box.x,
        box.y,
        box.width,
        box.height,
        Math.min(radius, box.width / 2, box.height / 2)
      )
    else ctx.rect(box.x, box.y, box.width, box.height)
    const pulse = paint?.state === "pending" ? pendingPulse : 1
    if (mark.fill !== "none") {
      interior(ctx, visibleFill(mark), paint, alpha * (paint?.tile ? (paint.tileOpacity ?? 1) * pulse : 1), 1, { top: box.y, height: box.height })
      ctx.fill()
    }
    if (paint?.stroke && paint.stroke !== "none" && paint.strokeWidth !== 0) {
      ctx.globalAlpha = alpha * (paint.strokeOpacity ?? 1)
      ctx.strokeStyle = paint.stroke
      ctx.lineWidth = paint.strokeWidth ?? 1
      if (paint.dash) ctx.setLineDash(paint.dash.split(/[ ,]+/).filter(Boolean).map(Number))
      ctx.stroke()
    }
    if (mark.texture) {
      ctx.globalAlpha = alpha * pulse
      mark.texture(ctx, box)
    }
    ctx.restore()
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const sx = canvas.width / bounds.width,
      sy = canvas.height / bounds.height
    ctx.setTransform(sx, 0, 0, sy, -bounds.x * sx, -bounds.y * sy)
    ctx.save()
    ctx.globalAlpha = motion?.opacity ?? 1
    underlay?.(ctx)
    for (const mark of marks) paintMark(mark)
    if (motion) {
      ctx.fillStyle = "#267582"
      for (const sample of motion.marks)
        if (sample.exiting) {
          ctx.globalAlpha = sample.opacity * motion.opacity
          ctx.fillRect(sample.x, sample.y, sample.width * sample.reveal, sample.height)
        }
      ctx.globalAlpha = motion.opacity
      overlay?.(ctx)
    }
    ctx.globalAlpha = 1
    const ring = system?.highlight ?? look.selection.color
    const picked = chosen === null ? undefined : visible(chosen)
    if (picked) {
      // Every other mark steps back by the same share, whatever is behind the chart.
      ctx.save()
      ctx.globalCompositeOperation = "destination-out"
      ctx.globalAlpha = 1 - kept
      ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height)
      ctx.restore()
      paintMark(indexed.get(chosen!)!)
      ctx.globalAlpha = 1
    }
    labels?.(ctx, picked && kept < 1 ? chosen : null)
    if (picked) {
      ctx.strokeStyle = ring
      ctx.lineWidth = Math.max(2, look.selection.width) + 1
      ctx.strokeRect(picked.x, picked.y, picked.width, picked.height)
    }
    const active = cursor === null || cursor === chosen ? undefined : visible(cursor)
    if (active) {
      ctx.strokeStyle = ring
      ctx.lineWidth = Math.max(1, look.selection.width)
      ctx.strokeRect(active.x, active.y, active.width, active.height)
    }
    ctx.restore()
  }
  return {
    canvas,
    visible,
    visibleFill,
    draw,
    setBounds(box: Box) {
      bounds = box
    },
    hasTexture(id: string) {
      const mark = indexed.get(id)
      return !!(mark?.texture || mark?.paint?.tile)
    },
    setMarks(next: readonly RectMark[]) {
      marks = next
      indexed = new Map(next.map((mark) => [mark.id, mark]))
      samples.clear()
      motion = undefined
      overlay = undefined
    },
    setDecoration(below?: Ink, above?: Labels) {
      underlay = below
      labels = above
    },
    setTheme(theme?: ResolvedTheme) {
      corner = theme?.marks.bar.cornerRadius ?? 0
      look = canvasLook(theme)
      kept = theme?.selection.opacity ?? 0.35
    },
    /** Draw the cursor and the selection in the reader's own highlight color, or in the look's again. */
    setSystem(ink?: { highlight: string }) {
      system = ink
      draw()
    },
    /** Mark one rectangle as selected, or none. The others step back while one is. */
    choose(id: string | null) {
      if (id !== chosen) {
        chosen = id
        draw()
      }
    },
    sample(next?: Motion, cues?: Ink, pulse = 1) {
      pendingPulse = pulse
      motion = next
      samples = new Map(next?.marks.map((mark) => [mark.id, mark]))
      overlay = cues
      draw()
    },
    resize() {
      const box = canvas.getBoundingClientRect()
      const dpr = doc.defaultView!.devicePixelRatio || 1
      const w = Math.max(1, Math.round(box.width * dpr)),
        h = Math.max(1, Math.round(box.height * dpr))
      const scale = Math.min(
        1,
        bitmapLimits.dimension / Math.max(w, h),
        Math.sqrt(bitmapLimits.pixels / (w * h))
      )
      const width = Math.max(1, Math.floor(w * scale)),
        height = Math.max(1, Math.floor(h * scale))
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      draw()
    },
    select(id: string | null) {
      if (id !== cursor) {
        cursor = id
        draw()
      }
    },
    hit(clientX: number, clientY: number) {
      const rect = canvas.getBoundingClientRect()
      if (
        !rect.width ||
        !rect.height ||
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      )
        return null
      const x = bounds.x + ((clientX - rect.left) * bounds.width) / rect.width
      const y = bounds.y + ((clientY - rect.top) * bounds.height) / rect.height
      for (let i = marks.length - 1; i >= 0; i--) {
        const b = visible(marks[i].id)
        if (!b || x < b.x || x > b.x + b.width || y < b.y || y > b.y + b.height) continue
        const mark = marks[i],
          paint = mark.paint
        if (owns && !owns(mark, x, y)) continue
        const filled = hasRectFill(mark)
        const stroked = hasRectStroke(mark)
        if (!filled && !stroked) continue
        const box = samples.get(mark.id) ?? mark
        if (
          filled &&
          !mark.radius &&
          x >= box.x &&
          x <= box.x + box.width &&
          y >= box.y &&
          y <= box.y + box.height
        )
          return mark.id
        const path = new doc.defaultView!.Path2D()
        path.roundRect(
          box.x,
          box.y,
          box.width,
          box.height,
          Math.min(mark.radius ?? 0, box.width / 2, box.height / 2)
        )
        ctx.save()
        ctx.resetTransform()
        ctx.lineWidth = paint?.strokeWidth ?? 1
        ctx.setLineDash(paint?.dash?.split(/[ ,]+/).filter(Boolean).map(Number) ?? [])
        const hit =
          (filled && ctx.isPointInPath(path, x, y)) || (stroked && ctx.isPointInStroke(path, x, y))
        ctx.restore()
        if (hit) return mark.id
      }
      // A partition cannot borrow a neighbouring cell's pointer position.
      if (owns) return null
      // Integer pointer coordinates can straddle a painted subpixel bar.
      // Prefer any exact hit before testing the nearest CSS pixel.
      const px = bounds.width / rect.width,
        py = bounds.height / rect.height
      for (let i = marks.length - 1; i >= 0; i--) {
        const b = visible(marks[i].id)
        const mark = marks[i],
          paint = mark.paint
        if (!b || (b.width >= px && b.height >= py) || mark.fill === "none" || paint?.fillOpacity === 0)
          continue
        const dx = b.width < px ? px : 0,
          dy = b.height < py ? py : 0
        if (x >= b.x - dx && x <= b.x + b.width + dx && y >= b.y - dy && y <= b.y + b.height + dy)
          return marks[i].id
      }
      return null
    },
    box(id: string) {
      const b = visible(id)
      if (!b) return
      const rect = canvas.getBoundingClientRect()
      const sx = rect.width / bounds.width,
        sy = rect.height / bounds.height
      return {
        left: rect.left + (b.x - bounds.x) * sx,
        top: rect.top + (b.y - bounds.y) * sy,
        width: b.width * sx,
        bottom: rect.top + (b.y + b.height - bounds.y) * sy
      }
    }
  }
}
