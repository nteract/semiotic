import { describe, expect, it } from "vitest"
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
  it("separates mounted records, headless examples, a v3 component and the suggestion fallback", () => {
    expect(ratings("force")).toMatchObject({ rank: { state: "met" }, keyboard: { state: "gap" }, scene: { state: "met" } })
    expect(ratings("intersections")).toMatchObject({
      canvas: { state: "gap" }, svg: { state: "met" }, contributors: { state: "met" }, increment: { state: "met" }
    })
    expect(chart("big-number")).toMatchObject({ surface: "V3 only" })
    expect(chart("table")).toMatchObject({ surface: "Suggestion" })
    expect(chart("waterfall").adapterName).toBe("Waterfall")
    expect(chart("circlepack").mount).toBe("mountCirclePack")
  })
  it("covers every interactive mount while keeping the limits of each renderer visible", () => {
    const mounted = charts.filter(c => c.surface === "Mounted")
    expect(mounted).toHaveLength(52)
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
    expect(ratings("force").displacement.state).toBe("limited")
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
    for (const id of met("frozen")) {
      expect(ratings(id).frozenExport.state).toBe("gap")
      expect(ratings(id).frozenExport.note).toMatch(/SVG and PNG omit/)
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
    const native = ["bar", "connected-scatterplot", "heatmap", "histogram", "line", "scatter", "waterfall", ...network].sort()
    for (const key of ["mcpInput", "mcpImage", "mcpAnswer", "server", "artifact"]) {
      expect(passing(key), key).toEqual(native)
    }
    expect(passing("mcpIntent")).toEqual(["bar", "chord", "connected-scatterplot", "line", "sankey", "scatter", "tree", "treemap"])
    for (const id of network) expect(ratings(id).server.note).toBe("semiotic4-network svg")
    for (const id of ["force", "process"]) {
      expect(ratings(id).artifact.note).toMatch(/headless/)
      expect(ratings(id).canvas.state).toBe("gap")
    }
    expect(passing("emit")).toEqual(["bar", "line", "scatter"])
    for (const id of native) {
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
