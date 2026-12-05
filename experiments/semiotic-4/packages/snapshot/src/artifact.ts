import { HostError } from "./core/errors.js"
/** A verified-content, fixed-data scatter snapshot. The input bytes are the
 * native compiler's sealed wire encoding. All returned records are frozen. */
export const MAX_ARTIFACT_BYTES = 16 * 1024 * 1024
export interface Size { width: number; height: number }
export type Axis = "x" | "y"
export interface Labels { title: string; xLabel: string; yLabel: string; seriesLabel: string }
export type Point = [number, number, number]
export interface SnapshotAxis { field: Axis; label: string; ticks: { value: number; pixel: number; label: string }[] }
export interface SnapshotPresentation {
  title: string
  viewport: Size
  plotRect: Size & { x: number; y: number }
  axes: Record<Axis, SnapshotAxis>
  legend: { label: string; fill: string; radius: number }
  markClip: "plotRect"
  /** Absent in artifacts sealed before edge marks were drawn whole. */
  markBleed?: number
  layers: string[]
}
export interface SnapshotVariant {
  id: string
  minWidth: number
  plot: Size
  axisOrder?: [number[], number[]]
  marks: Point[]
  presentation: SnapshotPresentation
}
export interface SnapshotSemantics {
  plot: Size
  sourceRevision: number
  labels: Labels
  rows: { id: number; x: number | null; y: number | null }[]
  omissions: [number, Axis[]][]
  navigation: number[]
  xDomain: [number, number] | null
  yDomain: [number, number] | null
}
export interface SnapshotManifest {
  format: "semiotic-artifact/0.1"
  profile: "scatter-all-fields/1"
  producer: { compiler: string; engine: string; target: string }
  source: { snapshotId: string; sourceRevision: number; revisionAuthority: "producer-asserted" }
  viewportPolicy: "fixed" | "scale" | "variants"
  capabilities: string[]
  resources: []
  resourceProfile: "builtin-fonts/1"
  exportPolicy: "all-fields/1"
  assurance: { sourceGuarantees: string[]; preservedArtifactGuarantees: string[]; testedPlaybackBehavior: string[] }
}
export interface SnapshotArtifact {
  artifactId: string
  manifest: SnapshotManifest
  semantics: SnapshotSemantics
  variants: SnapshotVariant[]
}
/** A refused artifact. `code` names the reason, as every host error does. */
export class ArtifactError extends HostError {
  constructor(code: string) { super({ error: code }); this.name = "ArtifactError" }
}

function requireField(ok: unknown, code = "invalid-artifact"): asserts ok {
  if (!ok) throw new ArtifactError(code)
}
function exact(value: unknown, fields: string): void {
  requireField(value !== null && typeof value === "object" && !Array.isArray(value))
  const keys = fields.split(" ")
  requireField(Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)))
}
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n)
const u32 = (n: unknown): n is number => finite(n) && Number.isInteger(n) && n >= 0 && n <= 0xffffffff
const bounded = (n: unknown, max: number): n is number => finite(n) && n >= 0 && n <= max
const text = (s: unknown): s is string => typeof s === "string" && /[^ ]/u.test(s) &&
  !/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(s) && [...s].length <= 120
const digestPattern = /^sha256:[0-9a-f]{64}$/
function same(list: unknown, expected: readonly unknown[]): void {
  requireField(Array.isArray(list) && list.length === expected.length && expected.every((value, i) => value === list[i]))
}
function size(s: Size, max: number): void {
  exact(s, "width height")
  requireField(bounded(s.width, max) && s.width > 0 && bounded(s.height,max) && s.height > 0)
}
function pair(a: unknown, lo: number, hi: number): void {
  if (lo > hi) requireField(a === null)
  else same(a, [lo, hi])
}

// JSON.parse supplies values. This bounded structural pass detects duplicate
// named fields (including escaped spellings) and locates the exact hashed
// byte ranges without reformatting floating-point literals in JavaScript.
function scan(text: string) {
  let i = 0, values = 0, orderValues = 0
  let payload = "", semantics = ""
  function space() { while (i < text.length && " \n\t\r".includes(text[i])) i++ }
  function string(): string {
    const start = i++
    while (i < text.length) {
      const char = text[i++]
      requireField(i - start <= 4096, "artifact-string-limit")
      if (char === '"') return text.slice(start, i)
      if (char === "\\") i++
    }
    throw new ArtifactError("invalid-json")
  }
  function value(depth: number, path: string): void {
    requireField(depth <= 20, "artifact-depth")
    // Two optional per-variant axis permutations add four integers per plotted row.
    requireField(path === "axisOrder" ? ++orderValues <= 200006 : ++values <= 651000, "artifact-entity-limit")
    space()
    const start = i
    const c = text[i]
    if (c === "{" || c === "[") {
      const object = c === "{"
      const end = object ? "}" : "]"
      const keys = object ? new Set<string>() : undefined
      i++
      space()
      let count = 0
      while (i < text.length && text[i] !== end) {
        requireField(++count <= (object ? 24 : 50000), "artifact-count-limit")
        let child = path === "axisOrder" ? "axisOrder" : path === "variants" ? "variant" : ""
        if (object) {
          requireField(text[i] === '"', "invalid-json")
          const raw = string()
          const key = raw.includes("\\") ? JSON.parse(raw) as string : raw.slice(1, -1)
          requireField(!keys!.has(key), "duplicate-field")
          keys!.add(key)
          space()
          requireField(text[i++] === ":", "invalid-json")
          if (depth === 0 && key === "payload") child = "payload"
          if (path === "payload" && key === "semantics") child = "semantics"
          if (path === "payload" && key === "variants") child = "variants"
          if (path === "variant" && key === "axisOrder") child = "axisOrder"
        }
        value(depth + 1, child)
        space()
        if (text[i] === end) break
        requireField(text[i++] === ",", "invalid-json")
        space()
      }
      requireField(text[i++] === end, "invalid-json")
    } else if (c === '"') string()
    else {
      while (i < text.length && !",]} \t\r\n".includes(text[i])) i++
      requireField(i > start, "invalid-json")
      if (c === "-") requireField(Number(text.slice(start, i)) !== 0, "noncanonical-number")
    }
    if (path === "payload") payload = text.slice(start, i)
    if (path === "semantics") semantics = text.slice(start, i)
  }
  value(0, "")
  space()
  requireField(i === text.length && payload && semantics)
  return { payload, semantics }
}

async function sha256(input: string) {
  const subtle = globalThis.crypto?.subtle
  requireField(subtle, "crypto-unavailable")
  const bytes = await subtle.digest("SHA-256", new TextEncoder().encode(input))
  return "sha256:" + [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("")
}

function validateSemantics(s: SnapshotSemantics) {
  exact(s, "plot sourceRevision labels rows omissions navigation xDomain yDomain")
  size(s.plot, 4096)
  requireField(u32(s.sourceRevision))
  exact(s.labels, "title xLabel yLabel seriesLabel")
  requireField(Object.values(s.labels).every(text))
  requireField(Array.isArray(s.rows) && s.rows.length <= 50000 && Array.isArray(s.omissions) && Array.isArray(s.navigation))
  const seen = new Set<number>()
  let plotted = 0, omitted = 0, xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity
  for (const row of s.rows) {
    exact(row, "id x y")
    requireField(u32(row.id) && !seen.has(row.id) && (row.x === null || finite(row.x)) && (row.y === null || finite(row.y)))
    seen.add(row.id)
    if (row.x !== null && row.y !== null) {
      requireField(s.navigation[plotted++] === row.id)
      xmin = Math.min(xmin, row.x); xmax = Math.max(xmax, row.x)
      ymin = Math.min(ymin, row.y); ymax = Math.max(ymax, row.y)
    } else {
      const entry = s.omissions[omitted++]
      requireField(Array.isArray(entry) && entry.length === 2 && entry[0] === row.id)
      same(entry[1], row.x === null ? (row.y === null ? ["x","y"] : ["x"]) : ["y"])
    }
  }
  requireField(s.navigation.length === plotted && s.omissions.length === omitted)
  pair(s.xDomain, xmin, xmax)
  pair(s.yDomain, ymin, ymax)
}

function validatePresentation(v: SnapshotVariant, s: SnapshotSemantics) {
  const p = v.presentation
  exact(p, "markBleed" in p ? "title viewport plotRect axes legend markClip markBleed layers" : "title viewport plotRect axes legend markClip layers")
  size(p.viewport, 8192)
  exact(p.plotRect, "x y width height")
  requireField(bounded(p.plotRect.x, p.viewport.width) && bounded(p.plotRect.y, p.viewport.height))
  requireField(p.plotRect.width === v.plot.width && p.plotRect.height === v.plot.height &&
    p.plotRect.x + v.plot.width <= p.viewport.width && p.plotRect.y + v.plot.height <= p.viewport.height)
  requireField(p.title === s.labels.title && p.markClip === "plotRect")
  // The pinned point radius and half the pinned selection stroke.
  requireField(p.markBleed === undefined || p.markBleed === 4)
  same(p.layers, ["axes","marks","labels","legend"])
  exact(p.legend, "label fill radius")
  requireField(p.legend.label === s.labels.seriesLabel && p.legend.fill === "#2468ac" && p.legend.radius === 3)
  exact(p.axes, "x y")
  for (const a of ["x","y"] as const) {
    const axis = p.axes[a]
    exact(axis, "field label ticks")
    requireField(axis.field === a && axis.label === s.labels[a === "x" ? "xLabel" : "yLabel"])
    const domain = a === "x" ? s.xDomain : s.yDomain
    requireField(Array.isArray(axis.ticks) && axis.ticks.length <= 3)
    requireField(domain ? axis.ticks.length > 0 : axis.ticks.length === 0)
    for (const tick of axis.ticks) {
      exact(tick, "value pixel label")
      requireField(domain && finite(tick.value) && tick.value >= domain[0] && tick.value <= domain[1] &&
        bounded(tick.pixel, a === "x" ? v.plot.width : v.plot.height) && text(tick.label) &&
        Number(tick.label) === tick.value)
    }
    if (domain) {
      requireField(axis.ticks[0].value === domain[0])
      if (axis.ticks.length > 1) {
        requireField(axis.ticks.at(-1)!.value === domain[1])
        requireField(axis.ticks.every((tick, i) => i === 0 || tick.value > axis.ticks[i - 1].value))
      }
    }
  }
}

function validateManifest(m: SnapshotManifest) {
  exact(m, "format profile producer source viewportPolicy capabilities resources resourceProfile exportPolicy assurance")
  requireField(m.format === "semiotic-artifact/0.1" && m.profile === "scatter-all-fields/1", "unsupported-version")
  requireField(["fixed","scale","variants"].includes(m.viewportPolicy), "unsupported-viewport")
  exact(m.producer, "compiler engine target")
  requireField(typeof m.producer.compiler === "string" && digestPattern.test(m.producer.compiler) &&
    typeof m.producer.engine === "string" && digestPattern.test(m.producer.engine) && text(m.producer.target))
  exact(m.source, "snapshotId sourceRevision revisionAuthority")
  requireField(m.source.revisionAuthority === "producer-asserted" && u32(m.source.sourceRevision) &&
    typeof m.source.snapshotId === "string" && digestPattern.test(m.source.snapshotId))
  requireField(Array.isArray(m.capabilities))
  same(m.capabilities, ["hover/1","keyboard/1","selection-single/1","table/1", ...(m.viewportPolicy === "variants" ? ["variants/1"] : []), ...(m.capabilities.includes("spatial-navigation/1") ? ["spatial-navigation/1"] : [])])
  same(m.resources, [])
  requireField(m.resourceProfile === "builtin-fonts/1" && m.exportPolicy === "all-fields/1","unsupported-profile")
  exact(m.assurance, "sourceGuarantees preservedArtifactGuarantees testedPlaybackBehavior")
  same(m.assurance.sourceGuarantees, [])
  requireField(Array.isArray(m.assurance.preservedArtifactGuarantees))
  if (m.assurance.preservedArtifactGuarantees.length > 0) {
    requireField(m.producer.target === "aarch64-macos")
    same(m.assurance.preservedArtifactGuarantees, ["P09/native-point-body/b47cdeaf3/aarch64-apple-darwin"])
  }
  same(m.assurance.testedPlaybackBehavior, ["scatter-player/1"])
}

function validateVariants(variants: SnapshotVariant[], s: SnapshotSemantics, policy: SnapshotManifest["viewportPolicy"], spatial: boolean) {
  requireField(Array.isArray(variants) && variants.length === (policy === "variants" ? 2 : 1))
  for (const [i,v] of variants.entries()) {
    exact(v, spatial ? "id minWidth plot marks presentation axisOrder" : "id minWidth plot marks presentation")
    size(v.plot,4096)
    requireField(v.id === "v" + i && u32(v.minWidth) && (i === 0 ? v.minWidth === 0 : v.minWidth > 0 && v.minWidth <= 4096))
    requireField(policy === "variants" || (v.plot.width === s.plot.width && v.plot.height === s.plot.height))
    requireField(Array.isArray(v.marks) && v.marks.length === s.navigation.length)
    for (const [j,point] of v.marks.entries()) {
      requireField(Array.isArray(point) && point.length === 3 && point[0] === s.navigation[j] &&
        bounded(point[1],v.plot.width) && bounded(point[2],v.plot.height))
    }
    if (spatial) {
      requireField(Array.isArray(v.axisOrder) && v.axisOrder.length === 2)
      for (const [axis, order] of v.axisOrder.entries()) {
        requireField(Array.isArray(order) && order.length === v.marks.length)
        let previous = -1
        for (const i of order) {
          requireField(u32(i) && i < v.marks.length)
          if (previous >= 0) {
            const a = v.marks[previous][axis + 1], b = v.marks[i][axis + 1]
            requireField(a < b || (a === b && previous < i))
          }
          previous = i
        }
      }
    }
    validatePresentation(v,s)
  }
}

function freeze(value: unknown): void {
  if (!value || typeof value !== "object") return
  for (const child of Object.values(value)) freeze(child)
  Object.freeze(value)
}

export async function loadArtifact(input: string | Uint8Array): Promise<SnapshotArtifact> {
  requireField(typeof input === "string" || input instanceof Uint8Array)
  requireField((typeof input === "string" ? input.length : input.byteLength) <= MAX_ARTIFACT_BYTES, "artifact-too-large")
  let wire: string
  try {
    wire = typeof input === "string" ? input : new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(input)
  } catch { throw new ArtifactError("invalid-utf8") }
  requireField(typeof input !== "string" || new TextEncoder().encode(wire).length <= MAX_ARTIFACT_BYTES, "artifact-too-large")
  let spans: ReturnType<typeof scan>
  let envelope
  try {
    spans = scan(wire)
    envelope = JSON.parse(wire)
  } catch (error) {
    if (error instanceof ArtifactError) throw error
    throw new ArtifactError("invalid-json")
  }
  exact(envelope, "artifactId payload")
  requireField(typeof envelope.artifactId === "string" && digestPattern.test(envelope.artifactId))
  exact(envelope.payload, "manifest semantics variants")
  const { manifest,semantics,variants } = envelope.payload
  validateManifest(manifest)
  const [artifactId,snapshotId] = await Promise.all([
    sha256(spans.payload), sha256("semiotic/native-scatter-v1/all-fields/builtin-fonts-v1\n" + spans.semantics)
  ])
  requireField(artifactId === envelope.artifactId && snapshotId === manifest.source.snapshotId, "integrity-mismatch")
  validateSemantics(semantics)
  requireField(semantics.sourceRevision === manifest.source.sourceRevision, "source-mismatch")
  validateVariants(variants,semantics,manifest.viewportPolicy,manifest.capabilities.includes("spatial-navigation/1"))
  const result = {artifactId,manifest,semantics,variants}
  freeze(result)
  return result
}
