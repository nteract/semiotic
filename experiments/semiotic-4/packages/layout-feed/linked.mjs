// Charts that draw the same records, linked. A mark hovered, focused or
// pinned in one view is highlighted in the others, and the records inside
// one view's brush are kept in every view while the rest are washed out.
import { compileEngine } from "./engine.mjs"
import { linkViews as join } from "@semiotic-experiment/host-core/core/link-charts.js"
import { createLinkedDashboard as dashboard } from "@semiotic-experiment/host-core/core/linked-dashboard.js"
import { recordIndex } from "@semiotic-experiment/host-core/core/record-index.js"

// The index of which marks hold which records. It is fetched when charts are first linked.
const packaged = () => new URL("./dist/record-index.wasm", import.meta.url)

function linkViews(scope, views, options, legends) {
  return join(scope, views, options, legends, async () => recordIndex(scope, await compileEngine(options.source ?? packaged())))
}

/**
 * Link charts that draw the same records. `views` names each chart as
 * `{ chart, members, records, legend }`; a view whose request put a brush on
 * an axis joins the others' brushes as `options.brush` says: "intersect" (the
 * default), "union", "crossfilter" or false. Resolves with the link:
 * `state()`, `reading()`, `checkpoint()`, `pin()`, `preview()`, `suspend()`, `refresh()`, `dispose()`.
 */
export function linkCharts(scope, views, options = {}) {
  return linkViews(scope, views, options, new Map())
}

/**
 * Own the contents of one dashboard container. Build fresh chart mounts in
 * the detached root and register each with keep as soon as it is created.
 * A failed build or link leaves the previous mounts and checkpoints live.
 */
export function createLinkedDashboard(container, options = {}) {
  return dashboard(container, options, linkViews)
}

/** Stage fresh owners together. Only return readers for the accepted edition.
 * Never accept an independently updated chart as part of the same snapshot. */
export function createBinDashboard(container, options) {
  const dashboard = createLinkedDashboard(container, options)
  let current, disposed = false
  async function replace(request, presentation = {}) {
    const { scope, revision, data, idField, views, ...unknown } = structuredClone(request)
    if (disposed || Object.keys(unknown).length || !Number.isSafeInteger(revision) || revision < 0 ||
        typeof scope !== "string" || !scope.trim() || typeof idField !== "string" || !idField.trim() ||
        !Array.isArray(data) || data.length > 50000 || !views || Array.isArray(views) ||
        (current && (scope !== current.scope || revision <= current.revision)))
      throw TypeError("Expected a new bin snapshot revision in the same scope")
    const panels = Object.entries(views).map(([id, { unit, ...config }]) => {
      if (!["histogram", "heatmap"].includes(config.chart) || typeof unit !== "string" || !unit.trim() ||
          Object.keys(config).some(k => !["chart", "x", "y", "xField", "yField", "categoryField",
            "valueField", "aggregation", "missingWeight"].includes(k)))
        throw TypeError("Expected named count views with a unit and one shared ledger")
      return { id, label: id, config, unit }
    })
    if (!panels.length || panels.length > 32) throw RangeError("Expected 1 to 32 bin panels")
    const { mountCountChart } = await import("./count-view.mjs")
    const traces = new Map()
    const { views: live, links } = await dashboard.replaceGrid(scope, panels, async (slot, { id, config, unit }) => {
      const chart = await mountCountChart(slot, { ...config, data, idField }, presentation[id])
      try {
        const trace = chart.binTrace({ unit })
        if (trace.inputs.length !== data.length || trace.inputs.some((input, i) => input.sourceId !== data[i][idField]))
          throw Error("Incomplete bin ledger")
        traces.set(id, trace)
        return { chart }
      } catch (error) {
        chart.dispose()
        throw error
      }
    })
    const charts = new Map(Object.entries(live).map(([id, view]) => [id, view.chart]))
    const edition = current = { scope, revision, views: Object.fromEntries(traces) }
    function check() {
      if (current !== edition || disposed || !links.reading()?.isCurrent()) throw Error("Stale bin snapshot")
      for (const [id, trace] of traces) {
        const scene = charts.get(id).semanticScene(0, 1)
        if (scene.sourceRevision !== trace.revision || scene.evidence.presentation?.presentedRevision !== trace.revision)
          throw Error("Stale bin view " + id)
      }
    }
    return {
      links, views: live,
      snapshot() { check(); return structuredClone(edition) },
      recordsOf(view, markId) {
        check()
        const group = traces.get(view)?.groups.find(row => row.markId === markId)
        if (!group) throw RangeError("Unknown bin in snapshot " + revision)
        return group.sourceIds.slice()
      }
    }
  }
  return { replace, dispose() { disposed = true; current = undefined; dashboard.dispose() } }
}
