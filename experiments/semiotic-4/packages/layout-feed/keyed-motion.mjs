import { attachAnimation } from "@semiotic-experiment/host-core/animation.js"

// All vertices of a boundary need the same clock. Per-vertex staggering
// could split a shared boundary or fold a band over itself.
export function validateMotion(spec, flow = false) {
  if (spec === true) return
  if (!spec || typeof spec !== "object" || Array.isArray(spec) ||
      Object.keys(spec).some(key => !(flow && key === "flow") && !["transition", "texture", "stale"].includes(key)) || !Object.keys(spec).length)
    throw TypeError("Expected animation channels transition, texture or stale")
  const t = spec.transition
  if (t === undefined || typeof t === "boolean") return
  if (!t || typeof t !== "object" || Array.isArray(t) ||
      Object.keys(t).some(key => !["durationMs", "delayMs", "easing", "enter", "exit"].includes(key)) ||
      [t.enter, t.exit].some(value => value !== undefined && value !== "fade" && value !== "none"))
    throw TypeError("Solver transitions take durationMs, delayMs, easing and fade or none for enter and exit")
}

// The player already schedules transitions, freshness and reduced motion.
// A single clock drives all patterned interiors, even for compound paths.
export function surfaceMotion(spec) {
  let tiles = []
  const { texture, stale } = spec
  return {
    bind(marks, look) {
      if (!texture || !marks.length) return
      tiles = (look?.patterns ?? []).filter(style => texture.when !== "pending" || style.state === "pending")
        .map(style => style.tile)
      // Host-rendered paths share one pulse. Do not assign a synthetic
      // data state to the first vertex or report an extra observation.
      for (const mark of marks) mark.textureActive = false
      marks[0].textureActive = tiles.length > 0
    },
    sample(frame, surfaces) {
      if (stale) for (const surface of surfaces) surface.style.opacity = frame.opacity === 1 ? "" : String(frame.opacity)
      if (frame.texture != null) {
        const opacity = 1 - (texture.amount ?? .25) + frame.texture
        for (const tile of tiles) tile.pulse = opacity
      }
    }
  }
}

// One stable track for each mark. All of its vertices enter, move and
// retire together. A new shape with the same source ID gets its own track.
export function keyedMotion(container, spec, source, draw, resume, { key: identity, project, interpolate, render, routes }) {
  validateMotion(spec, routes !== undefined)
  const paint = surfaceMotion(spec)
  const retiring = new Map()
  let tracks = new Map(), serial = 0, target
  function sample(frame) {
    if (!target || controller.error) return
    routes?.sample(frame)
    paint.sample(frame, [target.view.canvas])
    if (!frame.marks.length) {
      retiring.clear()
      draw(target)
      return
    }
    // The Rust player sends a sparse frame. Unchanged coordinates already
    // equal the destination, including vertices that land before their peers.
    const poses = new Map(frame.marks.map(p => [p.id, p]))
    function atTime(track) {
      const { item, vertices } = track
      if (!vertices.some(v => poses.has(v.id))) return item
      const at = i => poses.get(vertices[i].id) ?? vertices[i]
      return { ...interpolate(item, at, target, track), opacity: at(0).opacity ?? 1 }
    }
    const exits = []
    for (const [id, track] of retiring) {
      if (poses.get(id)?.exiting) exits.push(atTime(track))
      else retiring.delete(id)
    }
    render(target, tracks, exits, atTime)
  }
  const controller = attachAnimation(container, spec, {
    source, paint: sample, onResume: resume,
    onError() {
      retiring.clear()
      if (target) draw(target)
    }
  })
  function commit(next, reset, view) {
    const upcoming = new Map(), marks = []
    for (const item of next.items) {
      const key = JSON.stringify(identity(item))
      const previous = tracks.get(key)
      const track = project(item, next, previous?.item)
      const id = !track.split && previous?.shape === track.shape ? previous.id : ++serial
      for (const [i, vertex] of track.vertices.entries()) {
        vertex.id = id + "/" + i
        marks.push(vertex)
      }
      upcoming.set(key, { ...track, id, item })
    }
    for (const [key, old] of tracks) {
      if (old.id !== upcoming.get(key)?.id) retiring.set(old.vertices[0].id, old)
    }
    tracks = upcoming
    target = { ...next, view }
    routes?.bind(marks, next)
    paint.bind(marks, view.look)
    controller.commit(marks, { reset, sourceChanged: !reset })
  }
  function dispose() {
    controller.dispose()
    tracks.clear()
    retiring.clear()
    target = undefined
  }
  return { controller, commit, dispose, flow: routes?.paint, hasDirection: routes?.hasDirection }
}
