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
