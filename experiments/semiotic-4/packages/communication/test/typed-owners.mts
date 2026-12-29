import { explainTotalChange, joinTraces, rankTrace, readTrace, traceRecords, traceWindows, type TotalTrace, suggestChartViews, answerChart, annotateChartAnswer, createChartConversation, observeChartAnswer, verifyChartAnswer,
  observeLinkedAnswers, type AnswerOwner, type ChartAnswerRequest } from "@semiotic-experiment/communication"
import { createLinkedDashboard, createLineReplay, type LineSnapshot, linkCharts, loadContinuity, loadInteraction, mountChart, mountLine, mountConnectedScatterplot, type LinkedChart } from "@semiotic-experiment/static-host"
import { scatterAnnotations } from "@semiotic-experiment/static-host/scatter-annotations"
import { readingAnnotations } from "@semiotic-experiment/static-host/reading-annotations"
import { mountScatterplot, mountWorkerScatter } from "@semiotic-experiment/scatter-host"
import { mountNetwork, mountPlot, renderNetwork, type NetworkRequest } from "@semiotic-experiment/chart-feeds"
import { mountIntersections, mountGroupedBar, mountHeatmap, mountHistogram, mountSankey, mountChord, mountTree, mountTreemap, mountWaterfall, type LayoutChart, type NetworkChart } from "@semiotic-experiment/chart-feeds"
import type { SnapshotSession } from "@semiotic-experiment/snapshot"

// The static and live engines read the same authored theme.
export const theme = { version: 1, extends: "classic" } satisfies import("@semiotic-experiment/static-host").Theme
export const liveTheme: import("@semiotic-experiment/scatter-host").Theme = theme
// @ts-expect-error custom themes must opt into the versioned format
export const unversioned: typeof liveTheme = { colors: { primary: "#309" } }
// @ts-expect-error textures belong in pattern, separate from fill
export const texture: import("@semiotic-experiment/static-host").RuleStyle = { fill: { type: "hatch" } }

export async function dailyGrid(el: HTMLElement) {
  const dashboard = createLinkedDashboard(el, { maxMountedCharts: 4 })
  const { views } = await dashboard.replaceGrid("days", [
    { id: "a", label: "East", count: 12 }, { id: "b", label: "West", count: 15 },
  ], (slot, panel) => ({
    chart: mountChart(slot, {
      version: 4, chart: "bar", plot: { width: 200, height: 90 },
      rows: [{ id: "Tue", category: "Tuesday", value: panel.count }],
    }),
    members: "id",
  }), { minWidth: 220 })
  views.a!.chart.select("Tue")
  dashboard.dispose()
}

export async function customViews(el: HTMLElement) {
  const nodes = [{ code: 4, size: 8 }, { code: 7, size: 5 }]
  const edges = [{ from: 4, to: 7, cost: 6 }]
  const request = {
    data: { nodes, edges }, id: "code", source: "from", target: row => row.to, value: "cost",
    layout: ({ nodes, plot }) => nodes.map((node, i) => ({ id: node.id, x: 60 + i * 90, y: plot.height / 2 })),
    nodeMark: (row, { base, incident }) => [base, { ...base, radius: row.size + incident.length, fill: "surface" }],
    edgeMark: (row, { base, target }) => ({ ...base, strokeWidth: row.cost / target.datum.size })
  } satisfies NetworkRequest<typeof nodes[number], typeof edges[number]>
  const graph = await mountNetwork(el, request)
  const summary = await mountPlot(el, { data: edges, id: row => row.from, x: "from", y: row => row.cost,
    mark: (row, { base, scales }) => ({ ...base, x: scales.x(row.from) }) })
  const links = await linkCharts("items", { graph: { chart: graph }, summary: { chart: summary } })
  const result = await observeLinkedAnswers(links, { graph: { kind: "overview" }, summary: { kind: "table" } })
  if (result.status === "answered" && result.isCurrent()) {
    for (const row of result.answers.summary.table.rows) result.members("summary", row.id)
    // @ts-expect-error only queried views have answers
    result.answers.other
  } else if (result.status !== "answered") {
    // @ts-expect-error partial answers are withheld
    result.answers
  }
  graph.zoomBy(1)
  graph.fit()
  graph.relayout()
  await renderNetwork(request)
  // @ts-expect-error an endpoint is read from the edge
  await mountNetwork(el, { data: { nodes, edges }, source: "code" })
  // @ts-expect-error graph inputs belong to data, like reset and push
  await mountNetwork(el, { nodes, edges })
  // @ts-expect-error a radius field must contain numbers
  await mountPlot(el, { data: [{ id: "row", x: 1, y: 2 }], radius: "id" })
  // @ts-expect-error return geometry, never raw SVG
  await mountPlot(el, { data: edges, mark: () => "<path/>" })
}

export function compareTotals(before: TotalTrace, after: TotalTrace) {
  const answer = explainTotalChange({ before, after, left: "North", right: "South" })
  return answer.status === "answered" ? answer.changes.map(c => c.sourceId) : answer.reason
}

export async function followStructure(element: HTMLElement, rows: Record<string, unknown>[]) {
  const { suggestions: [view] } = suggestChartViews({
    rows, intent: "flow", fields: { id: "id", source: "from", target: "to", value: "amount" }
  })
  if (!view || view.component === "Table") return
  const chart = await (view.component === "ChordDiagram" ? mountChord : mountSankey)(element, view.request)
  const id = view.component === "SankeyDiagram" ? "node:North" : "North"
  const views = { transfers: { chart } }
  const linked = await linkCharts("deliveries", views)
  if (chart.contributorFrame().marks.some(mark => mark.id === id)) linked.pin({ view: "transfers", id })
  const resume: import("@semiotic-experiment/static-host").LinkCheckpoint = linked.checkpoint()
  linked.dispose()
  const recovered = await linkCharts("deliveries", views, { resume })
  recovered.dispose()
  const answer = await observeChartAnswer(chart, { sourceId: "graph", question: { kind: "lookup", id } })
  chart.dispose()
  const relationships = answer.citations[0]?.relationships
  if (relationships?.kind === "node") return relationships.links.map(link => link.target)
}

export function mountHierarchy(element: HTMLElement, rows: Record<string, unknown>[]) {
  const { suggestions: [view] } = suggestChartViews({
    rows, intent: "part-to-whole", fields: { id: "id", parent: "parent", value: "size" }
  })
  if (!view || view.component === "Table") return
  return (view.component === "Treemap" ? mountTreemap : mountTree)(element, view.request)
}

export function planRates(rows: Record<string, unknown>[]) {
  const result = suggestChartViews({
    rows, fields: { id: "id", group: "operator", stratum: "route", success: "onTime", total: "trips" },
    insight: { source: "timetable", visits: [
      { weights: { reversal: 9 }, skills: ["bars", "shares"], budget: 3 }
    ] }
  })
  if (result.history) return [result.groups[0].cells[0].ids, result.history[0].best?.bridge?.skills]
  return result.diagnostics
}

export async function replaceSales(element: HTMLElement, snapshot: LineSnapshot) {
  const dashboard = createLinkedDashboard(element, { maxMountedCharts: 4 })
  const { views, links } = await dashboard.replace(snapshot.stream, async (root, keep) => {
    if (keep.remaining < 2) throw Error("Insufficient room for the comparison")
    const chart = keep(mountLine(root, { data: snapshot.rows, units: { x: { time: "utc" }, y: { currency: "USD" } } }))
    const log = await createLineReplay(chart, snapshot.stream)
    const bar = keep(mountChart(root, { version: 4, chart: "bar", plot: { width: 300, height: 120 },
      rows: [], units: { value: { currency: "USD", minimumFractionDigits: 2 } } }))
    return { sales: { chart, log, members: "id" }, totals: { chart: bar, members: "id" } }
  })
  const saved = { cursor: views.sales.log.checkpoint(), reading: links.checkpoint() }
  dashboard.dispose()
  return saved
}

export async function inspectMountedCharts(element: HTMLElement, snapshot: SnapshotSession, layout: LayoutChart, network: NetworkChart) {
  const request = { sourceId: "shift", question: { kind: "extreme", operation: "max", column: 1 } } satisfies ChartAnswerRequest
  const annotations = await scatterAnnotations([])
  const scatter = await mountScatterplot(element, {}, { annotations })
  const worker = mountWorkerScatter(element, { version: 3, plot: { width: 200, height: 100 }, capacity: 12 }, { annotations })
  const line = mountLine(element, { version: 4, chart: "line", plot: { width: 240, height: 80 }, rows: [] })
  const log = await createLineReplay(line, "first")
  const initial: LineSnapshot = { stream: "second", rows: [{ id: "a", x: 1, y: 2 }] }
  await log.resync(initial)
  await log.apply({ stream: log.stream, offset: 1, op: "flush" })
  const connected = mountConnectedScatterplot(element)
  const bars = mountChart(element, { version: 4, chart: "bar", plot: { width: 240, height: 80 }, rows: [] })
  const histogram = await mountHistogram(element, { idField: "ticket", units: { x: { time: "utc" } } })
  const heatmap = await mountHeatmap(element, { idField: "ticket", valueField: "paid", units: { value: { currency: "USD" } } })
  const waterfall = await mountWaterfall(element, { units: { value: { currency: "JPY", minimumFractionDigits: 0 } } })
  for (const owner of [scatter, worker, line, connected, bars]) {
    const annotated = await annotateChartAnswer(owner, request)
    const placed = await owner.annotationScene()
    if (placed.status === "available") placed.annotations.map(note => [note.origin, note.text])
    if (annotated.answer.chart) mountChart(element, annotated.answer.chart)
  }
  // Every chart-feeds mount paints an answer through the same injected layer and reports the same state.
  const callouts = await readingAnnotations()
  const grouped = await mountGroupedBar(element, { data: { series: ["Day"], rows: [{ id: "North", values: [4] }] }, theme: "semiotic-dark" },
    { annotations: callouts, tooltip: reading => reading.text, onChange: state => void state.selected?.id })
  const intersections = await mountIntersections(element, {
    sets: ["Print", "Photo"], intent: { priorities: ["groups"] }
  }, { annotations: callouts })
  const linked = await linkCharts("tickets", {
    histogram: { chart: histogram }, heat: { chart: heatmap }, sets: { chart: intersections },
    points: { chart: scatter, members: "id" }, worker: { chart: worker, members: "id" },
    trend: { chart: line, members: "id" }, groups: { chart: grouped, members: row => [row.id] },
    bars: { chart: bars, members: "id", legend: {
      container: element, title: "Tickets", entries: [{ label: "North", fill: "#196783" }],
      series: row => row.id === "North" ? "North" : undefined,
    } }, waterfall: { chart: waterfall, members: "id" },
  }, { styles: { "part-of": { dash: [3, 4] } } })
  linked.setStyles(({ shared, total }) => ({ opacity: shared / total }))
  linked.state().highlight?.legendMatches.map(({ relation, sourceTotal }) => [relation, sourceTotal])
  linked.clearLegends()
  linked.dispose()
  const { captureLayout, layoutStability } = await loadInteraction()
  const checkpoint = await captureLayout(intersections)
  await intersections.update({ theme: "semiotic-dark" })
  layoutStability(checkpoint, await captureLayout(intersections)).unchanged
  intersections.dispose()
  const sankey = await mountSankey(element, {}, { annotations: callouts })
  const [source, target] = await Promise.all([loadContinuity("tickets"), loadContinuity("tickets")])
  const selectedBin = histogram.state().selected
  if (selectedBin) {
    const countEvidence = () => ({ bindings: { encodedValue: ["count", "tickets"] } })
    const frame = await source.read(histogram, undefined, countEvidence)
    const pin = frame.pin(selectedBin.id)
    const cells = await target.read(heatmap, undefined, countEvidence)
    const count = frame.pinReading(selectedBin.id, ["measurements"])
    const decision = cells.traceReading(count)
    if (decision.single !== null) console.log(decision.matches)
    const unsubscribe = target.followReading(heatmap, count, e => void e.reading?.motion, countEvidence)
    unsubscribe()
    const combined = frame.filter(pin, cells)
    const evidence = cells.snapshot()
    const ready = suggestChartViews({ fields: { id: "id", value: "value" }, rows: [],
      decision: { questions: 1, continuity: { pin,
        source: { scope: evidence.scope, sourceRevision: evidence.sourceRevision, generation: evidence.generation } } } })
    void ready.decision?.regretByQuestions
    const stop = target.follow(heatmap, pin, result => void result.reading?.covered)
    stop()
    void combined.clauses
  }
  for (const owner of [grouped, sankey, histogram]) {
    const annotated = await annotateChartAnswer(owner, request)
    const placed = await owner.annotationScene()
    if (placed.status === "available") placed.annotations.map(note => [note.origin, note.text])
    const chosen: string | undefined = owner.state().selected?.id
    const followed: boolean = owner.select(chosen ?? null)
    void [annotated.applied, followed]
  }
  const readers: AnswerOwner[] = [line, connected, bars, scatter, worker, histogram, heatmap, waterfall, grouped, sankey, layout, network, snapshot]
  for (const reader of readers) {
    const answer = await observeChartAnswer(reader, request)
    const local = answerChart(await reader.semanticScene(0, 20), request)
    const conversation = createChartConversation(reader, request.sourceId)
    await conversation.ask(request.question)
    conversation.dispose()
    if (local.evidence.presentation && answer.evidence.observations) {
      const sameRevision: boolean = local.evidence.presentation.presentedRevision === answer.source.revision
      void sameRevision
    }
  }
  const saved = await observeChartAnswer(snapshot, request)
  const measures = []
  for (const descriptor of layout.readingCapabilities().measures) {
    const answer = await observeChartAnswer(layout.measure(descriptor.id), request)
    measures.push(answer.evidence.measure?.origin)
  }
  const children: string[] = network.containment("warehouse").children
  return { children, measures, verified: verifyChartAnswer(saved, snapshot.semanticScene(),
    { id: request.sourceId, generation: snapshot.state().generation }) }
}

export async function suggestWithReader() {
  const result = suggestChartViews({ evidence: {
    signals: { size: [1, 2], above: [false, true] },
    views: [{ id: "bar", shows: ["size"], cost: 1 }],
    questions: [{ id: "above" }]
  } }, await loadInteraction())
  if (result.best === null) return result.reason
  return result.best?.minimum.essential
}

export function findPatterns(rows: Record<string, unknown>[]) {
  const visit = { skills: ["bars", "lines"], budget: 2 }
  const result = suggestChartViews({
    rows, fields: { id: "id", time: "day", value: "riders" },
    insight: { kind: "trend", source: "ridership", visits: [{ ...visit, weights: { step: 8, spike: 3 } }] }
  })
  // @ts-expect-error a trend has no groups to compare
  suggestChartViews({ rows, fields: { id: "id", time: "day", value: "riders", group: "line" }, insight: { kind: "trend", source: "ridership", visits: [] } })
  // @ts-expect-error clusters belong to a distribution
  suggestChartViews({ rows, fields: { id: "id", time: "day", value: "riders" }, insight: { kind: "trend", source: "ridership", visits: [{ ...visit, weights: { clusters: 1 } }] } })
  if (!result.history) return result.diagnostics
  const component: string | undefined = result.views[0]?.component
  for (const claim of result.claims) if (claim.id === "step") return [component, claim.facts.before.high, claim.ids]
  return result.history[0].best?.plan?.views.includes("line")
}

export async function followWindows(element: HTMLElement, readings: { id: string; at: Date; ms: number | null }[]) {
  const line = mountLine(element, { eventTime: { lateness: "5s" },
    aggregate: { window: "hopping", size: "1m", hop: "30s", stat: "max", contributors: true } })
  const { scene } = await line.push(readings.map(({ id, at, ms }) => ({ id, x: at.getTime(), y: ms })))
  const trace = traceWindows(readings, { scene, time: "at", value: "ms", aggregate: "max", unit: "ms", revision: 0, lateness: 5_000 })
  // @ts-expect-error a line has no median windows
  traceWindows(readings, { scene, time: "at", value: "ms", aggregate: "median", unit: "ms", revision: 0 })
  const found = readTrace(trace).follow("r1")
  if (found.status !== "counted") return found.status === "omitted" && found.reason === "held"
  return found.groups.map(group => [group.window?.partial, group.witnessIds])
}

export async function followTotals(trips: { id: string; from: string; to: string; tons: number | null }[],
    chart: LinkedChart, bars: LinkedChart) {
  const tons = { value: "tons", unit: "tons", revision: 1 } as const
  const lanes = traceRecords(trips, { ...tons, by: ["from", "to"] })
  const senders = joinTraces(traceRecords(lanes.groups,
    { ...tons, id: "markId", by: lane => lane.keys![0], value: "value" }), lanes)
  // @ts-expect-error trips have no such field
  traceRecords(trips, { ...tons, by: "town" })
  // @ts-expect-error name the unit of a total
  traceRecords(trips, { by: "from", value: "tons", revision: 1 })
  const top = readTrace(senders), found = top.follow("t1")
  if (found.status === "omitted") return found.reason
  const change = explainTotalChange({ before: senders, after: senders, left: "Mill", right: "Barn" })
  if (change.status === "answered") return change.changes.map(row => row.sourceId satisfies string | number)
  if (found.status === "counted") return [found.unit, found.group?.value, found.groups.length, found.via]
  const best = rankTrace(lanes, { sort: "magnitude-desc", limit: 3, rest: "Other" }).groups[0]
  if (best.rank !== undefined) return [best.rank, best.of, traceRecords(trips, { ...tons, by: "from", aggregate: "median" }).groups[0].witnessIds]
  return linkCharts("trips", {
    flow: { chart, records: id => readTrace(lanes).recordsOf(id) },
    bars: { chart: bars, members: "id", records: id => top.recordsOf(id) }
  })
}
