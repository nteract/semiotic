import { createContinuity, type ContinuityReader } from "./core/continuity.js"
import type { SemanticFrameReport, StaticFrame, StaticRequest, StaticEvidenceRequest, StaticRow, StaticWasmSource } from "./types.js"
import { layoutComparison } from "./layout.js"
import { checkPage, type ChartWithEvidence, type SemanticScene } from "./core/semantic.js"
import type { AnnotationSolve } from "./annotation-layer.js"
import { plainJson, ThemeError, type ResolvedTheme, type StyleRule, type Theme } from "./core/theme.js"

import { HostError } from "./core/errors.js"
import { compileWasm, encodeJson, packagedModule, readOutput, wasmPort, writeInput } from "./core/loader.js"
export { HostError } from "./core/errors.js"

/** The engine's own operations. The memory and byte exchange are read through the shared port. */
interface Exports {
  static_open?(): number
  static_push?(): number
  static_restyle?(): number
  static_theme?(): number
  static_place_annotations?(): number
  static_semantics?(offset: number, limit: number): number
  static_render_evidence?(): number
  static_interaction?(): number
  static_index_members?(): number
  static_trace_members?(): number
  static_plan_filter?(): number
  static_semantic_frames?(): number
  static_render(): number
}

/** One independent, reusable target index per reader. Share a scope only across the same dataset. */
export async function loadContinuity(scope: string, source?: StaticWasmSource): Promise<ContinuityReader> {
  const { api, invoke } = await loadInstance(source)
  const index = api.static_index_members
  const trace = api.static_trace_members
  const filter = api.static_plan_filter
  if (!index || !trace || !filter) throw unsupported("observation continuity")
  function interaction(request: unknown) {
    if (!api.static_interaction) throw unsupported("reading continuity")
    return JSON.parse(invoke(request, api.static_interaction))
  }
  return createContinuity(scope, rows => { invoke(rows, index) },
    pinned => JSON.parse(invoke(pinned, trace)),
    (marks, pinned) => JSON.parse(invoke([marks, pinned], filter)),
    interaction)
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

async function loadInstance(source?: StaticWasmSource) {
  const module = await (source === undefined ? packaged() : compileWasm(source, "static chart"))
  const instance = new WebAssembly.Instance(module)
  const api = instance.exports as unknown as Exports
  const port = worded(() => wasmPort(instance, { version: "static_abi_version", input: "static_input",
    outputPtr: "static_output_ptr", outputLen: "static_output_len" }, 1, ["static_render"]))
  function invoke(request: unknown, operation: () => number) {
    // The engine holds the input limit and refuses a longer request itself.
    worded(() => writeInput(port, encodeJson(request, Infinity)))
    return read(operation())
  }
  /** The engine's reply. A refusal is a `HostError` whose `code` is the engine's `error` and whose `diagnostic` is its whole reply. */
  function read(status: number) {
    const result = worded(() => readOutput(port, Infinity))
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
    if (!api.static_theme) throw unsupported("themes")
    // A theme is sent as written, so the engine names the member it refuses.
    worded(() => writeInput(port, encoder.encode(JSON.stringify(plainJson({ theme: appearance.theme, styleRules: appearance.styleRules, chart })))))
    const status = api.static_theme()
    const result = JSON.parse(worded(() => readOutput(port, Infinity)))
    if (status !== 0) {
      throw result.code ? new ThemeError(result.error, result.code, result.path, result.detail)
        : new HostError({ error: "themeFailed" }, result.error ?? "Theme resolution failed")
    }
    return result.theme
  }
  /** Run an operation that carries a theme, and report a refusal in full. */
  function themed<T>(appearance: Appearance, chart: StaticRequest["chart"] | undefined, operation: () => T): T {
    try { return operation() } catch (error) {
      if (error instanceof HostError && ["invalidTheme", "invalidStyleRules"].includes(error.code) && api.static_theme) explain(appearance, chart)
      throw error
    }
  }
  const placeAnnotations: AnnotationSolve = request => {
    if (!api.static_place_annotations) throw unsupported("annotation placement")
    return JSON.parse(invoke(request, api.static_place_annotations)).placements
  }
  return { api, invoke, read, placeAnnotations, explain, themed }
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
  const { api, invoke, themed } = await loadInstance(source)
  return (request: StaticRequest) => themed(request, request.chart,
    () => JSON.parse(invoke(withAppearance(request), api.static_render)) as StaticFrame)
}

export async function loadStaticEvidenceRenderer(source?: StaticWasmSource) {
  const { api, invoke } = await loadInstance(source)
  if (!api.static_render_evidence) throw unsupported("render evidence")
  const op = api.static_render_evidence
  return (request: StaticEvidenceRequest) => JSON.parse(invoke(withAppearance(request), op)) as ChartWithEvidence<string>
}

/** Each mounted chart owns an independent retained Rust dataset. */
export async function loadRowFeed(source?: StaticWasmSource) {
  const { api, invoke, read, placeAnnotations, themed } = await loadInstance(source)
  // A native feed starts at zero each time it opens. Keep revisions unique for
  // this mounted owner, including callers supplying an earlier WASM module.
  let revision = -1
  let revisionOffset = 0
  let last: string
  let chart: StaticRequest["chart"] | undefined
  return {
    get revision() { return revision },
    semanticScene: api.static_semantics && ((offset = 0, limit = 100) => {
      checkPage(offset, limit)
      const page = JSON.parse(read(api.static_semantics!(offset, limit))) as SemanticScene<string>
      if (page.sourceRevision !== null) page.sourceRevision += revisionOffset
      return page
    }),
    placeAnnotations,
    open(request: StaticRequest) {
      last = themed(request, request.chart, () => invoke(withAppearance(request), api.static_open ?? api.static_render))
      chart = request.chart
      revisionOffset = ++revision
      return JSON.parse(last) as StaticFrame
    },
    /** Replace the theme and style rules of the open chart, keeping its rows. */
    restyle(appearance: Appearance) {
      const restyle = api.static_restyle
      if (!restyle) throw unsupported("restyling")
      last = themed(appearance, chart, () => invoke(plainJson({ theme: appearance.theme, styleRules: appearance.styleRules }), restyle))
      return JSON.parse(last) as StaticFrame
    },
    push(rows: StaticRow[]) {
      if (rows.length > 0) {
        if (!api.static_push) throw unsupported("push updates")
        last = invoke(rows, api.static_push)
        revision++
      }
      return JSON.parse(last) as StaticFrame
    },
    lineCommand(op: "flush" | "clear") {
      if (!api.static_push) throw unsupported("line ingestion")
      last = invoke({ op }, api.static_push)
      revision++
      return JSON.parse(last) as StaticFrame
    },
    semanticFrames(): SemanticFrameReport {
      if (!api.static_semantic_frames) throw unsupported("semantic frames")
      return JSON.parse(read(api.static_semantic_frames())) as SemanticFrameReport
    }
  }
}

/** Numeric IDs and text IDs are separate link identities in a chart's source namespace. */
export interface InteractionMark { id: number | string; x: number; y: number; width?: number; height?: number }
export type NetworkFootprint =
  | { id: number | string; shape: "rect"; left: number; top: number; width: number; height: number }
  | { id: number | string; shape: "circle"; x: number; y: number; r: number }
export interface StabilityReport { matched: number; entered: number; exited: number; totalDisplacement: number; maxDisplacement: number; totalAreaChange: number }

/** Query binned brush boundaries and stability in the native chart coordinate system. */
export async function loadInteraction(source?: StaticWasmSource) {
  const { api, invoke } = await loadInstance(source)
  const operation = api.static_interaction
  if (!operation) throw unsupported("interaction queries", "This chart engine lacks the interaction ABI")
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
