import type { BrushRegion } from "./brush.js"
import type { ContinuityOwner, ContinuityReader, ContributorId, ContributorMark, ObservationPin } from "./continuity.js"
import type { ChartState, ObservedMark } from "./observations.js"
import type { HighlightSurface, LinkRow, LinkSnapshot } from "./keyed-table.js"
import { expandMembers } from "./continuity.js"
import { isContributorReading, observeSemanticPages, type SemanticScene, type SemanticShape } from "./semantic.js"
import { highlightLayer, type LinkStyles, type LinkMatch, type LinkVeil } from "./highlight-layer.js"
import { seriesLegend, type NamedSeries } from "./series.js"

type Id = ContributorId
export interface LinkedChart extends ContinuityOwner {
  readonly ready?: Promise<unknown>
  readonly geometryRevision?: number
  state(): ChartState
  subscribe(listener: (state: ChartState) => void): () => void
  highlightSurface(): HighlightSurface
  /** Set what the chart's brushes hold, or clear them with null. A link restores a saved brush through it. */
  brush?(next: Record<string, readonly [number, number]> | null): void
}
type Extents = NonNullable<ChartState["brushed"]>
/** How the brushes of linked views combine. */
export type LinkBrush = "intersect" | "union" | "crossfilter"
export interface LinkedLegend {
  container: HTMLElement
  title: string
  entries: readonly NamedSeries[]
  /** Every drawn reading contributes its records to the named key, if any. */
  series(row: LinkRow): string | undefined
}
export interface LinkedView {
  /** Supply a separate categorical legend for charts without an interactive key. */
  legend?: LinkedLegend
  chart: LinkedChart
  /** Omit to use retained contributors. Use "id" only for one mark per source record. */
  members?: "id" | ((row: LinkRow) => readonly Id[])
  /** The source records behind each contributor, when the chart's own rows are totals. */
  records?: (rowId: Id) => readonly Id[]
}
export interface LinkOrigin { view: string; id: Id; legend?: true }
/** One publication of the linked marks and their source records. */
export interface LinkedReading {
  readonly scope: string
  /** Recheck after any further work before displaying or exporting a result. */
  isCurrent(): boolean
  /** Returns null if any view changed, or the rows are ahead of the drawing. */
  page(view: string, offset: number, limit: number): Promise<SemanticScene | null>
  /** The indexed source IDs for this mark. Absent for omitted marks and retired readings. */
  members(view: string, id: Id): readonly Id[] | undefined
}
export interface CrossHighlight {
  source: LinkOrigin
  kind: "preview" | "pin"
  members: readonly Id[]
  matches: readonly LinkMatch[]
  legendMatches: readonly LinkMatch[]
  locks: readonly LinkOrigin[]
}
/** Everything a reader chose across the linked views. */
export interface LinkState {
  /** What a hovered, focused or pinned mark or legend entry highlights across the views, or null. */
  highlight: CrossHighlight | null
  /** What each brushed view holds, by view and then by axis, or null when no view is brushed. */
  brushed: Readonly<Record<string, Extents>> | null
  /** True while a reader is still dragging a brush. */
  brushing: boolean
  /** The records the brushes leave in, or null when no view is brushed. */
  passing: readonly Id[] | null
}
/** Only reader choices survive a restart. The views supply the current data. */
export interface LinkCheckpoint {
  version: 1
  scope: string
  pin: { source: LinkOrigin; members: readonly Id[] } | null
  locks: readonly { view: string; id: string }[]
  /** What each brushed view held, by view and then by axis. */
  brushed?: Readonly<Record<string, Readonly<Record<string, readonly [number, number]>>>>
}
export interface LinkOptions {
  /** Restore a record pin, live legend queries and brushes from the same source namespace. */
  resume?: LinkCheckpoint
  styles?: LinkStyles
  /** Set false when the application owns the pin. Hover and focus still preview. */
  selection?: boolean
  /**
   * How the views' brushes combine. A view joins when its request put a brush
   * on an axis. "intersect", the default, keeps the records inside every
   * brush. "union" keeps those inside any. "crossfilter" shows in each view
   * the records inside every other view's brush, so a view's own brush never
   * hides its own marks. False leaves each brush to its own chart.
   */
  brush?: LinkBrush | false
  /** How marks the brushes leave out are washed out: the wash's color, and its strength from 0 to 1. */
  veil?: { fill?: string; opacity?: number }
  onChange?(state: LinkState): void
  onError?(error: unknown): void
}

const slack = .5
type Dimension = "x" | "y"
const edges = (shape: Extract<SemanticShape, { kind: "rect" }>, dim: Dimension) =>
  dim === "x" ? [shape.x, shape.x + shape.width] : [shape.y, shape.y + shape.height]
const onZero = (edge: number, zero: number) => Math.abs(edge - zero) <= slack

/**
 * Whether a view's rectangles are bars along an axis: most of them stand on
 * its zero. The boxes of points and the floating steps of a waterfall do not.
 */
export function standsOnZero(shapes: Iterable<SemanticShape>, zero: number | undefined, dim: Dimension) {
  if (zero === undefined) return false
  let rects = 0, standing = 0
  for (const shape of shapes) {
    if (shape.kind !== "rect") continue
    rects++
    if (edges(shape, dim).some(edge => onZero(edge, zero))) standing++
  }
  return rects > 0 && standing * 2 >= rects
}

/**
 * Whether a mark is inside a brushed part of its plot. A mark is inside a
 * brush that holds its centre. Along an axis where the view's rectangles are
 * `bars`, a bar that stands on zero is inside a brush that holds its other
 * end, so a brush along a value axis picks bars by value.
 */
export function insideBrush(shape: SemanticShape, { x, y, width, height, zero }: BrushRegion, bars: Partial<Record<Dimension, boolean>> = {}) {
  const held = (at: number, low: number, high: number) => at >= low - slack && at <= high + slack
  if (shape.kind === "point") return held(shape.x, x, x + width) && held(shape.y, y, y + height)
  const along = (dim: Dimension, low: number, high: number) => {
    const [from, to] = edges(shape, dim), origin = zero[dim]
    if (bars[dim] && origin !== undefined) {
      const starts = onZero(from, origin), ends = onZero(to, origin)
      if (starts || ends) return held(starts && ends ? origin : starts ? to : from, low, high)
    }
    return held((from + to) / 2, low, high)
  }
  return along("x", x, x + width) && along("y", y, y + height)
}

const spans = (value: unknown): value is Extents => !!value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length > 0 && Object.values(value).every(span => Array.isArray(span) && span.length === 2 &&
    span.every(Number.isFinite) && span[0] <= span[1])

function readCheckpoint(scope: string, views: Set<string>, saved: LinkCheckpoint) {
  const valid = (id: Id) => typeof id === "string" ? id.length > 0 : Number.isSafeInteger(id)
  if (!saved || saved.version !== 1 || saved.scope !== scope || !Array.isArray(saved.locks))
    throw TypeError("Expected a linked checkpoint for this scope")
  const { pin } = saved
  if (pin !== null) {
    const source = pin?.source
    if (!source || !views.has(source.view) || !valid(source.id) ||
      (source.legend !== undefined && (source.legend !== true || typeof source.id !== "string")) ||
      !Array.isArray(pin.members) || !pin.members.length || ![...pin.members].every(valid) ||
      new Set(pin.members).size !== pin.members.length) throw TypeError("Invalid linked pin")
  }
  const locks = new Map<string, Set<string>>()
  for (const lock of saved.locks) {
    if (!lock || !views.has(lock.view) || typeof lock.id !== "string" || !lock.id ||
        locks.get(lock.view)?.has(lock.id)) throw TypeError("Invalid linked legend lock")
    if (!locks.has(lock.view)) locks.set(lock.view, new Set())
    locks.get(lock.view)!.add(lock.id)
  }
  const brushed = new Map<string, Extents>()
  if (saved.brushed !== undefined) {
    if (!saved.brushed || typeof saved.brushed !== "object" || Array.isArray(saved.brushed)) throw TypeError("Invalid linked brushes")
    for (const [view, extents] of Object.entries(saved.brushed)) {
      if (!views.has(view) || !spans(extents)) throw TypeError("Invalid linked brush")
      brushed.set(view, extents)
    }
  }
  const source = pin?.source
  return {
    brushed,
    pin: pin && source ? {
      source: { view: source.view, id: source.id, ...(source.legend && { legend: true as const }) },
      members: Object.freeze([...pin.members]),
    } : null,
    locks,
  }
}

const key = (mark: ObservedMark | null) => mark?.sourceId ?? mark?.id
function versionReader(chart: LinkedChart) {
  const revision = chart.highlightSurface().markRevision
  return () => {
    const { generation, sourceRevision } = chart.state()
    return [generation, revision?.() ?? sourceRevision, chart.geometryRevision ?? 0].join("/")
  }
}

export type Legend = NonNullable<HighlightSurface["legend"]>

function connectLegend({ chart, legend }: LinkedView, stops: (() => void)[]) {
  const surface = chart.highlightSurface()
  if (!legend) return surface.legend
  if (surface.legend) throw TypeError("Use either the chart's interactive legend or a linked legend")
  const names = new Set(legend.entries.map(entry => entry.label))
  if (!names.size || names.size !== legend.entries.length || [...names].some(name => typeof name !== "string" || !name.trim()))
    throw TypeError("Expected nonempty, distinct legend labels")
  const controls = seriesLegend(surface.element, legend.title, () => {})
  stops.push(controls.dispose)
  controls.update(legend.entries, (_, fill) => fill)
  legend.container.append(controls.element)
  return {
    controls,
    series(row: LinkRow) {
      const name = legend.series(row)
      if (name !== undefined && !names.has(name)) throw TypeError("Undeclared legend entry " + name)
      return name
    }
  }
}

/** Join the geometry and its evidence at the same committed revision. */
async function readView(view: string, { chart, members, records: expand }: LinkedView, stamp: () => string, legend?: Legend) {
  const before = stamp()
  const surface = { ...chart.highlightSurface(), legend }
  const series = new Map<string, Set<Id>>()
  const retained = members ? undefined : surface.contributorFrame?.() ?? chart.contributorFrame?.()
  if (!members && !retained) throw Error("Provide mark contributors for " + view + " or supply stable source IDs or a published trace")
  if (retained && retained.sourceRevision !== chart.state().sourceRevision) throw Error("Stale contributors for " + view)
  const lookup = new Map(retained?.marks.map(mark => [mark.id, mark.members]))
  if (retained && lookup.size !== retained.marks.length) throw Error("Duplicate contributor mark in " + view)
  const shapes = new Map<Id, SemanticShape>()
  const records = new Map<Id, readonly Id[]>()
  let evidence: LinkSnapshot["evidence"] | undefined
  function collect(rows: Iterable<LinkRow>) {
    for (const row of rows) {
      const { id, shape } = row
      if (!shape || !isContributorReading(row, typeof members === "function")) continue
      const own = members === "id" ? [id] : members ? members(row) : lookup.get(id)
      if (!Array.isArray(own)) throw TypeError("Missing contributors for " + view + " mark " + id)
      const ids = expand ? expandMembers(own, expand) : own
      if (!ids.length) continue // An empty bin or decorative reading has no evidence to transfer.
      if (shapes.has(id)) throw Error("Duplicate reading in " + view)
      shapes.set(id, shape)
      records.set(id, Object.freeze([...new Set<Id>(ids)]))
      const name = legend?.series(row)
      if (name !== undefined) {
        if (!series.has(name)) series.set(name, new Set())
        const group = series.get(name)!
        for (const member of ids) group.add(member)
      }
    }
  }
  if (surface.readMarks) {
    const snapshot = surface.readMarks()
    evidence = snapshot.evidence
    collect(snapshot.rows)
  } else {
    for await (const page of observeSemanticPages(chart, { pageSize: 512 })) {
      const { generation, sourceRevision } = chart.state()
      evidence = page.evidence
      if (page.sourceRevision !== sourceRevision || (page.sourceGeneration !== undefined && page.sourceGeneration !== generation) ||
        (page.evidence.presentation && page.evidence.presentation.presentedRevision !== sourceRevision))
        throw Error("Unpresented revision in " + view)
      collect(page.table.rows)
    }
  }
  if (!evidence || stamp() !== before) throw Error("Chart changed while linking " + view)
  return { records, series, shapes, regions: surface.brushRegions, stamp: before, layer: highlightLayer({ evidence, shapes, surface }) }
}

type Target = Awaited<ReturnType<typeof readView>>

/** What the linked brushes hold together, and what they leave of each view. */
interface Brushing {
  key: string
  brushed: Readonly<Record<string, Extents>>
  brushing: boolean
  passing: readonly Id[]
  veils: Map<string, LinkVeil>
}

/** One Rust posting index across all the views. A regrouping never expands
 * the original selection through an intermediate aggregate. `load` gives the
 * index: each package that links charts brings its own copy of the engine. */
export async function linkViews(scope: string, views: Record<string, LinkedView>, options: LinkOptions,
  legends: Map<string, Legend>, load: (scope: string) => Promise<ContinuityReader>) {
  // Bind the mounts before awaiting readiness. A caller can reuse its view
  // configuration for another chart with the same counters and mark IDs.
  // Only the contributor mappings are meant to change on refresh.
  const attached: Record<string, LinkedView> = Object.fromEntries(Object.entries(views).map(([name, view]) => [name, {
    chart: view.chart, legend: view.legend,
    get members() { return view.members },
    get records() { return view.records },
  }]))
  const entries = Object.entries(attached)
  if (!entries.length || entries.some(([name]) => !name)) throw TypeError("Expected named views")
  const mode = options.brush ?? "intersect"
  if (mode !== false && mode !== "intersect" && mode !== "union" && mode !== "crossfilter")
    throw TypeError('Expected brush to be "intersect", "union", "crossfilter" or false')
  const wash = options.veil?.opacity ?? .72
  if (!Number.isFinite(wash) || wash < 0 || wash > 1) throw TypeError("Expected a veil opacity from 0 to 1")
  let resume = options.resume === undefined ? undefined :
    readCheckpoint(scope, new Set(entries.map(([view]) => view)), options.resume)
  await Promise.all(entries.map(([, { chart }]) => chart.ready))
  const versions = new Map(entries.map(([view, { chart }]) => [view, versionReader(chart)]))
  const reader = await load(scope)
  let active = true
  let paused = false
  let ticket = 0
  let sourceEpoch = 0
  let flight: Promise<void> | undefined
  const awaited = new WeakSet<Promise<void>>()
  let remap = false
  let styles = options.styles ?? {}
  let targets = new Map<string, Target>()
  let preview: LinkOrigin | null = null
  let pin: LinkOrigin | null = null
  let original: ObservationPin | undefined
  let pinVersion: string | undefined
  let capture: ((source: LinkOrigin) => ObservationPin | undefined) | undefined
  let current: CrossHighlight | null = null
  let brushes: Brushing | null = null
  let project: (() => void) | undefined
  const stops: (() => void)[] = []
  const report = (): LinkState => Object.freeze({ highlight: current, brushed: brushes?.brushed ?? null,
    brushing: brushes?.brushing ?? false, passing: brushes?.passing ?? null })

  function clear() {
    for (const { layer } of targets.values()) layer.clear()
    if (current || brushes) {
      current = brushes = null
      options.onChange?.(report())
    }
  }

  /**
   * What the views' brushes hold together. Each brushed view names the
   * records behind the marks inside its brush, and every view is left the
   * share of each mark that passes.
   */
  function brushing(): Brushing | null {
    if (mode === false) return null
    const activeBrushes: [string, Extents, readonly BrushRegion[]][] = []
    let dragging = false
    for (const [view, { chart }] of entries) {
      const target = targets.get(view)
      const state = chart.state()
      const regions = state.brushed && target?.regions?.()
      // A view whose brushes do not mark out part of its plot keeps its brush to itself.
      if (!target || !state.brushed || !regions?.length) continue
      activeBrushes.push([view, state.brushed, regions])
      dragging ||= state.brushing
    }
    if (!activeBrushes.length) return null
    // Moving between marks changes the preview but usually leaves every brush alone.
    const key = JSON.stringify([dragging, activeBrushes, [...targets].map(([view, target]) => [view, target.stamp])])
    if (brushes?.key === key) return brushes
    const brushed = Object.fromEntries(activeBrushes.map(([view, extent]) => [view, extent]))
    const picked = new Map<string, Set<Id>>()
    for (const [view, , regions] of activeBrushes) {
      const target = targets.get(view)!
      const records = new Set<Id>()
      const bars = regions.map(({ zero }) => ({ x: standsOnZero(target.shapes.values(), zero.x, "x"),
        y: standsOnZero(target.shapes.values(), zero.y, "y") }))
      for (const [id, shape] of target.shapes) {
        if (regions.some((region, i) => insideBrush(shape, region, bars[i]))) for (const member of target.records.get(id)!) records.add(member)
      }
      picked.set(view, records)
    }
    const combine = (sets: Set<Id>[]) => {
      if (mode === "union") return new Set(sets.flatMap(set => [...set]))
      const [first, ...rest] = [...sets].sort((a, b) => a.size - b.size)
      return new Set([...first].filter(id => rest.every(set => set.has(id))))
    }
    const all = combine([...picked.values()])
    const veils = new Map<string, LinkVeil>()
    for (const [view, target] of targets) {
      const others = mode === "crossfilter" ? [...picked].filter(([name]) => name !== view).map(([, set]) => set) : undefined
      // Under a crossfilter a view's own brush hides none of its marks.
      if (others && !others.length) continue
      const passing = others ? combine(others) : all
      const shares = new Map<Id, number>(), rows = dragging ? undefined : new Map<Id, string>()
      for (const [id, members] of target.records) {
        let shared = 0
        for (const member of members) if (passing.has(member)) shared++
        if (!shared) continue
        shares.set(id, shared / members.length)
        rows?.set(id, members.length === 1 ? "In the brush" : "In the brush · " + shared + " of " + members.length + " records")
      }
      veils.set(view, { shares, rows, opacity: wash, fill: options.veil?.fill })
    }
    return { key, brushed: Object.freeze(brushed), brushing: dragging, passing: Object.freeze([...all]), veils }
  }

  function draw() {
    if (!active || !project) return
    try { project() } catch (error) { clear(); throw error }
  }

  function invalidate() {
    ++ticket
    project = undefined
    clear()
    if (!paused && !flight) {
      const pending = schedule()
      void pending.catch(error => { if (!awaited.has(pending)) fail(error) })
    }
  }

  // One promise follows superseding reads through the latest publication.
  // Automatic refreshes reuse views whose data and geometry haven't changed.
  function schedule() {
    return flight ??= Promise.resolve().then(async () => {
      try {
        while (active && !paused) {
          const run = ticket
          try {
            const next = await Promise.all(entries.map(async ([view, entry]) => {
              const stamp = versions.get(view)!
              const cached = targets.get(view)
              const target = !remap && cached?.stamp === stamp() ? cached : await readView(view, entry, stamp, legends.get(view))
              return [view, target] as const
            }))
            if (!active || paused || run !== ticket) continue
            remap = false
            targets = new Map(next)
            publish(run)
            if (run === ticket) return
          } catch (error) {
            if (active && run === ticket) throw error
          }
        }
      } finally { flight = undefined }
    })
  }

  function refresh() {
    if (!active) return Promise.resolve()
    paused = false
    remap = true
    ++ticket
    project = undefined
    clear()
    const pending = schedule()
    awaited.add(pending)
    return pending
  }

  function publish(run: number) {
    const index = new Map<string, Map<Id, number>>()
    const keys = new Map<string, Map<Id, number>>()
    const marks: ContributorMark[] = []
    const origins: LinkOrigin[] = []
    for (const [view, target] of targets) {
      if (versions.get(view)!() !== target.stamp) throw Error("Stale linked view " + view)
      const codes = new Map<Id, number>()
      index.set(view, codes)
      for (const [id, members] of target.records) {
        codes.set(id, marks.length)
        origins.push({ view, id })
        marks.push({ id: marks.length, members })
      }
      const legend = new Map<Id, number>()
      keys.set(view, legend)
      for (const [id, members] of target.series) {
        legend.set(id, marks.length)
        origins.push({ view, id, legend: true })
        marks.push({ id: marks.length, members: [...members] })
      }
    }
    // Local chart generations are independent. The joining dataset lasts
    // for this attachment, and every rebuild gets a fresh index revision.
    const frame = reader.publish({ generation: 0, sourceRevision: run, marks })
    const lookup = (source: LinkOrigin) => (source.legend ? keys : index).get(source.view)?.get(source.id)
    capture = source => {
      const id = lookup(source)
      return id === undefined ? undefined : frame.pin(id)
    }
    // Wait for the first complete index. Never publish a choice from just
    // one remounted view or replace original IDs with a new group's members.
    if (resume) {
      for (const [view] of resume.brushed) if (!attached[view].chart.brush) throw Error("Cannot restore brush for " + view)
      if (resume.pin?.source.legend && !legends.has(resume.pin.source.view))
        throw Error("Cannot restore legend for " + resume.pin.source.view)
      for (const view of resume.locks.keys()) {
        if (!legends.get(view)?.controls.restoreLocks) throw Error("Cannot restore legend for " + view)
      }
      pin = resume.pin?.source ?? null
      original = resume.pin && pin ? { scope, generation: 0, sourceRevision: run, origin: "declared",
        id: pin.id, members: resume.pin.members } : undefined
      for (const [view, { controls }] of legends) {
        const labels = resume.locks.get(view)
        if (labels || controls.state().locked.length) controls.restoreLocks?.([...(labels ?? [])])
      }
      const saved = resume.brushed
      resume = undefined
      for (const [view, extents] of saved) attached[view].chart.brush!(extents)
    }
    if (pin && !original) {
      if (targets.get(pin.view)?.stamp === pinVersion) original = capture(pin)
      if (!original) pin = null
    }
    project = () => {
      const before = brushes
      brushes = brushing()
      // Nothing is hovered, pinned or locked: the brushes' wash is all there is to draw.
      const rest = () => {
        for (const [view, target] of targets) target.layer.paint([], styles, undefined, brushes?.veils.get(view))
        if (!current && brushes === before) return
        current = null
        options.onChange?.(report())
      }
      // A lock follows a named series as its membership changes. Unlike a
      // mark pin it is a live query. Combine original IDs before tracing once.
      const locks: LinkOrigin[] = []
      let inspecting = preview
      for (const [view, { controls }] of legends) {
        const state = controls.state()
        for (const id of state.locked) locks.push(Object.freeze({ view, id, legend: true }))
        // A pointer may be over a different chart from the keyboard focus.
        // Never let the order of view registration choose the preview.
        if (state.preview !== undefined && (state.hovered || !inspecting))
          inspecting = { view, id: state.preview, legend: true }
      }
      const code = inspecting ? lookup(inspecting) : undefined
      const selected = new Set<number>()
      if (code !== undefined) selected.add(code)
      for (const lock of locks) {
        const id = lookup(lock)
        if (id !== undefined) selected.add(id)
      }
      const first = selected.values().next().value
      // An empty legend preview or lock must not revive an unrelated pin.
      // Keep the pin for when the reader leaves the key or releases the lock.
      if (first === undefined && (locks.length || inspecting?.legend)) return rest()
      const source = first === undefined ? pin : origins[first]
      let from = first === undefined ? original : frame.pin(first)
      if (!source || !from) return rest()
      if (selected.size > 1) {
        const members = new Set<Id>()
        for (const id of selected) for (const member of marks[id].members) members.add(member)
        from = { ...from, members: Object.freeze([...members]) }
      }
      const sourceTotal = from.members.length
      const matches: LinkMatch[] = [], legendMatches: LinkMatch[] = []
      const groups = new Map<string, LinkMatch[]>(), keyGroups = new Map<string, LinkMatch[]>()
      for (const { id, shared, total, whole } of frame.trace(from).matches) {
        const mark = origins[Number(id)]
        const relation = whole && shared === sourceTotal ? "shared"
          : whole || shared === sourceTotal ? "part-of" : "overlap"
        const match: LinkMatch = Object.freeze({ ...mark, relation, sourceTotal, shared, total })
        const byView = mark.legend ? keyGroups : groups
        if (!byView.has(mark.view)) byView.set(mark.view, [])
        byView.get(mark.view)!.push(match)
        if (mark.legend) legendMatches.push(match)
        else matches.push(match)
      }
      for (const [view, target] of targets)
        target.layer.paint(groups.get(view) ?? [], styles, keyGroups.get(view), brushes?.veils.get(view))
      current = Object.freeze({ source: Object.freeze({ ...source }), kind: code === undefined ? "pin" : "preview",
        members: from.members, matches: Object.freeze(matches),
        locks: Object.freeze(locks), legendMatches: Object.freeze(legendMatches) })
      options.onChange?.(report())
    }
    draw()
  }

  function fail(error: unknown) {
    if (options.onError) options.onError(error)
    else queueMicrotask(() => { throw error })
  }
  // Keep the published index available while a sibling refreshes. A pin
  // belongs to the displayed source, even when no layer is currently drawn.
  function remember(next: LinkOrigin | null) {
    pinVersion = next ? versions.get(next.view)?.() : undefined
    pin = next && { ...next }
    original = pin && targets.get(pin.view)?.stamp === pinVersion ? capture?.(pin) : undefined
  }
  function setPin(next: LinkOrigin | null) {
    if (!active) return
    if (next && targets.get(next.view)?.stamp !== versions.get(next.view)?.())
      throw Error("Wait for the displayed source to be indexed before pinning " + next.view)
    remember(next)
    draw()
  }
  function focused() {
    for (const [view, { chart }] of entries) {
      const id = key(chart.state().focused)
      if (id !== undefined) return { view, id }
    }
    return null
  }
  function published() {
    return active && !paused && !!project && entries.every(([view]) => targets.get(view)?.stamp === versions.get(view)!())
  }

  function reading(): LinkedReading | null {
    if (!published()) return null
    const run = ticket
    const epoch = sourceEpoch
    // The hosts have independent revision counters. A scatter selection can
    // advance the source revision without invalidating its cached mark index.
    const sources = new Map(entries.map(([view, { chart }]) => {
      const { generation, sourceRevision } = chart.state()
      return [view, { chart, generation, sourceRevision }]
    }))
    let retired = false
    function isCurrent() {
      if (retired || run !== ticket || epoch !== sourceEpoch || !published()) return false
      for (const { chart, generation, sourceRevision } of sources.values()) {
        const state = chart.state()
        if (state.generation !== generation || state.sourceRevision !== sourceRevision) return false
      }
      return true
    }
    return Object.freeze({
      scope, isCurrent,
      members(view: string, id: Id) {
        return isCurrent() ? targets.get(view)?.records.get(id) : undefined
      },
      async page(view: string, offset: number, limit: number) {
        const source = sources.get(view)
        if (!source) throw TypeError("Unknown linked view " + view)
        if (!isCurrent()) return null
        const { chart, generation, sourceRevision } = source
        let page
        try { page = await chart.semanticScene(offset, limit) }
        catch (error) {
          if (!isCurrent()) return null
          throw error
        }
        if (!isCurrent()) return null
        if (page.sourceRevision !== sourceRevision ||
          (page.sourceGeneration !== undefined && page.sourceGeneration !== generation) ||
          (page.evidence.presentation && page.evidence.presentation.presentedRevision !== sourceRevision)) {
          retired = true
          return null
        }
        return page.sourceGeneration === undefined ? { ...page, sourceGeneration: generation } : page
      },
    })
  }
  function dispose() {
    if (!active) return
    active = false
    try { clear() } finally {
      for (const stop of stops) stop()
      legends.clear()
      targets.clear()
      capture = project = undefined
      remember(null)
      reader.dispose()
    }
  }
  try {
    for (const [view, { chart }] of entries) {
      const legend = connectLegend(attached[view], stops)
      if (legend) {
        legends.set(view, legend)
        stops.push(legend.controls.subscribe(() => {
          try { draw() } catch (error) { fail(error) }
        }))
      }
      let last = chart.state()
      const stamp = versions.get(view)!
      let version = stamp()
      const selectedId = key(last.selected)
      const inspected = key(last.hovered ?? last.focused)
      if (options.selection !== false && selectedId !== undefined) remember({ view, id: selectedId })
      if (inspected !== undefined) preview = { view, id: inspected }
      const { subscribeSelection, subscribeGeometry } = chart.highlightSurface()
      if (options.selection !== false && subscribeSelection) {
        stops.push(subscribeSelection(id => {
          if (id === null && pin?.view !== view) return
          remember(id === null ? null : { view, id })
          try { draw() } catch (error) { fail(error) }
        }))
      }
      const unwatch = subscribeGeometry?.(() => {
        version = stamp()
        const cached = targets.get(view)
        if (cached) cached.stamp = ""
        invalidate()
      })
      if (unwatch) stops.push(unwatch)
      stops.push(chart.subscribe(state => {
        if (state.generation !== last.generation || state.sourceRevision !== last.sourceRevision) ++sourceEpoch
        const changed = version !== stamp()
        const cursor = key(state.hovered ?? state.focused)
        const chosen = key(state.selected)
        const moved = cursor !== key(last.hovered ?? last.focused)
        const brushed = state.brushed !== last.brushed || state.brushing !== last.brushing
        const selected = options.selection !== false && !subscribeSelection && chosen !== key(last.selected)
        if (moved) {
          if (cursor !== undefined) preview = { view, id: cursor }
          else if (preview?.view === view) preview = focused()
        }
        if ((selected && (chosen !== undefined || pin?.view === view)) ||
          (last.generation !== state.generation && pin?.view === view)) {
          remember(selected && chosen !== undefined ? { view, id: chosen } : null)
        }
        last = state
        if (changed) {
          version = stamp()
          invalidate()
        } else if (moved || selected || (brushed && mode !== false)) {
          try { draw() } catch (error) { fail(error) }
        }
      }))
    }
    await refresh()
  } catch (error) {
    dispose()
    throw error
  }
  return {
    refresh, dispose, reading,
    /** Save only committed choices, even when a preview or lock masks the pin. */
    checkpoint(): LinkCheckpoint {
      if (!published())
        throw Error("Wait for the linked views to refresh before saving a checkpoint")
      const locks = []
      for (const [view, { controls }] of legends)
        for (const id of controls.state().locked) locks.push({ view, id })
      const brushed = new Map<string, Extents>()
      for (const [view, { chart }] of entries) {
        const held = chart.brush && chart.state().brushed
        if (held) brushed.set(view, held)
      }
      return { version: 1, scope, locks, brushed: Object.fromEntries(brushed),
        pin: pin && original ? { source: { ...pin }, members: [...original.members] } : null }
    },
    clearLegends() {
      if (active) for (const { controls } of legends.values()) controls.clear()
    },
    /** Retire the previous readings during a multi-chart write. Call refresh after it settles. */
    suspend() { paused = true; invalidate() },
    /** Everything the reader chose across the views: what is highlighted, and what the brushes hold. */
    state: report,
    pin: setPin,
    preview(next: LinkOrigin | null) { preview = next && { ...next }; draw() },
    setStyles(next: LinkStyles) {
      const previous = styles
      styles = next
      try { draw() } catch (error) { styles = previous; draw(); throw error }
    },
  }
}
