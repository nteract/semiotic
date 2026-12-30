import type { linkViews, Legend, LinkedChart, LinkedView, LinkOptions } from "./link-charts.js"

type Mount = LinkedChart & { dispose(): void }
type Keep = {
  <T extends Mount>(chart: T): T
  /** Slots still available across the current and staged groups. */
  readonly remaining: number
}
type Views = Record<string, LinkedView>
type Links = Awaited<ReturnType<typeof linkViews>>
/** How a package joins views: `linkViews` with the package's own record index. */
export type JoinViews<Options extends LinkOptions> = (scope: string, views: Views, options: Options, legends: Map<string, Legend>) => Promise<Links>
type Focus = { view: string; kind: "legend" | "table" | "mark"; id: string | number; preview?: boolean }

/** Main panels follow array order. The id is stable across replacements. */
export interface GridPanel {
  id: string
  label: string
  /** Give an overview or a coordinated detail its own row. */
  fullWidth?: boolean
}

export interface GridLayout {
  /** Minimum width per column in CSS pixels, capped at the container width. */
  minWidth?: number
  /** Space between panels in CSS pixels. */
  gap?: number
  /** Reserve a panel beside the grid. Its narrow placement sets its reading order at every size. */
  context?: {
    panel: string
    /** CSS pixels, capped at the container width. */
    width: number
    /** Inline side on wide screens. Defaults to start. */
    side?: "start" | "end"
    /** Position when the two columns cannot fit. Defaults to above. */
    narrow?: "above" | "below"
  }
}

export interface LinkedDashboardOptions {
  /** Limit distinct registered mounts, including the group still on screen. */
  maxMountedCharts?: number
  /** A focusable status or heading outside the replaced content. Defaults to the new root. */
  focusFallback?: HTMLElement
}

function activeElement(root: HTMLElement) {
  return (root.getRootNode() as Document | ShadowRoot).activeElement
}

function edition(root: HTMLElement, scope: string, capacity: number) {
  const charts = new Set<Mount>()
  const legends = new Map<string, Legend>()
  const views = new Map<string, LinkedChart>()
  let links: Links | undefined
  let phase: "building" | "ready" | "live" | "disposed" = "building"
  function check() {
    if (phase === "disposed") throw Error("Dashboard disposed during replacement")
  }
  function release(resource: { dispose(): void }) {
    // A failed cleanup must not strand other mounts or turn a committed swap
    // into an apparent failure that a caller could retry.
    try { resource.dispose() } catch (error) { queueMicrotask(() => { throw error }) }
  }
  function register<T extends Mount>(chart: T) {
    if (charts.has(chart)) return chart
    if (phase !== "building" || charts.size === capacity) {
      release(chart)
      check()
      if (phase !== "building") throw Error("Dashboard build already complete")
      throw RangeError("Dashboard mount budget exceeded")
    }
    charts.add(chart)
    return chart
  }
  return {
    root, scope, charts, legends, check,
    register,
    get remaining() { return phase === "building" ? capacity - charts.size : 0 },
    get live() { return phase === "live" },
    set live(value: boolean) {
      if (phase === "ready" || phase === "live") phase = value ? "live" : "ready"
    },
    finish(entries: Views) {
      check()
      phase = "ready"
      // Focus restoration must use the same mounts we validated before
      // linking, even when the caller reuses its configuration during join.
      for (const [view, { chart, legend }] of Object.entries(entries)) {
        if (!charts.has(chart as Mount)) throw Error("Register each dashboard chart with keep")
        if (legend && !root.contains(legend.container)) throw Error("Build legends inside the dashboard root")
        views.set(view, chart)
      }
    },
    connect(group: Links) {
      if (phase === "disposed") release(group)
      check()
      links = group
    },
    capture(active: Element): Focus | undefined {
      for (const [view, chart] of views) {
        const controls = legends.get(view)?.controls
        const label = controls?.focus?.read(active)
        if (label !== undefined) return { view, kind: "legend", id: label, preview: controls?.state().preview === label }
        const surface = chart.highlightSurface()
        const row = surface.tableFocus?.read(active)
        if (row !== undefined) return { view, kind: "table", id: row }
        if (!surface.element.contains(active)) continue
        const mark = chart.state().focused
        const reading = mark?.sourceId ?? mark?.id
        const id = surface.markId?.(active) ?? reading
        if (id !== undefined) return { view, kind: "mark", id, preview: reading === id }
      }
    },
    restore(target: Focus | undefined, fallback?: HTMLElement) {
      // A blur handler can move focus elsewhere during the DOM swap.
      const vacant = () => {
        const active = activeElement(root) ?? root.ownerDocument.activeElement
        return phase !== "disposed" && root.isConnected && (!active || active === root.ownerDocument.body)
      }
      if (!vacant()) return
      if (target) {
        const { view, kind, id } = target
        if (kind === "legend") legends.get(view)?.controls.focus?.restore(id, target.preview)
        else if (kind === "table") views.get(view)?.highlightSurface().tableFocus?.restore(id)
        else views.get(view)?.highlightSurface().focusMark?.(id, target.preview)
      }
      if (vacant()) fallback?.focus({ preventScroll: true })
      if (vacant()) {
        if (!root.hasAttribute("tabindex")) root.tabIndex = -1
        root.focus({ preventScroll: true })
      }
    },
    dispose() {
      if (phase === "disposed") return
      phase = "disposed"
      if (links) release(links)
      for (const chart of charts) release(chart)
      views.clear()
      charts.clear()
      root.remove()
    }
  }
}

/**
 * Own the contents of one dashboard container. Build fresh chart mounts in
 * the detached root and register each with keep as soon as it is created.
 * A failed build or link leaves the previous mounts and checkpoints live.
 */
export function createLinkedDashboard<Options extends LinkOptions>(container: HTMLElement,
    { maxMountedCharts, focusFallback }: LinkedDashboardOptions, join: JoinViews<Options>) {
  if (maxMountedCharts !== undefined && (!Number.isSafeInteger(maxMountedCharts) || maxMountedCharts < 1))
    throw RangeError("Expected a positive dashboard mount budget")
  let current: ReturnType<typeof edition> | undefined
  let pending: typeof current
  let disposed = false

  async function replace<T extends Views>(scope: string,
    build: (root: HTMLElement, keep: Keep) => T | Promise<T>, options: Options = {} as Options) {
    if (disposed) throw Error("Dashboard disposed")
    if (pending) throw Error("Await the pending dashboard replacement")
    const capacity = (maxMountedCharts ?? Infinity) - (current?.charts.size ?? 0)
    const next = edition(container.ownerDocument.createElement("div"), scope, capacity)
    pending = next
    try {
      const keep = Object.defineProperty(<M extends Mount>(chart: M) => {
        if (current?.charts.has(chart)) throw Error("Build fresh dashboard charts")
        return next.register(chart)
      }, "remaining", { get: () => next.remaining }) as Keep
      const views = await build(next.root, keep)
      next.finish(views)
      const links = await join(scope, views, {
        ...options,
        onChange(state) { if (next.live) options.onChange?.(state) }
      }, next.legends)
      next.connect(links)
      const old = current
      const active = old && activeElement(old.root)
      const inside = active && old?.root.contains(active)
      const target = inside && old.scope === scope ? old.capture(active) : undefined
      if (old) old.live = false
      container.replaceChildren(next.root)
      next.check()
      current = next
      old?.dispose()
      if (inside) {
        try { next.restore(target, focusFallback) } catch (error) { queueMicrotask(() => { throw error }) }
      }
      next.check()
      // Publish once, after focus and its preview settle on the accepted group.
      next.live = true
      try { options.onChange?.(links.state()) } catch (error) { queueMicrotask(() => { throw error }) }
      return { views, links }
    } finally {
      if (current !== next) {
        next.dispose()
        if (current) current.live = true
      }
      pending = undefined
    }
  }

  function dispose() {
    disposed = true
    pending?.dispose()
    current?.dispose()
    current = undefined
  }

  /**
   * Stage a responsive group with one chart per panel. The same replacement
   * owns linking, focus transfer and rollback as a hand-built dashboard.
   */
  async function replaceGrid<P extends GridPanel, V extends LinkedView & { chart: Mount }>(
    scope: string, panels: readonly P[],
    build: (slot: HTMLElement, panel: P) => V | Promise<V>,
    options: Options & GridLayout = {} as Options
  ) {
    const { minWidth = 260, gap = 16, context, ...linkOptions } = options
    if (!Number.isFinite(minWidth) || minWidth <= 0 || !Number.isFinite(gap) || gap < 0)
      throw RangeError("Expected a positive grid minWidth and a nonnegative gap")
    if (!Array.isArray(panels) || !panels.length) throw TypeError("Expected at least one grid panel")
    const names = new Set<string>()
    // Capture identity and reading order before any asynchronous mounts.
    const plan = Array.from(panels, (panel: P) => {
      if (!panel || typeof panel !== "object") throw TypeError("Expected a grid panel")
      const { id, label, fullWidth } = panel
      if (typeof id !== "string" || !id.trim() || names.has(id) || typeof label !== "string" || !label.trim())
        throw TypeError("Expected a unique panel id and a nonempty label")
      if (fullWidth !== undefined && typeof fullWidth !== "boolean") throw TypeError("Expected a boolean fullWidth")
      names.add(id)
      return { id, label, fullWidth, panel }
    })
    const { panel: contextId, width, side = "start", narrow = "above" } = context ?? {}
    if (context !== undefined) {
      const index = plan.findIndex(item => item.id === contextId)
      if (index < 0 || plan.length < 2) throw TypeError("Expected a context panel and at least one main panel")
      if (typeof width !== "number" || !Number.isFinite(width) || width <= 0)
        throw RangeError("Expected a positive context width")
      if ((side !== "start" && side !== "end") || (narrow !== "above" && narrow !== "below"))
        throw TypeError("Expected context side start or end and narrow placement above or below")
      const [item] = plan.splice(index, 1)
      if (narrow === "above") plan.unshift(item)
      else plan.push(item)
    }
    return replace(scope, async (root, keep) => {
      if (plan.length > keep.remaining) throw RangeError("Dashboard mount budget exceeded")
      const views: Record<string, V> = Object.create(null)
      const doc = root.ownerDocument
      const grid = context ? doc.createElement("div") : root
      grid.style.display = "grid"
      grid.style.gridTemplateColumns = `repeat(auto-fit, minmax(min(100%, ${minWidth}px), 1fr))`
      grid.style.gap = gap + "px"
      if (context) {
        // Reverse the inline axis only. Wrapped lines, tab stops and the DOM
        // always follow the same reading order, including during resize.
        root.style.display = "flex"
        root.style.flexDirection = (side === "start") === (narrow === "above") ? "row" : "row-reverse"
        root.style.flexWrap = "wrap"
        root.style.alignItems = "flex-start"
        root.style.justifyContent = "center"
        root.style.gap = gap + "px"
        grid.style.flex = `1 1 ${minWidth}px`
        grid.style.minWidth = "0"
        root.append(grid)
      }
      for (const { id, label, fullWidth, panel } of plan) {
        const figure = doc.createElement("figure")
        figure.dataset.panel = id
        figure.style.minWidth = "0"
        figure.style.margin = "0"
        const caption = doc.createElement("figcaption")
        caption.textContent = label
        const slot = doc.createElement("div")
        figure.append(caption, slot)
        if (id === contextId) {
          figure.style.boxSizing = "border-box"
          figure.style.flex = `0 1 ${width}px`
          if (narrow === "above") root.prepend(figure)
          else root.append(figure)
        } else {
          if (fullWidth) figure.style.gridColumn = "1 / -1"
          grid.append(figure)
        }
        const view = await build(slot, panel)
        await keep(view.chart).ready
        if (disposed) throw Error("Dashboard disposed during replacement")
        views[id] = view
      }
      return views
    }, linkOptions as Options)
  }

  return { replace, replaceGrid, dispose }
}
