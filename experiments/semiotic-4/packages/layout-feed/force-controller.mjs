import { liveLayout } from "./live-layout.mjs"

// The authored layout supplies initial coordinates. A bounded run relaxes
// springs and repels nearby nodes without modifying source records or pins.
export function forceController(container, config, read, render, blocked) {
  if (!config || (config !== true && (typeof config !== "object" || Array.isArray(config) ||
      Object.keys(config).some(k => !["paused", "iterations", "distance", "repulsion", "strength"].includes(k)))))
    throw TypeError("Invalid network simulation")
  const { paused = false, iterations = 120, distance = 70, repulsion = 450, strength = .08 } = config
  if (typeof paused !== "boolean" || !Number.isSafeInteger(iterations) || iterations < 1 || iterations > 1000 ||
      !Number.isFinite(distance) || distance <= 0 || distance > 16384 ||
      !Number.isFinite(repulsion) || repulsion < 0 || repulsion > 1e5 ||
      !Number.isFinite(strength) || strength < 0 || strength > 1) throw RangeError("Invalid force simulation settings")
  let iteration = 0, velocity = new Map(), error
  const clock = liveLayout(container, "simulation", paused, () => {
    try { step() } catch (reason) { error = reason; return false }
    return iteration < iterations
  }, blocked, { finished: () => iteration === iterations, restart })

  function step(count = 1) {
    clock.active()
    if (!Number.isInteger(count) || count < 1 || count > iterations) throw RangeError("Step exceeds iteration budget")
    const { nodes, edges, plot, pins } = read()
    const bodies = [...nodes.values()].map(({ id, x, y }) => ({
      id, x, y, fixed: pins.has(id), vx: velocity.get(id)?.vx ?? 0, vy: velocity.get(id)?.vy ?? 0
    }))
    const lookup = new Map(bodies.map(b => [b.id, b]))
    const end = Math.min(iterations, iteration + count)
    if (end === iteration) return iteration
    for (let i = iteration; i < end; i++) {
      const heat = (iterations - i) / iterations
      function pair(a, b, spring) {
        if (a === b) return
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy)
        const force = heat * (spring ? strength * (d - distance) : -repulsion / Math.max(16, d * d))
        const fx = force * (d ? dx / d : 1), fy = force * (d ? dy / d : 0)
        a.vx += fx
        a.vy += fy
        b.vx -= fx
        b.vy -= fy
      }
      for (let j = 0; j < bodies.length; j++) for (let k = 0; k < j; k++) pair(bodies[k], bodies[j], false)
      for (const edge of edges) pair(lookup.get(edge.source.id), lookup.get(edge.target.id), true)
      for (const b of bodies) {
        if (b.fixed) { b.vx = b.vy = 0; continue }
        const clamp = (n, size) => Math.max(Math.min(8, size / 2), Math.min(Math.max(size - 8, size / 2), n))
        const damp = v => Math.max(-12, Math.min(12, v * .72))
        b.vx = damp(b.vx)
        b.vy = damp(b.vy)
        b.x = clamp(b.x + b.vx, plot.width)
        b.y = clamp(b.y + b.vy, plot.height)
      }
    }
    render(new Map(bodies.map(({ id, x, y }) => [id, { x, y }])))
    iteration = end
    velocity = lookup
    if (iteration === iterations) clock.setPaused(true)
    return iteration
  }
  function reset() {
    iteration = 0
    velocity.clear()
    error = undefined
    clock.sync()
  }
  function restart() {
    clock.active()
    reset()
    clock.setPaused(false)
  }
  return {
    dispose: clock.dispose, reset,
    handle: {
      step, setPaused: clock.setPaused,
      get paused() { return clock.paused },
      get iteration() { return iteration },
      get error() { return error },
      restart
    }
  }
}
