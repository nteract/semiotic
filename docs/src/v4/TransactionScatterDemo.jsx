import React, { useEffect, useRef, useState } from "react"
import { mountScatterplot } from "../../../experiments/semiotic-4/packages/browser/dist/index.js"
import { mountBox, mountHeatmap, prepareBoxPlot } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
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
// The longer ledger has enough observations to distinguish an outlier from a whisker.
const ledger = [
  ...orders,
  { id: "Return", region: "North", day: 1, items: 1, amount: -10 },
  { id: "Pickup", region: "North", day: 2, items: 4, amount: 35 },
  { id: "Delivery", region: "North", day: 3, items: 5, amount: 40 },
  { id: "Bulk", region: "North", day: 4, items: 6, amount: 65 },
  { id: "Web", region: "South", day: 1, items: 2, amount: 26 },
  { id: "Store", region: "South", day: 2, items: 3, amount: 28 },
]
const plot = { width: 510, height: 200 }
const colors = { North: "#196783", South: "#b84919" }
const money = value => (value < 0 ? "−$" : "$") + (Number.isInteger(value) ? Math.abs(value) : Math.abs(value).toFixed(2))

function report(corrected, region, revision, fromDay) {
  const data = (fromDay ? ledger : orders).map(row => corrected && row.id === "Refund"
    ? { ...row, region: "South", day: 3, amount: -7 } : row)
  const interval = data.filter(row => !fromDay || row.day >= fromDay)
  const ids = interval.filter(row => !region || row.region === region).map(row => row.id)
  const totals = includeIds => prepareV3Bars("BarChart", {
    data, categoryAccessor: "region", valueAccessor: "amount",
  }, { plot, aggregate: "sum", trace: { revision, unit: "USD", includeIds } }).trace
  const trace = totals(ids)
  const shown = new Set(trace.inputs.filter(row => row.omission !== "filtered").map(row => row.sourceId))
  const boxes = fromDay && prepareBoxPlot({ data, categoryField: "region", valueField: "amount",
    includeIds: ids, revision, unit: trace.unit, inset: 8 })
  return {
    trace, region, corrected, fromDay,
    boxes: boxes && { ...boxes, labels: boxReadings(boxes.trace) },
    totals: region ? totals(interval.map(row => row.id)).groups : trace.groups,
    points: data.filter(row => shown.has(row.id)).map(row => ({
      ...row, magnitude: row.amount === null ? null : Math.abs(row.amount),
    })),
  }
}

const initial = report(false, "", 1)
const fullLedger = report(false, "", 1, 1)

function boxReadings({ groups, inputs }) {
  const amounts = new Map(inputs.map(row => [row.sourceId, row.value]))
  const rank = reading => reading.sourceIds.map(id => id + " " + money(amounts.get(id))).join(", ")
  const labels = new Map()
  for (const { category, median, quartiles, whisker, outliers } of groups) {
    const add = (mark, label, detail) => labels.set(mark.markId, {
      heading: category + " " + label, detail, tip: category + " · " + label + "\n" + detail,
    })
    add(median, "median " + money(median.value), rank(median))
    add(quartiles, "middle 50%", [quartiles.q1, quartiles.q3].map(q => money(q.value) + " · " + rank(q)).join("\n"))
    add(whisker, "whiskers", rank(whisker.lower) + " to " + rank(whisker.upper))
    add(whisker.lower, "lower whisker", rank(whisker.lower))
    add(whisker.upper, "upper whisker", rank(whisker.upper))
    for (const outlier of outliers) add(outlier, "outlier", outlier.sourceId + " " + money(outlier.value))
  }
  return labels
}

function comparison([first, second]) {
  if (!second) return first.category + " median " + money(first.median.value)
  const difference = first.median.value - second.median.value
  if (!difference) return "The medians are equal."
  return (difference > 0 ? first : second).category + "’s median is " + money(Math.abs(difference)) + " higher."
}

function BoxReadout({ boxes, owner, selected }) {
  const { trace, labels } = boxes
  return (
    <div className="v4-box-readout">
      <strong role="status">{comparison(trace.groups)}</strong>
      <div className="v4-box-groups">
        {trace.groups.map(group => (
          <div key={group.category} style={{ "--region-ink": colors[group.category] }}>
            {[group.median, ...group.outliers].map(mark => (
              <button key={mark.markId} type="button" disabled={!owner} aria-pressed={selected === mark.markId}
                onClick={() => owner.select(selected === mark.markId ? null : mark.markId)}>
                <strong>{labels.get(mark.markId).heading}
                  {mark === group.median && " · " + group.count + (group.count === 1 ? " order" : " orders")}
                </strong>
                <span>{labels.get(mark.markId).detail}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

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

export default function TransactionScatterDemo({ distributions = false }) {
  const startView = distributions ? fullLedger : initial
  const renderer = useDiagramRenderer()
  const element = useRef(null)
  const grid = useRef(null)
  const distribution = useRef(null)
  const [owner, setOwner] = useState(null)
  const [selected, setSelected] = useState(null)
  const [boxSelection, setBoxSelection] = useState(null)
  const [error, setError] = useState("")
  const [view, setView] = useState(startView)
  const { trace, region, corrected, bins, boxes, fromDay } = view
  const empty = trace.groups.length === 0
  useEffect(() => {
    let cancelled = false
    let chart, heatmap, box
    setOwner(null)
    setSelected(null)
    setBoxSelection(null)
    setView(startView)
    setError("")
    async function start() {
      let labels
      if (startView.boxes) {
        labels = startView.boxes.labels
        const width = Math.max(180, Math.min(530, distribution.current.clientWidth - 90))
        box = await mountBox(distribution.current, {
          data: startView.boxes.data, plot: { width, height: 260 },
          title: "Order amounts by region", labels: { yLabel: "Amount (USD)" },
          axes: { y: { ticks: 6 } },
          styleRules: Object.entries(colors).map(([eq, fill]) => ({
            when: { field: "category", eq }, style: { fill, stroke: fill },
          })),
        }, {
          tooltip: ({ id, text }) => labels.get(id)?.tip ?? text,
          onChange: state => { if (!cancelled) setBoxSelection(state.selected?.id ?? null) },
        })
        if (cancelled) return box.dispose()
      }
      chart = await mountScatterplot(element.current, {
        plot, data: startView.points, xField: "day", yField: "items", categoryField: "region", sizeField: "magnitude",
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
      setView({ ...startView, bins: first })
      setOwner({ chart, heatmap, box, replaceBoxes(next) {
        labels = next.labels
        box.reset(next.data)
      } })
    }
    start().catch(reason => { if (!cancelled) setError(reason.message) })
    return () => {
      cancelled = true
      chart?.dispose()
      heatmap?.dispose()
      box?.dispose()
    }
  }, [renderer, startView])

  function show(nextRegion, nextCorrection, day = fromDay) {
    try {
      const next = report(nextCorrection, nextRegion, trace.revision + 1, day)
      const receipt = owner.chart.setData(next.points)
      if (receipt.error) throw Error(receipt.error)
      const data = drawnOrders(owner.chart)
      owner.heatmap.reset(data)
      if (next.boxes) owner.replaceBoxes(next.boxes)
      setView({ ...next, bins: readBins(owner.heatmap, data) })
      setError("")
    } catch (reason) {
      setError(reason.message)
    }
  }

  return (
    <section aria-label="Regional transactions">
      {distributions
        ? <p>The ledger charged North $5 on day 2. The receipt shows South paid $7 on day 3. Correct the refund to see which region takes the lead. Choose a median or outlier to locate it on the chart.</p>
        : <p>Which region paid the refund? Choose a total to see its orders. The ledger charged North $5 on day 2. The receipt shows South paid $7 on day 3. Correct the entry and follow the refund into its new cell.</p>}
      <div className="v4-quickstart-example v4-transactions">
        <div className="v4-quickstart-controls">
          <button type="button" disabled={!owner} aria-pressed={!region} onClick={() => show("", corrected)}>{boxes ? "Both regions" : "All orders"}</button>
          {view.totals.map(group => (
            <button key={group.markId} type="button" disabled={!owner} aria-pressed={region === group.category}
              onClick={() => show(group.category, corrected)}>{group.category} {money(group.value)}</button>
          ))}
          <button type="button" disabled={!owner} onClick={() => show(region, !corrected)}>
            {corrected ? "Undo correction" : "Correct refund"}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {boxes && <>
          <label className="v4-order-days">From day {fromDay}
            <input type="range" min="1" max="5" value={fromDay} aria-label="From day" disabled={!owner}
              onChange={event => show(region, corrected, Number(event.target.value))} />
          </label>
          {empty && <p className="v4-quickstart-observation" role="status">No orders in this interval. Move the first day earlier to see orders.</p>}
          <section aria-label="Regional distributions" hidden={empty || !!error}>
            <div className="v4-quickstart-plot" ref={distribution} />
            {!empty && <BoxReadout boxes={boxes} owner={owner?.box} selected={boxSelection} />}
            {!region && fromDay === 1 && corrected && <p className="v4-quickstart-observation">
              Removing the refund leaves six North orders. The two middle orders, Sale and Pickup, average $30.
              South now has five orders, so Web alone sets its $26 median.
            </p>}
          </section>
        </>}
        <div className="v4-quickstart-observation" aria-live="polite" hidden={empty}>
          {trace.groups.map(group => (
            <div key={group.markId}>
              <span className="v4-region-ink" aria-hidden="true" style={{ backgroundColor: colors[group.category] }} />
              <strong>{group.category} {money(group.value)}</strong>
              {" · "}{trace.inputs.filter(row => row.markId === group.markId)
                .map(row => row.sourceId + " " + money(row.value)).join(", ")}
            </div>
          ))}
          {trace.inputs.some(row => row.omission === "missingValue") && <div>Pending has no amount yet and stays out of {boxes ? "the total and the box plot" : "the total"}.</div>}
        </div>
        <div className="v4-quickstart-plot" ref={element} hidden={empty || !!error} />
        <section className="v4-order-bins" aria-label="Binned orders" hidden={empty || !!error}>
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
      {!empty && <p>Circle area shows the absolute amount. The gift and sale share a position. Use the arrow keys to read each one. The gift is worth zero, so it gets the smallest circle. {boxes ? "The box plot uses Canvas." : <RendererReference />}</p>}
    </section>
  )
}
