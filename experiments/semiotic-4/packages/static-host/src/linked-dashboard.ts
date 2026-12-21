import { linkCharts, type LinkedChart, type LinkedView, type LinkOptions } from "./link-charts.js"

type Mount = LinkedChart & { dispose(): void }
type Keep = <T extends Mount>(chart: T) => T
type Views = Record<string, LinkedView>

function edition(root: HTMLElement) {
  const charts = new Set<Mount>()
  let links: Awaited<ReturnType<typeof linkCharts>> | undefined
  let closed = false
  function check() {
    if (closed) throw Error("Dashboard disposed during replacement")
  }
  function release(resource: { dispose(): void }) {
    // A failed cleanup must not strand other mounts or turn a committed swap
    // into an apparent failure that a caller could retry.
    try { resource.dispose() } catch (error) { queueMicrotask(() => { throw error }) }
  }
  return {
    root, charts, check,
    keep<T extends Mount>(chart: T) {
      if (closed) release(chart)
      check()
      charts.add(chart)
      return chart
    },
    connect(group: Awaited<ReturnType<typeof linkCharts>>) {
      if (closed) release(group)
      check()
      links = group
    },
    dispose() {
      if (closed) return
      closed = true
      if (links) release(links)
      for (const chart of charts) release(chart)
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
export function createLinkedDashboard(container: HTMLElement) {
  let current: ReturnType<typeof edition> | undefined
  let pending: typeof current
  let disposed = false

  async function replace<T extends Views>(scope: string,
    build: (root: HTMLElement, keep: Keep) => T | Promise<T>, options: LinkOptions = {}) {
    if (disposed) throw Error("Dashboard disposed")
    if (pending) throw Error("Await the pending dashboard replacement")
    const next = edition(container.ownerDocument.createElement("div"))
    pending = next
    try {
      const views = await build(next.root, chart => {
        if (current?.charts.has(chart)) throw Error("Build fresh dashboard charts")
        return next.keep(chart)
      })
      next.check()
      for (const { chart, legend } of Object.values(views)) {
        if (!next.charts.has(chart as Mount)) throw Error("Register each dashboard chart with keep")
        if (legend && !next.root.contains(legend.container)) throw Error("Build legends inside the dashboard root")
      }
      const links = await linkCharts(scope, views, {
        ...options,
        onChange(state) { if (current === next) options.onChange?.(state) }
      })
      next.connect(links)
      const old = current
      container.replaceChildren(next.root)
      current = next
      old?.dispose()
      // Publish the initial state only after every view is on screen.
      try { options.onChange?.(links.state()) } catch (error) { queueMicrotask(() => { throw error }) }
      return { views, links }
    } finally {
      if (current !== next) next.dispose()
      pending = undefined
    }
  }

  function dispose() {
    disposed = true
    pending?.dispose()
    current?.dispose()
    current = undefined
  }
  return { replace, dispose }
}
