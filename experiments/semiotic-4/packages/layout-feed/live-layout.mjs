// A live layout changes the positions themselves. The transition player
// remains responsible for entrances and whole-scene changes.
export function liveLayout(container, label, initial, advance, blocked, replay) {
  const doc = container.ownerDocument, win = doc.defaultView
  const media = win.matchMedia("(prefers-reduced-motion: reduce)")
  const button = doc.createElement("button")
  button.type = "button"
  container.append(button)
  let paused = initial, previous, frame, disposed = false
  const active = () => { if (disposed) throw Error("Chart is disposed") }
  function tick(now) {
    frame = undefined
    if (disposed || paused || media.matches || doc.hidden) return
    if (!blocked?.() && advance(Math.min(100, now - (previous ?? now))) === false) {
      setPaused(true)
      return
    }
    previous = now
    if (!disposed && !paused) frame = win.requestAnimationFrame(tick)
  }
  function sync() {
    if (frame !== undefined) win.cancelAnimationFrame(frame)
    frame = previous = undefined
    button.disabled = media.matches
    button.textContent = media.matches ? label + " paused for reduced motion"
      : (replay?.finished() ? "Restart " : paused ? "Resume " : "Pause ") + label
    if (!doc.hidden && !media.matches && !paused) frame = win.requestAnimationFrame(tick)
  }
  function setPaused(value) {
    active()
    if (typeof value !== "boolean") throw TypeError("Expected a boolean pause state")
    paused = value
    sync()
  }
  button.onclick = () => replay?.finished() ? replay.restart() : setPaused(!paused)
  media.addEventListener("change", sync)
  doc.addEventListener("visibilitychange", sync)
  sync()
  return {
    active, setPaused, sync,
    get paused() { return paused || media.matches },
    dispose() {
      disposed = true
      media.removeEventListener("change", sync)
      doc.removeEventListener("visibilitychange", sync)
      if (frame !== undefined) win.cancelAnimationFrame(frame)
      button.onclick = null
      button.remove()
    }
  }
}

export function orbitClock(container, config, rotate, blocked) {
  const { degreesPerSecond = 12, paused = false } = config
  if (Array.isArray(config) ||
      Object.keys(config).some(k => k !== "degreesPerSecond" && k !== "paused") ||
      !Number.isFinite(degreesPerSecond) || Math.abs(degreesPerSecond) > 360 || typeof paused !== "boolean")
    throw TypeError("Invalid orbit rotation")
  let angle = 0
  const clock = liveLayout(container, "rotation", paused, elapsed => {
    angle = (angle + elapsed / 1000 * degreesPerSecond) % 360
    rotate(angle)
  }, blocked)
  return { stop: clock.dispose, handle: {
    get degrees() { return angle }, get paused() { return clock.paused }, setPaused: clock.setPaused
  } }
}
