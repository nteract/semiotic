import { mountAnnotationLayer } from "./annotation-entry.js"
import type { MotionScene } from "./motion-annotations.js"
import type { StaticWasmSource } from "./types.js"

/**
 * The stationary picture is always present. Replay only recorded paths, once,
 * with the recorded time intervals. No timers, RAF or tweens at rest.
 */
export async function mountMotionAnnotations(plot: SVGSVGElement, initial: MotionScene,
    options: { source?: StaticWasmSource; motion?: "system" | "none" } = {}) {
  const media = plot.ownerDocument.defaultView!.matchMedia("(prefers-reduced-motion: reduce)")
  const layer = await mountAnnotationLayer(plot, initial, options)
  const ns = "http://www.w3.org/2000/svg"
  const overlay = plot.ownerDocument.createElementNS(ns, "g")
  overlay.setAttribute("aria-hidden", "true")
  overlay.style.pointerEvents = "none"
  let current = initial, disposed = false
  let mode = options.motion ?? "system"
  let active: Animation[] = []
  function stop() {
    for (const animation of active) animation.cancel()
    active = []
    overlay.replaceChildren()
    overlay.remove()
  }
  function guard() { if (disposed) throw Error("Motion annotation layer disposed") }
  const reduced = () => mode === "none" || media.matches
  function preference() { if (reduced()) stop() }
  media.addEventListener("change", preference)
  return {
    get reduced() { return reduced() },
    get scene() { return current },
    update(scene: MotionScene) {
      guard()
      stop()
      layer.update(scene)
      current = scene
    },
    setMotion(next: "system" | "none") { guard(); mode = next; preference() },
    stop,
    replay() {
      guard()
      stop()
      if (reduced()) return false
      const tracks = current.readings.filter(r => r.status === "shown" && r.kind === "trajectory")
      if (!tracks.length || typeof overlay.animate !== "function") return false
      // Preserve offsets between tracks as well as intervals within a track.
      const start = Math.min(...tracks.map(r => r.samples![0].atMs))
      const end = Math.max(...tracks.map(r => r.samples![r.samples!.length - 1].atMs))
      if (end - start > 60_000) return false
      plot.append(overlay)
      for (const reading of tracks) {
        const samples = reading.samples!
        const first = samples[0].atMs
        const duration = samples[samples.length - 1].atMs - first
        const dot = plot.ownerDocument.createElementNS(ns, "circle")
        dot.setAttribute("data-motion-replay", "")
        dot.setAttribute("r", "3")
        dot.setAttribute("fill", "currentColor")
        dot.setAttribute("opacity", "0")
        overlay.append(dot)
        const animation = dot.animate(samples.map(({ x, y, atMs }) => ({
          opacity: 1, transform: "translate(" + x + "px," + y + "px)", offset: (atMs - first) / duration
        })), { duration, delay: first - start, fill: "forwards" })
        active.push(animation)
      }
      const playing = active
      void Promise.all(playing.map(a => a.finished)).then(() => {
        if (active === playing) stop()
      }, () => { /* stop() cancels unfinished replays */ })
      return true
    },
    dispose() {
      if (disposed) return
      disposed = true
      media.removeEventListener("change", preference)
      stop()
      layer.dispose()
    }
  }
}
