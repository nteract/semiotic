import React, { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { mountScatterplot } from "../../../experiments/semiotic-4/packages/browser/dist/index.js"
import { mountBox, mountHeatmap } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import { createLinkedSelection } from "../../../experiments/semiotic-4/packages/stream-primitives/linked.mjs"
import { colors, money, plot, report } from "./regionalOrders.js"
import { DeliveryExercise } from "./ChangeReading.jsx"
import RegionalComparison, { DateBrush } from "./RegionalComparison.jsx"
import { RendererReference, useDiagramRenderer } from "./RendererReference.jsx"
import "./quickstart.css"

function comparison([first, second]) {
  if (!second) return first.category + " median " + money(first.median.value)
  const difference = first.median.value - second.median.value
  if (!difference) return "The medians are equal."
  return (difference > 0 ? first : second).category + "’s median is " + money(Math.abs(difference)) + " higher."
}

function BoxReadout({ boxes, owner, selected, pinned }) {
  const { trace, labels } = boxes
  return (
    <div className="v4-box-readout">
      <strong role="status">{comparison(trace.groups)}</strong>
      <p>Whiskers extend to observations within 1.5 box lengths of the quartiles. With few orders, a quartile can fall beyond the last inlier. That whisker ends at the box edge.</p>
      <div className="v4-box-groups">
        {trace.groups.map(group => (
          <div key={group.category} style={{ "--region-ink": colors[group.category] }}>
            {group.category === pinned && <strong className="v4-box-pin">Pinned {pinned}</strong>}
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

export default function TransactionScatterDemo({ distributions = false, linked = false }) {
  const renderer = useDiagramRenderer()
  const [bookmark, save] = useState(null)
  const [restart, reopen] = useState(null)
  const restored = linked ? restart?.bookmark : null
  return <Transactions key={[renderer, distributions, linked, restart?.revision].join("-")} renderer={renderer}
    distributions={distributions} linked={linked} restored={restored} revision={restart?.revision}
    bookmark={bookmark} save={save} reopen={revision => reopen({ bookmark, revision })} />
}

function Transactions({ renderer, distributions, linked, restored, revision, bookmark, save, reopen }) {
  const [links] = useState(() => {
    const selection = createLinkedSelection("regions")
    if (restored) selection.update(restored.selection)
    return selection
  })
  const state = useSyncExternalStore(links.subscribeState, links.state, links.state)
  const [startView] = useState(() => report(restored?.corrected ?? false, links.state(), revision ?? 1, distributions))
  const element = useRef(null)
  const grid = useRef(null)
  const distribution = useRef(null)
  const comparisonOwner = useRef(null)
  const [owner, setOwner] = useState(null)
  const [selected, setSelected] = useState(null)
  const [boxSelection, setBoxSelection] = useState(null)
  const [error, setError] = useState("")
  const [view, setView] = useState(startView)
  const { trace, region, corrected, bins, boxes, fromDay, throughDay } = view
  const pinned = state.pin?.id
  const pinnedOrders = trace.groups.find(group => group.category === pinned)?.sourceIds
  const empty = trace.groups.length === 0
  useEffect(() => {
    let cancelled = false
    let chart, heatmap, box
    async function start() {
      let labels
      if (startView.boxes) {
        labels = startView.boxes.labels
        const width = Math.max(180, Math.min(530, distribution.current.clientWidth - 90))
        box = await mountBox(distribution.current, {
          data: startView.boxes.data, plot: { width, height: linked ? 176 : 260 },
          title: "Order amounts by region",
          axes: { y: { label: "Amount (USD)", ticks: 6 } },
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
        plot: linked ? { width: 265, height: 146 } : plot, ...(linked && { legend: false }),
        data: startView.points, idField: "id", xField: "day", yField: "items", categoryField: "region", sizeField: "magnitude",
        ...(!linked && !distributions && { customMark: row => row.id === "Refund" ? "diamond" : "circle" }),
        title: "Orders by day", axes: { x: { label: "Day" }, y: { label: "Items" } }, seriesLabel: "Orders",
        points: {
          colors, fill: "#475561",
          size: { label: "Absolute amount (USD)", domain: [0, 80], range: [3, 16] },
        },
      }, { renderer, autoResize: true, animation: false })
      if (cancelled) return chart.dispose()
      const data = drawnOrders(chart)
      heatmap = await mountHeatmap(grid.current, {
        data, idField: "id", aggregation: "count", showValues: true, plot: { width: 300, height: 156 },
        title: "Orders per cell", axes: { x: { label: "Day" }, y: { label: "Items" } },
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
  }, [renderer, startView, linked, distributions])

  function show(clauses, nextCorrection = corrected) {
    try {
      // Retire all five views before the first synchronous detail write.
      comparisonOwner.current?.suspend()
      links.update({ resolution: "crossfilter", clauses, hover: null })
      const next = report(nextCorrection, links.state(), trace.revision + 1, distributions)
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

  const scatter = <div className="v4-quickstart-plot" ref={element} hidden={empty || !!error} />
  const cells = <div className="v4-quickstart-plot" ref={grid} />
  const ledger = (
    <div className="v4-quickstart-observation" aria-live="polite" hidden={empty}>
      {trace.groups.map(group => (
        <div key={group.markId}>
          <span className="v4-region-ink" aria-hidden="true" style={{ backgroundColor: colors[group.category] }} />
          <strong>{pinned === group.category && "Pinned · "}{group.category} {money(group.value)}</strong>
          {" · "}{trace.inputs.filter(row => row.markId === group.markId)
            .map(row => row.sourceId + " " + money(row.value)).join(", ")}
        </div>
      ))}
      {trace.inputs.some(row => row.omission === "missingValue") && <div>Pending has no amount yet and stays out of {boxes ? "the total and the box plot" : "the total"}.</div>}
    </div>
  )
  return (
    <section aria-label="Regional transactions">
      {linked ? <p>Which region leads after the correction, and which order explains the change? Pin a region with Enter or a tap, then choose <strong>Correct refund</strong>. Drag across days to see how the answer depends on the dates.</p>
        : distributions ? <p>The ledger charged North $5 on day 2. The receipt shows South paid $7 on day 3. Correct the refund to see which region takes the lead. Choose a median or outlier to locate it on the chart.</p>
        : <p>Which region paid the refund? Choose a total to see its orders. The ledger charged North $5 on day 2. The receipt shows South paid $7 on day 3. Correct the entry and follow the refund into its new cell.</p>}
      <div className="v4-quickstart-example v4-transactions">
        <div className="v4-quickstart-controls">
          <div role="group" aria-label="Filter by region" className="v4-region-filter">
            <button type="button" disabled={!owner} aria-pressed={!region} onClick={() => show({ regions: null })}>
              {boxes ? "Both regions" : "All orders"}
            </button>
            {Object.keys(colors).map(name => {
              const group = view.totals.find(g => g.category === name)
              return <button key={name} type="button" disabled={!owner} aria-pressed={region === name}
                onClick={() => show({ regions: { region: { values: [name] } } })}>
                <span className="v4-region-ink" aria-hidden="true" style={{ backgroundColor: colors[name] }} />
                {name} {group ? money(group.value) : "· no total"}
              </button>
            })}
          </div>
          <button type="button" disabled={!owner} onClick={() => show({}, !corrected)}>
            {corrected ? "Undo correction" : "Correct refund"}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {boxes && <>
          <DateBrush view={view} show={show} disabled={!owner} />
          {linked && <RegionalComparison view={view} links={links} state={state} details={owner}
            owner={comparisonOwner} detailError={error} restored={restored} bookmark={bookmark} save={save} reopen={reopen}>{scatter}</RegionalComparison>}
          {empty && <p className="v4-quickstart-observation" role="status">No orders in this interval. Move the first day earlier to see orders.</p>}
        </>}
        <div className={linked ? "v4-linked-details" : undefined}>
          {boxes && <section aria-label="Regional distributions" hidden={empty || !!error}>
            {linked && <strong className="v4-distribution-title">Order amounts by region</strong>}
            <div className="v4-quickstart-plot" ref={distribution} />
            {!empty && <BoxReadout boxes={boxes} owner={owner?.box} selected={boxSelection} pinned={pinned} />}
            {!region && fromDay === 1 && throughDay >= 4 && corrected && <p className="v4-quickstart-observation">
              Removing the refund leaves six North orders. The two middle orders, Sale and Pickup, average $30.
              South now has five orders, so Web alone sets its $26 median.
            </p>}
          </section>}
          {!linked && <>{ledger}{scatter}</>}
          <section className="v4-order-bins" aria-label="Binned orders" hidden={empty || !!error}>
            {linked && <><strong className="v4-distribution-title">Orders per cell</strong>{cells}</>}
            <div className="v4-quickstart-controls">
              {bins && <strong role="status">
                {bins.observations.counted} orders in {bins.groups.length} occupied {bins.groups.length === 1 ? "cell" : "cells"}
              </strong>}
              <button type="button" disabled={!owner} onClick={() => show({}, !corrected)}>
                {corrected ? "Move refund back to day 2" : "Move refund to day 3"}
              </button>
            </div>
            <p className="v4-quickstart-observation">Each drawn point counts once, including the gift. Select a cell to highlight its orders below.</p>
            {!linked && cells}
            <div className="v4-bin-members">
              {bins?.groups.map(cell => (
                <button type="button" key={cell.markId} aria-pressed={selected === cell.markId}
                  onClick={() => owner.heatmap.select(selected === cell.markId ? null : cell.markId)}>
                  <span>{cellLabel(cell)}</span>
                  <strong>{cell.count}</strong>
                  <span>{cell.sourceIds.map((id, index) => <React.Fragment key={id}>
                    {index > 0 && ", "}{pinnedOrders?.includes(id) ? <strong>{id} ({pinned})</strong> : id}
                  </React.Fragment>)}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
        {linked && ledger}
      </div>
      {!empty && <p>{boxes ? "Circle area shows the absolute amount." : "The diamond marks the refund. Point size shows the absolute amount."} The gift and sale share a position. Use the arrow keys to read each one. The gift is worth zero, so it gets the smallest circle. {boxes ? "The box plot uses Canvas." : <RendererReference />}</p>}
      {linked && <DeliveryExercise />}
    </section>
  )
}
