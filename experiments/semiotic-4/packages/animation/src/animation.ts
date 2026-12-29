import { motionAssetId } from "./motion-asset.js"

/** Shared presentation contract for static data, replacements and streamed updates. */
type Channel<T> = boolean | T
/** A named curve, or the control points of a CSS `cubic-bezier(x1, y1, x2, y2)`. Both x values lie in 0–1. */
export type Easing = "linear" | "easeOut" | "easeInOut" | readonly [x1: number, y1: number, x2: number, y2: number]
/** One step of a duration scale. Steps rise by `upTo`; only the last may omit it and cover every longer distance. */
export interface TravelStep {
  /** The longest distance, in plot units, this step covers. */
  upTo?: number
  durationMs: number
}
export interface TravelOptions {
  steps: TravelStep[]
  /** `"update"` times every mark by the farthest one, so they land together. `"mark"` times each by its own distance. */
  per?: "update" | "mark"
}
export interface FrontOptions {
  /** Time the front takes to cross the marks. Defaults to the transition's duration. */
  durationMs?: number
  /** How the front advances. Defaults to `"easeOut"`. */
  easing?: Easing
  /** Time each mark's own move takes once the front reaches it. Defaults to 200. */
  markDurationMs?: number
}
/** One mark's own timing, in place of the scheduled delay, duration or curve. */
export interface MarkTiming { delayMs?: number; durationMs?: number; easing?: Easing }
export interface TransitionOptions {
  durationMs?: number
  delayMs?: number
  staggerMs?: number
  order?: "input" | "x" | "y"
  easing?: Easing
  enter?: "none" | "grow" | "fade" | "reveal"
  exit?: "none" | "shrink" | "fade"
  /** Take the duration from how far the marks move. */
  travel?: TravelOptions
  /**
   * When the whole drawing arrives, one eased front crosses it along `order` and
   * each mark moves as the front reaches it. A line is uncovered by the front itself.
   */
  front?: boolean | FrontOptions
  /** `"exitFirst"`: removed marks leave completely before arrivals and moves begin. */
  sequence?: "together" | "exitFirst"
  /** Timing for individual marks by stable ID, at most 1,024 of them. */
  marks?: Record<string, MarkTiming>
}
/** How a transition ended. `entrance` says the whole drawing was arriving. */
export interface TransitionEnd {
  /** `"done"` means every mark arrived. `"interrupted"` includes disposal and engine failure. */
  reason: "done" | "interrupted"
  entrance: boolean
}
export type TransitionEvent = { event: "start"; entrance: boolean } | ({ event: "end" } & TransitionEnd)
export interface HighlightOptions { when?: "arrival" | "change" | "attention"; warningAbove?: number; criticalAbove?: number; durationMs?: number; color?: string; radius?: number }
export interface AgeOptions {
  basis?: "time" | "rank"; durationMs?: number; minOpacity?: number; curve?: "linear" | "exponential" | "step"
  /** With rank and exponential decay, halve the emphasis above minOpacity every N retained rows. */
  halfLifeRows?: number
  /** With rank and step decay, first distance from the newest row that receives minOpacity. */
  stepAfterRows?: number
}
export interface FreshnessBands {
  /** Nondecreasing band start times, expressed as multiples of afterMs. */
  agingAt?: number
  staleAt?: number
  expiredAt?: number
  /** Each successive band may retain or reduce opacity. */
  agingOpacity?: number
  staleOpacity?: number
  expiredOpacity?: number
}
export interface StaleOptions { afterMs?: number; opacity?: number; graded?: boolean | FreshnessBands; state?: "auto" | "live" | "stale" | "settling" | "stopped" | "failed" }
export interface TrailOptions { by?: "group" | "id" | "series"; length?: number }
export type DataState = "settled" | "pending" | "projected"
export interface FlowOptions {
  opacity?: number
  color?: string
  colorBy?: "source" | "target" | "link"
  colors?: Record<string, string>
  maxPerPath?: number
  speed?: number; spacing?: number; rate?: number; radius?: number; byValue?: boolean | "speed" | "rate" }
export interface AnimationOptions {
  transition?: Channel<TransitionOptions>
  highlight?: Channel<HighlightOptions>
  age?: Channel<AgeOptions>
  stale?: Channel<StaleOptions>
  trail?: Channel<TrailOptions>
  flow?: Channel<FlowOptions>
  texture?: Channel<{periodMs?: number; amount?: number; when?: "all" | "pending"}>
  dataState?: Record<string, DataState>
  changes?: boolean
}
export type AnimationSpec = boolean | AnimationOptions
export { selectAnimation } from "./animation-spec.js"
export type AnimationSource = string | URL | WebAssembly.Module | BufferSource
export type AnimationPoint = [number, number]
export interface AnimationMark {
  id: string
  kind?: "point" | "rect" | "path"
  /** The host draws this interior itself. Request the texture clock only when a pattern is present. */
  textureActive?: boolean
  x: number
  y: number
  width?: number
  height?: number
  baseline?: number
  /** Horizontal rectangles grow from this x position, mutually exclusive with baseline. */
  baselineX?: number
  /** Opaque sRGB rectangle fill, in bytes. */
  fillRgb?: [number, number, number]
  /** Plot-local incoming handle, knot and outgoing handle for line points. */
  spline?: [number, number, number, number, number, number]
  value?: number
  fingerprint?: string
  group?: string
  sourceGroup?: string
  targetGroup?: string
  dataState?: DataState
  attention?: "warning" | "critical" | null
  pathCurve?: "quadratic" | "cubic"
  path?: AnimationPoint[]
}
export interface AnimatedMark extends Omit<AnimationMark, "attention" | "dataState"> {
  attention?: "warning" | "critical" | null
  kind: "point" | "rect" | "path"
  width: number
  height: number
  opacity: number
  highlight: number
  reveal: number
  change: "added" | "updated" | "removed" | null
  previous: AnimationPoint | null
  dataState?: DataState | null
  exiting: boolean
}
export interface AnimationFrame {
  marks: AnimatedMark[]
  trails: Array<{ id: string; points: AnimationPoint[] }>
  particles: Array<{ id: string; x: number; y: number; angle: number; stationary: boolean }>
  changes: { added: number; updated: number; removed: number }
  texture: number | null
  textureAreas?: readonly AnimationMark[]
  flowColors?: ReadonlyMap<string, string>
  opacity: number
  stale: boolean
  status: "fresh" | "aging" | "stale" | "expired" | "settling" | "stopped" | "failed"
  nextMs: number | null
  /** Present on the frame where a transition starts or the chart comes to rest. */
  transitions?: TransitionEvent[]
}
export interface AnimationTransfer {
  operation: "open" | "commit" | "patch" | "reset"
  rows: number
  bytes: number
}
export interface AnimationController {
  readonly lastTransfer: AnimationTransfer | null
  readonly error: unknown
  readonly current: AnimationFrame | null
  readonly ready: Promise<void>
  readonly paused: boolean
  /** Marks are still on their way to the committed scene. */
  readonly transitioning: boolean
  /** Resolves when the chart next comes to rest, or at once when nothing is moving. */
  finished(): Promise<TransitionEnd>
  /** Hear each transition end. Returns the function that stops listening. */
  onTransitionEnd(listener: (end: TransitionEnd) => void): () => void
  /** Ready for a keyed source update. Global-order channels and suspended presentation require a full commit. */
  readonly canPatch: boolean
  patch(upsert: AnimationMark[], remove: string[]): void
  commit(marks: AnimationMark[], update?: { initial?: boolean; reset?: boolean; sourceChanged?: boolean }): void
  noteActivity(): void
  setPaused(paused: boolean): void
  setReducedMotion(setting: "system" | "reduce"): void
  replay(): void
  dispose(): void
}
export interface AnimationBindings {
  source?: AnimationSource
  paint(frame: AnimationFrame): void
  onResume?(): void
  onError?(error: unknown): void
  onTransitionEnd?(end: TransitionEnd): void
}

// This client ships in the hosts' shared package and by itself. Both can be on
// one page. Identical shipped WASM bytes share one compile/fetch; an explicit
// custom URL keeps its own cache key.
const registryKey = Symbol.for("@semiotic-experiment/animation/modules/1")
function moduleRegistry(): Map<string, Promise<WebAssembly.Module>> {
  const host = globalThis as unknown as Record<symbol, Map<string, Promise<WebAssembly.Module>>>
  return host[registryKey] ??= new Map()
}
const encoder = new TextEncoder()
const decoder = new TextDecoder()

async function load(source: AnimationSource, packaged: boolean) {
  if (source instanceof WebAssembly.Module) return source
  if (typeof source !== "string" && !(source instanceof URL)) return WebAssembly.compile(source as BufferSource)
  const url = String(source)
  const key = packaged && motionAssetId ? motionAssetId : new URL(url, typeof document === "undefined" ? import.meta.url : document.baseURI).href
  const compiled = moduleRegistry()
  let pending = compiled.get(key)
  if (!pending) {
    pending = (async () => {
      const response = await fetch(url)
      if (!response.ok) throw Error("Could not load animation WASM (HTTP " + response.status + ")")
      if (response.headers.get("content-type")?.split(";")[0].trim() === "application/wasm" && WebAssembly.compileStreaming) {
        return WebAssembly.compileStreaming(response)
      }
      return WebAssembly.compile(await response.arrayBuffer())
    })().catch(error => { compiled.delete(key); throw error })
    compiled.set(key, pending)
  }
  return pending
}

interface MotionExports {
  memory: WebAssembly.Memory
  motion_input(size: number): number
  motion_call(handle: number): number
  motion_close(handle: number): void
  motion_output_ptr(): number
  motion_output_len(): number
}

// Every chart that plays a module shares one instance of it and keeps its marks at its own
// handle, so the charts on a page are not counted against a browser's limit on WebAssembly
// instances. The registry is shared by the copies of this file that the chart packages ship.
interface Stage { api: MotionExports | undefined, free: number[], next: number }
const stagesKey = Symbol.for("@semiotic-experiment/animation/instances/1")
function stageOf(module: WebAssembly.Module): Stage {
  const host = globalThis as unknown as Record<symbol, WeakMap<WebAssembly.Module, Stage>>
  const stages = host[stagesKey] ??= new WeakMap()
  let stage = stages.get(module)
  // An instance that stopped is never entered again. The next chart to need it makes another.
  if (!stage?.api) {
    const api = new WebAssembly.Instance(module).exports as unknown as MotionExports
    if (!api.memory || typeof api.motion_call !== "function" || typeof api.motion_close !== "function") throw Error("Incompatible animation WASM")
    stage = { api, free: [], next: 0 }
    stages.set(module, stage)
  }
  return stage
}

function sameTarget(a: AnimationMark, b: AnimationMark) {
  if (a === b) return true
  const keys = Object.keys(a) as (keyof AnimationMark)[]
  if (keys.length !== Object.keys(b).length) return false
  for (const key of keys) {
    if (!Object.hasOwn(b,key)) return false
    if (a[key] === b[key]) continue
    if ((key === "spline" || key === "fillRgb") && a[key] && b[key] && a[key].length === b[key].length &&
        a[key].every((value, i) => value === b[key]![i])) continue
    if (key !== "path" || !a.path || !b.path || a.path.length !== b.path.length) return false
    for (let i=0; i<a.path.length; i++) {
      if (a.path[i].length !== 2 || b.path[i].length !== 2 || a.path[i][0] !== b.path[i][0] || a.path[i][1] !== b.path[i][1]) return false
    }
  }
  return true
}

/** One clock and at most one pending wake-up per chart. An idle scene schedules nothing. */
export function attachAnimation(container: Element | null, spec: AnimationSpec, bindings: AnimationBindings): AnimationController {
  const doc = container?.ownerDocument ?? (typeof document === "undefined" ? undefined : document)
  const win = doc?.defaultView
  const mediaQuery = "(prefers-reduced-motion: reduce)"
  const preference = win?.matchMedia(mediaQuery)
  let osReduce = preference?.matches === true
  function readPreference() { osReduce = win?.matchMedia(mediaQuery).matches === true }
  const now = () => (win?.performance ?? performance).now()
  const config = structuredClone(spec)
  const allowPatch = typeof config !== "object" || !config || (!config.trail &&
    !(typeof config.age === "object" && config.age.basis === "rank") &&
    !(typeof config.transition === "object" && (config.transition.staggerMs || config.transition.front)))
  let sent = new Map<string, AnimationMark>()
  let transfer: AnimationTransfer | null = null
  let failure: unknown = null
  let api: MotionExports | undefined
  let current: AnimationFrame | null = null
  let opened = false
  let disposed = false
  let manualPause = false
  let forceReduce = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let raf: number | undefined
  let latest: AnimationMark[] | undefined
  const texture = typeof config === "object" && config?.texture
  const pendingOnly = typeof texture === "object" && texture.when === "pending"
  const textured = texture ? new Map<string, AnimationMark>() : undefined
  const flow = typeof config === "object" && typeof config?.flow === "object" ? config.flow : undefined
  let areas: AnimationMark[] | undefined
  let flowColors: Map<string, string> | undefined
  let sourceAt = now()
  let pendingSourceAt: number | undefined
  const paused = () => manualPause || doc?.visibilityState === "hidden"
  const reduced = () => forceReduce || osReduce
  // The transition in progress, as the engine last reported it.
  let moving: { entrance: boolean } | undefined
  const waiting: Array<(end: TransitionEnd) => void> = []
  const listeners = new Set<(end: TransitionEnd) => void>()
  function settle(end: TransitionEnd) {
    moving = undefined
    for (const resolve of waiting.splice(0)) resolve(end)
  }
  function notifyEnd(end: TransitionEnd) {
    // One listener that throws does not keep the others from hearing the end.
    for (const listener of [bindings.onTransitionEnd, ...listeners]) {
      if (!listener) continue
      try { listener(end) }
      catch (error) {
        const report = (globalThis as { reportError?: (error: unknown) => void }).reportError
        if (report) report(error)
        else setTimeout(() => { throw error })
      }
    }
  }

  function cancel() {
    if (timer !== undefined) clearTimeout(timer)
    if (raf !== undefined) win?.cancelAnimationFrame(raf)
    timer = undefined
    raf = undefined
  }
  function interrupt() {
    if (moving) {
      const end = { reason: "interrupted", entrance: moving.entrance } as const
      settle(end)
      notifyEnd(end)
    }
  }
  // A trap ends the current transition and releases this owner's WASM.
  // Keep the error so later commits observe the same failure.
  let fault: Error | undefined
  let module: WebAssembly.Module | undefined
  let stage: Stage | undefined
  let seat = 0
  function enter() {
    stage = stageOf(module!)
    seat = stage.free.pop() ?? stage.next++
    api = stage.api
  }
  function leave() {
    if (api && stage?.api === api) {
      try {
        api.motion_close(seat)
        stage.free.push(seat)
      } catch (error) {
        if (!(error instanceof WebAssembly.RuntimeError)) throw error
        stage.api = undefined
      }
    }
    api = undefined
  }
  function stop(reason: string): never {
    fault = Object.assign(Error("The animation engine stopped and cannot continue: " + reason), { code: "engineFault" })
    leave()
    cancel()
    interrupt()
    throw fault
  }
  function command(input: { op: string, [member: string]: unknown }, measured?: (bytes: number) => void): AnimationFrame {
    if (fault) throw fault
    if (!api) throw Error("Animation is not ready")
    if (stage && !stage.api) {
      // Another chart stopped the instance this one shared, and its marks went with it.
      // Open again in a fresh instance where the marks last came to rest, then carry on.
      enter()
      if (opened && input.op !== "open") {
        try {
          command({ op: "open", animation: config, marks: Array.from(sent.values()), now: now(), sourceAt, reduced: true })
        } catch (error) {
          if (fault) throw fault
          stop("restore failed: " + (error instanceof Error ? error.message : String(error)))
        }
      }
    }
    const bytes = encoder.encode(JSON.stringify(input, (_key, value) => {
      if (typeof value === "number" && !Number.isFinite(value)) throw TypeError("Expected finite animation coordinates and times")
      return value
    }))
    let status: number
    let result
    try {
      const ptr = api.motion_input(bytes.length)
      if (!ptr) throw RangeError("Animation input exceeds the engine limit")
      new Uint8Array(api.memory.buffer, ptr, bytes.length).set(bytes)
      status = api.motion_call(seat)
      result = JSON.parse(decoder.decode(new Uint8Array(api.memory.buffer, api.motion_output_ptr(), api.motion_output_len())))
    } catch (error) {
      if (!(error instanceof WebAssembly.RuntimeError)) throw error
      if (stage) stage.api = undefined
      stop(error.message)
    }
    if (status !== 0) throw Error(result.error)
    measured?.(bytes.length)
    return result
  }

  function handle(error: unknown) {
    cancel()
    failure = error
    if (bindings.onError) bindings.onError(error)
    else throw error
  }
  function sample() {
    timer = undefined
    raf = undefined
    if (!api || !opened || disposed || paused()) return
    try { paint(command({ op: "sample", now: now(), reduced: reduced() })) }
    catch (error) { handle(error) }
  }
  function paint(frame: AnimationFrame) {
    cancel()
    if (frame.texture != null && textured) frame.textureAreas = areas ??= Array.from(textured.values())
    if (flowColors && frame.particles.length) frame.flowColors = flowColors
    current = frame
    let end: TransitionEnd | undefined
    for (const transition of frame.transitions ?? []) {
      if (transition.event === "start") moving = { entrance: transition.entrance }
      else {
        end = { reason: transition.reason, entrance: transition.entrance }
        settle(end)
      }
    }
    // A paint callback can observe the run, submit another frame or dispose its owner.
    try { bindings.paint(frame) }
    finally { if (end) notifyEnd(end) }
    if (current !== frame || disposed || paused() || frame.nextMs === null) return
    if (frame.nextMs > 0) timer = setTimeout(sample, Math.ceil(frame.nextMs))
    else if (win) raf = win.requestAnimationFrame(sample)
    else timer = setTimeout(sample, 16)
  }
  function syncStyles(upsert: readonly AnimationMark[], remove: readonly string[]) {
    if (textured) {
      let changed = false
      for (const id of remove) if (textured.delete(id)) changed = true
      for (const mark of upsert) {
        const state = typeof config === "object" && config.dataState && Object.hasOwn(config.dataState, mark.id)
          ? config.dataState[mark.id] : mark.dataState
        if (mark.textureActive === undefined && mark.kind === "rect" && (!pendingOnly || state === "pending")) {
          textured.set(mark.id, mark)
          changed = true
        } else if (textured.delete(mark.id)) changed = true
      }
      if (changed) areas = undefined
    }
    if (flow?.colors) {
      // Preserve already delivered frames when a keyed path changes category.
      let colors = flowColors
      function set(id: string, value?: string) {
        if (colors?.get(id) === value) return
        if (colors === flowColors) colors = new Map(flowColors)
        if (value === undefined) colors!.delete(id)
        else colors!.set(id, value)
      }
      for (const id of remove) set(id)
      for (const mark of upsert) {
        const group = (flow.colorBy === "source" ? mark.sourceGroup : flow.colorBy === "target" ? mark.targetGroup : mark.group) ?? mark.id
        set(mark.id, mark.kind === "path" && Object.hasOwn(flow.colors, group) ? flow.colors[group] : undefined)
      }
      flowColors = colors
    }
  }
  function canPatch() { return allowPatch && opened && !!api && !paused() && !disposed }
  function patch(upsert: AnimationMark[], remove: string[]) {
    if (fault) throw fault
    if (!canPatch()) throw Error("A complete animation commit is required")
    try {
      const owned = structuredClone(upsert)
      const at = now()
      readPreference()
      // The native command atomically validates identities, counts, geometry and removals.
      const frame = command({ op: "patch", upsert: owned, remove, now: at, reduced: reduced(), sourceAt: at },
        bytes => { transfer = { operation: "patch", rows: owned.length + remove.length, bytes } })
      for (const id of remove) sent.delete(id)
      for (const mark of owned) sent.set(mark.id, mark)
      latest = undefined
      sourceAt = at
      syncStyles(owned, remove)
      failure = null
      paint(frame)
    } catch (error) {
      failure = error
      bindings.onError?.(error)
      throw error
    }
  }
  function submit(reset = false, changed = true) {
    if (fault) throw fault
    if (!api || paused() || disposed) return
    const marks = latest ?? (opened ? Array.from(sent.values()) : undefined)
    if (!marks) return
    readPreference()
    const nowMs = now()
    const next = new Map<string, AnimationMark>()
    const upsert: AnimationMark[] = []
    for (const mark of marks) {
      if (next.has(mark.id)) throw Error("Duplicate animation mark id")
      const prev = sent.get(mark.id)
      if (prev && sameTarget(mark,prev)) next.set(mark.id,prev)
      else {
        const owned = structuredClone(mark)
        upsert.push(owned)
        next.set(mark.id,owned)
      }
    }
    const remove: string[] = []
    for (const id of sent.keys()) if (!next.has(id)) remove.push(id)
    const patch = allowPatch && changed && opened && !reset && upsert.length + remove.length < next.size / 2
    const op = !opened ? "open" : reset ? "reset" : patch ? "patch" : "commit"
    const nextSourceAt = Math.max(sourceAt, pendingSourceAt ?? sourceAt)
    const clock = { op, now:nowMs, reduced:reduced(), sourceAt:nextSourceAt }
    const wire = patch ? { ...clock, upsert, remove } :
      op === "open" ? {...clock, marks, animation:config} :
      op === "commit" ? {...clock, marks, sourceChanged:changed} : {...clock, marks}
    const rows = patch ? upsert.length + remove.length : next.size
    const frame = command(wire, bytes => { transfer = {operation:op,rows,bytes} })
    sent = next
    sourceAt = nextSourceAt
    pendingSourceAt = undefined
    latest = undefined
    syncStyles(upsert, remove)
    failure = null
    opened = true
    paint(frame)
  }
  let suspended = paused()
  function visibility() {
    const next = paused()
    if (next === suspended || disposed) return
    suspended = next
    cancel()
    if (!next) {
      // A host can have ingested new data without ever allocating visual marks while paused.
      try {
        if (bindings.onResume) bindings.onResume()
        else submit(true, false)
      } catch (error) {
        latest = undefined
        pendingSourceAt = undefined
        failure = error
        if (bindings.onError) bindings.onError(error)
        else throw error
      } finally {
        // A host callback can report an invalid reset through onError. Resume
        // the last valid clock in both the throwing and reporting forms.
        if (opened && failure && timer === undefined && raf === undefined) sample()
      }
    }
  }
  function media() {
    readPreference()
    if (!disposed && !paused() && opened) { cancel(); sample() }
  }
  doc?.addEventListener("visibilitychange", visibility)
  preference?.addEventListener("change", media)
  const ready = (async () => {
    module = await load(bindings.source ?? new URL("./semiotic_motion.wasm", import.meta.url), bindings.source === undefined)
    if (disposed) return
    enter()
    // Validate options even for a feed still waiting for its first scene.
    submit()
    if (!opened) command({ op: "open", animation: config, marks: [], now: now(), sourceAt, reduced: reduced() })
  })()
  void ready.catch(error => { if (!disposed) { failure = error; bindings.onError?.(error) } })
  return {
    ready,
    get lastTransfer() { return transfer && {...transfer} },
    get error() { return failure },
    get current() { return current && structuredClone(current) },
    get paused() { return paused() },
    get transitioning() { return moving !== undefined },
    finished() {
      if (!moving || disposed) return Promise.resolve({ reason: "done", entrance: false })
      return new Promise(resolve => { waiting.push(resolve) })
    },
    onTransitionEnd(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    get canPatch() { return canPatch() },
    patch,
    commit(marks, update = {}) {
      if (disposed) return
      const previous = latest
      const previousAt = pendingSourceAt
      try {
        if (fault) throw fault
        latest = !api || paused() ? structuredClone(marks) : marks
        if (update.sourceChanged !== false) pendingSourceAt = now()
        submit(update.reset, update.sourceChanged !== false)
      } catch (error) {
        latest = previous
        pendingSourceAt = previousAt
        // A rejected update leaves the previously accepted scene and its scheduled sample live.
        failure = error
        if (bindings.onError) bindings.onError(error)
        else throw error
      }
    },
    noteActivity() { if (!disposed) sourceAt = now() },
    setPaused(value) { manualPause = value; visibility() },
    setReducedMotion(setting) { forceReduce = setting === "reduce"; media() },
    replay() {
      if (!disposed && (latest || opened)) {
        latest ??= Array.from(sent.values())
        opened = false
        submit()
      }
    },
    dispose() {
      disposed = true
      cancel()
      // Nobody is left waiting on a chart that will not paint again.
      interrupt()
      listeners.clear()
      doc?.removeEventListener("visibilitychange", visibility)
      preference?.removeEventListener("change", media)
      leave()
      current = null
      latest = undefined
      sent.clear()
      textured?.clear()
      areas = undefined
      flowColors = undefined
    }
  }
}

const svgNamespace = "http://www.w3.org/2000/svg"
type OverlayRoot = SVGSVGElement | SVGGElement
interface TextureLayer {
  group: SVGGElement
  paint: string
  rectangles: Map<string, SVGRectElement>
  base?: readonly AnimationMark[]
  altered: Set<string>
}
interface Overlay {
  layer: SVGGElement
  texture?: TextureLayer
  elements: Map<string, SVGElement>
}
const overlays = new WeakMap<OverlayRoot, Overlay>()

let patternSequence = 0
function textureLayer(overlay: Overlay, frame: AnimationFrame) {
  const { layer } = overlay
  const doc = layer.ownerDocument
  if (frame.texture == null || !frame.textureAreas?.length) {
    overlay.texture?.group.remove()
    overlay.texture = undefined
    return
  }
  let texture = overlay.texture
  if (!texture) {
    const group = doc.createElementNS(svgNamespace, "g")
    group.setAttribute("data-animation-texture", "")
    const defs = doc.createElementNS(svgNamespace, "defs")
    const pattern = doc.createElementNS(svgNamespace, "pattern")
    // Chart packages share a document but may have independent module instances.
    do { pattern.id = "semiotic-animation-pattern-" + ++patternSequence } while (doc.getElementById(pattern.id))
    pattern.setAttribute("width", "6")
    pattern.setAttribute("height", "6")
    pattern.setAttribute("patternUnits", "userSpaceOnUse")
    const dot = doc.createElementNS(svgNamespace, "circle")
    dot.setAttribute("cx", "3")
    dot.setAttribute("cy", "3")
    dot.setAttribute("r", "1")
    dot.setAttribute("fill", "currentColor")
    pattern.append(dot)
    defs.append(pattern)
    group.append(defs)
    layer.prepend(group)
    texture = { group, paint: "url(#" + pattern.id + ")", rectangles: new Map(), altered: new Set() }
    overlay.texture = texture
  }
  const state = texture
  state.group.setAttribute("opacity", String(frame.texture))
  function rect(mark: Pick<AnimationMark, "id" | "x" | "y" | "width" | "height">) {
    let el = state.rectangles.get(mark.id)
    if (!el) {
      el = doc.createElementNS(svgNamespace, "rect")
      el.setAttribute("fill", state.paint)
      state.group.append(el)
      state.rectangles.set(mark.id, el)
    }
    for (const attr of ["x","y","width","height"] as const) {
      const value = String(mark[attr] ?? 0)
      if (el.getAttribute(attr) !== value) el.setAttribute(attr,value)
    }
  }
  if (state.base !== frame.textureAreas) {
    const live = new Set<string>()
    for (const mark of frame.textureAreas) { live.add(mark.id); rect(mark) }
    for (const [id, el] of state.rectangles) if (!live.has(id)) { el.remove(); state.rectangles.delete(id) }
    state.base = frame.textureAreas
    state.altered.clear()
  }
  const moved = new Set<string>()
  for (const mark of frame.marks) {
    if (mark.kind === "rect" && state.rectangles.has(mark.id)) { rect(mark); moved.add(mark.id) }
  }
  if (state.altered.size) {
    // Only a completed transition needs to restore previously animated bounds.
    for (const id of moved) state.altered.delete(id)
    if (state.altered.size) for (const mark of state.base) if (state.altered.has(mark.id)) rect(mark)
  }
  state.altered = moved
}

/** Paint in plot coordinates. Canvas callers supply the plot transform, clip and layer opacity. */
export function paintAnimationOverlay(root: OverlayRoot, frame: AnimationFrame, spec?: AnimationSpec): void
export function paintAnimationOverlay(root: CanvasRenderingContext2D, frame: AnimationFrame, spec?: AnimationSpec, foreground?: string): void
export function paintAnimationOverlay(root: OverlayRoot | CanvasRenderingContext2D, frame: AnimationFrame, spec: AnimationSpec = true, foreground = "#000") {
  if ("canvas" in root) {
    paintCanvasCues(root, frame, spec, foreground)
    return
  }
  let overlay = overlays.get(root)
  if (!overlay || overlay.layer.parentNode !== root) {
    const layer = root.ownerDocument.createElementNS(svgNamespace, "g")
    layer.setAttribute("data-animation-overlay", "")
    layer.setAttribute("aria-hidden", "true")
    layer.setAttribute("pointer-events", "none")
    root.append(layer)
    overlay = { layer, elements: new Map() }
    overlays.set(root, overlay)
  }
  textureLayer(overlay, frame)
  const { layer, elements } = overlay
  const retained = new Set<string>()
  function draw(key: string, role: string, attrs: Cue) {
    const tag = "d" in attrs ? "path" : "circle"
    retained.add(key)
    let element = elements.get(key)
    if (!element || element.localName !== tag) {
      element?.remove()
      element = layer.ownerDocument.createElementNS(svgNamespace, tag)
      element.setAttribute("data-animation-cue", role)
      layer.append(element)
      elements.set(key, element)
    }
    if (element.getAttribute("data-animation-cue") !== role) element.setAttribute("data-animation-cue", role)
    for (const [name, value] of Object.entries(attrs)) {
      const text = String(value)
      if (element.getAttribute(name) !== text) element.setAttribute(name, text)
    }
  }
  drawCues(frame, spec, draw)
  for (const [key, element] of elements) {
    if (!retained.has(key)) { element.remove(); elements.delete(key) }
  }
}

type Cue = ({ d: string } | { cx: number; cy: number; r: number }) & {
  fill?: string
  stroke?: string
  opacity?: number
  "stroke-width"?: number
  "stroke-dasharray"?: keyof typeof dashes
  "data-animation-id"?: string
}
const dashes = { "1 3": [1, 3], "5 3": [5, 3], "2 3": [2, 3] }

function drawCues(frame: AnimationFrame, spec: AnimationSpec, draw: (key: string, role: string, attrs: Cue) => void) {
  const highlight = typeof spec === "object" && typeof spec.highlight === "object" ? spec.highlight : {}
  const flow = typeof spec === "object" && typeof spec.flow === "object" ? spec.flow : {}
  function arrow(x: number, y: number, angle: number, size: number) {
    const dx = Math.cos(angle) * size, dy = Math.sin(angle) * size
    return "M" + x + " " + y + "l" + (-dx - dy * .55) + " " + (-dy + dx * .55) + "l" + (dy * 1.1) + " " + (-dx * 1.1) + "Z"
  }
  for (const trail of frame.trails) {
    const { points, id } = trail
    if (points.length < 2) continue
    const [x,y] = points[points.length - 1]
    const [ox,oy] = points[points.length - 2]
    const line = points.map(([px,py], i) => (i ? "L" : "M") + px + " " + py).join("")
    draw("trail:" + id, "trail", { d: line, fill: "none", stroke: "currentColor", opacity: .55, "stroke-width": 1.5 })
    if (x !== ox || y !== oy) draw("direction:" + id, "direction", { d: arrow(x,y,Math.atan2(y-oy,x-ox),5), fill: "currentColor" })
  }
  const perPath = new Map<string,number>()
  for (const p of frame.particles) {
    const index = perPath.get(p.id) ?? 0
    perPath.set(p.id, index + 1)
    const key = "flow:" + p.id + ":" + index
    const style = { fill: frame.flowColors?.get(p.id) ?? flow.color ?? "currentColor", opacity: flow.opacity ?? .7, "data-animation-id": p.id }
    if (p.stationary) draw(key, "flowDirection", { d: arrow(p.x,p.y,p.angle,Math.max(4,2*(flow.radius ?? 2))), ...style })
    else draw(key, "particle", { cx: p.x, cy: p.y, r: flow.radius ?? 2, ...style })
  }
  for (const mark of frame.marks) {
    const x = mark.x + (mark.kind === "rect" ? mark.width / 2 : 0)
    const y = mark.y + (mark.kind === "rect" ? mark.height / 2 : 0)
    if (mark.highlight > 0) draw("highlight:" + mark.id, "highlight", { cx:x, cy:y, r: Math.max(2, Math.min(mark.width,mark.height)/2) + (highlight.radius ?? 4), fill:"none", stroke:highlight.color ?? "#f59e0b", "stroke-width":2, opacity:mark.highlight })
    if (mark.attention === "critical" && mark.highlight > 0) {
      draw("severity:" + mark.id, "critical", { cx:x, cy:y, r:Math.max(2,Math.min(mark.width,mark.height)/2) + (highlight.radius ?? 4) + 3,
        fill:"none", stroke:highlight.color ?? "#f59e0b", "stroke-width":1.5, "data-animation-id":mark.id })
    }
    if (mark.dataState === "pending" || mark.dataState === "projected") {
      const attrs = { fill:"none", stroke:"currentColor", "stroke-width":1.5,
        "stroke-dasharray":mark.dataState === "pending" ? "1 3" : "5 3", "data-animation-id":mark.id } as const
      const key = "state:" + mark.id
      if (mark.kind === "rect") {
        draw(key, mark.dataState, { ...attrs, d:`M${mark.x} ${mark.y}h${mark.width}v${mark.height}h${-mark.width}Z` })
      } else {
        const radius = Math.max(4,mark.width/2 + 3)
        if (mark.dataState === "pending") draw(key, "pending", { ...attrs, cx:x, cy:y, r:radius })
        else draw(key, "projected", { ...attrs, d:`M${x} ${y-radius}l${radius} ${radius}l${-radius} ${radius}l${-radius} ${-radius}Z` })
      }
    }
    if (!mark.change) continue
    if (mark.change === "updated" && mark.previous) {
      const [px,py] = mark.previous
      if (px !== x || py !== y) draw("prior:" + mark.id, "previous", { d:"M"+px+" "+py+"L"+x+" "+y, stroke:"currentColor", "stroke-dasharray":"2 3", opacity:.6 })
    }
    const symbol = mark.change === "added" ? "m-3 0h6m-3 -3v6" : mark.change === "removed" ? "m-3 -3l6 6m-6 0l6 -6" : "m0 -3l3 3l-3 3l-3 -3Z"
    draw("change:" + mark.id, mark.change, { d:"M"+x+" "+y+symbol, fill:"none", stroke:"currentColor", "stroke-width":1.5 })
  }
}

const dotPatterns = new WeakMap<CanvasRenderingContext2D, { color: string; pattern: CanvasPattern }>()
const texturePaths = new WeakMap<readonly AnimationMark[], Path2D>()

function texturePath(targets: readonly AnimationMark[], samples: readonly AnimatedMark[]) {
  let moved: Map<string, AnimatedMark> | undefined
  for (const mark of samples) {
    if (mark.kind === "rect") (moved ??= new Map()).set(mark.id, mark)
  }
  // Texture-only ticks reuse the retained bounds until the controller replaces them.
  const cached = !moved && texturePaths.get(targets)
  if (cached) return cached
  const areas = new Path2D()
  for (const target of targets) {
    const mark = moved?.get(target.id) ?? target
    areas.rect(mark.x, mark.y, mark.width ?? 0, mark.height ?? 0)
  }
  if (!moved) texturePaths.set(targets, areas)
  return areas
}

function paintCanvasTexture(ctx: CanvasRenderingContext2D, frame: AnimationFrame, color: string) {
  if (!frame.texture || !frame.textureAreas?.length) return
  let dots = dotPatterns.get(ctx)
  if (!dots || dots.color !== color) {
    const tile = ctx.canvas.ownerDocument.createElement("canvas")
    // A 6-unit tile sampled at 4x keeps the dots round on high-density displays.
    tile.width = tile.height = 24
    const ink = tile.getContext("2d")!
    ink.fillStyle = color
    ink.beginPath()
    ink.arc(12, 12, 4, 0, 2 * Math.PI)
    ink.fill()
    const pattern = ctx.createPattern(tile, "repeat")!
    pattern.setTransform({ a: 0.25, d: 0.25 })
    dots = { color, pattern }
    dotPatterns.set(ctx, dots)
  }
  ctx.fillStyle = dots.pattern
  ctx.globalAlpha *= frame.texture
  ctx.fill(texturePath(frame.textureAreas, frame.marks))
}

function paintCanvasCues(ctx: CanvasRenderingContext2D, frame: AnimationFrame, spec: AnimationSpec, foreground: string) {
  ctx.save()
  try {
    const alpha = ctx.globalAlpha
    paintCanvasTexture(ctx, frame, foreground)
    ctx.lineCap = "butt"
    ctx.lineJoin = "miter"
    ctx.lineDashOffset = 0
    drawCues(frame, spec, (_key, _role, cue) => {
      const path = "d" in cue ? new Path2D(cue.d) : new Path2D()
      if ("r" in cue) path.arc(cue.cx, cue.cy, cue.r, 0, 2 * Math.PI)
      ctx.globalAlpha = alpha * (cue.opacity ?? 1)
      if (cue.fill && cue.fill !== "none") {
        ctx.fillStyle = cue.fill === "currentColor" ? foreground : cue.fill
        ctx.fill(path)
      }
      if (cue.stroke) {
        ctx.strokeStyle = cue.stroke === "currentColor" ? foreground : cue.stroke
        ctx.lineWidth = cue["stroke-width"] ?? 1
        const dash = cue["stroke-dasharray"]
        ctx.setLineDash(dash ? dashes[dash] : [])
        ctx.stroke(path)
      }
    })
  } finally {
    ctx.restore()
  }
}
