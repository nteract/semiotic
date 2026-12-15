import React, { useEffect, useRef, useState } from "react"
import { RendererReference, useDiagramRenderer } from "./RendererReference.jsx"
import { mountConnectedScatterplot } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { suggestChartViews } from "../../../experiments/semiotic-4/packages/communication/interop.mjs"

export default function ConnectedScatterDemo({ request, next }) {
  const renderer = useDiagramRenderer()
  const element = useRef(null)
  const owner = useRef(null)
  const [state, setState] = useState("loading")
  const [pushed, setPushed] = useState(false)
  const [reverse, setReverse] = useState(false)
  const [direction, setDirection] = useState(true)
  const [error, setError] = useState("")
  const rows = [...request.data, ...(pushed ? [next] : [])]
    .sort((a, b) => a.day - b.day).slice(-request.capacity)
  const { reversal } = suggestChartViews({ rows, intent: "change-detection",
    fields: { id: "id", x: "x", y: "y", order: "day" } })
  const [from, to] = reverse ? reversal.reversed : reversal.observed
  const change = rows.find(d => d.id === to).x - rows.find(d => d.id === from).x

  useEffect(() => {
    setState("loading")
    setPushed(false)
    setReverse(false)
    setDirection(true)
    setError("")
    const chart = mountConnectedScatterplot(element.current, request, { renderer })
    owner.current = chart
    chart.ready.then(
      () => { if (owner.current === chart) setState("ready") },
      (reason) => { if (owner.current === chart) setError(reason.message) },
    )
    return () => {
      owner.current = null
      chart.dispose()
    }
  }, [request, renderer])

  async function update(action) {
    const chart = owner.current
    setState("updating")
    try {
      if (action === "push") {
        await chart.push(next)
        if (owner.current === chart) setPushed(true)
      } else {
        const backwards = action === "reverse" ? !reverse : reverse
        const show = action === "cue" ? !direction : direction
        const data = backwards ? rows.map(d => ({ ...d, day: -d.day })) : rows
        await chart.setRequest({ ...request, data, direction: show })
        if (owner.current !== chart) return
        setReverse(backwards)
        setDirection(show)
      }
    } catch (reason) {
      if (owner.current === chart) setError(reason.message)
    } finally {
      if (owner.current === chart) setState("ready")
    }
  }

  return (
    <section aria-label="Shop inventory example">
      <p>Did the shop regain 12 units or 24? Hide the chevron, then reverse the order. The same dots and strokes can tell both stories. Restore the chevron to see which step came last.</p>
      <p><RendererReference /></p>
      <div className="v4-quickstart-example">
        <div className="v4-quickstart-controls">
          <button type="button" disabled={state !== "ready" || pushed || reverse} onClick={() => update("push")}>Push Thursday</button>
          <button type="button" disabled={state !== "ready"} onClick={() => update("cue")}>{direction ? "Hide direction" : "Show direction"}</button>
          <button type="button" disabled={state !== "ready"} onClick={() => update("reverse")}>{reverse ? "Restore order" : "Reverse order"}</button>
          {pushed && <span role="status">Monday left the window.</span>}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="v4-quickstart-plot" ref={element} />
        <div className="v4-quickstart-observation" aria-live="polite">
          <strong>{reverse ? "In reverse" : "As recorded"} · {from} → {to}</strong>
          {" · Stock "}{change > 0 ? "rose" : "fell"} by {Math.abs(change)} units.
        </div>
      </div>
      <p>Push Thursday and watch Wednesday. Monday drops out, but Wednesday stays put. <code>xExtent</code> and <code>yExtent</code> give both snapshots the same frame of reference. A value outside those ranges expands the scale.</p>
      <p>The chevron shows direction only. Its size stays fixed as the data changes. If the last step is too short or crowded, the chart leaves it off. Hover a point or use the arrow keys to read the values in order.</p>
    </section>
  )
}
