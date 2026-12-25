import React, { useEffect, useRef, useState } from "react"
import { mountLine } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { RendererReference, useDiagramRenderer } from "./RendererReference.jsx"

const readings = [
  { id: "Opening", time: 0, value: 12 },
  { id: "Delivery", time: 10, value: 18 },
  { id: "Rentals", time: 20, value: 15 },
  { id: "Returns", time: 30, value: 19 },
]

const nearby = [
  { id: "Park opens", time: 0, value: 15 },
  { id: "Park rentals", time: 10, value: 10 },
  { id: "Park returns", time: 20, value: 13 },
  { id: "Park closes", time: 30, value: 12 },
]

const explanations = {
  stepAfter: "The station has 12 bikes until the delivery at minute 10. Each count holds until the next change.",
  stepBefore: "The first jump happens at minute 0. Use this when a reading describes the interval that just ended.",
  step: "The first jump happens at minute 5, halfway between readings. That puts the delivery five minutes early.",
  monotoneX: "A smooth change between readings stays within the observed bike counts.",
  monotoneY: "This curve follows changes along the vertical axis. It works best when the counts keep moving in one direction.",
  basis: "The curve smooths out the delivery peak. The dots still show the measured counts.",
  cardinal: "The spline passes through the readings and can extend beyond an observed high or low.",
  catmullRom: "This spline uses the distance between readings to shape each bend.",
  linear: "The slope suggests a gradual gain of six bikes. All six actually arrived together at minute 10.",
}

function request(curve, missing, compare = false) {
  const data = missing ? readings.map(row => row.id === "Delivery" ? { ...row, value: null } : row) : readings
  return {
    curve, fitWidth: true, animation: false, title: "Station inventory",
    axes: { x: { label: "Minute" }, y: { label: "Bikes", extent: [10, 20] } },
    ...(compare ? {
      series: ["Station", "Park"], directLabel: true, fillArea: ["Station"], areaOpacity: 0.18,
      data: [...data.map(row => ({ ...row, series: "Station" })), ...nearby.map(row => ({ ...row, series: "Park" }))],
    } : { data }),
  }
}

export default function LineCurveDemo() {
  const renderer = useDiagramRenderer()
  const element = useRef(null)
  const [curve, setCurve] = useState("stepAfter")
  const [missing, setMissing] = useState(false)
  const [compare, setCompare] = useState(false)
  const [owner, setOwner] = useState(null)
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    setOwner(null)
    setError("")
    const chart = mountLine(element.current, request("stepAfter", false), { renderer })
    chart.ready.then(
      // The chart handle is callable. React would run it as a state updater.
      () => { if (active) setOwner(() => chart) },
      reason => { if (active) setError(reason.message) },
    )
    return () => {
      active = false
      chart.dispose()
    }
  }, [renderer])

  useEffect(() => {
    if (!owner) return
    let active = true
    setError("")
    // A member set to undefined leaves the chart's request, so turning the comparison off drops its members.
    owner.update({ series: undefined, directLabel: undefined, fillArea: undefined, areaOpacity: undefined,
      ...request(curve, missing, compare) }).catch(reason => {
      if (active) setError(reason.message)
    })
    return () => { active = false }
  }, [owner, curve, missing, compare])

  return (
    <section aria-label="Bike station example">
      <p>Which path shows when the bikes arrived? Switch the curve, then remove the delivery count. <RendererReference /></p>
      <div className="v4-quickstart-example">
        <div className="v4-quickstart-controls">
          <label>Curve{" "}
            <select value={curve} disabled={!owner} onChange={event => setCurve(event.target.value)}>
              {Object.keys(explanations).map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label><input type="checkbox" checked={compare} disabled={!owner}
            onChange={event => setCompare(event.target.checked)} /> Compare with Park</label>
          <label><input type="checkbox" checked={missing} disabled={!owner}
            onChange={event => setMissing(event.target.checked)} /> Missing delivery count</label>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="v4-quickstart-plot" ref={element} />
        <div className="v4-quickstart-observation" aria-live="polite">
          {missing ? "The missing count stays in the table. The station line resumes at minute 20." : explanations[curve]}
        </div>
      </div>
    </section>
  )
}
