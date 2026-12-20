import type { ContinuityOwner, ContributorId, ContributorMark, ObservationPin } from "./core/continuity.js"
import type { ChartState, ObservedMark } from "./core/observations.js"
import type { HighlightSurface, LinkRow, LinkSnapshot } from "./core/keyed-table.js"
import { observeSemanticPages, type SemanticShape } from "./core/semantic.js"
import { highlightLayer, type LinkStyles, type LinkMatch } from "./highlight-layer.js"
import { loadContinuity } from "./runtime.js"
import type { StaticWasmSource } from "./types.js"

type Id = ContributorId
export interface LinkedChart extends ContinuityOwner {
  readonly ready?: Promise<unknown>
  readonly geometryRevision?: number
  state(): ChartState
  subscribe(listener: (state: ChartState) => void): () => void
  highlightSurface(): HighlightSurface
}
export interface LinkedView {
  chart: LinkedChart
  /** Omit to use retained contributors. Use "id" only for one mark per source record. */
  members?: "id" | ((row: LinkRow) => readonly Id[])
}
export interface LinkOrigin { view: string; id: Id }
export interface CrossHighlight {
  source: LinkOrigin
  kind: "preview" | "pin"
  members: readonly Id[]
  matches: readonly LinkMatch[]
}
export interface LinkOptions {
  styles?: LinkStyles
  /** Set false when the application owns the pin. Hover and focus still preview. */
  selection?: boolean
  onChange?(highlight: CrossHighlight | null): void
  onError?(error: unknown): void
  source?: StaticWasmSource
}

const key = (mark: ObservedMark | null) => mark?.sourceId ?? mark?.id
function versionReader(chart: LinkedChart) {
  const revision = chart.highlightSurface().markRevision
  return () => {
    const { generation, sourceRevision } = chart.state()
    return [generation, revision?.() ?? sourceRevision, chart.geometryRevision ?? 0].join("/")
  }
}

/** Join the geometry and its evidence at the same committed revision. */
async function readView(view: string, { chart, members }: LinkedView, stamp: () => string) {
  const before = stamp()
  const surface = chart.highlightSurface()
  const retained = members ? undefined : surface.contributorFrame?.() ?? chart.contributorFrame?.()
  if (!members && !retained) throw Error("Provide mark contributors for " + view + " or enable idField")
  if (retained && retained.sourceRevision !== chart.state().sourceRevision) throw Error("Stale contributors for " + view)
  const lookup = new Map(retained?.marks.map(mark => [mark.id, mark.members]))
  if (retained && lookup.size !== retained.marks.length) throw Error("Duplicate contributor mark in " + view)
  const shapes = new Map<Id, SemanticShape>()
  const records = new Map<Id, readonly Id[]>()
  let evidence: LinkSnapshot["evidence"] | undefined
  function collect(rows: Iterable<LinkRow>) {
    for (const row of rows) {
      const { id, shape } = row
      if (!shape || (shape.kind === "rect" ? shape.width <= 0 || shape.height <= 0 : shape.radius <= 0)) continue
      const ids = members === "id" ? [id] : members ? members(row) : lookup.get(id)
      if (!Array.isArray(ids)) throw TypeError("Missing contributors for " + view + " mark " + id)
      if (!ids.length) continue // An empty bin or decorative reading has no evidence to transfer.
      if (shapes.has(id)) throw Error("Duplicate reading in " + view)
      shapes.set(id, shape)
      records.set(id, [...new Set<Id>(ids)])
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
  return { records, stamp: before, layer: highlightLayer({ evidence, shapes, surface }) }
}

type Target = Awaited<ReturnType<typeof readView>>

/** One Rust posting index across all the views. A regrouping never expands
 * the original selection through an intermediate aggregate. */
export async function linkCharts(scope: string, views: Record<string, LinkedView>, options: LinkOptions = {}) {
  const entries = Object.entries(views)
  if (!entries.length || entries.some(([name]) => !name)) throw TypeError("Expected named views")
  const reader = await loadContinuity(scope, options.source)
  await Promise.all(entries.map(([, { chart }]) => chart.ready))
  const versions = new Map(entries.map(([view, { chart }]) => [view, versionReader(chart)]))
  let active = true
  let paused = false
  let ticket = 0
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
  let project: (() => void) | undefined
  const stops: (() => void)[] = []

  function clear() {
    for (const { layer } of targets.values()) layer.clear()
    if (current) {
      current = null
      options.onChange?.(null)
    }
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
              const target = !remap && cached?.stamp === stamp() ? cached : await readView(view, entry, stamp)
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
    }
    // Local chart generations are independent. The joining dataset lasts
    // for this attachment, and every rebuild gets a fresh index revision.
    const frame = reader.publish({ generation: 0, sourceRevision: run, marks })
    capture = source => {
      const id = index.get(source.view)?.get(source.id)
      return id === undefined ? undefined : frame.pin(id)
    }
    if (pin && !original) {
      if (targets.get(pin.view)?.stamp === pinVersion) original = capture(pin)
      if (!original) pin = null
    }
    project = () => {
      const code = preview ? index.get(preview.view)?.get(preview.id) : undefined
      const source = code === undefined ? pin : preview
      const from = code === undefined ? original : frame.pin(code)
      if (!source || !from) return clear()
      const sourceTotal = from.members.length
      const groups = new Map<string, LinkMatch[]>()
      const matches = frame.trace(from).matches.map(({ id, shared, total, whole }) => {
        const mark = origins[Number(id)]
        const relation = whole && shared === sourceTotal ? "shared"
          : whole || shared === sourceTotal ? "part-of" : "overlap"
        const match: LinkMatch = Object.freeze({ ...mark, relation, sourceTotal, shared, total })
        if (!groups.has(mark.view)) groups.set(mark.view, [])
        groups.get(mark.view)!.push(match)
        return match
      })
      for (const [view, target] of targets) target.layer.paint(groups.get(view) ?? [], styles)
      current = Object.freeze({ source: Object.freeze({ ...source }), kind: code === undefined ? "pin" : "preview",
        members: from.members, matches: Object.freeze(matches) })
      options.onChange?.(current)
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
  function dispose() {
    if (!active) return
    active = false
    for (const stop of stops) stop()
    clear()
    targets.clear()
    capture = project = undefined
    remember(null)
  }
  try {
    for (const [view, { chart }] of entries) {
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
        const changed = version !== stamp()
        const cursor = key(state.hovered ?? state.focused)
        const chosen = key(state.selected)
        const moved = cursor !== key(last.hovered ?? last.focused)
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
        } else if (moved || selected) {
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
    refresh, dispose,
    /** Retire the previous readings during a multi-chart write. Call refresh after it settles. */
    suspend() { paused = true; invalidate() },
    state: () => current,
    pin: setPin,
    preview(next: LinkOrigin | null) { preview = next && { ...next }; draw() },
    setStyles(next: LinkStyles) {
      const previous = styles
      styles = next
      try { draw() } catch (error) { styles = previous; draw(); throw error }
    },
  }
}
