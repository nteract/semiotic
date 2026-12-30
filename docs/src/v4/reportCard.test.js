import { describe, expect, it } from "vitest"
import physicsCases from "../../../experiments/semiotic-4/fixtures/physics/review.json"
import { nativeCharts, styledNativeCharts } from "../../../experiments/semiotic-4/scripts/native-chart-requests.mjs"
import { fromV3Chart } from "../../../experiments/semiotic-4/packages/dashboard/migrate/v3-profile.ts"
import { reviewMigrations } from "../../../scripts/lib/v4-docs-migrations.mjs"
import { buildReportCard } from "../../../scripts/lib/v4-docs-report-card.mjs"
import { handbookRoute, publishedHref } from "./pagesPaths.js"
import { countStates, compareReports, reportRows } from "./reportModel.js"

const report = buildReportCard({
  "/charts/line-chart": { matches: [{ frame: "sequences", layers: ["line"] }] }
})
const { charts, groups } = report
const checks = groups.flatMap(group => group.checks)
const chart = id => charts.find(c => c.id === id)
const ratings = id => chart(id).outcomes

describe("chart report", () => {
  it("tracks solver transitions independently of a second browser renderer", () => {
    const moving = charts.filter(c => c.outcomes.reduce.evidence?.endsWith("check-solver-motion.mjs"))
    expect(moving).toHaveLength(27)
    for (const c of moving) {
      expect(c.outcomes.motion.state).toBe("met")
      expect(c.outcomes.reduce.state).toBe("met")
    }
    expect(moving.map(c => c.id)).toContain("area")
    for (const id of ["choropleth", "geo-frame", "geo-custom-chart", "bubble", "quadrant", "radar", "candlestick", "scatterplot-matrix", "network", "plot", "sankey"]) {
      expect(ratings(id).motion.state, id).toBe("met")
      expect(ratings(id).reduce.state, id).toBe("met")
    }
  })

  it("links packed rendering checks without claiming full language and adapter parity", () => {
    for (const [suite, ids] of [
      ["dashboard", ["line", "bar", "scatter"]],
      ["family", ["connected-scatterplot", "histogram", "grouped-bar", "stacked-bar"]]
    ]) {
      const source = "experiments/semiotic-4/scripts/check-" + suite + "-rendering.mjs"
      expect(charts.filter(c => c.outcomes.fidelity.evidence === source).map(c => c.id).sort()).toEqual(ids.sort())
      for (const id of ids) expect(ratings(id).fidelity.state).toBe("unknown")
    }
  })

  it("accounts for each carried-over v3 tool once without crediting a migration path as an adapter", () => {
    const tools = charts.flatMap(c => c.v3Names)
    expect(new Set(tools).size).toBe(tools.length)
    expect(tools).toHaveLength(61)
    for (const [name, id] of [
      ["RealtimeSwarmChart", "scatter"], ["TemporalHistogram", "histogram"],
      ["RealtimeLineChart", "line"], ["ParallelCoordinatesRecipe", "parallel-coordinates"],
      ["RealtimeHistogram", "histogram"], ["RealtimeHeatmap", "heatmap"], ["RealtimeWaterfallChart", "waterfall"],
      ["MinimapChart", "plot"], ["CalendarHeatmapRecipe", "plot"], ["RidgelinePlot", "violin"]
    ]) {
      expect(reportRows(charts, checks, new URLSearchParams({ q: name }))).toEqual([chart(id)])
    }
    for (const id of ["big-number"]) {
      expect(chart(id).surface).toBe("Recipe")
      expect(ratings(id)["consumer-read-react"].state).toBe("limited")
      expect(chart(id).review).toBe("/v4/reference/adapters?sample=value")
    }
  })
  it("counts browser destinations separately from migration work for each tool", () => {
    expect(report.migration).toEqual({
      tools: 61, browserTools: 52, browserViews: 45, conversions: 10, requests: 42, prepared: 9, archived: 4
    })
    for (const c of charts) {
      expect(c.migrations.map(r => r.name)).toEqual(c.v3Names)
      for (const route of c.migrations) {
        if (route.action === "request") expect(route.api).toBe(c.mount)
        if (route.action === "prepare") expect(c.surface).toBe(route.api === "settledView" ? "Headless" : "Mounted")
      }
    }
    // Three v3 tools are prepared for the plot. The value's own profile stays a comparison peer.
    expect(chart("plot").migrations.map(r => [r.name, r.api]).sort()).toEqual([
      ["BigNumber", "valueView"], ["CalendarHeatmapRecipe", "calendarView"], ["MinimapChart", "rangeView"]
    ])
    expect(charts.some(c => c.id === "minimap")).toBe(false)
    expect(chart("big-number").migrations).toEqual([])
    expect(chart("process").migrations[0].api).toBe("mountProcess")
    expect(chart("CollisionSwarmChart").migrations[0].api).toBe("settledView")
    expect(chart("swarm").migrations[0].api).toBe("mountSwarm")
    expect(chart("scatter").migrations.find(r => r.name === "RealtimeSwarmChart")).toMatchObject({
      action: "request", api: "mountScatterplot", module: "@semiotic/scatter-host"
    })
    expect(Object.fromEntries(chart("histogram").migrations.map(r => [r.name, r.api]))).toEqual({
      Histogram: "fromV3Chart", RealtimeHistogram: "mountHistogram", TemporalHistogram: "mountHistogram"
    })
  })
  it("only recommends still views of the recipes whose projection they are compared with", () => {
    const physics = physicsCases.map(c => c.source.recipe.chart)
    for (const c of charts) {
      for (const route of c.migrations.filter(r => r.api === "settledView")) {
        expect(route.action).toBe("prepare")
        expect(physics).toContain(route.name)
      }
    }
  })
  it("checks converter claims against the v3 profile, including aliases of convertible charts", () => {
    const options = { plot: { width: 360, height: 180 } }
    const data = [{ id: "a", x: 1, y: 2, value: 2, category: "East", series: "A" }]
    const routes = charts.flatMap(c => c.migrations)
    expect(routes.some(route => "wrapper" in route)).toBe(false)
    for (const { name, action, module } of routes) {
      if (action === "convert") expect(module).toBe("@semiotic/migrate/v3")
      const props = { data: name === "Histogram" ? [{ id: "a", value: 2 }] : data }
      if (name === "GroupedBarChart") props.groupBy = "series"
      if (name === "StackedBarChart") props.stackBy = "series"
      const convert = () => fromV3Chart(name, props, options)
      if (name === "Histogram" || name === "Heatmap") {
        expect(action).toBe("convert")
        expect(convert().view.plot).toEqual(options.plot)
      } else if (action === "convert") expect(convert().plot).toEqual(options.plot)
      else expect(convert).toThrow(/at component:/)
    }
  })
  it("requires explicit review of new names, even if a v4 component already has the name", () => {
    const tools = charts.flatMap(c => c.v3Names).map(name => ({ function: { name } }))
    const review = input => reviewMigrations(charts.map(c => ({ ...c })), input)
    expect(() => review([...tools, { function: { name: "TileMap" } }])).toThrow(/TileMap/)
    expect(() => review([...tools, tools[0]])).toThrow(/duplicate/)
    expect(() => review(tools.slice(1))).toThrow(/Stale/)
    const noPush = structuredClone(charts)
    noPush.find(c => c.id === "histogram").outcomes["consumer-push-javascript"].state = "unknown"
    expect(() => reviewMigrations(noPush, tools)).toThrow(/RealtimeHistogram/)
  })
  it("keeps executable consumer coverage independent of exports and full fidelity", () => {
    const group = groups.find(g => g.id === "consumers")
    expect(group.checks).toHaveLength(group.runtimes.length * group.measures.length)
    const met = (check, runtime) => charts.filter(c => c.outcomes["consumer-" + check + "-" + runtime].state === "met")
    for (const name of ["javascript", "react", "vue", "angular"]) {
      expect(met("read", name)).toHaveLength(56)
      expect(met("keys", name)).toEqual(met("read", name))
      expect(met("push", name)).toHaveLength(9)
      expect(met("cue", name).map(c => c.id).sort()).toEqual(["connected-scatterplot", "line"])
      expect(met("match", name)).toHaveLength(52)
      expect(met("match", name).every(c => c.surface === "Mounted" && c.outcomes.server.state === "met")).toBe(true)
    }
    for (const name of ["svelte", "web-components"]) {
      expect(met("read", name)).toEqual(met("read", "javascript"))
      expect(met("match", name)).toHaveLength(0)
      expect(ratings("line")["consumer-keys-" + name].state).toBe("unknown")
      expect(ratings("process")[name].state).toBe("met")
      expect(ratings("force")[name].state).toBe("met")
    }
    for (const name of ["rust", "python", "node", "mcp"]) {
      expect(met("read", name)).toHaveLength(54)
      expect(met("image", name)).toEqual(met("match", name))
      expect(met("cue", name).map(c => c.id).sort()).toEqual(["connected-scatterplot", "line"])
      expect(ratings("force")["consumer-keys-" + name].state).toBe("na")
      expect(ratings("tree")["consumer-push-" + name].state).toBe("na")
    }
    expect(ratings("line")["consumer-image-react"].state).toBe("unknown")
    expect(met("image", "javascript").map(c => c.id).sort()).toEqual(["bar", "connected-scatterplot", "line"])
    expect(ratings("area")["consumer-read-rust"].state).toBe("met")
    expect(ratings("intersections")["consumer-read-rust"].state).toBe("met")
    expect(ratings("geo-frame")["consumer-read-python"].state).toBe("met")
    expect(ratings("force")["consumer-read-python"].state).toBe("met")
    expect(ratings("force")["consumer-read-vue"].state).toBe("met")
  })
  it("distinguishes geographic patches from full map replacements", () => {
    for (const id of ["geo-frame", "geo-custom-chart"]) expect(ratings(id).increment.state).toBe("met")
    for (const id of ["choropleth", "proportional-symbol-map", "tile-map", "flow-map", "distance-cartogram"]) {
      expect(ratings(id).increment.state).toBe("gap")
    }
  })
  it("separates mounted records, headless examples, a shared recipe and the suggestion fallback", () => {
    expect(ratings("force")).toMatchObject({ rank: { state: "met" }, keyboard: { state: "met" }, scene: { state: "met" } })
    expect(ratings("intersections")).toMatchObject({
      canvas: { state: "gap" }, svg: { state: "met" }, contributors: { state: "met" }, increment: { state: "met" }
    })
    expect(chart("big-number")).toMatchObject({ surface: "Recipe" })
    expect(chart("table")).toMatchObject({ surface: "Suggestion" })
    expect(chart("waterfall").adapterName).toBe("Waterfall")
    expect(chart("circlepack").mount).toBe("mountCirclePack")
  })
  it("counts retained samples, leaves and journeys independently of explicit application mappings", () => {
    const retained = charts.filter(c => c.outcomes.contributors.state === "met")
    expect(retained).toHaveLength(55)
    expect(retained.map(c => c.id)).toEqual(charts.filter(c => c.mount && c.id !== "tile-map").map(c => c.id))
    expect(ratings("tile-map").contributors.state).toBe("limited")
    for (const id of ["scatter", "waterfall"]) expect(ratings(id).contributors.note).toContain("idField")
    expect(ratings("difference").contributors.note).toContain("both endpoint rows")
    expect(ratings("dependency-forest").contributors.note).toContain("incident edge IDs")
    for (const id of ["box", "dot", "swarm", "violin"]) expect(ratings(id).contributors.note).toContain("unique across groups")
    for (const id of ["tree", "circlepack", "orbit", "treemap"]) expect(ratings(id).contributors.note).toContain("leaves")
    expect(ratings("motif-braid").contributors.note).toContain("trajectories")
    for (const id of ["sankey", "chord", "process"]) {
      expect(ratings(id).contributors).toMatchObject({ state: "met", note: expect.stringContaining("incident transfer IDs") })
    }
  })
  it("credits opt-in bar contributors only for views that retain the source IDs", () => {
    for (const id of ["bar", "grouped-bar", "stacked-bar"]) {
      expect(ratings(id).contributors).toMatchObject({ state: "met", note: expect.stringContaining("publishContributors") })
    }
    expect(ratings("likert").contributors).toMatchObject({ state: "met", note: expect.stringContaining("source row ID") })
    expect(ratings("likert").contributors.note).not.toContain("publishContributors")
  })
  it("covers every interactive mount while keeping the limits of each renderer visible", () => {
    const mounted = charts.filter(c => c.surface === "Mounted")
    expect(mounted).toHaveLength(56)
    expect(ratings("scatter").geometry.state).toBe("limited")
    expect(chart("network").migrations[0]).toMatchObject({ name: "ForceDirectedGraph", api: "mountNetwork" })
    for (const id of ["network", "plot"]) {
      for (const check of ["geometry", "increment", "series", "contributors", "svg"]) expect(ratings(id)[check].state).toBe("met")
      expect(ratings(id).server.state).toBe(id === "network" ? "limited" : "gap")
    }
    for (const c of mounted) {
      for (const check of ["contrast", "audit", "receipt", "answer", "theme", "notes", "displacement", "react", "vue", "angular"]) {
        expect(c.outcomes[check].state, c.id + "/" + check).toBe("met")
      }
    }
    expect(chart("connected-scatterplot").adapterName).toBe("ConnectedScatterplot")
    expect(ratings("connected-scatterplot").hydrate.state).toBe("gap")
    expect(ratings("trajectories")).toMatchObject({
      rules: { state: "met" }, adapt: { state: "gap" }, motion: { state: "gap" }, canvas: { state: "gap" }
    })
    expect(ratings("scatter").rules.state).toBe("limited")
    expect(ratings("force").displacement.state).toBe("met")
    expect(chart("force")).toMatchObject({ mount: "mountNetwork", adapterName: "Network" })
  })
  it("keeps chart ranking, field binding, density, delivery and reader evidence independent", () => {
    expect(ratings("treemap")).toMatchObject({ rank: { state: "met" }, ready: { state: "met" }, atlas: { state: "met" } })
    expect(chart("treemap").studies[0].peers.some(peer => peer.chart === "stacked-bar")).toBe(true)
    expect(ratings("bar").density.note).toMatch(/CSS pixel/)
    expect(ratings("line").ready.note).toMatch(/trend/)
    expect(ratings("scatter").ready.note).toMatch(/correlation/)
    expect(ratings("connected-scatterplot").ready.note).toMatch(/change-detection/)
    for (const id of ["scatter", "connected-scatterplot"]) expect(ratings(id).density.note).toMatch(/CSS pixel/)
    expect(ratings("line").reader.state).toBe("unknown")
    expect(ratings("line").fidelity.state).toBe("unknown")
  })
  it("distinguishes nominal separation and a browser direction cue from human reading evidence", () => {
    const met = id => charts.filter(c => c.outcomes[id].state === "met").map(c => c.id).sort()
    expect(met("separation")).toEqual(["bar", "connected-scatterplot", "line", "scatter"])
    expect(met("frozen")).toEqual(["connected-scatterplot", "line"])
    expect(met("frozenExport")).toEqual(met("frozen"))
    expect(checks.find(check => check.id === "frozenExport").evidence).toMatch(/check-native-views\.mts$/)
    for (const id of met("frozen")) {
      expect(ratings(id).frozenExport.note).toMatch(/decoded PNG pixels/)
      expect(ratings(id).mcpImage.state).toBe("met")
    }
    expect(ratings("bar").frozenExport.state).toBe("na")
    for (const id of met("separation")) {
      expect(ratings(id).separation.note).toMatch(/Rows a and b/)
      expect(ratings(id).legibility.state).toBe("unknown")
    }
  })
  it("only credits verified native delivery, independently of export, hydration and intent", () => {
    const passing = key => charts.filter(c => c.outcomes[key].state === "met").map(c => c.id).sort()
    const network = ["chord", "circlepack", "force", "orbit", "process", "sankey", "tree", "treemap"]
    const solvers = charts.filter(c => c.owner === "solver" && !["geo-frame", "geo-custom-chart"].includes(c.id)).map(c => c.id)
    expect(solvers).toHaveLength(32)
    for (const id of solvers) expect(ratings(id).artifact.note).toMatch(/plot ink/)
    const frames = ["geo-frame", "geo-custom-chart", "intersections", "parallel-coordinates", "trajectories", "weighted-matrix", "weighted-network"]
    const styles = new Map(styledNativeCharts)
    expect(styles.size).toBe(54)
    const native = [...solvers, ...frames, "bar", "connected-scatterplot", "heatmap", "histogram", "line", "scatter", "waterfall", ...network].sort()
    for (const key of ["mcpInput", "mcpImage", "mcpAnswer", "server", "nativeStyle", "artifact"]) {
      expect(passing(key), key).toEqual(native)
    }
    expect(passing("mcpIntent")).toEqual(["bar", "chord", "connected-scatterplot", "line", "sankey", "scatter", "tree", "treemap"])
    for (const id of network) expect(ratings(id).server.note).toBe("semiotic4-network svg")
    for (const id of ["force", "process"]) {
      expect(ratings(id).artifact.note).toMatch(/headless/)
      expect(ratings(id).canvas.state).toBe("met")
      expect(ratings(id)["consumer-match-javascript"].state).toBe("gap")
    }
    // The mounted table and the native table answer different questions about a process.
    expect(ratings("process")["consumer-match-javascript"].state).toBe("gap")
    expect(ratings("process")["consumer-match-python"].state).toBe("met")
    expect(passing("emit")).toEqual(["bar", "line", "scatter"])
    expect(charts.filter(c => c.nativeSource).map(c => c.id).sort()).toEqual(native)
    for (const id of native) {
      expect(chart(id).nativeSource).toEqual(nativeCharts[chart(id).component])
      expect(chart(id).styledSource).toEqual(styles.get(chart(id).component))
      expect(ratings(id).mcpAnswer.evidence).toMatch(/check-native-views/)
      expect(ratings(id).artifact.evidence).toMatch(/check-chart-answers/)
      expect(ratings(id).fidelity.state).toBe("unknown")
      expect(ratings(id).hydrate.state).not.toBe("met")
    }
  })
  it("excludes only inapplicable questions and never gives partial credit", () => {
    const marks = ["met", "limited", "gap", "unknown", "na"].map(state => ({ outcomes: { x: { state } } }))
    expect(countStates(marks, [{ id: "x" }])).toEqual({ met: 1, limited: 1, gap: 1, unknown: 1, na: 1, applicable: 4 })
  })
  it("matches the same changed check and state within the chosen frame", () => {
    const old = structuredClone(report)
    const row = old.charts.find(c => c.id === "line")
    row.outcomes.ready.state = "limited"
    row.outcomes.rank.state = "unknown"
    old.groups.find(g => g.id === "intent").checks.find(c => c.id === "rank").question = "A different goal?"
    old.charts = [row]
    const { compared, changes } = compareReports(report, old)
    expect(compared).toBe(checks.length - 1)
    expect(changes.get("line")).toEqual(new Map([["ready", "limited"]]))
    const filter = new URLSearchParams("frame=sequences&state=met&q=mountLine")
    expect(reportRows(charts, checks, filter, changes)).toEqual([chart("line")])
    filter.set("state", "gap")
    expect(reportRows(charts, checks, filter, changes)).toEqual([])
  })
  it("refuses incompatible, ambiguous and invalid comparisons", () => {
    expect(() => compareReports(report, { version: 0 })).toThrow(/version/)
    expect(() => compareReports(report, { ...report, charts: [...charts, charts[0]] })).toThrow(/duplicate/)
    const old = structuredClone(report)
    old.charts[0].outcomes.rank.state = "__proto__"
    expect(() => compareReports(report, old)).toThrow(/rating/)
    expect(compareReports(report, report).changes.size).toBe(0)
  })
  it("publishes the report beside the handbook and preserves query links", () => {
    expect(publishedHref("/chart-report.json")).toBe("/v4/chart-report.json")
    expect(publishedHref("/v4/report-card?chart=bar")).toBe("/v4/report-card?chart=bar")
    expect(handbookRoute("/report-card/")).toBe("/v4/report-card")
  })
})
