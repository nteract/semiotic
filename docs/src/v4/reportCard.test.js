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
  it("keeps chart ranking, field binding, density, delivery and reader evidence independent", () => {
    expect(ratings("treemap")).toMatchObject({ rank: { state: "met" }, ready: { state: "gap" }, atlas: { state: "met" } })
    expect(chart("treemap").studies[0].peers.some(peer => peer.chart === "stacked-bar")).toBe(true)
    expect(ratings("bar").density.note).toMatch(/CSS pixel/)
    expect(ratings("line").ready.note).toMatch(/trend/)
    expect(ratings("line").reader.state).toBe("unknown")
    expect(ratings("line").fidelity.state).toBe("unknown")
    expect(charts.filter(c => c.outcomes.mcpInput.state === "met").map(c => c.id)).toEqual(["bar", "line"])
    expect(ratings("scatter").server.state).toBe("met")
    expect(ratings("scatter").mcpInput.state).toBe("gap")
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
