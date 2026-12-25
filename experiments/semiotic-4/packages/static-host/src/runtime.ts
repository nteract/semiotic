import { createContinuity, type ContinuityReader } from "@semiotic-experiment/host-core/core/continuity.js"
import type { SemanticFrameReport, StaticFrame, StaticRequest, StaticEvidenceRequest, StaticRow, StaticWasmSource } from "./types.js"
import { layoutComparison } from "./layout.js"
import { checkPage, type ChartWithEvidence, type SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { AnnotationSolve } from "./annotation-layer.js"
import { plainJson, ThemeError, type ResolvedTheme, type StyleRule, type Theme } from "@semiotic-experiment/host-core/core/theme.js"

import { HostError } from "@semiotic-experiment/host-core/core/errors.js"
import { compileWasm, encodeJson, packagedModule, readOutput, seatEngine, wasmPort, writeInput, type WasmPort } from "@semiotic-experiment/host-core/core/loader.js"
export { HostError } from "@semiotic-experiment/host-core/core/errors.js"

/**
 * The engine's own operations. The memory and byte exchange are read through
 * the shared port. An operation that reads or changes what one chart keeps
 * in the engine takes that chart's handle first. The rest keep nothing and
 * ignore it.
 */
interface Exports {
  static_open?(handle: number): number
  static_push?(handle: number): number
  static_restyle?(handle: number): number
  static_horizontal_margin?(handle: number): number
  static_resize_width?(handle: number, width: number, measuredText: number): number
  static_theme?(): number
  static_place_annotations?(): number
  static_semantics?(handle: number, offset: number, limit: number): number
  static_render_evidence?(): number
  static_interaction?(): number
  static_index_members?(handle: number): number
  static_trace_members?(handle: number): number
  static_plan_filter?(): number
  static_semantic_frames?(handle: number): number
  static_render(): number
}

/** One independent, reusable target index per reader. Share a scope only across the same dataset. */
export async function loadContinuity(scope: string, source?: StaticWasmSource): Promise<ContinuityReader> {
  // The rows last indexed. If another chart stops the engine, they are indexed again in a fresh instance.
  let indexed: number[][] | undefined
  const { has, invoke, seat } = await loadInstance(source, ["static_index_members"], "static_index_close",
    send => { if (indexed) send(indexed, "static_index_members") })
  if (!has("static_index_members") || !has("static_trace_members") || !has("static_plan_filter")) {
    seat.leave()
    throw unsupported("observation continuity")
  }
  function interaction(request: unknown) {
    if (!has("static_interaction")) throw unsupported("reading continuity")
    return JSON.parse(invoke(request, "static_interaction"))
  }
  const reader = createContinuity(scope, rows => { invoke(rows, "static_index_members"); indexed = rows },
    pinned => JSON.parse(invoke(pinned, "static_trace_members")),
    (marks, pinned) => JSON.parse(invoke([marks, pinned], "static_plan_filter")),
    interaction, seat.leave)
  seat.follow(reader)
  return reader
}

const packaged = packagedModule(() => new URL("./semiotic_static_wasm.wasm", import.meta.url), "static chart")
const encoder = new TextEncoder()

// A loader refusal reads as a sentence where a host shows it to a person.
const sentences: Record<string, string> = {
  incompatibleWasm: "Incompatible static chart WASM",
  invalidInput: "Static chart requests require finite JSON values",
  inputTooLarge: "Static chart request exceeds the input limit"
}
function worded<T>(operation: () => T): T {
  try { return operation() } catch (error) {
    if (error instanceof HostError && error.message === error.code && sentences[error.code]) {
      throw new HostError(error.diagnostic, sentences[error.code])
    }
    throw error
  }
}
/** The packaged engine predates an operation. `feature` names it. */
function unsupported(feature: string, sentence = "This chart engine does not support " + feature) {
  return new HostError({ error: "unsupportedEngine", feature }, sentence)
}

/** An instance's exports and byte port, read once. Callers keep operation names and never a bound function. */
interface Engine { api: Exports, port: WasmPort }
const engines = new WeakMap<WebAssembly.Instance, Engine>()
function engineOf(instance: WebAssembly.Instance): Engine {
  let engine = engines.get(instance)
  if (!engine) {
    const port = worded(() => wasmPort(instance, { version: "static_abi_version", input: "static_input",
      outputPtr: "static_output_ptr", outputLen: "static_output_len" }, 2, ["static_render"]))
    engines.set(instance, engine = { api: instance.exports as unknown as Exports, port })
  }
  return engine
}

type Operation = Exclude<keyof Exports, "static_semantics" | "static_resize_width">
type Send = (request: unknown, operation: Operation) => string

/**
 * One loader's use of the instance every chart of the module shares.
 * `keeps` names the operations that leave something in the engine between
 * calls, and `lane` the operation that lets go of it. A module with none of
 * `keeps` holds nothing for this loader, and needs no lane. `restore` puts
 * back what the loader kept, in a fresh instance, after another chart
 * stopped the one they shared.
 */
async function loadInstance(source?: StaticWasmSource, keeps: readonly (keyof Exports)[] = [], lane?: string,
    restore?: (send: Send) => void) {
  const module = await (source === undefined ? packaged() : compileWasm(source, "static chart"))
  const exported = new Set(WebAssembly.Module.exports(module).map(({ name }) => name))
  const kept = keeps.some(name => exported.has(name))
  const seat = worded(() => seatEngine(module, "static chart", {
    lane: kept ? lane : undefined,
    restore: kept && restore ? (instance, handle) => restore((request, operation) => exchange(instance, handle, request, operation)) : undefined
  }))
  // Refuse a module this host does not speak before anything is returned.
  try { seat.enter(engineOf) } catch (error) { seat.leave(); throw error }
  function has(name: keyof Exports) {
    return seat.enter(instance => typeof engineOf(instance).api[name] === "function")
  }
  function exchange(instance: WebAssembly.Instance, handle: number, request: unknown, operation: Operation) {
    const engine = engineOf(instance)
    // The engine holds the input limit and refuses a longer request itself.
    worded(() => writeInput(engine.port, encodeJson(request, Infinity)))
    return reply(engine, (engine.api[operation] as (handle: number) => number)(handle))
  }
  const invoke: Send = (request, operation) => seat.enter((instance, handle) => exchange(instance, handle, request, operation))
  /** Run an operation that takes no request and read its reply. */
  function read(operation: (api: Exports, handle: number) => number) {
    return seat.enter((instance, handle) => {
      const engine = engineOf(instance)
      return reply(engine, operation(engine.api, handle))
    })
  }
  /** The engine's reply. A refusal is a `HostError` whose `code` is the engine's `error` and whose `diagnostic` is its whole reply. */
  function reply(engine: Engine, status: number) {
    const result = worded(() => readOutput(engine.port, Infinity))
    if (!result) throw new HostError({ error: "incompatibleWasm" }, "Invalid static chart WASM response")
    if (status !== 0) {
      const refusal = JSON.parse(result)
      throw typeof refusal?.error === "string" ? new HostError(refusal)
        : new HostError({ error: "renderFailed" }, "Static chart rendering failed")
    }
    return result
  }
  /** Ask the engine why an appearance is refused, or for the theme it resolves to. */
  function explain(appearance: Appearance, chart?: StaticRequest["chart"]): ResolvedTheme {
    if (!has("static_theme")) throw unsupported("themes")
    // A theme is sent as written, so the engine names the member it refuses.
    const [status, result] = seat.enter(instance => {
      const engine = engineOf(instance)
      worded(() => writeInput(engine.port, encoder.encode(JSON.stringify(plainJson({ theme: appearance.theme, styleRules: appearance.styleRules, chart })))))
      const status = engine.api.static_theme!()
      return [status, JSON.parse(worded(() => readOutput(engine.port, Infinity)))] as const
    })
    if (status !== 0) {
      throw result.code ? new ThemeError(result.error, result.code, result.path, result.detail)
        : new HostError({ error: "themeFailed" }, result.error ?? "Theme resolution failed")
    }
    return result.theme
  }
  /** Run an operation that carries a theme, and report a refusal in full. */
  function themed<T>(appearance: Appearance, chart: StaticRequest["chart"] | undefined, operation: () => T): T {
    try { return operation() } catch (error) {
      if (error instanceof HostError && ["invalidTheme", "invalidStyleRules"].includes(error.code) && has("static_theme")) explain(appearance, chart)
      throw error
    }
  }
  const placeAnnotations: AnnotationSolve = request => {
    if (!has("static_place_annotations")) throw unsupported("annotation placement")
    return JSON.parse(invoke(request, "static_place_annotations")).placements
  }
  const margin = () => seat.enter((instance, handle) => engineOf(instance).api.static_horizontal_margin!(handle))
  return { has, invoke, read, placeAnnotations, explain, themed, margin, seat }
}

interface Appearance { theme?: Theme; styleRules?: StyleRule[] }

/** A request whose theme and rules can cross the JSON boundary: theme
 * builders leave optional members undefined, which the engine never sees. */
function withAppearance<T extends Appearance>(request: T): T {
  if (request.theme === undefined && request.styleRules === undefined) return request
  return { ...request, ...plainJson({ theme: request.theme, styleRules: request.styleRules }) }
}

/** Resolve a theme without drawing a chart. Rejects with a `ThemeError`
 * that names the refused field. */
export async function resolveTheme(theme?: Theme, options: { styleRules?: StyleRule[]; chart?: StaticRequest["chart"]; source?: StaticWasmSource } = {}) {
  const { explain } = await loadInstance(options.source)
  return explain({ theme, styleRules: options.styleRules }, options.chart)
}

export async function loadAnnotationSolver(source?: StaticWasmSource): Promise<AnnotationSolve> {
  return (await loadInstance(source)).placeAnnotations
}

/** A stateless renderer for server frames and existing callers. */
export async function loadStaticRenderer(source?: StaticWasmSource) {
  const { invoke, themed } = await loadInstance(source)
  return (request: StaticRequest) => themed(request, request.chart,
    () => JSON.parse(invoke(withAppearance(request), "static_render")) as StaticFrame)
}

export async function loadStaticEvidenceRenderer(source?: StaticWasmSource) {
  const { has, invoke } = await loadInstance(source)
  if (!has("static_render_evidence")) throw unsupported("render evidence")
  return (request: StaticEvidenceRequest) => JSON.parse(invoke(withAppearance(request), "static_render_evidence")) as ChartWithEvidence<string>
}

/**
 * Each mounted chart owns an independent retained Rust dataset, at its own
 * handle in the instance every chart of the module shares. `dispose` lets go
 * of the rows.
 */
export async function loadRowFeed(source?: StaticWasmSource) {
  const { has, invoke, read, placeAnnotations, themed, margin, seat } = await loadInstance(source, ["static_open", "static_push"], "static_close")
  // A native feed starts at zero each time it opens. Keep revisions unique for
  // this mounted owner, including callers supplying an earlier WASM module.
  let revision = -1
  let revisionOffset = 0
  let last: string
  let chart: StaticRequest["chart"] | undefined
  const feed = {
    get revision() { return revision },
    /** Let go of the rows this chart keeps in the engine. */
    dispose() { seat.leave() },
    semanticScene: has("static_semantics") ? ((offset = 0, limit = 100) => {
      checkPage(offset, limit)
      const page = JSON.parse(read((api, handle) => api.static_semantics!(handle, offset, limit))) as SemanticScene<string>
      if (page.sourceRevision !== null) page.sourceRevision += revisionOffset
      return page
    }) : undefined,
    placeAnnotations,
    open(request: StaticRequest) {
      last = themed(request, request.chart, () => invoke(withAppearance(request), has("static_open") ? "static_open" : "static_render"))
      chart = request.chart
      revisionOffset = ++revision
      return JSON.parse(last) as StaticFrame
    },
    resizeWidth(width: number, measuredText: number) {
      if (!has("static_resize_width")) throw unsupported("responsive plot width")
      last = read((api, handle) => api.static_resize_width!(handle, width, measuredText))
      return JSON.parse(last) as StaticFrame
    },
    get canResize() { return has("static_resize_width") && has("static_horizontal_margin") },
    get horizontalMargin() { return has("static_horizontal_margin") ? margin() : undefined },
    /** Replace the theme and style rules of the open chart, keeping its rows. */
    restyle(appearance: Appearance) {
      if (!has("static_restyle")) throw unsupported("restyling")
      last = themed(appearance, chart, () => invoke(plainJson({ theme: appearance.theme, styleRules: appearance.styleRules }), "static_restyle"))
      return JSON.parse(last) as StaticFrame
    },
    push(rows: StaticRow[]) {
      const supportsPush = has("static_push")
      if (rows.length > 0) {
        if (!supportsPush) throw unsupported("push updates")
        last = invoke(rows, "static_push")
        revision++
      }
      return JSON.parse(last) as StaticFrame
    },
    lineCommand(op: "flush" | "clear") {
      if (!has("static_push")) throw unsupported("line ingestion")
      last = invoke({ op }, "static_push")
      revision++
      return JSON.parse(last) as StaticFrame
    },
    semanticFrames(): SemanticFrameReport {
      if (!has("static_semantic_frames")) throw unsupported("semantic frames")
      return JSON.parse(read((api, handle) => api.static_semantic_frames!(handle))) as SemanticFrameReport
    }
  }
  seat.follow(feed)
  return feed
}

/** Numeric IDs and text IDs are separate link identities in a chart's source namespace. */
export interface InteractionMark { id: number | string; x: number; y: number; width?: number; height?: number }
export type NetworkFootprint =
  | { id: number | string; shape: "rect"; left: number; top: number; width: number; height: number }
  | { id: number | string; shape: "circle"; x: number; y: number; r: number }
export interface StabilityReport { matched: number; entered: number; exited: number; totalDisplacement: number; maxDisplacement: number; totalAreaChange: number }

/** Query binned brush boundaries and stability in the native chart coordinate system. */
export async function loadInteraction(source?: StaticWasmSource) {
  const { has, invoke } = await loadInstance(source)
  const operation = "static_interaction"
  if (!has(operation)) throw unsupported("interaction queries", "This chart engine lacks the interaction ABI")
  const stability = (before: readonly InteractionMark[], after: readonly InteractionMark[]): StabilityReport =>
    JSON.parse(invoke({ op: "stability", before, after }, operation))
  function footprint(mark: NetworkFootprint): InteractionMark {
    if (mark.shape === "rect") return { id: mark.id, x: mark.left, y: mark.top, width: mark.width, height: mark.height }
    if (mark.shape === "circle") return { id: mark.id, x: mark.x - mark.r, y: mark.y - mark.r, width: 2 * mark.r, height: 2 * mark.r }
    throw new TypeError("Expected a rectangular or circular network node")
  }
  return {
    stability,
    /** Ambiguous question bits indexed by the set of visible observation columns. */
    viewEvidence(signals: number[][], questions: number[][], current?: number): number[] {
      return JSON.parse(invoke({ op: "viewEvidence", signals, questions, current: current ?? null }, operation))
    },
    ...layoutComparison(stability, {
      select: (items, limit, budget) =>
        JSON.parse(invoke({ op: "motionSelection", items, limit, budget }, operation)),
      frontier: (items, tasks, limit, cells, budget) =>
        JSON.parse(invoke({ op: "motionFrontier", items, tasks, limit, cells, budget }, operation))
    }),
    networkStability(before: { nodes: readonly NetworkFootprint[] }, after: { nodes: readonly NetworkFootprint[] }): StabilityReport {
      return stability(before.nodes.map(footprint), after.nodes.map(footprint))
    },
    snapBins(edges: readonly number[], start: number, end: number): [number, number] {
      return JSON.parse(invoke({ op: "snapBins", edges, start, end }, operation))
    }
  }
}
