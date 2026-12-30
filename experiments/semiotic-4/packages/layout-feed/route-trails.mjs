import { paintAnimationOverlay } from "@semiotic-experiment/host-core/animation.js"

// Trace backwards from a particle along its own projected piece. A previous
// screen position would leave a streak during pan or across the date line.
function tail(ctx, points, { x, y }, length) {
  let nearest = Infinity, at
  for (let i = 1; i < points.length; i++) {
    const [u, v] = points[i - 1]
    const dx = points[i][0] - u, dy = points[i][1] - v
    if (!dx && !dy) continue
    const t = Math.max(0, Math.min(1, ((x - u) * dx + (y - v) * dy) / (dx * dx + dy * dy)))
    const distance = (x - u - t * dx) ** 2 + (y - v - t * dy) ** 2
    if (distance < nearest) { at = i - 1; nearest = distance }
  }
  if (nearest > 1) return
  ctx.beginPath()
  ctx.moveTo(x, y)
  for (let i = at; i >= 0 && length > 0; i--) {
    const [u, v] = points[i], d = Math.hypot(x - u, y - v)
    if (d > length) ctx.lineTo(x + (u - x) * length / d, y + (v - y) * length / d)
    else ctx.lineTo(u, v)
    length -= d
    x = u
    y = v
  }
  ctx.stroke()
}

export function routeTrails(spec) {
  const paths = new Map(), directions = new Set()
  let frame
  return {
    bind(marks, target) {
      paths.clear()
      directions.clear()
      frame = undefined
      if (!spec.flow) return
      const routes = new Map((target.scene.data?.lines ?? target.data ?? []).map(row => [row.id, row]))
      for (const { mark } of target.items) {
        if (mark.role !== "route" || mark.points.length < 2) continue
        const group = mark.id ?? mark.key[0]
        const route = routes.get(group)
        const id = "route/" + paths.size
        const path = mark.points
        paths.set(id, mark)
        const source = route?.source ?? route?.from
        const destination = route?.target ?? route?.to
        marks.push({ id, group, kind: "path", x: path[0][0], y: path[0][1], path,
          value: route?.value ?? 1, sourceGroup: typeof source === "string" ? source : group,
          targetGroup: typeof destination === "string" ? destination : group })
      }
    },
    sample(next) {
      frame = next
      directions.clear()
      for (const p of next.particles) if (p.stationary) directions.add(paths.get(p.id))
    },
    hasDirection(mark) { return directions.has(mark) },
    paint(ctx, look) {
      if (!frame?.particles.length) return
      const { radius = 2, opacity = .7, color = look.ink("text", "#16323d") } = spec.flow
      ctx.save()
      ctx.lineWidth = radius * 1.5
      ctx.lineCap = "round"
      ctx.globalAlpha = opacity * .55
      for (const p of frame.particles) {
        if (p.stationary || !paths.has(p.id)) continue
        ctx.strokeStyle = frame.flowColors?.get(p.id) ?? color
        tail(ctx, paths.get(p.id).points, p, 8 * radius)
      }
      ctx.restore()
      paintAnimationOverlay(ctx, frame, spec, color)
    }
  }
}
