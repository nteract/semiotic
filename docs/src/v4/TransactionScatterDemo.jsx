import React, { useEffect, useRef, useState } from "react"
import { mountScatterplot } from "../../../experiments/semiotic-4/packages/browser/dist/index.js"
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
    ? { ...row, region: "South", amount: -7 } : row)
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

export default function TransactionScatterDemo() {
  const renderer = useDiagramRenderer()
  const element = useRef(null)
  const [owner, setOwner] = useState(null)
  const [error, setError] = useState("")
  const [view, setView] = useState(initial)
  const { trace, region, corrected } = view
  useEffect(() => {
    let cancelled = false
    let chart
    setOwner(null)
    setView(initial)
    setError("")
    mountScatterplot(element.current, {
      plot, data: initial.points, xField: "day", yField: "items", categoryField: "region", sizeField: "magnitude",
      labels: { title: "Orders by day", xLabel: "Day", yLabel: "Items", seriesLabel: "Orders" },
      points: {
        colors, fill: "#475561",
        size: { label: "Absolute amount (USD)", domain: [0, 80], range: [3, 16] },
      },
    }, { renderer, autoResize: true, animation: false }).then(result => {
      if (cancelled) return result.dispose()
      chart = result
      setOwner(result)
    }, reason => { if (!cancelled) setError(reason.message) })
    return () => {
      cancelled = true
      chart?.dispose()
    }
  }, [renderer])

  function show(nextRegion, nextCorrection) {
    const next = report(nextCorrection, nextRegion, trace.revision + 1)
    const receipt = owner.setData(next.points)
    if (receipt.error || owner.presentationError) {
      setError(receipt.error || owner.presentationError.message)
      return
    }
    setView(next)
    setError("")
  }

  return (
    <section aria-label="Regional transactions">
      <p>Which region paid the refund? Choose a total to see its orders. The ledger first charged North $5. Correct it to charge South $7 and follow the same refund through both totals.</p>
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
        <div className="v4-quickstart-plot" ref={element} />
      </div>
      <p>Circle area shows the absolute amount. The gift and sale share a position. Use the arrow keys to read each one. The gift is worth zero, so it gets the smallest circle. <RendererReference /></p>
    </section>
  )
}
