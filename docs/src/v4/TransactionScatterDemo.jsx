import React, { useEffect, useRef, useState } from "react"
import { mountScatterplot } from "../../../experiments/semiotic-4/packages/browser/dist/index.js"
import { mountHeatmap } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import { prepareV3Bars } from "../../../experiments/semiotic-4/packages/react/src/v3-profile.ts"
import { RendererReference, useDiagramRenderer } from "./RendererReference.jsx"

const orders = [
  { id: "Sale", region: "North", day: 1, items: 3, amount: 25 },
  { id: "Gift", region: "North", day: 1, items: 3, amount: 0 },
  { id: "Refund", region: "North", day: 2, items: 1, amount: -5 },
  { id: "Pending", region: "North", day: 3, items: 4, amount: null },
  { id: "Wholesale", region: "South", day: 4, items: 6, amount: 80 },
  { id: "Retail", region: "South", day: 3, items: 2, amount: 20 },
]
const plot = { width: 510, height: 200 }
const colors = { North: "#196783", South: "#b84919" }
const money = value => (value < 0 ? "−$" : "$") + Math.abs(value)

function report(corrected, region, revision) {
  const data = orders.map(row => corrected && row.id === "Refund"
    ? { ...row, region: "South", day: 3, amount: -7 } : row)
  const ids = data.filter(row => !region || row.region === region).map(row => row.id)
  const totals = includeIds => prepareV3Bars("BarChart", {
    data, categoryAccessor: "region", valueAccessor: "amount",
  }, { plot, aggregate: "sum", trace: { revision, unit: "USD", includeIds } }).trace
  const trace = totals(ids)
  const shown = new Set(trace.inputs.filter(row => row.omission !== "filtered").map(row => row.sourceId))
  return {
    trace, region, corrected,
    totals: region ? totals(data.map(row => row.id)).groups : trace.groups,
    points: data.filter(row => shown.has(row.id)).map(row => ({
      ...row, magnitude: row.amount === null ? null : Math.abs(row.amount),
    })),
  }
}

const initial = report(false, "", 1)

// The ledger fits on one semantic page. Bin exactly the drawn orders, so
// Pending stays in the scatter table and a zero-dollar gift still counts.
function drawnOrders(chart) {
  if (chart.presentationError) throw chart.presentationError
  const { table } = chart.semanticScene()
  if (table.nextOffset !== null) throw Error("Expected the entire ledger on one page.")
  return table.rows.filter(row => row.shape)
    .map(({ id, cells: [day, items] }) => ({ id, day, items }))
}

function readBins(heatmap, data) {
  if (heatmap.presentationError) throw heatmap.presentationError
  const bins = heatmap.binTrace({ unit: "orders" })
  const drawn = new Set(data.map(row => row.id))
  const ids = bins.groups.flatMap(group => group.sourceIds)
  if (bins.observations.counted !== data.length || ids.length !== data.length || ids.some(id => !drawn.delete(id))) {
    throw Error("The cells and points refer to different orders.")
  }
  return bins
}

function cellLabel({ dimensions: [day, items] }) {
  const range = items.upper === null ? items.lower + "+" : items.lower + "–" + (items.upper - 1)
  return "Day " + day.lower + (day.upper === null ? "+" : "") + " · " + range + " items"
}

export default function TransactionScatterDemo() {
  const renderer = useDiagramRenderer()
  const element = useRef(null)
  const grid = useRef(null)
  const [owner, setOwner] = useState(null)
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState("")
  const [view, setView] = useState(initial)
  const { trace, region, corrected, bins } = view
  useEffect(() => {
    let cancelled = false
    let chart, heatmap
    setOwner(null)
    setSelected(null)
    setView(initial)
    setError("")
    async function start() {
      chart = await mountScatterplot(element.current, {
        plot, data: initial.points, xField: "day", yField: "items", categoryField: "region", sizeField: "magnitude",
        labels: { title: "Orders by day", xLabel: "Day", yLabel: "Items", seriesLabel: "Orders" },
        points: {
          colors, fill: "#475561",
          size: { label: "Absolute amount (USD)", domain: [0, 80], range: [3, 16] },
        },
      }, { renderer, autoResize: true, animation: false })
      if (cancelled) return chart.dispose()
      const data = drawnOrders(chart)
      heatmap = await mountHeatmap(grid.current, {
        data, idField: "id", aggregation: "count", showValues: true, plot: { width: 300, height: 156 },
        title: "Orders per cell", labels: { xLabel: "Day", yLabel: "Items" },
        xField: "day", x: { start: 1, step: 1, bins: 4 },
        yField: "items", y: { start: 1, step: 2, bins: 3 },
      }, {
        renderer, animation: false,
        onChange: state => { if (!cancelled) setSelected(state.selected?.id ?? null) },
        tooltip: ({ id, text }) => {
          const cell = heatmap?.binTrace({ unit: "orders" }).groups.find(group => group.markId === id)
          return cell ? cellLabel(cell) + "\n" + cell.count + " · " + cell.sourceIds.join(", ") : text
        },
      })
      if (cancelled) return heatmap.dispose()
      const first = readBins(heatmap, data)
      setView({ ...initial, bins: first })
      setOwner({ chart, heatmap })
    }
    start().catch(reason => { if (!cancelled) setError(reason.message) })
    return () => {
      cancelled = true
      chart?.dispose()
      heatmap?.dispose()
    }
  }, [renderer])

  function show(nextRegion, nextCorrection) {
    const next = report(nextCorrection, nextRegion, trace.revision + 1)
    try {
      const receipt = owner.chart.setData(next.points)
      if (receipt.error) throw Error(receipt.error)
      const data = drawnOrders(owner.chart)
      owner.heatmap.reset(data)
      setView({ ...next, bins: readBins(owner.heatmap, data) })
      setError("")
    } catch (reason) {
      setError(reason.message)
    }
  }

  return (
    <section aria-label="Regional transactions">
      <p>Which region paid the refund? Choose a total to see its orders. The ledger charged North $5 on day 2. The receipt shows South paid $7 on day 3. Correct the entry and follow the refund into its new cell.</p>
      <div className="v4-quickstart-example v4-transactions">
        <div className="v4-quickstart-controls">
          <button type="button" disabled={!owner} aria-pressed={!region} onClick={() => show("", corrected)}>All orders</button>
          {view.totals.map(group => (
            <button key={group.markId} type="button" disabled={!owner} aria-pressed={region === group.category}
              onClick={() => show(group.category, corrected)}>{group.category} {money(group.value)}</button>
          ))}
          <button type="button" disabled={!owner} onClick={() => show(region, !corrected)}>
            {corrected ? "Undo correction" : "Correct refund"}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="v4-quickstart-observation" aria-live="polite">
          {trace.groups.map(group => (
            <div key={group.markId}>
              <span className="v4-region-ink" aria-hidden="true" style={{ backgroundColor: colors[group.category] }} />
              <strong>{group.category} {money(group.value)}</strong>
              {" · "}{trace.inputs.filter(row => row.markId === group.markId)
                .map(row => row.sourceId + " " + money(row.value)).join(", ")}
            </div>
          ))}
          {trace.inputs.some(row => row.omission === "missingValue") && <div>Pending has no amount yet and stays out of the total.</div>}
        </div>
        <div className="v4-quickstart-plot" ref={element} hidden={!!error} />
        <section className="v4-order-bins" aria-label="Binned orders" hidden={!!error}>
          <div className="v4-quickstart-controls">
            {bins && <strong role="status">
              {bins.observations.counted} orders in {bins.groups.length} occupied {bins.groups.length === 1 ? "cell" : "cells"}
            </strong>}
            <button type="button" disabled={!owner} onClick={() => show(region, !corrected)}>
              {corrected ? "Move refund back to day 2" : "Move refund to day 3"}
            </button>
          </div>
          <p className="v4-quickstart-observation">Each drawn point counts once, including the gift. Select a cell to highlight its orders below.</p>
          <div className="v4-quickstart-plot" ref={grid} />
          <div className="v4-bin-members">
            {bins?.groups.map(cell => (
              <button type="button" key={cell.markId} aria-pressed={selected === cell.markId}
                onClick={() => owner.heatmap.select(selected === cell.markId ? null : cell.markId)}>
                <span>{cellLabel(cell)}</span>
                <strong>{cell.count}</strong>
                <span>{cell.sourceIds.join(", ")}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
      <p>Circle area shows the absolute amount. The gift and sale share a position. Use the arrow keys to read each one. The gift is worth zero, so it gets the smallest circle. <RendererReference /></p>
    </section>
  )
}
