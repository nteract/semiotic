import type { ContinuityOwner, ContributorId, ContributorMark, ObservationPin } from "./core/continuity.js"
import type { ChartState, ObservedMark } from "./core/observations.js"
import type { HighlightSurface, LinkRow, LinkSnapshot } from "./core/keyed-table.js"
import { isContributorReading, observeSemanticPages, type SemanticShape } from "./core/semantic.js"
import { highlightLayer, type LinkStyles, type LinkMatch } from "./highlight-layer.js"
import { seriesLegend, type NamedSeries } from "./core/series.js"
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
}
export interface LinkOrigin { view: string; id: Id; legend?: true }
export interface CrossHighlight {
  source: LinkOrigin
  kind: "preview" | "pin"
  members: readonly Id[]
  matches: readonly LinkMatch[]
  legendMatches: readonly LinkMatch[]
  locks: readonly LinkOrigin[]
}
/** Only reader choices survive a restart. The views supply the current data. */
export interface LinkCheckpoint {
  version: 1
  scope: string
  pin: { source: LinkOrigin; members: readonly Id[] } | null
  locks: readonly { view: string; id: string }[]
}
export interface LinkOptions {
  /** Restore a record pin and live legend queries from the same source namespace. */
  resume?: LinkCheckpoint
  styles?: LinkStyles
  /** Set false when the application owns the pin. Hover and focus still preview. */
  selection?: boolean
  onChange?(highlight: CrossHighlight | null): void
  onError?(error: unknown): void
  source?: StaticWasmSource
}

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
  const source = pin?.source
  return {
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
async function readView(view: string, { chart, members }: LinkedView, stamp: () => string, legend?: Legend) {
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
      if (!shape || !isContributorReading(row)) continue
      const ids = members === "id" ? [id] : members ? members(row) : lookup.get(id)
      if (!Array.isArray(ids)) throw TypeError("Missing contributors for " + view + " mark " + id)
      if (!ids.length) continue // An empty bin or decorative reading has no evidence to transfer.
      if (shapes.has(id)) throw Error("Duplicate reading in " + view)
      shapes.set(id, shape)
      records.set(id, [...new Set<Id>(ids)])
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
  return { records, series, stamp: before, layer: highlightLayer({ evidence, shapes, surface }) }
}

type Target = Awaited<ReturnType<typeof readView>>

/** One Rust posting index across all the views. A regrouping never expands
 * the original selection through an intermediate aggregate. */
export function linkCharts(scope: string, views: Record<string, LinkedView>, options: LinkOptions = {}) {
  return linkViews(scope, views, options, new Map())
}

export async function linkViews(scope: string, views: Record<string, LinkedView>, options: LinkOptions,
  legends: Map<string, Legend>) {
  const entries = Object.entries(views)
  if (!entries.length || entries.some(([name]) => !name)) throw TypeError("Expected named views")
  let resume = options.resume === undefined ? undefined :
    readCheckpoint(scope, new Set(entries.map(([view]) => view)), options.resume)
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
      resume = undefined
    }
    if (pin && !original) {
      if (targets.get(pin.view)?.stamp === pinVersion) original = capture(pin)
      if (!original) pin = null
    }
    project = () => {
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
      if (first === undefined && (locks.length || inspecting?.legend)) return clear()
      const source = first === undefined ? pin : origins[first]
      let from = first === undefined ? original : frame.pin(first)
      if (!source || !from) return clear()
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
      for (const [view, target] of targets) target.layer.paint(groups.get(view) ?? [], styles, keyGroups.get(view))
      current = Object.freeze({ source: Object.freeze({ ...source }), kind: code === undefined ? "pin" : "preview",
        members: from.members, matches: Object.freeze(matches),
        locks: Object.freeze(locks), legendMatches: Object.freeze(legendMatches) })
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
    try { clear() } finally {
      for (const stop of stops) stop()
      legends.clear()
      targets.clear()
      capture = project = undefined
      remember(null)
    }
  }
  try {
    for (const [view, { chart }] of entries) {
      const legend = connectLegend(views[view], stops)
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
    /** Save only committed choices, even when a preview or lock masks the pin. */
    checkpoint(): LinkCheckpoint {
      if (!active || !project || paused || entries.some(([view]) => targets.get(view)?.stamp !== versions.get(view)!()))
        throw Error("Wait for the linked views to refresh before saving a checkpoint")
      const locks = []
      for (const [view, { controls }] of legends)
        for (const id of controls.state().locked) locks.push({ view, id })
      return { version: 1, scope, locks,
        pin: pin && original ? { source: { ...pin }, members: [...original.members] } : null }
    },
    clearLegends() {
      if (active) for (const { controls } of legends.values()) controls.clear()
    },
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
